import { $, $$, api, badge, billing, cart, date, html, inquiryLink, money, onAction, onSubmit, productArt, requireSignIn, setHTML, stars, state, toast } from '../lib.js';

export const productCard = (p) => html`
  <article class="card" data-id="${p.id}">
    <a class="card-art" href="/products/${p.slug}" tabindex="-1" aria-hidden="true">${productArt(p)}</a>
    <div class="card-body">
      <p class="card-meta">${p.category}${p.is_sample ? html` <span class="tag">Sample listing</span>` : ''}</p>
      <h3><a href="/products/${p.slug}">${p.name}</a></h3>
      <p>${p.tagline}</p>
      <div class="card-rating">${stars(p.rating)}<span>${p.review_count ? `${p.rating?.toFixed(1)} (${p.review_count})` : 'No reviews yet'}</span>
        <button type="button" class="like" data-action="like" data-slug="${p.slug}" aria-pressed="${p.liked}"><b aria-hidden="true">♥</b> <span>${p.likes}</span><span class="sr"> likes</span></button></div>
      <div class="card-buy"><p class="price">${money(p.price)} <small>${billing(p.billing)}</small></p>
        <button type="button" class="btn btn-small" data-action="add" data-id="${p.id}">Add to cart</button></div>
    </div>
  </article>`;

async function like(button) {
  if (!requireSignIn('Sign in to like a product.')) return null;
  const result = await api(`/products/${button.dataset.slug}/like`, { method: 'POST' });
  button.setAttribute('aria-pressed', String(result.liked));
  $('span', button).textContent = result.likes;
  return result;
}

export function bindProductCards(root, products) {
  onAction(root, {
    async like(button) {
      const result = await like(button);
      const product = products.find((p) => p.slug === button.dataset.slug);
      if (result && product) Object.assign(product, result);
    },
    add(button) {
      cart.add(Number(button.dataset.id));
      toast(`${products.find((p) => p.id === Number(button.dataset.id)).name} added to cart`);
    },
  });
}

export async function products({ query }) {
  const { products: list } = await api('/products');
  const categories = [...new Set(list.map((p) => p.category))];
  const sorters = {
    featured: (a, b) => a.id - b.id,
    liked: (a, b) => b.likes - a.likes,
    rated: (a, b) => (b.rating || 0) - (a.rating || 0) || b.review_count - a.review_count,
    low: (a, b) => a.price - b.price,
    high: (a, b) => b.price - a.price,
  };
  return {
    title: 'Products',
    view: html`
      <header class="page-head"><div class="wrap"><h1>Products</h1><p class="lead">AI products, business software and integrations you can order here.</p></div></header>
      <div class="wrap section">
        <form class="filters" role="search">
          <input type="search" name="q" placeholder="Search products" aria-label="Search products" value="${query.get('q')}">
          <select name="category" aria-label="Category"><option value="">All categories</option>${categories.map((c) => html`<option>${c}</option>`)}</select>
          <select name="sort" aria-label="Sort by">
            <option value="featured">Featured</option><option value="liked">Most liked</option><option value="rated">Highest rated</option>
            <option value="low">Price, low to high</option><option value="high">Price, high to low</option></select>
        </form>
        <div class="grid" data-list></div>
      </div>`,
    mount(root) {
      const form = $('.filters', root);
      const draw = () => {
        const { q, category, sort } = Object.fromEntries(new FormData(form));
        const found = list
          .filter((p) => !category || p.category === category)
          .filter((p) => `${p.name} ${p.tagline} ${p.description} ${p.category} ${p.features.join(' ')}`.toLowerCase().includes(q.trim().toLowerCase()))
          .sort(sorters[sort]);
        setHTML($('[data-list]', root), found.length ? found.map(productCard) : html`<p class="empty">No products match. Clear the search, or <a href="/contact">tell us what you need</a>.</p>`);
      };
      form.addEventListener('input', draw);
      form.addEventListener('submit', (e) => e.preventDefault());
      draw();
      bindProductCards(root, list);
    },
  };
}

