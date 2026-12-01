import { $, $$, api, badge, date, dateTime, html, money, onAction, onSubmit, productArt, setHTML, stars, state, statusLabel, toast } from '../lib.js';
import { barList, trendChart } from '../charts.js';
import { createChat } from '../chat.js';
import { thread } from './account.js';

const NAV = [
  ['', 'Overview'], ['orders', 'Orders'], ['products', 'Products'], ['feedback', 'Reviews and comments'], ['inquiries', 'Inquiries'],
  ['customers', 'Customers'], ['expenses', 'Expenses'], ['emails', 'Email'], ['settings', 'Settings'],
];
const reload = () => state.refresh({ keepScroll: true });
const table = (head, rows, empty) =>
  rows.length
    ? html`<div class="table-wrap"><table><thead><tr>${head.map((h) => html`<th class="${h.startsWith('#') ? 'num' : ''}">${h.replace('#', '')}</th>`)}</tr></thead><tbody>${rows}</tbody></table></div>`
    : html`<p class="empty">${empty}</p>`;
const filterBar = (name, options, active) => html`<nav class="segment" aria-label="Filter">${options.map(([id, label]) => html`<a href="?${name}=${id}" aria-current="${id === active ? 'page' : 'false'}">${label}</a>`)}</nav>`;

const analystHistory = [];

