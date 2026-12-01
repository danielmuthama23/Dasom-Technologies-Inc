import { money } from './lib.js';

const SOLD = "o.status IN ('paid','fulfilled')";
const isoDay = (d) => d.toISOString().slice(0, 10);
const utc = (y, m, d = 1) => new Date(Date.UTC(y, m, d));

/** Splits the selected range into chart buckets and works out the matching previous period. */
function periods(range, today = new Date()) {
  const end = utc(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() + 1);
  const buckets = [];
  if (range === '12m') {
    for (let i = 11; i >= 0; i--) {
      const start = utc(today.getUTCFullYear(), today.getUTCMonth() - i);
      const next = utc(today.getUTCFullYear(), today.getUTCMonth() - i + 1);
      buckets.push({ start, end: next, label: start.toLocaleString('en-GB', { month: 'short', year: '2-digit', timeZone: 'UTC' }) });
    }
  } else {
    const [count, size] = range === '90d' ? [13, 7] : [30, 1];
    for (let i = count - 1; i >= 0; i--) {
      const start = new Date(end - (i + 1) * size * 864e5);
      buckets.push({ start, end: new Date(+start + size * 864e5), label: start.toLocaleString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }) });
    }
  }
  const start = buckets[0].start;
  // The previous period has the same elapsed length, so a partly finished month compares fairly.
  const previousStart = range === '12m' ? utc(start.getUTCFullYear() - 1, start.getUTCMonth()) : new Date(start - (end - start));
  const previousEnd = new Date(+previousStart + (end - start));
  return { start, end, previousStart, previousEnd, buckets };
}

function totals(db, from, to) {
  const a = from.toISOString();
  const b = to.toISOString();
  const sales = db.get(
    `SELECT COALESCE(SUM(i.qty*i.unit_price),0) revenue, COALESCE(SUM(i.qty*i.unit_cost),0) cost,
            COALESCE(SUM(i.qty),0) units, COUNT(DISTINCT o.id) orders
     FROM orders o JOIN order_items i ON i.order_id = o.id
     WHERE ${SOLD} AND o.paid_at >= ? AND o.paid_at < ?`,
    a, b,
  );
  const { expenses } = db.get(
    'SELECT COALESCE(SUM(amount),0) expenses FROM expenses WHERE spent_on >= ? AND spent_on < ?', isoDay(from), isoDay(to),
  );
  const gross = sales.revenue - sales.cost;
  return {
    ...sales,
    gross,
    expenses,
    net: gross - expenses,
    margin: sales.revenue ? gross / sales.revenue : 0,
    average: sales.orders ? Math.round(sales.revenue / sales.orders) : 0,
  };
}

export function salesReport(db, range) {
  const { start, end, previousStart, previousEnd, buckets } = periods(range);
  const window = [start.toISOString(), end.toISOString()];

  const series = buckets.map((bucket) => {
    const t = totals(db, bucket.start, bucket.end);
    return { label: bucket.label, from: isoDay(bucket.start), revenue: t.revenue, cost: t.cost, gross: t.gross, orders: t.orders };
  });

  const products = db.all(
    `SELECT i.name, SUM(i.qty) units, SUM(i.qty*i.unit_price) revenue, SUM(i.qty*(i.unit_price-i.unit_cost)) gross
     FROM orders o JOIN order_items i ON i.order_id = o.id
     WHERE ${SOLD} AND o.paid_at >= ? AND o.paid_at < ?
     GROUP BY COALESCE(i.product_id, i.name) ORDER BY gross DESC`,
    ...window,
  );
  const categories = db.all(
    `SELECT i.category name, SUM(i.qty*i.unit_price) revenue, SUM(i.qty*(i.unit_price-i.unit_cost)) gross
     FROM orders o JOIN order_items i ON i.order_id = o.id
     WHERE ${SOLD} AND o.paid_at >= ? AND o.paid_at < ?
     GROUP BY i.category ORDER BY revenue DESC`,
    ...window,
  );
  const feedback = db.all(
    `SELECT p.name,
       (SELECT COUNT(*) FROM likes l WHERE l.product_id = p.id) likes,
       (SELECT COUNT(*) FROM reviews r WHERE r.product_id = p.id AND r.status='approved') reviews,
       (SELECT ROUND(AVG(rating),1) FROM reviews r WHERE r.product_id = p.id AND r.status='approved') rating
     FROM products p WHERE p.status = 'active' ORDER BY likes DESC, rating DESC LIMIT 8`,
  );
  const sample = db.get(
    `SELECT EXISTS(SELECT 1 FROM orders WHERE is_demo = 1) OR EXISTS(SELECT 1 FROM expenses WHERE is_demo = 1) present`,
  );

  return {
    range,
    from: isoDay(start),
    to: isoDay(new Date(end - 864e5)),
    current: totals(db, start, end),
    previous: totals(db, previousStart, previousEnd),
    series,
    products,
    categories,
    feedback,
    includesSampleData: Boolean(sample.present),
  };
}

export function pendingCounts(db) {
  return db.get(
    `SELECT (SELECT COUNT(*) FROM orders WHERE status='pending') orders,
            (SELECT COUNT(*) FROM reviews WHERE status='pending') reviews,
            (SELECT COUNT(*) FROM comments WHERE status='pending') comments,
            (SELECT COUNT(*) FROM inquiries WHERE status='new') inquiries`,
  );
}

/** A written summary computed directly from the report, shown when no AI key is configured. */
export function writtenSummary(report, pending, currency) {
  const { current: c, previous: p, products } = report;
  const change = p.revenue ? `${c.revenue >= p.revenue ? 'up' : 'down'} ${Math.abs(((c.revenue - p.revenue) / p.revenue) * 100).toFixed(1)}% on the previous period` : 'with no earlier sales to compare';
  const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
  const lines = [
    `From ${report.from} to ${report.to}, revenue was ${money(c.revenue, currency)} from ${count(c.orders, 'paid order')}, ${change}.`,
    `Gross profit was ${money(c.gross, currency)} (${(c.margin * 100).toFixed(1)}% margin). After ${money(c.expenses, currency)} of recorded expenses, net profit was ${money(c.net, currency)}.`,
  ];
  if (products.length) {
    const worst = products.at(-1);
    lines.push(`Most profitable product: ${products[0].name} (${money(products[0].gross, currency)} gross).`);
    if (products.length > 1) lines.push(`Lowest: ${worst.name} (${money(worst.gross, currency)} gross).`);
  }
  lines.push(`Waiting for you: ${count(pending.orders, 'order')}, ${count(pending.reviews + pending.comments, 'review or comment', 'reviews and comments')}, ${count(pending.inquiries, 'new inquiry', 'new inquiries')}.`);
  if (report.includesSampleData) lines.push('These figures include sample data.');
  return lines.join('\n');
}