const feedbackItem = (f) => html`
  <li class="feedback">
    <p class="feedback-head"><strong>${f.name}</strong>${f.rating ? stars(f.rating) : ''}
      ${f.verified ? html`<span class="tag tag-good">Verified buyer</span>` : ''}
      ${f.status !== 'approved' ? badge(f.status) : ''}<time>${date(f.created_at)}</time></p>
    ${f.body ? html`<p class="pre">${f.body}</p>` : ''}
    ${f.reply ? html`<blockquote><strong>Reply from the team</strong><p class="pre">${f.reply}</p></blockquote>` : ''}
  </li>`;

export async function productDetail({ params, query }) {
  let data;
  try {
    data = await api(`/products/${encodeURIComponent(params.slug)}`);
  } catch (error) {
    if (error.status !== 404) throw error;
    return { title: 'Product not found', view: html`<header class="page-head"><div class="wrap"><h1>Product not available</h1><p class="lead">It may have been withdrawn.</p><a class="btn btn-amber" href="/products">Browse products</a></div></header>` };
  }
  const { product: p, reviews, comments, breakdown, related } = data;
  const user = state.site.user;
  const own = reviews.find((r) => r.mine);
  const tabs = [['overview', 'Overview'], ['details', 'Details'], ['reviews', `Reviews (${p.review_count})`], ['comments', `Comments (${comments.filter((c) => c.status === 'approved').length})`]];
  const active = tabs.some(([id]) => id === query.get('tab')) ? query.get('tab') : 'overview';
  const signInPrompt = (what) => html`<p class="notice"><a href="/login?next=${encodeURIComponent(`/products/${p.slug}?tab=${what}`)}">Sign in</a> to write ${what === 'reviews' ? 'a review' : 'a comment'}.</p>`;

  return {
    title: p.name,
    view: html`
      <div class="wrap product-top">
        <div class="product-art">${productArt(p)}</div>
        <div>
          <p class="card-meta"><a href="/products">Products</a> / ${p.category} ${p.is_sample ? html`<span class="tag">Sample listing</span>` : ''}</p>
          <h1>${p.name}</h1>
          <p class="lead">${p.tagline}</p>
          <div class="card-rating">${stars(p.rating)}<span>${p.review_count ? `${p.rating.toFixed(1)} from ${p.review_count} review${p.review_count > 1 ? 's' : ''}` : 'No reviews yet'}</span>
            <button type="button" class="like" data-action="like" data-slug="${p.slug}" aria-pressed="${p.liked}"><b aria-hidden="true">♥</b> <span>${p.likes}</span><span class="sr"> likes</span></button></div>
          <p class="price price-big">${money(p.price)} <small>${billing(p.billing)}</small></p>
          <div class="buy-row">
            <label>Quantity<input type="number" name="qty" min="1" max="50" value="1"></label>
            <button type="button" class="btn" data-action="buy">Buy now</button>
            <button type="button" class="btn btn-line" data-action="add">Add to cart</button>
          </div>
          <p><a href="${inquiryLink('Product question', `I have a question about ${p.name}.`)}">Ask the team about this product</a> or <a href="/assistant">ask the AI assistant</a></p>
        </div>
      </div>
      <div class="wrap section">
        <div class="tabs" role="tablist">${tabs.map(([id, label]) => html`<button type="button" role="tab" id="tab-${id}" aria-controls="panel-${id}" aria-selected="${id === active}" data-action="tab" data-tab="${id}">${label}</button>`)}</div>

        <section role="tabpanel" id="panel-overview" aria-labelledby="tab-overview" ${active === 'overview' ? '' : html`hidden`}>
          <div class="two"><p class="pre">${p.description}</p><div><h2>Features</h2><ul class="ticks">${p.features.map((f) => html`<li>${f}</li>`)}</ul></div></div>
        </section>

        <section role="tabpanel" id="panel-details" aria-labelledby="tab-details" ${active === 'details' ? '' : html`hidden`}>
          <div class="two"><div><h2>What is included</h2><ul class="ticks">${p.included.map((f) => html`<li>${f}</li>`)}</ul></div>
          <div><h2>Requirements</h2><p class="pre">${p.requirements || 'No special requirements listed.'}</p>
            <h2>Billing and delivery</h2><p>Price is ${billing(p.billing)}. Licence keys appear in your account once payment is confirmed.</p></div></div>
        </section>

        <section role="tabpanel" id="panel-reviews" aria-labelledby="tab-reviews" ${active === 'reviews' ? '' : html`hidden`}>
          <div class="feedback-grid">
            <div>
              <div class="breakdown">${[5, 4, 3, 2, 1].map((n) => html`<div><span>${n} star</span><span class="meter"><i style="width:${p.review_count ? ((breakdown[n] || 0) / p.review_count) * 100 : 0}%"></i></span><span>${breakdown[n] || 0}</span></div>`)}</div>
              ${user ? html`<form class="form" data-form="reviews">
                <h3>${own ? 'Update your review' : 'Rate this product'}</h3>
                <fieldset class="rate"><legend class="sr">Your rating</legend>${[5, 4, 3, 2, 1].map((n) => html`<input type="radio" id="r${n}" name="rating" value="${n}" required ${own?.rating === n ? html`checked` : ''}><label for="r${n}" title="${n} stars">★<span class="sr">${n} stars</span></label>`)}</fieldset>
                <label>Your review <small>optional</small><textarea name="body" rows="4" maxlength="1500">${own?.body}</textarea></label>
                <p class="form-error" role="alert"></p><button type="submit" class="btn">Post review</button></form>` : signInPrompt('reviews')}
            </div>
            <ul class="feedback-list">${reviews.length ? reviews.map(feedbackItem) : html`<li class="empty">Be the first to rate ${p.name}.</li>`}</ul>
          </div>
        </section>

        <section role="tabpanel" id="panel-comments" aria-labelledby="tab-comments" ${active === 'comments' ? '' : html`hidden`}>
          <div class="feedback-grid">
            <div>${user ? html`<form class="form" data-form="comments"><label>Your comment or question<textarea name="body" rows="4" required minlength="2" maxlength="1000"></textarea></label>
              <p class="form-error" role="alert"></p><button type="submit" class="btn">Post comment</button></form>` : signInPrompt('comments')}</div>
            <ul class="feedback-list">${comments.length ? comments.map(feedbackItem) : html`<li class="empty">No comments yet. Ask the first question.</li>`}</ul>
          </div>
        </section>

        ${related.length ? html`<h2 class="related">You may also like</h2><div class="grid">${related.map((r) => productCard({ ...r, liked: false }))}</div>` : ''}
      </div>`,
    mount(root) {
      const quantity = () => Math.max(1, Math.min(50, Math.floor(Number($('[name=qty]', root).value)) || 1));
      const all = [p, ...related];
      onAction(root, {
        like,
        add(button) {
          const id = Number(button.dataset.id) || p.id;
          cart.add(id, button.dataset.id ? 1 : quantity());
          toast(`${all.find((x) => x.id === id).name} added to cart`);
        },
        buy() { cart.add(p.id, quantity()); state.navigate('/checkout'); },
        tab(button) {
          for (const t of $$('[role=tab]', root)) t.setAttribute('aria-selected', String(t === button));
          for (const panel of $$('[role=tabpanel]', root)) panel.hidden = panel.id !== `panel-${button.dataset.tab}`;
          history.replaceState(null, '', `?tab=${button.dataset.tab}`);
        },
      });
      for (const form of $$('[data-form]', root)) {
        onSubmit(form, async (body) => {
          const type = form.dataset.form;
          const result = await api(`/products/${p.slug}/${type}`, { method: 'POST', body: { ...body, rating: Number(body.rating) } });
          toast(result.status === 'approved' ? 'Posted' : 'Sent. It will show to others once approved.');
          history.replaceState(null, '', `?tab=${type}`);
          await state.refresh({ keepScroll: true });
        });
      }
    },
  };
}