async function overview({ query }) {
  const range = ['30d', '90d', '12m'].includes(query.get('range')) ? query.get('range') : '12m';
  const { report, pending, recentOrders, services } = await api(`/admin/overview?range=${range}`);
  const { current: c, previous: p } = report;
  const delta = (key, lowerIsBetter = false) => {
    if (!p[key]) return html`<small class="muted">No earlier figure</small>`;
    const change = ((c[key] - p[key]) / Math.abs(p[key])) * 100;
    const good = lowerIsBetter ? change <= 0 : change >= 0;
    return html`<small class="${good ? 'up' : 'down'}">${change >= 0 ? '▲' : '▼'} ${Math.abs(change).toFixed(1)}% vs previous period</small>`;
  };
  // Money tiles name the currency in the label so large figures stay on one line.
  const amount = (minor) => money(minor, '').trim();
  const cur = state.site.currency;
  const tile = (label, value, note) => html`<div class="tile"><span>${label}</span><strong>${value}</strong>${note}</div>`;
  const queue = [
    ['orders', pending.orders, 'order', 'orders', ' to approve'],
    ['feedback', pending.reviews + pending.comments, 'review or comment', 'reviews and comments', ' to approve'],
    ['inquiries', pending.inquiries, 'new inquiry', 'new inquiries', ''],
  ];
  return {
    title: 'Overview',
    actions: html`${filterBar('range', [['30d', 'Last 30 days'], ['90d', 'Last 13 weeks'], ['12m', 'Last 12 months']], range)}<a class="btn btn-line btn-small" href="/api/admin/orders.csv" download>Export orders (CSV)</a>`,
    view: html`
      ${report.includesSampleData ? html`<div class="notice notice-warn"><p><strong>These figures include sample or test data.</strong> Remove it before relying on the reports.</p><button type="button" class="btn btn-small" data-action="clear">Remove sample data</button></div>` : ''}
      <div class="queue">${queue.map(([to, n, one, many, tail]) => html`<a href="/admin/${to}" class="${n ? 'waiting' : ''}"><strong>${n}</strong> ${n === 1 ? one : many}${tail}</a>`)}</div>
      <div class="tiles">
        ${tile(`Revenue (${cur})`, amount(c.revenue), delta('revenue'))}
        ${tile(`Gross profit (${cur})`, amount(c.gross), delta('gross'))}
        ${tile(`Net profit (${cur})`, amount(c.net), delta('net'))}
        ${tile('Paid orders', c.orders.toLocaleString(), delta('orders'))}
        ${tile(`Average order (${cur})`, amount(c.average), delta('average'))}
      </div>
      <p class="muted small">${date(report.from)} to ${date(report.to)}. Gross profit is price minus unit cost (${(c.margin * 100).toFixed(1)}% margin). Net profit also subtracts ${money(c.expenses)} of recorded expenses.</p>

      <section class="panel"><h2>Revenue and gross profit (${state.site.currency})</h2><div data-trend></div></section>
      <div class="two">
        <section class="panel"><h2>Gross profit by product</h2>${barList(report.products, (r) => r.gross)}</section>
        <section class="panel"><h2>Revenue by category</h2>${barList(report.categories, (r) => r.revenue)}
          <h2 class="spaced">Units sold</h2>${table(['Product', '#Units', '#Revenue'], [...report.products].sort((a, b) => b.units - a.units).slice(0, 5).map((r) => html`<tr><td>${r.name}</td><td class="num">${r.units}</td><td class="num">${money(r.revenue)}</td></tr>`), 'No sales in this period.')}</section>
      </div>
      <div class="two">
        <section class="panel"><h2>Ask the AI analyst</h2><p class="muted small">${services.ai ? `Uses OpenAI (${services.model}). The sales summary for this range is sent with your question.` : 'Offline mode gives a calculated summary. Add OPENAI_API_KEY to ask open questions.'}</p><div data-analyst></div></section>
        <div>
          <section class="panel"><h2>What customers think</h2>${table(['Product', '#Likes', 'Rating'], report.feedback.map((f) => html`<tr><td>${f.name}</td><td class="num">${f.likes}</td><td>${f.reviews ? html`${stars(f.rating)} <small>(${f.reviews})</small>` : html`<small class="muted">No reviews</small>`}</td></tr>`), 'No products yet.')}</section>
          <section class="panel"><h2>Latest orders</h2>${table(['Order', '#Total', 'Status'], recentOrders.map((o) => html`<tr><td>${o.ref}<br><small class="muted">${o.name}</small></td><td class="num">${money(o.total)}</td><td>${badge(o.status)}</td></tr>`), 'No orders yet.')}</section>
          <section class="panel"><h2>Connections</h2><ul class="status-list">
            ${[['Email sending (SMTP)', services.email], ['OpenAI assistant', services.ai], ['Card payments (Stripe)', services.card]].map(([n, on]) => html`<li><span>${n}</span><span class="badge ${on ? 'badge-paid' : 'badge-draft'}">${on ? 'Configured' : 'Not set up'}</span></li>`)}
            ${services.demo ? html`<li><span>Test payments</span><span class="badge badge-pending">On. Turn off before going live</span></li>` : ''}</ul></section>
        </div>
      </div>`,
    mount(root) {
      trendChart($('[data-trend]', root), report.series);
      createChat({
        endpoint: '/admin/analyst', history: analystHistory, extra: () => ({ range }),
        note: { offline: 'Calculated summary. Connect OpenAI to ask open questions.', fallback: 'OpenAI was unavailable, so this is a calculated summary' },
        greeting: 'Ask about your sales and profit for the selected range.',
        suggestions: ['Summarise my performance', 'Which product earns the most profit?', 'What should I improve?'],
      })($('[data-analyst]', root));
      onAction(root, {
        async clear() {
          if (!confirm('Permanently delete all sample orders, test-payment orders and sample expenses?')) return;
          const r = await api('/admin/sample-data', { method: 'DELETE' });
          toast(`Removed ${r.orders} orders and ${r.expenses} expenses`);
          await reload();
        },
      });
    },
  };
}

