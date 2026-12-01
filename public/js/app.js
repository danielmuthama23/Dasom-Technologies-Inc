import { $, api, cart, html, setHTML, state } from './lib.js';
import * as site from './pages/site.js';
import * as store from './pages/store.js';
import { account, login, register } from './pages/account.js';
import { admin } from './pages/admin.js';
import { mountAssistant } from './chat.js';

const ROUTES = [
  ['/', site.home], ['/services', site.services], ['/services/:slug', site.serviceDetail], ['/solutions', site.solutions],
  ['/integrations', site.integrations], ['/about', site.about], ['/contact', site.contact], ['/assistant', site.assistant],
  ['/products', store.products], ['/products/:slug', store.productDetail], ['/cart', store.cartPage], ['/checkout', store.checkout],
  ['/login', login], ['/register', register], ['/account', account], ['/admin', admin], ['/admin/:section', admin],
].map(([path, page]) => ({ page, pattern: new RegExp(`^${path.replace(/:(\w+)/g, '(?<$1>[^/]+)')}/?$`) }));

const NAV = [['/services', 'Services'], ['/solutions', 'Applications'], ['/integrations', 'Integrations'], ['/products', 'Products'], ['/assistant', 'AI assistant'], ['/about', 'About'], ['/contact', 'Contact']];

function layout(path, view) {
  const { company, user } = state.site;
  return html`
    <header class="top"><div class="wrap">
      <a class="logo" href="/"><span class="mark" aria-hidden="true"></span>${company.company_name}</a>
      <button type="button" class="menu" aria-expanded="false" aria-controls="nav">Menu</button>
      <nav id="nav" aria-label="Main">
        ${NAV.map(([href, label]) => html`<a href="${href}" aria-current="${path.startsWith(href) ? 'page' : 'false'}">${label}</a>`)}
      </nav>
      <div class="top-actions">
        <a href="/cart" class="cart-link">Cart <b data-cart-count></b></a>
        ${user ? html`<a class="btn btn-small" href="${user.role === 'admin' ? '/admin' : '/account'}">${user.role === 'admin' ? 'Dashboard' : 'My account'}</a>`
          : html`<a class="btn btn-small" href="/login">Sign in</a>`}
      </div>
    </div></header>
    <main id="main" tabindex="-1">${view}</main>
    <footer><div class="wrap">
      <div><p class="logo"><span class="mark" aria-hidden="true"></span>${company.company_name}</p><p>${company.tagline}</p><p>Daniel Muthama, Co-founder and CEO</p></div>
      <div><h2>Company</h2><a href="/about">About</a><a href="/contact">Contact</a><a href="/login">Client sign in</a></div>
      <div><h2>Offerings</h2>${NAV.slice(0, 4).map(([href, label]) => html`<a href="${href}">${label}</a>`)}</div>
      <p class="legal">© ${new Date().getFullYear()} ${company.company_name}</p>
    </div></footer>
    ${path === '/assistant' ? '' : html`
      <button type="button" class="fab" aria-expanded="false" aria-controls="dock">Ask AI</button>
      <section class="dock" id="dock" aria-label="AI assistant" hidden><header><h2>AI assistant</h2><button type="button" class="link" data-close>Close</button></header><div data-dock></div></section>`}`;
}

function paintCart() {
  const el = $('[data-cart-count]');
  if (el) el.textContent = cart.count() || '';
}
document.addEventListener('cart', paintCart);
window.addEventListener('storage', paintCart);

let sequence = 0;
async function render({ keepScroll = false, focus = false } = {}) {
  const turn = ++sequence;
  const url = new URL(location.href);
  const route = ROUTES.find((r) => r.pattern.test(url.pathname));
  const params = route ? { ...url.pathname.match(route.pattern).groups } : {};
  let result;
  try {
    result = await (route ? route.page : site.notFound)({ params, query: url.searchParams });
  } catch (error) {
    result = {
      title: 'Something went wrong',
      view: html`<header class="page-head"><div class="wrap"><h1>This page did not load</h1><p class="lead">${error.message}</p><button type="button" class="btn btn-amber" data-retry>Try again</button></div></header>`,
      mount: (root) => $('[data-retry]', root).addEventListener('click', () => render()),
    };
  }
  if (turn !== sequence) return;
  if (result.redirect) return navigate(result.redirect, { replace: true });

  const scroll = window.scrollY;
  // A fresh container per page means old event listeners disappear with it.
  const root = document.createElement('div');
  setHTML(root, result.layout === 'admin' ? result.view : layout(url.pathname, result.view));
  $('#app').replaceChildren(root);
  document.title = result.title ? `${result.title} | ${state.site.company.company_name}` : state.site.company.company_name;
  if (result.mount) result.mount(result.layout === 'admin' ? root : $('main', root));
  bindChrome(root);
  paintCart();
  window.scrollTo({ top: keepScroll ? scroll : 0, behavior: 'instant' });
  if (focus) $('main', root)?.focus({ preventScroll: true });
}

function bindChrome(root) {
  const menu = $('.menu', root);
  menu?.addEventListener('click', () => {
    const open = menu.getAttribute('aria-expanded') !== 'true';
    menu.setAttribute('aria-expanded', String(open));
  });
  const fab = $('.fab', root);
  if (!fab) return;
  const dock = $('.dock', root);
  let chat;
  const toggle = (open) => {
    dock.hidden = !open;
    fab.setAttribute('aria-expanded', String(open));
    if (open) {
      chat ??= mountAssistant($('[data-dock]', dock));
      chat.input.focus();
    }
  };
  fab.addEventListener('click', () => toggle(dock.hidden));
  $('[data-close]', dock).addEventListener('click', () => { toggle(false); fab.focus(); });
  dock.addEventListener('keydown', (e) => { if (e.key === 'Escape') { toggle(false); fab.focus(); } });
}

function navigate(to, { replace = false } = {}) {
  history[replace ? 'replaceState' : 'pushState'](null, '', to);
  return render({ focus: true });
}

document.addEventListener('click', (event) => {
  const link = event.target.closest('a[href]');
  if (!link || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  if (link.target || link.hasAttribute('download')) return;
  const url = new URL(link.href);
  if (url.origin !== location.origin || url.pathname.startsWith('/api/') || url.pathname.startsWith('/uploads/') || url.hash) return;
  event.preventDefault();
  // Filter links such as "?range=30d" change the view in place.
  const samePage = link.getAttribute('href').startsWith('?');
  if (samePage) {
    history.pushState(null, '', url);
    render({ keepScroll: true });
  } else navigate(url.pathname + url.search);
});
window.addEventListener('popstate', () => render());

state.navigate = navigate;
state.refresh = render;

(async function boot() {
  try {
    state.site = await api('/site');
    await render();
  } catch (error) {
    setHTML($('#app'), html`<p class="boot">${error.message} Reload the page to try again.</p>`);
  }
})();