export async function cartPage() {
  const { products: list } = await api('/products');
  return {
    title: 'Cart',
    view: html`<header class="page-head"><div class="wrap"><h1>Your cart</h1></div></header><div class="wrap section" data-cart></div>`,
    mount(root) {
      const draw = () => {
        // Drop anything that is no longer on sale.
        const valid = cart.items().filter((i) => list.some((p) => p.id === i.id));
        if (valid.length !== cart.items().length) cart.save(valid);
        const lines = valid.map((i) => ({ ...i, product: list.find((p) => p.id === i.id) }));
        const total = lines.reduce((n, l) => n + l.qty * l.product.price, 0);
        setHTML($('[data-cart]', root), lines.length ? html`
          <ul class="cart-list">${lines.map((l) => html`<li>
            <div class="cart-art">${productArt(l.product)}</div>
            <div><h3><a href="/products/${l.product.slug}">${l.product.name}</a></h3><p class="muted">${money(l.product.price)} ${billing(l.product.billing)}</p></div>
            <label>Quantity<input type="number" min="1" max="50" value="${l.qty}" data-qty="${l.id}"></label>
            <strong>${money(l.qty * l.product.price)}</strong>
            <button type="button" class="link" data-action="remove" data-id="${l.id}">Remove</button></li>`)}</ul>
          <div class="cart-total"><p>Total <strong>${money(total)}</strong></p><a class="btn" href="/checkout">Check out</a></div>`
          : html`<p class="empty">Your cart is empty. <a href="/products">Browse products</a>.</p>`);
      };
      root.addEventListener('change', (e) => {
        if (e.target.dataset.qty) { cart.set(Number(e.target.dataset.qty), Math.floor(Number(e.target.value)) || 1); draw(); }
      });
      onAction(root, { remove(b) { cart.remove(Number(b.dataset.id)); draw(); } });
      draw();
    },
  };
}