async function orders({ query }) {
  const { orders: all } = await api('/admin/orders');
  const filter = query.get('status') || (all.some((o) => o.status === 'pending') ? 'pending' : 'all');
  const list = all.filter((o) => filter === 'all' || o.status === filter);
  const act = (o, status, label, cls = '') => html`<button type="button" class="btn btn-small ${cls}" data-action="status" data-id="${o.id}" data-status="${status}" data-ref="${o.ref}">${label}</button>`;
  return {
    title: 'Orders',
    actions: html`<a class="btn btn-line btn-small" href="/api/admin/orders.csv" download>Export orders (CSV)</a>`,
    view: html`
      ${filterBar('status', [['pending', 'To approve'], ['paid', 'Paid'], ['fulfilled', 'Delivered'], ['all', 'All']], filter)}
      ${table(['Order', 'Customer', 'Items', '#Total', '#Gross profit', 'Status', 'Actions'], list.slice(0, 150).map((o) => html`<tr>
        <td><strong>${o.ref}</strong><br><small class="muted">${date(o.created_at)}</small>${o.is_demo ? html`<br><span class="tag">Sample or test</span>` : ''}</td>
        <td>${o.name}<br><a href="mailto:${o.email}">${o.email}</a>${o.phone ? html`<br><small>${o.phone}</small>` : ''}</td>
        <td>${o.items.map((i) => html`<div>${i.name} × ${i.qty}</div>`)}${o.note ? html`<small class="muted">Note: ${o.note}</small>` : ''}</td>
        <td class="num">${money(o.total, o.currency)}<br><small class="muted">${o.payment_method}${o.payment_ref ? `: ${o.payment_ref}` : ''}</small></td>
        <td class="num">${money(o.items.reduce((n, i) => n + (i.unit_price - i.unit_cost) * i.qty, 0), o.currency)}</td>
        <td>${badge(o.status)}</td>
        <td class="row-actions">
          ${o.status === 'pending' ? [act(o, 'paid', 'Approve payment'), act(o, 'rejected', 'Reject', 'btn-line')] : ''}
          ${o.status === 'paid' ? act(o, 'fulfilled', 'Mark delivered') : ''}
          ${['paid', 'fulfilled'].includes(o.status) ? act(o, 'refunded', 'Mark refunded', 'btn-line') : ''}</td></tr>`), 'No orders here.')}
      ${list.length > 150 ? html`<p class="muted">Showing the latest 150 of ${list.length}. Export the CSV for all of them.</p>` : ''}`,
    mount(root) {
      onAction(root, {
        async status(b) {
          const { status, ref } = b.dataset;
          const question = {
            paid: `Confirm you have received payment for ${ref}? Licence keys will be released.`,
            rejected: `Reject order ${ref}?`,
            refunded: `Mark ${ref} as refunded? Send the money back through your payment provider; this only updates the record.`,
          }[status];
          if (question && !confirm(question)) return;
          await api(`/admin/orders/${b.dataset.id}/status`, { method: 'POST', body: { status } });
          toast(`${ref}: ${statusLabel(status).toLowerCase()}`);
          await reload();
        },
      });
    },
  };
}

const readImage = (file) => new Promise((resolve, reject) => {
  if (file.size > 2 * 1024 * 1024) return reject(new Error('Choose an image smaller than 2 MB.'));
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result);
  reader.onerror = () => reject(new Error('The image could not be read.'));
  reader.readAsDataURL(file);
});

