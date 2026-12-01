import { now, getSettings } from './db.js';
import { fail, money, randomCode } from './lib.js';

export function orderWithItems(db, order) {
  if (!order) return order;
  const released = ['paid', 'fulfilled'].includes(order.status);
  const items = db
    .all('SELECT i.*, p.slug FROM order_items i LEFT JOIN products p ON p.id = i.product_id WHERE order_id = ?', order.id)
    .map((i) => ({
      product_id: i.product_id, slug: i.slug, name: i.name, qty: i.qty, unit_price: i.unit_price, unit_cost: i.unit_cost,
      license_keys: released ? JSON.parse(i.license_keys) : [],
    }));
  return { ...order, items };
}

/** Client-facing view of an order: no costs, internal ids or payment session. */
export function clientOrder(db, order) {
  const { stripe_session, user_id, is_demo, ...rest } = orderWithItems(db, order);
  return { ...rest, items: rest.items.map(({ unit_cost, ...item }) => item) };
}

/** Marks a pending order paid, issues licence keys and emails them. Safe to call twice. */
export function markPaid({ db, mailer, config }, orderId, paymentRef) {
  const changed = db.tx(() => {
    const result = db.run(
      "UPDATE orders SET status = 'paid', paid_at = ?, payment_ref = CASE WHEN ? <> '' THEN ? ELSE payment_ref END WHERE id = ? AND status = 'pending'",
      now(), paymentRef || '', paymentRef || '', orderId,
    );
    if (!result.changes) return false;
    for (const item of db.all('SELECT id, qty FROM order_items WHERE order_id = ?', orderId)) {
      const keys = Array.from({ length: item.qty }, () => `DSM-${randomCode(5)}-${randomCode(5)}-${randomCode(5)}`);
      db.run('UPDATE order_items SET license_keys = ? WHERE id = ?', JSON.stringify(keys), item.id);
    }
    return true;
  });
  if (!changed) return false;
  const order = orderWithItems(db, db.get('SELECT * FROM orders WHERE id = ?', orderId));
  mailer.send({
    to: order.email,
    subject: `Payment confirmed for order ${order.ref}`,
    body: [
      `Hello ${order.name},`,
      '',
      `We have confirmed your payment of ${money(order.total, order.currency)}.`,
      '',
      ...order.items.map((i) => `${i.name} x ${i.qty}\nLicence key(s): ${i.license_keys.join(', ')}`),
      '',
      `View your order at ${config.appUrl}/account`,
    ].join('\n'),
  });
  return true;
}

export function createStripe(config) {
  const { secretKey, baseUrl } = config.stripe;
  async function request(path, form) {
    const response = await fetch(`${baseUrl}${path}`, {
      method: form ? 'POST' : 'GET',
      headers: { Authorization: `Bearer ${secretKey}`, ...(form && { 'Content-Type': 'application/x-www-form-urlencoded' }) },
      body: form,
      signal: AbortSignal.timeout(20_000),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      console.error('[stripe]', response.status, data.error?.message);
      fail(502, 'The card payment service could not be reached. Try again, or choose another payment method.');
    }
    return data;
  }
  return {
    enabled: Boolean(secretKey),
    createSession(order, items) {
      const form = new URLSearchParams({
        mode: 'payment',
        customer_email: order.email,
        client_reference_id: order.ref,
        success_url: `${config.appUrl}/account?verify=${order.ref}`,
        cancel_url: `${config.appUrl}/account`,
      });
      items.forEach((item, i) => {
        form.set(`line_items[${i}][quantity]`, String(item.qty));
        form.set(`line_items[${i}][price_data][currency]`, order.currency.toLowerCase());
        form.set(`line_items[${i}][price_data][unit_amount]`, String(item.unit_price));
        form.set(`line_items[${i}][price_data][product_data][name]`, item.name);
      });
      return request('/v1/checkout/sessions', form.toString());
    },
    getSession: (id) => request(`/v1/checkout/sessions/${encodeURIComponent(id)}`),
  };
}

/** Asks Stripe whether a pending card order has been paid, and releases it if so. */
export async function verifyCardOrder(ctx, order) {
  if (order.status !== 'pending' || !order.stripe_session || !ctx.stripe.enabled) return false;
  const session = await ctx.stripe.getSession(order.stripe_session);
  const matches =
    session.payment_status === 'paid' &&
    session.client_reference_id === order.ref &&
    session.amount_total === order.total &&
    String(session.currency).toUpperCase() === order.currency;
  return matches ? markPaid(ctx, order.id, order.stripe_session) : false;
}

export const paymentMethods = (ctx) => [
  ...(ctx.stripe.enabled ? [{ id: 'card', name: 'Card', detail: 'Pay on a secure Stripe page. Your licence key is issued after payment.' }] : []),
  { id: 'manual', name: 'M-Pesa or bank transfer', detail: getSettings(ctx.db).payment_instructions },
  ...(ctx.config.demoPayments ? [{ id: 'demo', name: 'Test payment', detail: 'For trying out the store. No money moves, and the order is marked paid at once.' }] : []),
];
