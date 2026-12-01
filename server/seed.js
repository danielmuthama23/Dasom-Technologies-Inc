import { now } from './db.js';
import { hashPassword } from './auth.js';
import { randomCode } from './lib.js';

const p = (slug, name, category, billing, price, cost, tagline, description, features, included, requirements) =>
  ({ slug, name, category, billing, price: price * 100, cost: cost * 100, tagline, description, features, included, requirements });

// Sample listings so the store works on first run. Edit or archive them in Admin > Products.
const PRODUCTS = [
  p('dasom-desk', 'Dasom Desk', 'AI products', 'per year', 95000, 28000,
    'An AI-assisted support inbox for customer teams.',
    'Dasom Desk gathers customer questions into one inbox and drafts replies from your knowledge base. Your agents review each draft before it is sent.',
    ['Shared team inbox', 'AI-drafted replies from your documents', 'Agent approval before sending', 'Response time reports'],
    ['Setup session', 'Up to 5 agent seats', 'Knowledge base import', 'Email support'],
    'A modern web browser. An AI provider account for model usage.'),
  p('dasom-docusense', 'Dasom DocuSense', 'AI products', 'per year', 120000, 41000,
    'Turn invoices and forms into checked, structured data.',
    'Upload scans or photos and DocuSense extracts the fields you care about, flags low-confidence values for review and exports clean records.',
    ['Invoice and form extraction', 'Review queue for uncertain fields', 'CSV and API export', 'Duplicate detection'],
    ['Setup session', 'Two document templates', 'Export integration', 'Email support'],
    'Readable scans or photos. An AI provider account for model usage.'),
  p('dasom-insights', 'Dasom Insights', 'AI products', 'per year', 78000, 19000,
    'Sales dashboards you can question in plain language.',
    'Connect your sales data and see revenue, margin and product performance. Ask questions in everyday language and get a chart with a written summary.',
    ['Revenue and margin dashboards', 'Plain-language questions', 'Product and branch comparison', 'Weekly email summary'],
    ['One data connection', 'Dashboard setup', 'Team walkthrough'],
    'Sales data in a database or spreadsheet.'),
  p('dasom-pos', 'Dasom POS', 'Business software', 'one-time', 45000, 14000,
    'Point of sale and stock control for shops.',
    'Sell at the counter, track stock and see the day at a glance. Built to keep working when the internet drops.',
    ['Offline sales with later sync', 'Stock alerts', 'Cashier roles', 'Daily and monthly reports'],
    ['Licence for one branch', 'Installation guide', 'Product import', 'Remote training'],
    'Windows, Android tablet or modern browser. Receipt printer optional.'),
  p('dasom-school', 'Dasom School', 'Business software', 'per year', 85000, 26000,
    'Admissions, fees, results and parent messaging.',
    'One system for school administration, from enrolment to report cards, with fee balances parents can check.',
    ['Student records', 'Fee invoicing and balances', 'Results and report cards', 'Parent SMS and email'],
    ['School setup', 'Data import', 'Staff training session'],
    'Internet connection. SMS credits billed by your provider.'),
  p('dasom-clinic', 'Dasom Clinic', 'Business software', 'per year', 110000, 37000,
    'Appointments, records, pharmacy and billing for clinics.',
    'Manage patient visits from booking to payment, with role-based access to records.',
    ['Appointment calendar', 'Patient visit records', 'Pharmacy stock', 'Billing and receipts'],
    ['Clinic setup', 'Role configuration', 'Staff training session'],
    'Internet connection and a modern browser.'),
  p('mpesa-connector', 'Dasom Pay Connector', 'Integrations', 'one-time', 35000, 9000,
    'Collect M-Pesa payments inside your own application.',
    'A connector that sends payment prompts, receives confirmations and matches them to your invoices.',
    ['Payment prompt to phone', 'Confirmation handling', 'Invoice matching', 'Transaction log'],
    ['Connector source and documentation', 'Sandbox setup help', 'Go-live checklist'],
    'Your own Safaricom Daraja credentials and a public HTTPS server.'),
  p('whatsapp-assistant', 'Dasom Chat Connect', 'Integrations', 'per year', 60000, 22000,
    'A WhatsApp assistant that answers and hands over.',
    'Answer common questions, capture leads and pass complex conversations to your team.',
    ['Guided menus and AI answers', 'Lead capture', 'Human handover', 'Conversation history'],
    ['One WhatsApp number setup', 'Initial answer library', 'Team walkthrough'],
    'A WhatsApp Business Platform account. Message fees billed by the provider.'),
];

