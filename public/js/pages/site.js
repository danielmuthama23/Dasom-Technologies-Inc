import { $, $$, api, html, inquiryLink, onSubmit, setHTML, state, toast } from '../lib.js';
import { productCard, bindProductCards } from './store.js';
import { mountAssistant } from '../chat.js';

const MODULES = [
  ['Web platform', 'Web application development'],
  ['Mobile app', 'Mobile app development'],
  ['Online store', 'E-commerce platforms'],
  ['M-Pesa and card payments', 'Fintech and payment systems'],
  ['AI chat assistant', 'AI chatbots and virtual assistants'],
  ['Document reading AI', 'Document processing and OCR'],
  ['Sales dashboard', 'Databases, data engineering and dashboards'],
  ['WhatsApp and SMS', 'USSD and SMS applications'],
];

const servicesIn = (id) => state.site.services.filter((s) => s.category === id);

function switchboard() {
  return html`
    <form class="board" aria-labelledby="board-title">
      <h2 id="board-title">Switch on what you need</h2>
      <ul>
        ${MODULES.map(([label], i) => html`
          <li><label class="switch"><span>${label}</span>
            <input type="checkbox" role="switch" name="m" value="${i}" ${i === 0 || i === 4 ? html`checked` : ''}>
            <i aria-hidden="true"></i></label></li>`)}
      </ul>
      <div class="board-foot">
        <p><output></output></p>
        <a class="btn btn-amber" data-plan href="/contact">Send this as an inquiry</a>
      </div>
    </form>`;
}

function bindSwitchboard(root) {
  const form = $('.board', root);
  const update = () => {
    const chosen = $$('input:checked', form).map((i) => MODULES[Number(i.value)]);
    $('output', form).textContent = chosen.length ? `${chosen.length} of ${MODULES.length} switched on` : 'Switch on at least one part';
    const link = $('[data-plan]', form);
    link.setAttribute('aria-disabled', String(!chosen.length));
    link.href = chosen.length
      ? inquiryLink(chosen.length === 1 ? chosen[0][1] : 'Several services', `I would like to discuss a project that includes: ${chosen.map((m) => m[0]).join(', ')}.`)
      : '/contact';
  };
  form.addEventListener('change', update);
  update();
}

const cta = (title, text, href = '/contact', label = 'Send an inquiry') => html`
  <section class="band band-cta"><div class="wrap split">
    <div><h2>${title}</h2><p>${text}</p></div>
    <a class="btn btn-amber" href="${href}">${label}</a>
  </div></section>`;

const pageHead = (title, lead, extra = '') => html`
  <header class="page-head"><div class="wrap"><h1>${title}</h1><p class="lead">${lead}</p>${extra}</div></header>`;

export async function home() {
  const { products } = await api('/products');
  const { categories, integrations, company } = state.site;
  const featured = [...products].sort((a, b) => b.likes - a.likes || a.id - b.id).slice(0, 3);
  return {
    view: html`
      <section class="hero"><div class="wrap hero-grid">
        <div>
          <h1>Software and AI that switch your business on</h1>
          <p class="lead">${company.company_name} builds software products, connects AI to the tools you already use, and sells ready-made applications.</p>
          <div class="actions">
            <a class="btn btn-amber" href="/contact">Start a project</a>
            <a class="btn btn-ghost" href="/products">Browse products</a>
          </div>
        </div>
        ${switchboard()}
      </div></section>

      <section class="band"><div class="wrap">
        <h2>What we do</h2>
        ${categories.map((c) => html`
          <div class="lane">
            <div><h3>${c.name}</h3><p>${c.summary}</p></div>
            <ul class="link-list">${servicesIn(c.id).map((s) => html`<li><a href="/services/${s.slug}">${s.name}</a></li>`)}</ul>
          </div>`)}
      </div></section>

      <section class="band band-mist"><div class="wrap">
        <div class="split"><h2>Products you can buy today</h2><a href="/products">See all ${products.length} products</a></div>
        <div class="grid">${featured.map(productCard)}</div>
      </div></section>

      <section class="band band-ink"><div class="wrap two">
        <div><h2>Integration as a service</h2>
          <p>Your payments, messaging, accounting and AI tools should share information without someone retyping it. We connect them and keep the connections running.</p>
          <a class="btn btn-amber" href="/integrations">Explore integrations</a></div>
        <ul class="tool-cloud">${integrations.flatMap((g) => g.tools.slice(0, 4)).map((t) => html`<li>${t}</li>`)}</ul>
      </div></section>

      <section class="band"><div class="wrap">
        <h2>How a project runs</h2>
        <ol class="steps">
          <li><h3>Inquiry</h3><p>Tell us the problem. You get a reference number and can follow replies in your account.</p></li>
          <li><h3>Scope</h3><p>We agree what will be built, what it costs and how we will know it works.</p></li>
          <li><h3>Build</h3><p>We deliver in short stages so you can try the software and steer it early.</p></li>
          <li><h3>Launch and support</h3><p>We release, train your team and look after the system afterwards.</p></li>
        </ol>
      </div></section>

      <section class="band band-mist"><div class="wrap leader">
        <div class="monogram" aria-hidden="true">DM</div>
        <div><h2>Daniel Muthama</h2><p class="role">Co-founder and Chief Executive Officer</p>
          <p>Daniel leads ${company.company_name}, with a focus on useful software and practical AI.</p>
          <a href="/about">About the company</a></div>
      </div></section>
      ${cta('Have something in mind?', 'Describe it in a few lines and we will reply by email.')}`,
    mount(root) {
      bindSwitchboard(root);
      bindProductCards(root, products);
    },
  };
}

