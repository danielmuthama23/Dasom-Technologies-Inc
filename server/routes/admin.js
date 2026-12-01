import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import { getSettings, now, DEFAULT_SETTINGS } from '../db.js';
import { requireAdmin } from '../auth.js';
import { email, fail, integer, money, oneOf, randomCode, rateLimit, slugify, text } from '../lib.js';
import { markPaid, orderWithItems, verifyCardOrder } from '../orders.js';
import { pendingCounts, salesReport, writtenSummary } from '../analytics.js';
import { chatMessages } from '../ai.js';
import { PRODUCT_STATS } from './public.js';

const TRANSITIONS = {
  pending: ['paid', 'rejected'],
  paid: ['fulfilled', 'refunded'],
  fulfilled: ['refunded'],
  rejected: [], cancelled: [], refunded: [],
};

const IMAGE_TYPES = [
  { ext: 'png', test: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { ext: 'jpg', test: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { ext: 'webp', test: (b) => b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP' },
];

/** Stores an uploaded data URL after checking the file's real type. */
function saveImage(dir, dataUrl) {
  const match = /^data:image\/[a-z+.-]+;base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!match) fail(400, 'Choose a PNG, JPEG or WebP image.');
  const bytes = Buffer.from(match[1], 'base64');
  if (bytes.length > 2 * 1024 * 1024) fail(400, 'Choose an image smaller than 2 MB.');
  const type = IMAGE_TYPES.find((t) => t.test(bytes)) || fail(400, 'Choose a PNG, JPEG or WebP image.');
  fs.mkdirSync(dir, { recursive: true });
  const file = `${Date.now()}-${randomCode(6)}.${type.ext}`;
  fs.writeFileSync(path.join(dir, file), bytes);
  return `/uploads/${file}`;
}

const csvCell = (value) => {
  let s = String(value ?? '');
  // Stop spreadsheet programs treating customer text as a formula.
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replaceAll('"', '""')}"`;
};

export function adminRoutes(ctx) {
  const { db, config, mailer, assistant } = ctx;
  const router = Router();
  router.use(requireAdmin);
  const range = (value) => oneOf(value || '12m', ['30d', '90d', '12m'], 'Range');
  const idOf = (req) => integer(req.params.id, { label: 'Id', min: 1 });

  router.get('/overview', (req, res) => {
    res.json({
      report: salesReport(db, range(req.query.range)),
      pending: pendingCounts(db),
      recentOrders: db.all('SELECT ref, name, total, status, created_at FROM orders ORDER BY created_at DESC LIMIT 6'),
      services: { email: mailer.enabled, ai: assistant.live, card: ctx.stripe.enabled, demo: config.demoPayments, model: assistant.model },
    });
  });

  router.post('/analyst', rateLimit({ windowMs: 10 * 60e3, max: 30 }), async (req, res) => {
    const messages = chatMessages(req.body) || fail(400, 'Type a question first.');
    const report = salesReport(db, range(req.body.range));
    const pending = pendingCounts(db);
    res.json(await assistant.analyse(messages, { ...report, pending }, writtenSummary(report, pending, config.currency)));
  });

  // Orders
  router.get('/orders', (req, res) => {
    const orders = db.all('SELECT * FROM orders ORDER BY created_at DESC').map((o) => {
      const { stripe_session, ...full } = orderWithItems(db, o);
      return full;
    });
    res.json({ orders });
  });

  router.get('/orders.csv', (req, res) => {
    const rows = db.all(
      `SELECT o.ref, o.created_at, o.paid_at, o.status, o.payment_method, o.payment_ref, o.name, o.email, i.name product, i.qty,
              i.unit_price, i.unit_cost, o.currency, o.is_demo
       FROM orders o JOIN order_items i ON i.order_id = o.id ORDER BY o.created_at DESC`,
    );
    const header = ['Order', 'Created', 'Paid', 'Status', 'Method', 'Payment code', 'Customer', 'Email', 'Product', 'Quantity', 'Unit price', 'Unit cost', 'Gross profit', 'Currency', 'Sample or test'];
    const lines = rows.map((r) =>
      [r.ref, r.created_at, r.paid_at, r.status, r.payment_method, r.payment_ref, r.name, r.email, r.product, r.qty,
        r.unit_price / 100, r.unit_cost / 100, ((r.unit_price - r.unit_cost) * r.qty) / 100, r.currency, r.is_demo ? 'yes' : 'no']
        .map((v) => (typeof v === 'number' ? v : csvCell(v))).join(','),
    );
    res.type('text/csv').attachment('orders.csv').send([header.map(csvCell).join(','), ...lines].join('\r\n'));
  });

  router.post('/orders/:id/status', async (req, res) => {
    const id = idOf(req);
    let order = db.get('SELECT * FROM orders WHERE id = ?', id) || fail(404, 'Order not found.');
    const next = oneOf(req.body.status, ['paid', 'fulfilled', 'rejected', 'refunded'], 'Status');
    const note = text(req.body, 'note', { label: 'Note', max: 600, multiline: true });
    if (next === 'rejected' && (await verifyCardOrder(ctx, order))) fail(409, 'Stripe shows this order as paid, so it was marked paid instead.');
    order = db.get('SELECT * FROM orders WHERE id = ?', id);
    if (!TRANSITIONS[order.status].includes(next)) fail(409, `An order that is ${order.status} cannot be changed to ${next}.`);
    if (next === 'paid') {
      markPaid(ctx, id, '');
    } else {
      db.run('UPDATE orders SET status = ? WHERE id = ?', next, id);
      mailer.send({
        to: order.email,
        subject: `Order ${order.ref} is ${next}`,
        body: `Hello ${order.name},\n\nYour order ${order.ref} (${money(order.total, order.currency)}) is now ${next}.${note ? `\n\n${note}` : ''}`,
      });
    }
    if (note) db.run('UPDATE orders SET admin_note = ? WHERE id = ?', note, id);
    res.json({ ok: true });
  });

  // Products
  router.get('/products', (_req, res) => {
    const products = db.all(`SELECT p.*, ${PRODUCT_STATS},
      (SELECT COALESCE(SUM(i.qty),0) FROM order_items i JOIN orders o ON o.id=i.order_id WHERE i.product_id=p.id AND o.status IN ('paid','fulfilled')) AS sold
      FROM products p ORDER BY p.id DESC`);
    res.json({ products: products.map((p) => ({ ...p, features: JSON.parse(p.features), included: JSON.parse(p.included) })) });
  });

  function productInput(body) {
    const list = (key, label) => {
      const value = body[key] ?? [];
      if (!Array.isArray(value) || value.length > 30) fail(400, `${label}: enter up to 30 lines.`);
      return JSON.stringify(value.map((line) => text({ line }, 'line', { label, max: 160 })).filter(Boolean));
    };
    return {
      name: text(body, 'name', { label: 'Name', min: 2, max: 80 }),
      category: text(body, 'category', { label: 'Category', min: 2, max: 50 }),
      tagline: text(body, 'tagline', { label: 'Short description', min: 2, max: 160 }),
      description: text(body, 'description', { label: 'Full description', max: 4000, multiline: true }),
      features: list('features', 'Features'),
      included: list('included', 'What is included'),
      requirements: text(body, 'requirements', { label: 'Requirements', max: 600, multiline: true }),
      billing: oneOf(body.billing, ['one-time', 'per month', 'per year'], 'Billing'),
      price: integer(body.price, { label: 'Price', min: 100, max: 10_000_000_00 }),
      cost: integer(body.cost, { label: 'Unit cost', min: 0, max: 10_000_000_00 }),
      status: oneOf(body.status, ['active', 'draft', 'archived'], 'Status'),
    };
  }

  const imageFor = (body, current = '') => {
    if (body.imageData) return saveImage(config.uploadDir, String(body.imageData));
    return body.removeImage ? '' : current;
  };

  router.post('/products', (req, res) => {
    const p = productInput(req.body);
    let slug = slugify(p.name);
    while (db.get('SELECT 1 FROM products WHERE slug = ?', slug)) slug = `${slugify(p.name)}-${randomCode(4).toLowerCase()}`;
    const { lastInsertRowid } = db.run(
      `INSERT INTO products (slug,name,category,tagline,description,features,included,requirements,billing,price,cost,status,image,created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      slug, p.name, p.category, p.tagline, p.description, p.features, p.included, p.requirements, p.billing, p.price, p.cost, p.status, imageFor(req.body), now(),
    );
    res.status(201).json({ id: Number(lastInsertRowid), slug });
  });

  router.put('/products/:id', (req, res) => {
    const existing = db.get('SELECT * FROM products WHERE id = ?', idOf(req)) || fail(404, 'Product not found.');
    const p = productInput(req.body);
    db.run(
      `UPDATE products SET name=?,category=?,tagline=?,description=?,features=?,included=?,requirements=?,billing=?,price=?,cost=?,status=?,image=?,is_sample=0 WHERE id=?`,
      p.name, p.category, p.tagline, p.description, p.features, p.included, p.requirements, p.billing, p.price, p.cost, p.status, imageFor(req.body, existing.image), existing.id,
    );
    res.json({ ok: true });
  });

  router.delete('/products/:id', (req, res) => {
    const id = idOf(req);
    // Products with sales history are archived so reports stay correct.
    if (db.get('SELECT 1 FROM order_items WHERE product_id = ?', id)) {
      db.run("UPDATE products SET status = 'archived' WHERE id = ?", id);
      return res.json({ archived: true });
    }
    if (!db.run('DELETE FROM products WHERE id = ?', id).changes) fail(404, 'Product not found.');
    res.json({ deleted: true });
  });

  // Reviews and comments
  router.get('/feedback', (_req, res) => {
    const query = (table, rating) =>
      db.all(`SELECT f.id, ${rating} f.body, f.reply, f.status, f.created_at, u.name, u.email, p.name product, p.slug
              FROM ${table} f JOIN users u ON u.id = f.user_id JOIN products p ON p.id = f.product_id
              ORDER BY (f.status = 'pending') DESC, f.created_at DESC`);
    res.json({ reviews: query('reviews', 'f.rating,'), comments: query('comments', ''), moderated: getSettings(db).moderate_feedback === '1' });
  });

  router.post('/feedback/:type/:id', (req, res) => {
    const table = oneOf(req.params.type, ['reviews', 'comments'], 'Type');
    const status = oneOf(req.body.status, ['approved', 'rejected', 'pending'], 'Status');
    const reply = text(req.body, 'reply', { label: 'Reply', max: 1000, multiline: true });
    if (!db.run(`UPDATE ${table} SET status = ?, reply = ? WHERE id = ?`, status, reply, idOf(req)).changes) fail(404, 'Item not found.');
    res.json({ ok: true });
  });

  // Inquiries
  router.get('/inquiries', (_req, res) => {
    const inquiries = db.all('SELECT * FROM inquiries ORDER BY created_at DESC').map((q) => ({
      ...q,
      messages: db.all('SELECT sender, body, created_at FROM inquiry_messages WHERE inquiry_id = ? ORDER BY id', q.id),
    }));
    res.json({ inquiries });
  });

  router.post('/inquiries/:id', async (req, res) => {
    const inquiry = db.get('SELECT * FROM inquiries WHERE id = ?', idOf(req)) || fail(404, 'Inquiry not found.');
    const status = oneOf(req.body.status, ['new', 'in_review', 'approved', 'declined', 'closed'], 'Status');
    const reply = text(req.body, 'reply', { label: 'Reply', max: 3000, multiline: true });
    db.run('UPDATE inquiries SET status = ? WHERE id = ?', status, inquiry.id);
    let delivery = null;
    if (reply) db.run("INSERT INTO inquiry_messages (inquiry_id,sender,body,created_at) VALUES (?,'admin',?,?)", inquiry.id, reply, now());
    if (reply || (status !== inquiry.status && ['approved', 'declined'].includes(status))) {
      delivery = await mailer.send({
        to: inquiry.email,
        replyTo: getSettings(db).contact_email,
        subject: `Your inquiry ${inquiry.ref}${['approved', 'declined'].includes(status) ? ` has been ${status}` : ''}`,
        body: `Hello ${inquiry.name},\n\n${reply || `Your inquiry about ${inquiry.service} has been ${status}.`}`,
      });
    }
    res.json({ delivery });
  });

  // Customers
  router.get('/customers', (_req, res) => {
    res.json({
      customers: db.all(
        `SELECT u.id, u.name, u.email, u.company, u.phone, u.role, u.disabled, u.created_at,
           (SELECT COUNT(*) FROM orders o WHERE o.user_id = u.id) orders,
           (SELECT COALESCE(SUM(total),0) FROM orders o WHERE o.user_id = u.id AND o.status IN ('paid','fulfilled') AND o.is_demo = 0) spent,
           (SELECT COUNT(*) FROM inquiries q WHERE q.user_id = u.id) inquiries
         FROM users u ORDER BY u.created_at DESC`,
      ),
    });
  });

  router.post('/customers/:id', (req, res) => {
    const id = idOf(req);
    if (id === req.user.id) fail(409, 'You cannot disable your own account.');
    const disabled = req.body.disabled ? 1 : 0;
    if (!db.run("UPDATE users SET disabled = ? WHERE id = ? AND role = 'client'", disabled, id).changes) fail(404, 'Client account not found.');
    if (disabled) ctx.auth.endAllSessions(id);
    res.json({ ok: true });
  });

  // Expenses
  router.get('/expenses', (_req, res) => res.json({ expenses: db.all('SELECT * FROM expenses ORDER BY spent_on DESC, id DESC') }));
  router.post('/expenses', (req, res) => {
    const day = text(req.body, 'spent_on', { label: 'Date', min: 1, max: 10 });
    const parsed = new Date(`${day}T00:00:00Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(+parsed) || parsed.toISOString().slice(0, 10) !== day) fail(400, 'Enter a real date.');
    db.run(
      'INSERT INTO expenses (spent_on,label,amount) VALUES (?,?,?)', day,
      text(req.body, 'label', { label: 'Description', min: 2, max: 100 }),
      integer(req.body.amount, { label: 'Amount', min: 1, max: 10_000_000_00 }),
    );
    res.status(201).json({ ok: true });
  });
  router.delete('/expenses/:id', (req, res) => {
    db.run('DELETE FROM expenses WHERE id = ?', idOf(req));
    res.json({ ok: true });
  });

  router.delete('/sample-data', (_req, res) => {
    const result = db.tx(() => ({
      orders: Number(db.run('DELETE FROM orders WHERE is_demo = 1').changes),
      expenses: Number(db.run('DELETE FROM expenses WHERE is_demo = 1').changes),
    }));
    res.json(result);
  });

  // Email outbox
  router.get('/emails', (_req, res) => res.json({ emails: db.all('SELECT * FROM emails ORDER BY id DESC LIMIT 200'), enabled: mailer.enabled }));
  router.post('/emails/:id/retry', async (req, res) => res.json({ status: await mailer.deliver(idOf(req)) }));

  // Settings
  router.get('/settings', (_req, res) => res.json({ settings: getSettings(db) }));
  router.put('/settings', (req, res) => {
    const values = {};
    for (const key of Object.keys(DEFAULT_SETTINGS)) {
      if (req.body[key] === undefined) continue;
      values[key] = text(req.body, key, { label: key.replaceAll('_', ' '), max: 600, multiline: key === 'payment_instructions' });
    }
    if (values.company_name !== undefined && values.company_name.length < 2) fail(400, 'Enter the company name.');
    if (values.contact_email) values.contact_email = email(values, 'contact_email');
    if (values.moderate_feedback !== undefined) oneOf(values.moderate_feedback, ['0', '1'], 'Moderation');
    db.tx(() => {
      for (const [k, v] of Object.entries(values)) {
        db.run('INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', k, v);
      }
    });
    res.json({ settings: getSettings(db) });
  });

  return router;
}