async function productsAdmin({ query }) {
  const { products } = await api('/admin/products');
  const editing = query.get('edit');
  if (editing) {
    const p = products.find((x) => x.id === Number(editing)) || { features: [], included: [], billing: 'one-time', status: 'active' };
    const categories = [...new Set(['AI products', 'Business software', 'Integrations', ...products.map((x) => x.category)])];
    const select = (name, options, value) => html`<select name="${name}">${options.map(([v, l]) => html`<option value="${v}" ${v === value ? html`selected` : ''}>${l}</option>`)}</select>`;
    return {
      title: p.id ? `Edit ${p.name}` : 'Add a product',
      actions: html`<a class="btn btn-line btn-small" href="/admin/products">Back to products</a>`,
      view: html`<form class="form panel"><div class="fields">
        <label>Name<input name="name" required minlength="2" maxlength="80" value="${p.name}"></label>
        <label>Category<input name="category" required maxlength="50" list="cats" value="${p.category}"><datalist id="cats">${categories.map((c) => html`<option>${c}</option>`)}</datalist></label>
        <label class="full">Short description<input name="tagline" required maxlength="160" value="${p.tagline}"></label>
        <label class="full">Full description<textarea name="description" rows="5" maxlength="4000">${p.description}</textarea></label>
        <label>Features <small>one per line</small><textarea name="features" rows="6">${p.features.join('\n')}</textarea></label>
        <label>What is included <small>one per line</small><textarea name="included" rows="6">${p.included.join('\n')}</textarea></label>
        <label class="full">Requirements<textarea name="requirements" rows="2" maxlength="600">${p.requirements}</textarea></label>
        <label>Selling price (${state.site.currency})<input name="price" type="number" min="1" step="0.01" required value="${p.price ? p.price / 100 : ''}"></label>
        <label>Your cost per unit (${state.site.currency}) <small>used for profit</small><input name="cost" type="number" min="0" step="0.01" required value="${p.cost !== undefined ? p.cost / 100 : 0}"></label>
        <label>Billing${select('billing', [['one-time', 'One-time'], ['per month', 'Per month'], ['per year', 'Per year']], p.billing)}</label>
        <label>Visibility${select('status', [['active', 'On sale'], ['draft', 'Draft'], ['archived', 'Archived']], p.status)}</label>
        <label class="full">Picture <small>PNG, JPEG or WebP up to 2 MB</small><input type="file" name="file" accept="image/png,image/jpeg,image/webp"></label>
        ${p.image ? html`<label class="check"><input type="checkbox" name="removeImage"> Remove the current picture</label>` : ''}
        </div><p class="form-error" role="alert"></p><button type="submit" class="btn">Save product</button></form>`,
      mount(root) {
        onSubmit($('form', root), async (data) => {
          const lines = (v) => v.split('\n').map((s) => s.trim()).filter(Boolean);
          const file = data.file;
          delete data.file;
          const body = {
            ...data, features: lines(data.features), included: lines(data.included), removeImage: Boolean(data.removeImage),
            price: Math.round(Number(data.price) * 100), cost: Math.round(Number(data.cost) * 100),
            imageData: file?.size ? await readImage(file) : undefined,
          };
          await api(p.id ? `/admin/products/${p.id}` : '/admin/products', { method: p.id ? 'PUT' : 'POST', body });
          toast('Product saved');
          state.navigate('/admin/products');
        });
      },
    };
  }
  return {
    title: 'Products',
    actions: html`<a class="btn btn-small" href="/admin/products?edit=new">Add product</a>`,
    view: table(['Product', '#Price', '#Cost', '#Margin', '#Sold', '#Likes', 'Status', 'Actions'], products.map((p) => html`<tr>
      <td><div class="product-cell"><span>${productArt(p)}</span><div><strong>${p.name}</strong><br><small class="muted">${p.category}</small> ${p.is_sample ? html`<span class="tag">Sample listing</span>` : ''}</div></div></td>
      <td class="num">${money(p.price)}</td><td class="num">${money(p.cost)}</td><td class="num">${(((p.price - p.cost) / p.price) * 100).toFixed(0)}%</td>
      <td class="num">${p.sold}</td><td class="num">${p.likes}</td><td>${badge(p.status)}</td>
      <td class="row-actions"><a class="btn btn-small" href="/admin/products?edit=${p.id}">Edit</a>${p.status === 'active' ? html`<a class="btn btn-small btn-line" href="/products/${p.slug}">View</a>` : ''}<button type="button" class="link danger" data-action="remove" data-id="${p.id}" data-name="${p.name}">Delete</button></td></tr>`), 'No products yet. Add your first one.'),
    mount(root) {
      onAction(root, {
        async remove(b) {
          if (!confirm(`Delete ${b.dataset.name}? A product with sales is archived instead.`)) return;
          const r = await api(`/admin/products/${b.dataset.id}`, { method: 'DELETE' });
          toast(r.archived ? 'Archived, because it has sales history' : 'Product deleted');
          await reload();
        },
      });
    },
  };
}