export function services() {
  const { categories } = state.site;
  return {
    title: 'Services',
    view: html`
      ${pageHead('Services', 'Software engineering, AI integrations, AI products and the support that keeps them running.',
        html`<input class="search" type="search" placeholder="Search services, for example chatbot or payments" aria-label="Search services">`)}
      <div class="wrap">
        <nav class="jump" aria-label="Service groups">${categories.map((c) => html`<button type="button" class="chip" data-jump="${c.id}">${c.name}</button>`)}</nav>
        ${categories.map((c) => html`
          <section class="service-group" id="${c.id}">
            <h2>${c.name}</h2><p class="muted">${c.summary}</p>
            <div class="rows">${servicesIn(c.id).map((s) => html`
              <a class="row" href="/services/${s.slug}" data-text="${`${s.name} ${s.summary} ${s.deliverables.join(' ')} ${c.name}`.toLowerCase()}">
                <h3>${s.name}</h3><p>${s.summary}</p></a>`)}</div>
          </section>`)}
        <p class="empty" hidden>No service matches that search. <a href="/contact">Ask us about it</a>.</p>
      </div>
      ${cta('Need something that is not listed?', 'Tell us what you are trying to do.')}`,
    mount(root) {
      $('.search', root).addEventListener('input', (e) => {
        const q = e.target.value.trim().toLowerCase();
        let found = 0;
        for (const group of $$('.service-group', root)) {
          let visible = 0;
          for (const row of $$('.row', group)) {
            row.hidden = !row.dataset.text.includes(q);
            if (!row.hidden) visible++;
          }
          group.hidden = !visible;
          found += visible;
        }
        $('.empty', root).hidden = found > 0;
      });
      $$('[data-jump]', root).forEach((b) => b.addEventListener('click', () => $(`#${b.dataset.jump}`, root).scrollIntoView({ behavior: 'smooth' })));
    },
  };
}

export function serviceDetail({ params }) {
  const s = state.site.services.find((x) => x.slug === params.slug);
  if (!s) return notFound();
  const category = state.site.categories.find((c) => c.id === s.category);
  return {
    title: s.name,
    view: html`
      ${pageHead(s.name, s.summary, html`<div class="actions"><a class="btn btn-amber" href="${inquiryLink(s.name)}">Ask for a quote</a><a class="btn btn-ghost" href="/services">All services</a></div>`)}
      <div class="wrap two section">
        <div><h2>What you get</h2><ul class="ticks">${s.deliverables.map((d) => html`<li>${d}</li>`)}</ul></div>
        <div><h2>More in ${category.name.toLowerCase()}</h2>
          <ul class="link-list">${servicesIn(s.category).filter((x) => x.slug !== s.slug).map((x) => html`<li><a href="/services/${x.slug}">${x.name}</a></li>`)}</ul></div>
      </div>`,
  };
}