export async function checkout() {
  if (!state.site.user) return { redirect: '/login?next=/checkout' };
  const { products: list } = await api('/products');
  const lines = cart.items().map((i) => ({ ...i, product: list.find((p) => p.id === i.id) })).filter((l) => l.product);
  if (!lines.length) return { redirect: '/cart' };
  const total = lines.reduce((n, l) => n + l.qty * l.product.price, 0);
  const { user, paymentMethods } = state.site;
  return {
    title: 'Checkout',
    view: html`
      <header class="page-head"><div class="wrap"><h1>Checkout</h1></div></header>
      <div class="wrap section contact-grid">
        <form class="form panel">
          <h2>Your details</h2>
          <p>${user.name}, ${user.email}</p>
          <div class="fields">
            <label>Phone <small>optional</small><input name="phone" maxlength="30" value="${user.phone}"></label>
            <label>Company <small>optional</small><input name="company" maxlength="100" value="${user.company}"></label>
            <label class="full">Note for the team <small>optional</small><textarea name="note" rows="3" maxlength="600"></textarea></label>
          </div>
          <fieldset class="methods"><legend>Payment method</legend>
            ${paymentMethods.map((m, i) => html`<label><input type="radio" name="paymentMethod" value="${m.id}" required ${i === 0 ? html`checked` : ''}><span><strong>${m.name}</strong><small>${m.detail}</small></span></label>`)}
          </fieldset>
          <label data-code hidden>Transaction code, if you have already paid <small>optional</small><input name="paymentRef" maxlength="60"></label>
          <p class="form-error" role="alert"></p>
          <button type="submit" class="btn">Place order for ${money(total)}</button>
        </form>
        <aside class="summary"><h2>Order summary</h2>
          <ul>${lines.map((l) => html`<li><span>${l.product.name} × ${l.qty}</span><span>${money(l.qty * l.product.price)}</span></li>`)}</ul>
          <p><span>Total</span><strong>${money(total)}</strong></p><a href="/cart">Change cart</a></aside>
      </div>`,
    mount(root) {
      const form = $('form', root);
      const sync = () => { $('[data-code]', root).hidden = new FormData(form).get('paymentMethod') !== 'manual'; };
      form.addEventListener('change', sync);
      sync();
      onSubmit(form, async (body) => {
        const { order, redirect } = await api('/orders', { method: 'POST', body: { ...body, items: lines.map(({ id, qty }) => ({ id, qty })) } });
        cart.save([]);
        if (redirect) return location.assign(redirect);
        toast(order.status === 'paid' ? 'Payment recorded. Your licence keys are ready.' : 'Order placed');
        state.navigate(`/account?order=${order.ref}`);
      });
    },
  };
}