async function feedback({ query }) {
  const data = await api('/admin/feedback');
  const filter = query.get('show') || 'pending';
  const items = [...data.reviews.map((r) => ({ ...r, type: 'reviews' })), ...data.comments.map((c) => ({ ...c, type: 'comments' }))]
    .filter((i) => filter === 'all' || i.status === filter)
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
  return {
    title: 'Reviews and comments',
    view: html`
      ${filterBar('show', [['pending', 'To approve'], ['approved', 'Approved'], ['rejected', 'Rejected'], ['all', 'All']], filter)}
      <p class="muted">${data.moderated ? 'New reviews and comments wait for your approval.' : 'New reviews and comments publish immediately.'} <a href="/admin/settings">Change</a></p>
      ${items.length ? items.map((i) => html`<form class="record" data-id="${i.id}" data-type="${i.type}">
        <header><div><h3><a href="/products/${i.slug}">${i.product}</a></h3><p class="muted">${i.type === 'reviews' ? 'Review' : 'Comment'} by ${i.name} (${i.email}), ${dateTime(i.created_at)}</p></div>${i.rating ? stars(i.rating) : ''}${badge(i.status)}</header>
        <p class="pre">${i.body || '(rating only)'}</p>
        <label>Public reply <small>optional</small><textarea name="reply" rows="2" maxlength="1000">${i.reply}</textarea></label>
        <div class="record-actions"><button type="submit" class="btn btn-small" name="status" value="approved">${i.status === 'approved' ? 'Save reply' : 'Approve'}</button>
          ${i.status !== 'rejected' ? html`<button type="submit" class="btn btn-small btn-line" name="status" value="rejected">Reject</button>` : ''}</div></form>`)
        : html`<p class="empty">Nothing here.</p>`}`,
    mount(root) {
      for (const f of $$('form.record', root)) {
        onSubmit(f, async (body) => {
          await api(`/admin/feedback/${f.dataset.type}/${f.dataset.id}`, { method: 'POST', body });
          toast(body.status === 'approved' ? 'Approved and visible' : 'Rejected');
          await reload();
        });
      }
    },
  };
}

async function inquiries({ query }) {
  const { inquiries: all } = await api('/admin/inquiries');
  const filter = query.get('status') || 'all';
  const list = all.filter((q) => filter === 'all' || q.status === filter);
  return {
    title: 'Inquiries',
    view: html`
      ${filterBar('status', [['all', 'All'], ['new', 'New'], ['in_review', 'In review'], ['approved', 'Approved'], ['declined', 'Declined'], ['closed', 'Closed']], filter)}
      ${list.length ? list.map((q) => html`<article class="record">
        <header><div><h3>${q.service}</h3><p class="muted">${q.ref}, ${dateTime(q.created_at)}</p></div>${badge(q.status)}</header>
        <p>${q.name}${q.company ? `, ${q.company}` : ''}. <a href="mailto:${q.email}?subject=${encodeURIComponent(`Inquiry ${q.ref}`)}">${q.email}</a>${q.phone ? `, ${q.phone}` : ''}</p>
        <p class="muted small">Budget: ${q.budget || 'not stated'}. Timeline: ${q.timeline || 'flexible'}. ${q.user_id ? 'Has an account.' : 'Sent as a visitor.'}</p>
        ${thread(q)}
        <form class="form" data-id="${q.id}">
          <label>Reply by email <small>optional</small><textarea name="reply" rows="2" maxlength="3000"></textarea></label>
          <div class="record-actions"><label class="inline-label">Status<select name="status">${['new', 'in_review', 'approved', 'declined', 'closed'].map((s) => html`<option value="${s}" ${s === q.status ? html`selected` : ''}>${statusLabel(s)}</option>`)}</select></label>
          <button type="submit" class="btn btn-small">Save and send</button></div></form></article>`)
        : html`<p class="empty">No inquiries here.</p>`}`,
    mount(root) {
      for (const f of $$('form[data-id]', root)) {
        onSubmit(f, async (body) => {
          const { delivery } = await api(`/admin/inquiries/${f.dataset.id}`, { method: 'POST', body });
          toast(!delivery ? 'Saved' : delivery === 'sent' ? 'Saved and emailed' : 'Saved. The email was not sent; check the Email page.', delivery && delivery !== 'sent' ? 'error' : 'ok');
          await reload();
        });
      }
    },
  };
}