export function solutions() {
  return {
    title: 'Applications',
    view: html`
      ${pageHead('Applications by industry', 'Applications we can build or adapt. Choose one to start an inquiry about it.',
        html`<input class="search" type="search" placeholder="Search, for example school or tracking" aria-label="Search applications">`)}
      <div class="wrap section">
        ${state.site.solutions.map((s) => html`
          <section class="lane industry">
            <h2>${s.industry}</h2>
            <div class="chips">${s.apps.map((a) => html`<a class="chip" data-text="${`${a} ${s.industry}`.toLowerCase()}" href="${inquiryLink(a, `I am interested in a ${a.toLowerCase()} application for ${s.industry.toLowerCase()}.`)}">${a}</a>`)}</div>
          </section>`)}
        <p class="empty" hidden>No application matches that search. <a href="/contact">Describe what you need</a>.</p>
      </div>
      ${cta('Your industry is different?', 'We build custom applications too.')}`,
    mount(root) {
      $('.search', root).addEventListener('input', (e) => {
        const q = e.target.value.trim().toLowerCase();
        let found = 0;
        for (const group of $$('.industry', root)) {
          let visible = 0;
          for (const chip of $$('.chip', group)) {
            chip.hidden = !chip.dataset.text.includes(q);
            if (!chip.hidden) visible++;
          }
          group.hidden = !visible;
          found += visible;
        }
        $('.empty', root).hidden = found > 0;
      });
    },
  };
}

export function integrations() {
  const { integrations: groups, integrationPlans } = state.site;
  const tools = groups.flatMap((g) => g.tools);
  const options = (selected) => groups.map((g) => html`<optgroup label="${g.group}">${g.tools.map((t) => html`<option ${t === selected ? html`selected` : ''}>${t}</option>`)}</optgroup>`);
  return {
    title: 'Integration as a service',
    view: html`
      ${pageHead('Integration as a service', 'We connect the systems you already use, watch the connections and fix them when a provider changes something.')}
      <div class="wrap section">
        <form class="connector panel">
          <label>Connect<select name="a">${options(tools[0])}</select></label>
          <span class="wire" aria-hidden="true"><i></i></span>
          <label>to<select name="b">${options('QuickBooks')}</select></label>
          <button type="submit" class="btn">Request this connection</button>
          <p class="form-error" role="alert"></p>
        </form>

        <h2>How the service works</h2>
        <div class="flow">
          <div><h3>Your systems</h3><p>Website, point of sale, accounting, CRM and databases.</p></div>
          <div class="flow-core"><h3>Integration layer</h3><p>Moves data safely, retries failures, logs every step and alerts a person when needed.</p></div>
          <div><h3>Outside services</h3><p>Payment providers, messaging channels, AI models and cloud platforms.</p></div>
        </div>

        <h2>Ways to work with us</h2>
        <div class="grid">${integrationPlans.map((p) => html`
          <article class="plan"><h3>${p.name}</h3><p>${p.fit}</p><ul class="ticks">${p.includes.map((i) => html`<li>${i}</li>`)}</ul>
            <a class="btn btn-line" href="${inquiryLink(`Integration: ${p.name}`)}">Ask for pricing</a></article>`)}</div>

        <h2>Platforms we can connect</h2>
        ${groups.map((g) => html`<div class="lane"><h3>${g.group}</h3><ul class="chips">${g.tools.map((t) => html`<li class="chip">${t}</li>`)}</ul></div>`)}
        <p class="muted small">Product names belong to their owners and are listed to describe compatibility. Provider accounts and fees are separate.</p>
      </div>`,
    mount(root) {
      onSubmit($('.connector', root), async ({ a, b }) => {
        if (a === b) throw new Error('Choose two different systems.');
        state.navigate(inquiryLink('System integration', `I would like to connect ${a} to ${b}.`));
      });
    },
  };
}

export function about() {
  const { company } = state.site;
  return {
    title: 'About',
    view: html`
      ${pageHead(`About ${company.company_name}`, company.tagline)}
      <div class="wrap section">
        <div class="leader">
          <div class="monogram" aria-hidden="true">DM</div>
          <div><h2>Daniel Muthama</h2><p class="role">Co-founder and Chief Executive Officer</p>
            <p>Daniel co-founded the company and leads its direction across software engineering, AI integrations and AI products.</p>
            <a class="btn" href="${inquiryLink('Meeting with the CEO', 'I would like to arrange a conversation with Daniel Muthama.')}">Request a meeting</a></div>
        </div>
        <div class="two">
          <div><h2>What we build</h2><p>Business systems, web and mobile applications, payment and messaging integrations, and AI tools that people can check and control.</p></div>
          <div><h2>How we work</h2><ul class="ticks">
            <li>Agree the goal and the measure of success before building</li>
            <li>Show working software early</li>
            <li>Keep a person in charge of decisions AI helps with</li>
            <li>Treat customer data with care</li></ul></div>
        </div>
      </div>
      ${cta('Work with us', 'Projects, partnerships and product questions are welcome.')}`,
  };
}

