// Shared helpers: safe templating, API calls, formatting, cart and notifications.

class Safe {
  constructor(value) { this.value = value; }
  toString() { return this.value; }
}

const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const render = (v) => {
  if (v instanceof Safe) return v.value;
  if (Array.isArray(v)) return v.map(render).join('');
  if (v === null || v === undefined || v === false) return '';
  return String(v).replace(/[&<>"']/g, (c) => ENTITIES[c]);
};

/** Tagged template that escapes every interpolated value unless it is itself `html`. */
export const html = (strings, ...values) =>
  new Safe(strings.reduce((out, s, i) => out + s + (i < values.length ? render(values[i]) : ''), ''));

export const $ = (selector, root = document) => root.querySelector(selector);
export const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
export const setHTML = (element, content) => { element.innerHTML = render(content); };

export const state = { site: null, navigate: null, refresh: null };

export async function api(path, { method = 'GET', body } = {}) {
  let response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      headers: { 'X-Requested-With': 'dasom-app', ...(body && { 'Content-Type': 'application/json' }) },
      body: body && JSON.stringify(body),
    });
  } catch {
    throw new Error('Cannot reach the server. Check your connection and try again.');
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401 && state.site?.user && !path.startsWith('/auth')) {
      state.site.user = null;
      state.refresh?.();
    }
    throw Object.assign(new Error(data.error || 'The request failed. Try again.'), { status: response.status });
  }
  return data;
}

export function money(minor, currency = state.site.currency) {
  const whole = minor % 100 === 0;
  return `${currency} ${(minor / 100).toLocaleString('en-US', { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 })}`;
}
export const compact = (minor) =>
  new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(minor / 100);
export const date = (iso) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
export const dateTime = (iso) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
export const billing = (b) => (b === 'one-time' ? 'one-time' : b);

const STATUS = {
  pending: 'Awaiting approval', paid: 'Paid', fulfilled: 'Delivered', rejected: 'Rejected', cancelled: 'Cancelled', refunded: 'Refunded',
  new: 'New', in_review: 'In review', approved: 'Approved', declined: 'Declined', closed: 'Closed',
  active: 'On sale', draft: 'Draft', archived: 'Archived',
  sent: 'Sent', failed: 'Failed', queued: 'Queued', not_configured: 'Not sent',
};
export const statusLabel = (s) => STATUS[s] || s;
export const badge = (s) => html`<span class="badge badge-${s}">${statusLabel(s)}</span>`;

export function stars(value) {
  const v = value || 0;
  return html`<span class="stars" role="img" aria-label="${v ? `${v} out of 5 stars` : 'Not rated yet'}"><span style="width:${(v / 5) * 100}%">★★★★★</span>★★★★★</span>`;
}

export function toast(message, kind = 'ok') {
  const el = document.createElement('div');
  el.className = `toast toast-${kind}`;
  el.textContent = message;
  $('#toasts').append(el);
  setTimeout(() => el.remove(), 4500);
}

/** Handles a form: prevents double submits and shows errors inside the form. */
export function onSubmit(form, handler) {
  form?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = event.submitter || $('button[type="submit"], button:not([type])', form);
    const error = $('.form-error', form);
    if (error) error.textContent = '';
    // Read the fields before disabling the button: a disabled button's value is left out of the form data.
    const data = Object.fromEntries(new FormData(form, event.submitter));
    if (button) button.disabled = true;
    try {
      await handler(data, event);
    } catch (e) {
      if (error) error.textContent = e.message;
      else toast(e.message, 'error');
    } finally {
      if (button) button.disabled = false;
    }
  });
}

/** Click delegation for elements carrying data-action. */
export function onAction(root, actions) {
  root.addEventListener('click', async (event) => {
    const target = event.target.closest('[data-action]');
    if (!target || !root.contains(target) || !actions[target.dataset.action]) return;
    event.preventDefault();
    if (target.disabled) return;
    target.disabled = true;
    try {
      await actions[target.dataset.action](target, event);
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      target.disabled = false;
    }
  });
}

// The cart only stores product ids and quantities. Prices come from the server.
const CART = 'dasom-cart';
let memoryCart = [];
export const cart = {
  items() {
    try {
      const stored = JSON.parse(localStorage.getItem(CART) || 'null');
      if (Array.isArray(stored)) memoryCart = stored.filter((i) => Number.isInteger(i.id) && Number.isInteger(i.qty) && i.qty > 0);
    } catch { /* storage unavailable: keep the in-memory cart */ }
    return memoryCart;
  },
  save(items) {
    memoryCart = items;
    try { localStorage.setItem(CART, JSON.stringify(items)); } catch { /* ignore */ }
    document.dispatchEvent(new Event('cart'));
  },
  add(id, qty = 1) {
    const items = this.items().map((i) => ({ ...i }));
    const line = items.find((i) => i.id === id);
    if (line) line.qty = Math.min(50, line.qty + qty);
    else items.push({ id, qty });
    this.save(items);
  },
  set(id, qty) {
    this.save(this.items().map((i) => (i.id === id ? { ...i, qty: Math.max(1, Math.min(50, qty)) } : i)));
  },
  remove(id) { this.save(this.items().filter((i) => i.id !== id)); },
  count() { return this.items().reduce((n, i) => n + i.qty, 0); },
};

const loginNext = () => `/login?next=${encodeURIComponent(location.pathname + location.search)}`;
export function requireSignIn(message = 'Sign in to continue.') {
  if (state.site.user) return true;
  toast(message);
  state.navigate(loginNext());
  return false;
}

/** Generated artwork for products without an uploaded image. */
export function productArt(product) {
  if (product.image) return html`<img class="art" src="${product.image}" alt="">`;
  let seed = [...product.slug].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 100003, 7);
  const next = () => (seed = (seed * 137 + 29) % 100003);
  const tones = {
    'AI products': ['#1d34b8', '#3d5bf0', '#ffb000'],
    'Business software': ['#0f1b3d', '#27396f', '#6ee7c8'],
    Integrations: ['#ffb000', '#ffc640', '#0f1b3d'],
  }[product.category] || ['#2a3f66', '#41598a', '#ffb000'];
  const rows = Array.from({ length: 4 }, (_, row) => {
    const cells = [];
    let x = 24 + (next() % 36);
    while (x < 290) {
      const width = 34 + (next() % 3) * 22;
      const on = next() % 5 === 0;
      const y = 22 + row * 42;
      cells.push(html`<rect x="${x}" y="${y}" width="${width}" height="28" rx="14" fill="${tones[1]}"/>
        <circle cx="${on ? x + width - 14 : x + 14}" cy="${y + 14}" r="9" fill="${on ? tones[2] : tones[0]}"/>`);
      x += width + 12;
    }
    return cells;
  });
  return html`<svg class="art" viewBox="0 0 320 200" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><rect width="320" height="200" fill="${tones[0]}"/>${rows}</svg>`;
}

export const inquiryLink = (service, message = '') =>
  `/contact?service=${encodeURIComponent(service)}${message ? `&message=${encodeURIComponent(message)}` : ''}`;
