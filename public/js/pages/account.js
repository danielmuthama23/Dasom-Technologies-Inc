import { $, $$, api, badge, date, dateTime, html, money, onAction, onSubmit, stars, state, toast } from '../lib.js';

/** Only allows paths on this site, so a crafted link cannot send people elsewhere. */
const safeNext = (next) => (next && /^\/(?![/\\])/.test(next) ? next : null);

function authPage(mode, query) {
  const register = mode === 'register';
  const next = safeNext(query.get('next'));
  if (state.site.user) return { redirect: next || (state.site.user.role === 'admin' ? '/admin' : '/account') };
  const keep = next ? `?next=${encodeURIComponent(next)}` : '';
  return {
    title: register ? 'Create account' : 'Sign in',
    view: html`
      <div class="auth"><div class="panel">
        <h1>${register ? 'Create your account' : 'Sign in'}</h1>
        <p class="muted">${register ? 'Buy products, follow inquiries and leave reviews.' : 'Clients and administrators sign in here.'}</p>
        <form class="form">
          ${register ? html`<label>Your name<input name="name" required minlength="2" maxlength="80" autocomplete="name"></label>` : ''}
          <label>Email address<input name="email" type="email" required autocomplete="email"></label>
          <label>Password<input name="password" type="password" required minlength="${register ? 8 : 1}" autocomplete="${register ? 'new-password' : 'current-password'}">${register ? html`<small>At least 8 characters</small>` : ''}</label>
          ${register ? html`<label>Company <small>optional</small><input name="company" maxlength="100"></label>` : ''}
          <p class="form-error" role="alert"></p>
          <button type="submit" class="btn">${register ? 'Create account' : 'Sign in'}</button>
        </form>
        <p>${register ? html`Already have an account? <a href="/login${keep}">Sign in</a>` : html`New here? <a href="/register${keep}">Create an account</a>`}</p>
      </div></div>`,
    mount(root) {
      onSubmit($('form', root), async (body) => {
        const { user } = await api(`/auth/${mode}`, { method: 'POST', body });
        state.site.user = user;
        toast(register ? 'Account created' : `Welcome back, ${user.name}`);
        state.navigate(next || (user.role === 'admin' ? '/admin' : '/account'));
      });
    },
  };
}
export const login = ({ query }) => authPage('login', query);
export const register = ({ query }) => authPage('register', query);

const METHODS = { card: 'Card', manual: 'M-Pesa or bank transfer', demo: 'Test payment' };

const orderBlock = (o, highlight) => html`
  <article class="record ${o.ref === highlight ? 'record-new' : ''}">
    <header><div><h3>${o.ref}</h3><p class="muted">${date(o.created_at)}, ${METHODS[o.payment_method]}</p></div>${badge(o.status)}<strong>${money(o.total, o.currency)}</strong></header>
    <ul class="items">${o.items.map((i) => html`<li>
      <span>${i.slug ? html`<a href="/products/${i.slug}">${i.name}</a>` : i.name} × ${i.qty}</span>
      ${i.license_keys.length ? html`<span class="keys">${i.license_keys.map((k) => html`<button type="button" class="key" data-action="copy" data-key="${k}" title="Copy licence key">${k}</button>`)}</span>` : ''}</li>`)}</ul>
    ${o.admin_note ? html`<blockquote>${o.admin_note}</blockquote>` : ''}
    ${o.status === 'pending' ? html`<div class="record-actions">
      ${o.payment_method === 'manual' ? html`<p>${state.site.paymentMethods.find((m) => m.id === 'manual').detail} Quote ${o.ref}.</p>
        <form class="inline" data-pay="${o.ref}"><input name="paymentRef" required minlength="4" maxlength="60" placeholder="Transaction code" aria-label="Transaction code" value="${o.payment_ref}"><button type="submit" class="btn btn-small">Save code</button></form>` : ''}
      ${o.payment_method === 'card' ? html`<button type="button" class="btn btn-small" data-action="verify" data-ref="${o.ref}">Check payment</button>` : ''}
      <button type="button" class="link danger" data-action="cancel" data-ref="${o.ref}">Cancel order</button></div>` : ''}
  </article>`;

export const thread = (q) => html`
  <div class="thread">
    <div class="bubble bubble-client"><p class="pre">${q.message}</p><time>${dateTime(q.created_at)}</time></div>
    ${q.messages.map((m) => html`<div class="bubble bubble-${m.sender}"><p class="pre">${m.body}</p><time>${m.sender === 'admin' ? 'Team' : 'Client'}, ${dateTime(m.created_at)}</time></div>`)}
  </div>`;

