import { Router } from 'express';
import { getSettings, now } from '../db.js';
import { checkNewPassword, hashPassword, publicUser, requireUser, verifyPassword } from '../auth.js';
import { email, fail, oneOf, randomCode, rateLimit, text } from '../lib.js';
import { SERVICES, SERVICE_CATEGORIES, SOLUTIONS, INTEGRATIONS, INTEGRATION_PLANS } from '../content.js';
import { paymentMethods } from '../orders.js';
import { chatMessages } from '../ai.js';

export const PRODUCT_STATS = `
  (SELECT COUNT(*) FROM likes l WHERE l.product_id = p.id) AS likes,
  (SELECT COUNT(*) FROM reviews r WHERE r.product_id = p.id AND r.status = 'approved') AS review_count,
  (SELECT ROUND(AVG(rating), 2) FROM reviews r WHERE r.product_id = p.id AND r.status = 'approved') AS rating`;

/** What shoppers see: never includes unit cost. */
export function publicProduct({ cost, status, ...p }) {
  return { ...p, features: JSON.parse(p.features), included: JSON.parse(p.included), is_sample: Boolean(p.is_sample) };
}

export function publicRoutes(ctx) {
  const { db, config, mailer, assistant, auth } = ctx;
  const router = Router();
  const loginLimit = rateLimit({ windowMs: 15 * 60e3, max: 20 });
  const registerLimit = rateLimit({ windowMs: 60 * 60e3, max: 10 });
  const inquiryLimit = rateLimit({ windowMs: 60 * 60e3, max: 6, message: 'You have sent several inquiries recently. Wait an hour before sending another.' });
  const chatLimit = rateLimit({ windowMs: 10 * 60e3, max: 25, message: 'The assistant needs a short break. Try again in a few minutes.' });

  router.get('/site', (req, res) => {
    const { payment_instructions, moderate_feedback, ...company } = getSettings(db);
    res.json({
      company,
      currency: config.currency,
      user: publicUser(req.user) || null,
      assistantLive: assistant.live,
      categories: SERVICE_CATEGORIES,
      services: SERVICES,
      solutions: SOLUTIONS,
      integrations: INTEGRATIONS,
      integrationPlans: INTEGRATION_PLANS,
      paymentMethods: paymentMethods(ctx),
    });
  });

  router.post('/auth/register', registerLimit, async (req, res) => {
    const name = text(req.body, 'name', { label: 'Your name', min: 2, max: 80 });
    const address = email(req.body);
    const password = checkNewPassword(req.body.password);
    const company = text(req.body, 'company', { label: 'Company', max: 100 });
    const phone = text(req.body, 'phone', { label: 'Phone', max: 30 });
    const hash = await hashPassword(password);
    if (db.get('SELECT 1 FROM users WHERE email = ?', address)) fail(409, 'An account with this email already exists. Sign in instead.');
    const { lastInsertRowid } = db.run(
      'INSERT INTO users (name,email,password_hash,company,phone,created_at) VALUES (?,?,?,?,?,?)',
      name, address, hash, company, phone, now(),
    );
    auth.startSession(res, Number(lastInsertRowid));
    res.status(201).json({ user: publicUser(db.get('SELECT * FROM users WHERE id = ?', lastInsertRowid)) });
  });

  router.post('/auth/login', loginLimit, async (req, res) => {
    const address = email(req.body);
    const user = db.get('SELECT * FROM users WHERE email = ?', address);
    // Hash even when the account is unknown so response time does not reveal which emails exist.
    const ok = user
      ? await verifyPassword(String(req.body.password || ''), user.password_hash)
      : (await hashPassword(String(req.body.password || '')), false);
    if (!ok || user.disabled) fail(401, 'That email and password do not match an active account.');
    auth.startSession(res, user.id);
    res.json({ user: publicUser(user) });
  });

  router.post('/auth/logout', (req, res) => {
    auth.endSession(req, res);
    res.json({ ok: true });
  });

  router.get('/products', (req, res) => {
    const rows = db.all(`SELECT p.*, ${PRODUCT_STATS} FROM products p WHERE status = 'active' ORDER BY p.id`);
    const liked = new Set(req.user ? db.all('SELECT product_id FROM likes WHERE user_id = ?', req.user.id).map((r) => r.product_id) : []);
    res.json({ products: rows.map((p) => ({ ...publicProduct(p), liked: liked.has(p.id) })) });
  });

  const findProduct = (slug) =>
    db.get(`SELECT p.*, ${PRODUCT_STATS} FROM products p WHERE slug = ? AND status = 'active'`, slug) || fail(404, 'This product is not available.');

  router.get('/products/:slug', (req, res) => {
    const product = findProduct(req.params.slug);
    const uid = req.user?.id ?? 0;
    // Visitors see approved feedback. Signed-in users also see their own items awaiting approval.
    const feedback = (table, extra) =>
      db.all(
        `SELECT f.id, f.body, f.reply, f.status, f.created_at, u.name, ${extra} f.user_id = ? AS mine
         FROM ${table} f JOIN users u ON u.id = f.user_id
         WHERE f.product_id = ? AND (f.status = 'approved' OR f.user_id = ?) ORDER BY f.created_at DESC`,
        uid, product.id, uid,
      );
    const verified = `EXISTS(SELECT 1 FROM orders o JOIN order_items i ON i.order_id = o.id
      WHERE o.user_id = f.user_id AND i.product_id = f.product_id AND o.status IN ('paid','fulfilled') AND o.is_demo = 0) AS verified,`;
    const breakdown = db.all("SELECT rating, COUNT(*) n FROM reviews WHERE product_id = ? AND status = 'approved' GROUP BY rating", product.id);
    res.json({
      product: { ...publicProduct(product), liked: Boolean(db.get('SELECT 1 FROM likes WHERE user_id = ? AND product_id = ?', uid, product.id)) },
      reviews: feedback('reviews', `f.rating, ${verified}`),
      comments: feedback('comments', ''),
      breakdown: Object.fromEntries(breakdown.map((r) => [r.rating, r.n])),
      related: db
        .all(`SELECT p.*, ${PRODUCT_STATS} FROM products p WHERE status='active' AND id <> ? ORDER BY (category = ?) DESC, id LIMIT 3`, product.id, product.category)
        .map(publicProduct),
    });
  });

  router.post('/products/:slug/like', requireUser, (req, res) => {
    const product = findProduct(req.params.slug);
    const removed = db.run('DELETE FROM likes WHERE user_id = ? AND product_id = ?', req.user.id, product.id).changes;
    if (!removed) db.run('INSERT INTO likes (user_id, product_id) VALUES (?,?)', req.user.id, product.id);
    res.json({ liked: !removed, likes: db.get('SELECT COUNT(*) n FROM likes WHERE product_id = ?', product.id).n });
  });

  const feedbackStatus = (user) => (user.role === 'admin' || getSettings(db).moderate_feedback !== '1' ? 'approved' : 'pending');
  const feedbackLimit = rateLimit({ windowMs: 10 * 60e3, max: 20 });

  router.post('/products/:slug/reviews', requireUser, feedbackLimit, (req, res) => {
    const product = findProduct(req.params.slug);
    const rating = Number(req.body.rating);
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) fail(400, 'Choose a rating from 1 to 5 stars.');
    const body = text(req.body, 'body', { label: 'Review', max: 1500, multiline: true });
    const status = feedbackStatus(req.user);
    db.run(
      `INSERT INTO reviews (product_id,user_id,rating,body,status,created_at) VALUES (?,?,?,?,?,?)
       ON CONFLICT(product_id,user_id) DO UPDATE SET rating=excluded.rating, body=excluded.body, status=excluded.status, reply='', created_at=excluded.created_at`,
      product.id, req.user.id, rating, body, status, now(),
    );
    res.status(201).json({ status });
  });

  router.post('/products/:slug/comments', requireUser, feedbackLimit, (req, res) => {
    const product = findProduct(req.params.slug);
    const body = text(req.body, 'body', { label: 'Comment', min: 2, max: 1000, multiline: true });
    const status = feedbackStatus(req.user);
    db.run('INSERT INTO comments (product_id,user_id,body,status,created_at) VALUES (?,?,?,?,?)', product.id, req.user.id, body, status, now());
    res.status(201).json({ status });
  });

  router.post('/inquiries', inquiryLimit, async (req, res) => {
    const b = req.body;
    // Hidden field that people never see; automated form fillers do.
    if (b.website) return res.status(201).json({ ref: 'INQ-RECEIVED', delivery: 'sent' });
    const data = {
      name: text(b, 'name', { label: 'Your name', min: 2, max: 80 }),
      email: email(b),
      phone: text(b, 'phone', { label: 'Phone', max: 30 }),
      company: text(b, 'company', { label: 'Company', max: 100 }),
      service: text(b, 'service', { label: 'Service', min: 1, max: 140 }),
      budget: text(b, 'budget', { label: 'Budget', max: 60 }),
      timeline: text(b, 'timeline', { label: 'Timeline', max: 60 }),
      message: text(b, 'message', { label: 'Message', min: 10, max: 3000, multiline: true }),
    };
    const ref = `INQ-${randomCode(6)}`;
    db.run(
      `INSERT INTO inquiries (ref,user_id,name,email,phone,company,service,budget,timeline,message,created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      ref, req.user?.id ?? null, data.name, data.email, data.phone, data.company, data.service, data.budget, data.timeline, data.message, now(),
    );
    const delivery = mailer.notifyTeam({
      subject: `New inquiry ${ref}: ${data.service}`,
      replyTo: data.email,
      body: [
        `From: ${data.name} <${data.email}>`, `Phone: ${data.phone || '-'}`, `Company: ${data.company || '-'}`,
        `Service: ${data.service}`, `Budget: ${data.budget || '-'}`, `Timeline: ${data.timeline || '-'}`, '', data.message,
        '', `Manage it at ${config.appUrl}/admin/inquiries`,
      ].join('\n'),
    });
    // The acknowledgement deliberately repeats none of the visitor's text, so the form cannot relay messages to strangers.
    mailer.send({
      to: data.email,
      subject: `We received your inquiry ${ref}`,
      body: `Hello,\n\nThank you for contacting us. Your reference is ${ref}. A member of the team will reply to this address.`,
    });
    res.status(201).json({ ref, delivery: await delivery });
  });

  router.post('/assistant', chatLimit, async (req, res) => {
    const messages = chatMessages(req.body) || fail(400, 'Type a question first.');
    res.json(await assistant.answer(messages));
  });

  return router;
}