async function customers() {
  const { customers: list } = await api('/admin/customers');
  return {
    title: 'Customers',
    view: table(['Name', 'Email', 'Company', '#Orders', '#Paid', '#Inquiries', 'Joined', 'Access'], list.map((u) => html`<tr>
      <td>${u.name}</td><td><a href="mailto:${u.email}">${u.email}</a></td><td>${u.company}</td><td class="num">${u.orders}</td><td class="num">${money(u.spent)}</td><td class="num">${u.inquiries}</td><td>${date(u.created_at)}</td>
      <td>${u.role === 'admin' ? html`<span class="badge badge-paid">Administrator</span>` : html`<button type="button" class="btn btn-small btn-line" data-action="toggle" data-id="${u.id}" data-disabled="${u.disabled}" data-name="${u.name}">${u.disabled ? 'Enable account' : 'Disable account'}</button>`}</td></tr>`), 'No customers yet.'),
    mount(root) {
      onAction(root, {
        async toggle(b) {
          const disable = b.dataset.disabled !== '1';
          if (disable && !confirm(`Disable ${b.dataset.name}'s account? They will be signed out.`)) return;
          await api(`/admin/customers/${b.dataset.id}`, { method: 'POST', body: { disabled: disable } });
          toast(disable ? 'Account disabled' : 'Account enabled');
          await reload();
        },
      });
    },
  };
}

async function expenses() {
  const { expenses: list } = await api('/admin/expenses');
  const today = new Date().toISOString().slice(0, 10);
  return {
    title: 'Expenses',
    view: html`
      <p class="muted">Record running costs such as hosting, salaries and marketing. They are subtracted from gross profit to give net profit.</p>
      <form class="panel inline expense-form">
        <label>Date<input type="date" name="spent_on" required value="${today}" max="2100-12-31"></label>
        <label>Description<input name="label" required minlength="2" maxlength="100"></label>
        <label>Amount (${state.site.currency})<input type="number" name="amount" min="0.01" step="0.01" required></label>
        <button type="submit" class="btn">Add expense</button><p class="form-error" role="alert"></p></form>
      ${table(['Date', 'Description', '#Amount', 'Actions'], list.map((e) => html`<tr><td>${date(e.spent_on)}</td><td>${e.label} ${e.is_demo ? html`<span class="tag">Sample</span>` : ''}</td><td class="num">${money(e.amount)}</td>
        <td><button type="button" class="link danger" data-action="remove" data-id="${e.id}">Delete</button></td></tr>`), 'No expenses recorded.')}`,
    mount(root) {
      onSubmit($('form', root), async (body) => {
        await api('/admin/expenses', { method: 'POST', body: { ...body, amount: Math.round(Number(body.amount) * 100) } });
        toast('Expense added');
        await reload();
      });
      onAction(root, { async remove(b) { if (confirm('Delete this expense?')) { await api(`/admin/expenses/${b.dataset.id}`, { method: 'DELETE' }); await reload(); } } });
    },
  };
}

async function emails() {
  const { emails: list, enabled } = await api('/admin/emails');
  return {
    title: 'Email',
    view: html`
      ${enabled ? '' : html`<div class="notice notice-warn"><p><strong>Emails are being saved but not sent.</strong> Add your SMTP settings to the .env file and restart. See README.md.</p></div>`}
      ${list.length ? list.map((m) => html`<details class="record"><summary><span><strong>${m.subject}</strong><br><small class="muted">To ${m.recipient}, ${dateTime(m.created_at)}</small></span>${badge(m.status)}</summary>
        <p class="pre">${m.body}</p>${m.error ? html`<p class="form-error">${m.error}</p>` : ''}
        ${m.status !== 'sent' && enabled ? html`<button type="button" class="btn btn-small" data-action="retry" data-id="${m.id}">Send again</button>` : ''}</details>`) : html`<p class="empty">No emails yet.</p>`}`,
    mount(root) {
      onAction(root, { async retry(b) { const r = await api(`/admin/emails/${b.dataset.id}/retry`, { method: 'POST' }); toast(statusLabel(r.status), r.status === 'sent' ? 'ok' : 'error'); await reload(); } });
    },
  };
}