export async function account({ query }) {
  if (!state.site.user) return { redirect: `/login?next=${encodeURIComponent(location.pathname + location.search)}` };
  const verify = query.get('verify');
  if (verify) await api(`/orders/${encodeURIComponent(verify)}/verify`, { method: 'POST' }).catch((e) => toast(e.message, 'error'));
  const data = await api('/account');
  const tabs = [['orders', `Orders (${data.orders.length})`], ['inquiries', `Inquiries (${data.inquiries.length})`], ['activity', 'Reviews and likes'], ['profile', 'Profile']];
  const active = tabs.some(([id]) => id === query.get('tab')) ? query.get('tab') : 'orders';
  const u = data.user;
  return {
    title: 'My account',
    view: html`
      <header class="page-head"><div class="wrap split"><div><h1>My account</h1><p class="lead">${u.name}, ${u.email}</p></div>
        <div class="actions">${u.role === 'admin' ? html`<a class="btn btn-amber" href="/admin">Admin dashboard</a>` : ''}<button type="button" class="btn btn-ghost" data-action="logout">Sign out</button></div></div></header>
      <div class="wrap section">
        <nav class="tabs" aria-label="Account sections">${tabs.map(([id, label]) => html`<a href="/account?tab=${id}" aria-current="${id === active ? 'page' : 'false'}">${label}</a>`)}</nav>
        ${active === 'orders' ? (data.orders.length ? data.orders.map((o) => orderBlock(o, query.get('order') || verify)) : html`<p class="empty">No orders yet. <a href="/products">Browse products</a>.</p>`) : ''}
        ${active === 'inquiries' ? (data.inquiries.length ? data.inquiries.map((q) => html`
          <article class="record"><header><div><h3>${q.service}</h3><p class="muted">${q.ref}</p></div>${badge(q.status)}</header>
            ${thread(q)}
            <form class="inline" data-reply="${q.ref}"><input name="body" required minlength="2" maxlength="2000" placeholder="Write a reply" aria-label="Reply to ${q.ref}"><button type="submit" class="btn btn-small">Send reply</button></form></article>`)
          : html`<p class="empty">Inquiries you send while signed in appear here. <a href="/contact">Send an inquiry</a>.</p>`) : ''}
        ${active === 'activity' ? html`<div class="two">
          <div><h2>Your reviews</h2>${data.reviews.length ? html`<ul class="feedback-list">${data.reviews.map((r) => html`<li class="feedback"><p class="feedback-head"><a href="/products/${r.slug}">${r.product}</a>${stars(r.rating)}${badge(r.status)}</p><p class="pre">${r.body}</p>${r.reply ? html`<blockquote>${r.reply}</blockquote>` : ''}</li>`)}</ul>` : html`<p class="empty">No reviews yet.</p>`}</div>
          <div><h2>Liked products</h2>${data.liked.length ? html`<ul class="link-list">${data.liked.map((p) => html`<li><a href="/products/${p.slug}">${p.name}</a></li>`)}</ul>` : html`<p class="empty">No likes yet.</p>`}</div></div>` : ''}
        ${active === 'profile' ? html`<div class="two">
          <form class="form panel" data-form="profile"><h2>Your details</h2>
            <label>Your name<input name="name" required minlength="2" maxlength="80" value="${u.name}"></label>
            <label>Company<input name="company" maxlength="100" value="${u.company}"></label>
            <label>Phone<input name="phone" maxlength="30" value="${u.phone}"></label>
            <p class="form-error" role="alert"></p><button type="submit" class="btn">Save details</button></form>
          <form class="form panel" data-form="password"><h2>Change password</h2>
            <label>Current password<input type="password" name="current" required autocomplete="current-password"></label>
            <label>New password<input type="password" name="password" required minlength="8" autocomplete="new-password"></label>
            <p class="form-error" role="alert"></p><button type="submit" class="btn">Change password</button></form></div>` : ''}
      </div>`,
    mount(root) {
      const reload = () => state.refresh({ keepScroll: true });
      onAction(root, {
        async logout() {
          await api('/auth/logout', { method: 'POST' });
          state.site.user = null;
          state.navigate('/');
        },
        async copy(b) {
          await navigator.clipboard?.writeText(b.dataset.key);
          toast('Licence key copied');
        },
        async verify(b) {
          const { order } = await api(`/orders/${b.dataset.ref}/verify`, { method: 'POST' });
          toast(order.status === 'paid' ? 'Payment confirmed' : 'Payment not received yet');
          await reload();
        },
        async cancel(b) {
          if (!confirm(`Cancel order ${b.dataset.ref}?`)) return;
          await api(`/orders/${b.dataset.ref}/cancel`, { method: 'POST' });
          toast('Order cancelled');
          await reload();
        },
      });
      for (const f of $$('[data-pay]', root)) onSubmit(f, async (body) => { await api(`/orders/${f.dataset.pay}/payment`, { method: 'POST', body }); toast('Transaction code saved'); });
      for (const f of $$('[data-reply]', root)) onSubmit(f, async (body) => { await api(`/account/inquiries/${f.dataset.reply}/messages`, { method: 'POST', body }); toast('Reply sent'); await reload(); });
      onSubmit($('[data-form=profile]', root), async (body) => { state.site.user = (await api('/account/profile', { method: 'PUT', body })).user; toast('Details saved'); await reload(); });
      const password = $('[data-form=password]', root);
      onSubmit(password, async (body) => { await api('/account/password', { method: 'PUT', body }); password.reset(); toast('Password changed'); });
    },
  };
}
