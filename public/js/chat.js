import { $, api, html, onSubmit, setHTML } from './lib.js';

/** Turns page paths in assistant replies into links. All other text stays escaped. */
const linked = (text) =>
  text.split(/(\/(?:products|services)(?:\/[a-z0-9-]+)?|\/(?:contact|integrations|solutions)\b)/g)
    .map((part, i) => (i % 2 ? html`<a href="${part}">${part}</a>` : part));

const CATALOGUE_NOTES = { offline: 'Offline answer from the company catalogue', fallback: 'OpenAI was unavailable, so this is an offline answer' };

export function createChat({ endpoint, greeting, suggestions, extra = () => ({}), history = [], note = CATALOGUE_NOTES }) {

  return function mount(container) {
    setHTML(container, html`
      <div class="chat">
        <div class="chat-log" role="log" aria-live="polite"></div>
        <div class="chat-suggest">${suggestions.map((s) => html`<button type="button" class="chip" data-ask="${s}">${s}</button>`)}</div>
        <form class="chat-form">
          <input name="q" autocomplete="off" maxlength="1000" placeholder="Type your question" aria-label="Your question" required>
          <button type="submit" class="btn">Ask</button>
        </form>
      </div>`);
    const log = $('.chat-log', container);
    const form = $('form', container);
    let busy = false;

    const draw = () => {
      setHTML(log, [
        html`<div class="msg msg-assistant">${greeting}</div>`,
        history.map((m) => html`<div class="msg msg-${m.role}">${m.role === 'assistant' ? linked(m.content) : m.content}${note[m.mode] ? html`<small>${note[m.mode]}</small>` : ''}</div>`),
        busy ? html`<div class="msg msg-assistant typing">Thinking…</div>` : '',
      ]);
      log.scrollTop = log.scrollHeight;
    };

    async function ask(question) {
      if (busy || !question.trim()) return;
      busy = true;
      history.push({ role: 'user', content: question.trim() });
      draw();
      try {
        const { reply, mode } = await api(endpoint, {
          method: 'POST',
          body: { messages: history.slice(-9).map(({ role, content }) => ({ role, content })), ...extra() },
        });
        history.push({ role: 'assistant', content: reply, mode });
      } catch (error) {
        history.push({ role: 'assistant', content: error.message });
      }
      busy = false;
      draw();
    }

    onSubmit(form, async ({ q }) => {
      form.reset();
      ask(q);
    });
    container.addEventListener('click', (e) => {
      const chip = e.target.closest('[data-ask]');
      if (chip) ask(chip.dataset.ask);
    });
    draw();
    return { ask, input: form.q };
  };
}

const publicHistory = [];
export const mountAssistant = createChat({
  endpoint: '/assistant',
  history: publicHistory,
  greeting: 'Hello. Ask me about our services, products, prices or how to start a project.',
  suggestions: ['What AI services do you offer?', 'Which product suits a school?', 'Can you integrate M-Pesa?', 'Who is the CEO?'],
});