export function contact({ query }) {
  const { company, services: list, user } = state.site;
  const chosen = query.get('service') || '';
  const names = list.map((s) => s.name);
  const options = [...new Set([...(chosen ? [chosen] : []), ...names, 'Product question', 'Several services', 'Something else'])];
  return {
    title: 'Contact',
    view: html`
      ${pageHead('Send an inquiry', 'Tell us what you need. We reply by email, and signed-in clients can follow the conversation in their account.')}
      <div class="wrap section contact-grid">
        <div class="panel" data-result>
          <form class="form">
            <div class="fields">
              <label>Your name<input name="name" required minlength="2" maxlength="80" value="${user?.name}" autocomplete="name"></label>
              <label>Email address<input name="email" type="email" required maxlength="160" value="${user?.email}" autocomplete="email"></label>
              <label>Phone <small>optional</small><input name="phone" maxlength="30" value="${user?.phone}" autocomplete="tel"></label>
              <label>Company <small>optional</small><input name="company" maxlength="100" value="${user?.company}" autocomplete="organization"></label>
              <label class="full">Service<select name="service" required><option value="">Choose a service</option>${options.map((o) => html`<option ${o === chosen ? html`selected` : ''}>${o}</option>`)}</select></label>
              <label>Budget <small>optional</small><select name="budget"><option value="">Not sure yet</option>${['Small project', 'Medium project', 'Large programme', 'Monthly service'].map((o) => html`<option>${o}</option>`)}</select></label>
              <label>When do you need it? <small>optional</small><select name="timeline"><option value="">Flexible</option>${['As soon as possible', 'Within 3 months', 'Within 6 months', 'Later'].map((o) => html`<option>${o}</option>`)}</select></label>
              <label class="full">Message<textarea name="message" rows="6" required minlength="10" maxlength="3000">${query.get('message')}</textarea></label>
              <label class="trap" aria-hidden="true">Website<input name="website" tabindex="-1" autocomplete="off"></label>
            </div>
            <p class="form-error" role="alert"></p>
            <button type="submit" class="btn">Send inquiry</button>
          </form>
        </div>
        <aside>
          <h2>Other ways to reach us</h2>
          <dl>
            ${company.contact_email ? html`<dt>Email</dt><dd><a href="mailto:${company.contact_email}">${company.contact_email}</a></dd>` : ''}
            ${company.phone ? html`<dt>Phone</dt><dd><a href="tel:${company.phone}">${company.phone}</a></dd>` : ''}
            ${company.whatsapp ? html`<dt>WhatsApp</dt><dd><a href="https://wa.me/${company.whatsapp.replace(/\D/g, '')}" target="_blank" rel="noopener">${company.whatsapp}</a></dd>` : ''}
            ${company.location ? html`<dt>Location</dt><dd>${company.location}</dd>` : ''}
          </dl>
          <p>For a quick answer, <a href="/assistant">ask the AI assistant</a>.</p>
        </aside>
      </div>`,
    mount(root) {
      onSubmit($('form', root), async (data) => {
        const result = await api('/inquiries', { method: 'POST', body: data });
        setHTML($('[data-result]', root), html`
          <h2>Inquiry received</h2>
          <p>Your reference is <strong class="ref">${result.ref}</strong>.</p>
          <p>${result.delivery === 'sent' ? 'We emailed you a confirmation.' : 'It is saved with our team. A confirmation email could not be sent right now.'}</p>
          <div class="actions">${state.site.user ? html`<a class="btn" href="/account?tab=inquiries">View my inquiries</a>` : ''}<a class="btn btn-line" href="/">Back to home</a></div>`);
        toast('Inquiry sent');
      });
    },
  };
}

export function assistant() {
  return {
    title: 'AI assistant',
    view: html`
      ${pageHead('Ask our AI assistant', state.site.assistantLive
        ? 'Powered by OpenAI and grounded in our service and product catalogue. Check important details with the team.'
        : 'Running in offline mode: it searches our catalogue. An administrator can connect OpenAI for conversational answers.')}
      <div class="wrap section narrow"><div class="panel" data-chat></div>
        <p class="muted small">Do not share passwords or sensitive personal information in the chat.</p></div>`,
    mount(root) { mountAssistant($('[data-chat]', root)).input.focus({ preventScroll: true }); },
  };
}

export function notFound() {
  return {
    title: 'Page not found',
    view: html`${pageHead('Page not found', 'The address may be mistyped, or the page has moved.', html`<div class="actions"><a class="btn btn-amber" href="/">Go to home</a></div>`)}`,
  };
}
