import { $, compact, html, money, setHTML } from './lib.js';

function niceScale(min, max, ticks = 4) {
  const span = max - min || 100;
  const raw = span / ticks;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * power).find((s) => s >= raw);
  const low = Math.floor(min / step) * step;
  const high = Math.ceil(max / step) * step || step;
  const values = [];
  for (let v = low; v <= high + step / 2; v += step) values.push(v);
  return { low, high, values };
}

/** A column with rounded data end and a square baseline. Handles negative values. */
function column(x, y0, y1, w, cls) {
  const up = y1 <= y0;
  const h = Math.abs(y0 - y1);
  if (h < 0.5) return html``;
  const r = Math.min(4, w / 2, h);
  const d = up
    ? `M${x},${y0}V${y1 + r}Q${x},${y1} ${x + r},${y1}H${x + w - r}Q${x + w},${y1} ${x + w},${y1 + r}V${y0}Z`
    : `M${x},${y0}V${y1 - r}Q${x},${y1} ${x + r},${y1}H${x + w - r}Q${x + w},${y1} ${x + w},${y1 - r}V${y0}Z`;
  return html`<path class="${cls}" d="${d}"/>`;
}

/** Grouped columns for revenue and gross profit over time, with tooltip and table view. */
export function trendChart(container, series) {
  setHTML(container, html`
    <div class="chart-head"><ul class="legend"><li><i class="k1"></i>Revenue</li><li><i class="k2"></i>Gross profit</li></ul>
      <button type="button" class="link" data-table aria-pressed="false">Show table</button></div>
    <div class="plot"><div class="tip" hidden></div><div data-svg></div></div>
    <div class="table-wrap" data-rows hidden><table><thead><tr><th>Period</th><th class="num">Revenue</th><th class="num">Cost</th><th class="num">Gross profit</th><th class="num">Orders</th></tr></thead>
      <tbody>${series.map((s) => html`<tr><td>${s.label}</td><td class="num">${money(s.revenue)}</td><td class="num">${money(s.cost)}</td><td class="num">${money(s.gross)}</td><td class="num">${s.orders}</td></tr>`)}</tbody></table></div>`);

  const plot = $('.plot', container);
  const target = $('[data-svg]', container);
  const tip = $('.tip', container);

  function draw() {
    const width = Math.max(280, plot.clientWidth);
    const height = 280;
    const pad = { left: 48, right: 4, top: 10, bottom: 28 };
    const { low, high, values } = niceScale(Math.min(0, ...series.map((s) => s.gross)), Math.max(0, ...series.map((s) => s.revenue)));
    const y = (v) => pad.top + ((high - v) / (high - low)) * (height - pad.top - pad.bottom);
    const band = (width - pad.left - pad.right) / series.length;
    const bar = Math.max(2, Math.min(18, (band - 6) / 2));
    const every = Math.ceil(series.length / Math.max(1, Math.floor((width - pad.left) / 58)));

    setHTML(target, html`<svg width="${width}" height="${height}" role="img" aria-label="Revenue and gross profit by period. Use Show table for the figures.">
      ${values.map((v) => html`<line class="${v === 0 ? 'axis' : 'gridline'}" x1="${pad.left}" x2="${width - pad.right}" y1="${y(v)}" y2="${y(v)}"/><text x="${pad.left - 8}" y="${y(v) + 4}" text-anchor="end">${compact(v)}</text>`)}
      ${series.map((s, i) => {
        const x = pad.left + i * band;
        const left = x + (band - bar * 2 - 2) / 2;
        return html`<g class="col" tabindex="0" data-i="${i}" aria-label="${s.label}: revenue ${money(s.revenue)}, gross profit ${money(s.gross)}">
          <rect class="hit" x="${x}" y="${pad.top}" width="${band}" height="${height - pad.top - pad.bottom}"/>
          ${column(left, y(0), y(s.revenue), bar, 's1')}${column(left + bar + 2, y(0), y(s.gross), bar, 's2')}</g>
          ${(series.length - 1 - i) % every === 0 ? html`<text x="${x + band / 2}" y="${height - 8}" text-anchor="middle">${s.label}</text>` : ''}`;
      })}
    </svg>`);
  }

  const show = (col) => {
    const s = series[Number(col.dataset.i)];
    setHTML(tip, html`<strong>${s.label}</strong><span><i class="k1"></i>Revenue <b>${money(s.revenue)}</b></span><span><i class="k2"></i>Gross profit <b>${money(s.gross)}</b></span><span>Orders <b>${s.orders}</b></span>`);
    tip.hidden = false;
    const box = $('.hit', col).getBoundingClientRect();
    const outer = plot.getBoundingClientRect();
    const left = box.left - outer.left + box.width / 2 - tip.offsetWidth / 2;
    tip.style.left = `${Math.max(0, Math.min(left, outer.width - tip.offsetWidth))}px`;
  };
  for (const type of ['pointerover', 'focusin']) target.addEventListener(type, (e) => { const col = e.target.closest('.col'); if (col) show(col); });
  for (const type of ['pointerleave', 'focusout']) target.addEventListener(type, () => { tip.hidden = true; });

  $('[data-table]', container).addEventListener('click', (e) => {
    const rows = $('[data-rows]', container);
    rows.hidden = !rows.hidden;
    plot.hidden = !rows.hidden;
    e.target.textContent = rows.hidden ? 'Show table' : 'Show chart';
    e.target.setAttribute('aria-pressed', String(!rows.hidden));
    if (!plot.hidden) draw();
  });

  let last = 0;
  new ResizeObserver(() => {
    if (plot.clientWidth && plot.clientWidth !== last) { last = plot.clientWidth; draw(); }
  }).observe(plot);
  draw();
}

/** Horizontal bars for comparing named items. Values are printed, so no tooltip is needed. */
export function barList(rows, value, empty = 'No sales in this period.') {
  if (!rows.length) return html`<p class="empty">${empty}</p>`;
  const max = Math.max(1, ...rows.map((r) => Math.abs(value(r))));
  return html`<ul class="bars">${rows.map((r) => html`<li title="${r.name}: ${money(value(r))}">
    <span class="bar-name">${r.name}</span><span class="bar-value">${money(value(r))}</span>
    <span class="bar-track"><i class="${value(r) < 0 ? 'neg' : ''}" style="width:${(Math.abs(value(r)) / max) * 100}%"></i></span></li>`)}</ul>`;
}