async function settings() {
  const { settings: s } = await api('/admin/settings');
  const input = (name, label, type = 'text', hint = '') => html`<label>${label}${hint ? html` <small>${hint}</small>` : ''}<input name="${name}" type="${type}" maxlength="600" value="${s[name]}"></label>`;
  return {
    title: 'Settings',
    view: html`<form class="form panel" data-form="company"><h2>Company details</h2><div class="fields">
        ${input('company_name', 'Company name')}${input('tagline', 'Tagline')}
        ${input('contact_email', 'Contact email', 'email', 'receives inquiries and order alerts')}${input('phone', 'Phone')}
        ${input('whatsapp', 'WhatsApp number', 'text', 'with country code')}${input('location', 'Location')}
        <label class="full">Instructions for M-Pesa or bank payment <small>include your till, paybill or account</small><textarea name="payment_instructions" rows="3" maxlength="600">${s.payment_instructions}</textarea></label>
        <label class="full">New reviews and comments<select name="moderate_feedback"><option value="1" ${s.moderate_feedback === '1' ? html`selected` : ''}>Wait for my approval</option><option value="0" ${s.moderate_feedback === '0' ? html`selected` : ''}>Publish immediately</option></select></label>
      </div><p class="form-error" role="alert"></p><button type="submit" class="btn">Save settings</button></form>
      <p><a href="/account?tab=profile">Change your administrator password</a></p>`,
    mount(root) {
      onSubmit($('form', root), async (body) => {
        const result = await api('/admin/settings', { method: 'PUT', body });
        Object.assign(state.site.company, result.settings);
        state.site = await api('/site');
        toast('Settings saved');
        await reload();
      });
    },
  };
}

const SECTIONS = { '': overview, orders, products: productsAdmin, feedback, inquiries, customers, expenses, emails, settings };

export async function admin(context) {
  const user = state.site.user;
  if (!user) return { redirect: `/login?next=${encodeURIComponent(location.pathname)}` };
  if (user.role !== 'admin') return { title: 'Administrators only', view: html`<header class="page-head"><div class="wrap"><h1>Administrators only</h1><p class="lead">Your account does not have access to the dashboard.</p><a class="btn btn-amber" href="/account">Go to my account</a></div></header>` };
  const section = context.params.section || '';
  if (!Object.hasOwn(SECTIONS, section)) return { redirect: '/admin' };
  const page = await SECTIONS[section](context);
  return {
    title: `${page.title} | Admin`,
    layout: 'admin',
    view: html`<div class="admin">
      <aside><a class="logo" href="/"><span class="mark" aria-hidden="true"></span>Dasom admin</a>
        <nav aria-label="Admin">${NAV.map(([id, label]) => html`<a href="/admin${id && `/${id}`}" aria-current="${id === section ? 'page' : 'false'}">${label}</a>`)}</nav>
        <div class="aside-foot"><p>${user.name}</p><a href="/">View website</a><button type="button" class="link" data-signout>Sign out</button></div></aside>
      <main id="main" tabindex="-1"><header class="admin-head"><h1>${page.title}</h1><div class="admin-actions">${page.actions}</div></header><div data-section>${page.view}</div></main>
    </div>`,
    mount(root) {
      $('[data-signout]', root).addEventListener('click', async () => {
        await api('/auth/logout', { method: 'POST' });
        state.site.user = null;
        analystHistory.length = 0;
        state.navigate('/');
      });
      page.mount?.($('[data-section]', root));
      const current = $('aside [aria-current="page"]', root);
      current?.parentElement.scrollTo({ left: current.offsetLeft - 16 });
    },
  };
}
