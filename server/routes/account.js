import { Router } from 'express';
import { now } from '../db.js';
import { checkNewPassword, hashPassword, publicUser, requireUser, verifyPassword } from '../auth.js';
import { fail, integer, money, oneOf, randomCode, rateLimit, text } from '../lib.js';
import { clientOrder, markPaid, paymentMethods, verifyCardOrder } from '../orders.js';

export function accountRoutes(ctx) {
  const { db, config, mailer, stripe, auth } = ctx;
  const router = Router();
  const orderLimit = rateLimit({ windowMs: 60 * 60e3, max: 20, message: 'Too many orders in a short time. Wait a while and try again.' });

  router.post('/orders', requireUser, orderLimit, async (req, res) => {
    const method = oneOf(req.body.paymentMethod, paymentMethods(ctx).map((m) => m.id), 'Payment method');
    const cart = Array.isArray(req.body.items) ? req.body.items : [];
    if (!cart.length || cart.length > 20) fail(400, 'Your cart is empty. Add a product first.');

    // Prices and costs always come from the database, never from the browser.
    const merged = new Map();
    for (const line of cart) {
      const id = integer(line?.id, { label: 'Product', min: 1 });
      merged.set(id, (merged.get(id) || 0) + integer(line.qty, { label: 'Quantity', min: 1, max: 50 }));
    }
    const items = [...merged].map(([id, qty]) => {
      const product = db.get("SELECT * FROM products WHERE id = ? AND status = 'active'", id);
      if (!product) fail(409, 'A product in your cart is no longer available. Remove it and try again.');
      if (qty > 50) fail(400, 'Order up to 50 of each product. Contact us for larger quantities.');
      return { product_id: id, name: product.name, category: product.category, qty, unit_price: product.price, unit_cost: product.cost };
    });
    const total = items.reduce((sum, i) => sum + i.qty * i.unit_price, 0);
    const ref = `ORD-${randomCode(7)}`;
    const note = text(req.body, 'note', { label: 'Note', max: 600, multiline: true });
    const phone = text(req.body, 'phone', { label: 'Phone', max: 30 });
    const company = text(req.body, 'company', { label: 'Company', max: 100 });
    const paymentRef = method === 'manual' ? text(req.body, 'paymentRef', { label: 'Transaction code', max: 60 }) : '';

    const orderId = db.tx(() => {
      const { lastInsertRowid } = db.run(
        `INSERT INTO orders (ref,user_id,name,email,phone,company,note,total,currency,status,payment_method,payment_ref,is_demo,created_at)
         VALUES (?,?,?,?,?,?,?,?,?,'pending',?,?,?,?)`,
        ref, req.user.id, req.user.name, req.user.email, phone, company, note, total, config.currency, method, paymentRef,
        method === 'demo' ? 1 : 0, now(),
      );
      for (const i of items) {
        db.run(
          'INSERT INTO order_items (order_id,product_id,name,category,qty,unit_price,unit_cost) VALUES (?,?,?,?,?,?,?)',
          lastInsertRowid, i.product_id, i.name, i.category, i.qty, i.unit_price, i.unit_cost,
        );
      }
      return Number(lastInsertRowid);
    });

    let redirect;
    if (method === 'card') {
      try {
        const session = await stripe.createSession({ ref, email: req.user.email, currency: config.currency }, items);
        db.run('UPDATE orders SET stripe_session = ? WHERE id = ?', session.id, orderId);
        redirect = session.url;
      } catch (error) {
        db.run('DELETE FROM orders WHERE id = ?', orderId);
        throw error;
      }
    } else if (method === 'demo') {
      markPaid(ctx, orderId, 'TEST');
    }

    const summary = items.map((i) => `${i.name} x ${i.qty}`).join('\n');
    mailer.notifyTeam({
      subject: `New order ${ref}: ${money(total, config.currency)}`,
      replyTo: req.user.email,
      body: `${req.user.name} <${req.user.email}> placed an order (${method}).\n\n${summary}\n\nReview it at ${config.appUrl}/admin/orders`,
    });
    if (method === 'manual') {
      mailer.send({
        to: req.user.email,
        subject: `Order ${ref} received`,
        body: `Hello ${req.user.name},\n\n${summary}\n\nTotal: ${money(total, config.currency)}\n\n${paymentMethods(ctx).find((m) => m.id === 'manual').detail}\nQuote reference ${ref} when paying.`,
      });
    }
    res.status(201).json({ order: clientOrder(db, db.get('SELECT * FROM orders WHERE id = ?', orderId)), redirect });
  });

  const ownOrder = (req) =>
    db.get('SELECT * FROM orders WHERE ref = ? AND user_id = ?', req.params.ref, req.user.id) || fail(404, 'Order not found.');

  router.post('/orders/:ref/verify', requireUser, async (req, res) => {
    await verifyCardOrder(ctx, ownOrder(req));
    res.json({ order: clientOrder(db, ownOrder(req)) });
  });

  router.post('/orders/:ref/payment', requireUser, (req, res) => {
    const order = ownOrder(req);
    if (order.status !== 'pending' || order.payment_method !== 'manual') fail(409, 'This order is not waiting for a transaction code.');
    const code = text(req.body, 'paymentRef', { label: 'Transaction code', min: 4, max: 60 });
    db.run('UPDATE orders SET payment_ref = ? WHERE id = ?', code, order.id);
    mailer.notifyTeam({ subject: `Payment code for ${order.ref}`, body: `${order.name} submitted transaction code ${code}. Confirm it before approving.`, replyTo: order.email });
    res.json({ ok: true });
  });

  router.post('/orders/:ref/cancel', requireUser, async (req, res) => {
    // A card payment may have completed without the customer returning to the site.
    await verifyCardOrder(ctx, ownOrder(req));
    const order = ownOrder(req);
    if (order.status !== 'pending') fail(409, `This order is ${order.status}, so it cannot be cancelled here.`);
    db.run("UPDATE orders SET status = 'cancelled' WHERE id = ?", order.id);
    res.json({ ok: true });
  });

  router.get('/account', requireUser, (req, res) => {
    const id = req.user.id;
    const inquiries = db.all('SELECT * FROM inquiries WHERE user_id = ? ORDER BY created_at DESC', id).map((q) => ({
      ...q,
      messages: db.all('SELECT sender, body, created_at FROM inquiry_messages WHERE inquiry_id = ? ORDER BY id', q.id),
    }));
    res.json({
      user: publicUser(req.user),
      orders: db.all('SELECT * FROM orders WHERE user_id = ? ORDER BY created_at DESC', id).map((o) => clientOrder(db, o)),
      inquiries,
      reviews: db.all('SELECT r.rating, r.body, r.status, r.reply, r.created_at, p.name product, p.slug FROM reviews r JOIN products p ON p.id = r.product_id WHERE r.user_id = ? ORDER BY r.created_at DESC', id),
      liked: db.all('SELECT p.name, p.slug FROM likes l JOIN products p ON p.id = l.product_id WHERE l.user_id = ?', id),
    });
  });

  router.post('/account/inquiries/:ref/messages', requireUser, rateLimit({ windowMs: 10 * 60e3, max: 20 }), (req, res) => {
    const inquiry = db.get('SELECT * FROM inquiries WHERE ref = ? AND user_id = ?', req.params.ref, req.user.id) || fail(404, 'Inquiry not found.');
    const body = text(req.body, 'body', { label: 'Message', min: 2, max: 2000, multiline: true });
    db.run("INSERT INTO inquiry_messages (inquiry_id,sender,body,created_at) VALUES (?,'client',?,?)", inquiry.id, body, now());
    mailer.notifyTeam({ subject: `Reply on inquiry ${inquiry.ref}`, body: `${req.user.name} wrote:\n\n${body}`, replyTo: req.user.email });
    res.status(201).json({ ok: true });
  });

  router.put('/account/profile', requireUser, (req, res) => {
    const name = text(req.body, 'name', { label: 'Your name', min: 2, max: 80 });
    const company = text(req.body, 'company', { label: 'Company', max: 100 });
    const phone = text(req.body, 'phone', { label: 'Phone', max: 30 });
    db.run('UPDATE users SET name = ?, company = ?, phone = ? WHERE id = ?', name, company, phone, req.user.id);
    res.json({ user: publicUser(db.get('SELECT * FROM users WHERE id = ?', req.user.id)) });
  });

  router.put('/account/password', requireUser, rateLimit({ windowMs: 15 * 60e3, max: 10 }), async (req, res) => {
    if (!(await verifyPassword(String(req.body.current || ''), req.user.password_hash))) fail(400, 'Your current password is not correct.');
    const hash = await hashPassword(checkNewPassword(req.body.password));
    db.run('UPDATE users SET password_hash = ? WHERE id = ?', hash, req.user.id);
    auth.endAllSessions(req.user.id);
    auth.startSession(res, req.user.id);
    res.json({ ok: true });
  });

  return router;
}