export async function seed(db, config, log = console.log) {
  if (!db.get("SELECT 1 FROM users WHERE role = 'admin'")) {
    const password = config.adminPassword || `${randomCode(4)}-${randomCode(4)}-${randomCode(4)}`;
    db.run(
      "INSERT INTO users (name, email, password_hash, role, company, created_at) VALUES (?,?,?,'admin',?,?)",
      'Daniel Muthama', config.adminEmail, await hashPassword(password), 'Dasom Technologies Inc.', now(),
    );
    log('\n  Administrator account created');
    log(`  Email:    ${config.adminEmail}`);
    log(config.adminPassword ? '  Password: the ADMIN_PASSWORD you set' : `  Password: ${password}   (shown once, save it now)`);
    log('');
  }

  if (!db.get('SELECT 1 FROM products')) {
    db.tx(() => {
      for (const item of PRODUCTS) {
        db.run(
          `INSERT INTO products (slug,name,category,tagline,description,features,included,requirements,billing,price,cost,is_sample,created_at)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,1,?)`,
          item.slug, item.name, item.category, item.tagline, item.description, JSON.stringify(item.features),
          JSON.stringify(item.included), item.requirements, item.billing, item.price, item.cost, now(),
        );
      }
    });
    if (config.seedDemo) seedSales(db, config);
  }
}

/** A year of clearly flagged sample sales, so the admin charts have something to show. */
function seedSales(db, config) {
  let state = 7;
  const random = () => (state = (state * 48271) % 2147483647) / 2147483647;
  const products = db.all('SELECT * FROM products');
  const today = Date.now();

  db.tx(() => {
    for (let day = 364; day >= 0; day--) {
      const growth = 0.14 + ((364 - day) / 364) * 0.24;
      if (random() > growth) continue;
      const date = new Date(today - day * 864e5 - Math.floor(random() * 3 * 36e5)).toISOString();
      const product = products[Math.floor(random() ** 1.4 * products.length)];
      const qty = random() > 0.88 ? 2 : 1;
      const n = 365 - day;
      const { lastInsertRowid } = db.run(
        `INSERT INTO orders (ref,name,email,total,currency,status,payment_method,is_demo,created_at,paid_at)
         VALUES (?,?,?,?,?,'fulfilled','demo',1,?,?)`,
        `SAMPLE-${String(n).padStart(4, '0')}`, `Sample customer ${n}`, `sample${n}@example.com`,
        product.price * qty, config.currency, date, date,
      );
      db.run(
        'INSERT INTO order_items (order_id,product_id,name,category,qty,unit_price,unit_cost) VALUES (?,?,?,?,?,?,?)',
        lastInsertRowid, product.id, product.name, product.category, qty, product.price, product.cost,
      );
    }
    for (let month = 11; month >= 0; month--) {
      const date = new Date();
      date.setUTCDate(1);
      date.setUTCMonth(date.getUTCMonth() - month);
      const day = date.toISOString().slice(0, 10);
      for (const [label, base] of [['Cloud hosting (sample)', 14000], ['Marketing (sample)', 22000]]) {
        db.run('INSERT INTO expenses (spent_on,label,amount,is_demo) VALUES (?,?,?,1)', day, label, Math.round(base * (0.8 + random() * 0.4)) * 100);
      }
    }
  });
}
