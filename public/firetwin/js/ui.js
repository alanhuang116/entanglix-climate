// Interface of FireTwin: scenario rail, fire clock, insurance and lending views of the results, pinned-run
// comparison, view settings, model notes and the "use your own book" dialog. Same parts and class names as
// the FloodTwin edition, so the two read as one family. Application state and actions live in main.js.
import { lineChart, tableView, niceTicks } from './charts.js';
import { bandList } from './fincharts.js';
import { FUEL_NAMES, fuelGroup, DEFAULTS } from './fire.js';
import { BOOK_TEMPLATE } from './model.js';

const $ = (s) => document.querySelector(s);
const NS = 'http://www.w3.org/2000/svg';

export function h(tag, props, ...kids) {
  const e = document.createElement(tag);
  if (props) for (const [k, v] of Object.entries(props)) {
    if (k === 'class') e.className = v;
    else if (k === 'text') e.textContent = v;
    else if (k === 'on') for (const [ev, f] of Object.entries(v)) e.addEventListener(ev, f);
    else if (k === 'style') e.style.cssText = v;
    else if (v === true) e.setAttribute(k, '');
    else if (v !== false && v != null) e.setAttribute(k, v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) e.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return e;
}
const svgEl = (tag, attrs = {}, parent) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); if (parent) parent.appendChild(e); return e; };
const icon = (path) => { const s = svgEl('svg', { viewBox: '0 0 16 16', 'aria-hidden': 'true' }); s.innerHTML = path; return s; };

// ---------------------------------------------------------------- formats
export const fmtInt = (v) => Math.round(v).toLocaleString('en-US');
const moneyAbs = (a) => (a >= 999.95e6 ? `$${(a / 1e9).toFixed(2)}B` : a >= 1e6 ? `$${(a / 1e6).toFixed(1)}M` : a >= 1e3 ? `$${Math.round(a / 1e3)}K` : `$${Math.round(a)}`);
export const fmtMoney = (v) => (v < 0 ? '−' : '') + moneyAbs(Math.abs(v));
const pct = (v) => `${Math.round(v * 100)}%`;
const pct1 = (v) => `${(v * 100).toFixed(1)}%`;
export const ACRES = 247.105;                    // acres per square kilometre
export const fmtAcres = (km2) => `${fmtInt(Math.round((km2 * ACRES) / 100) * 100)} acres`;
const START_MIN = 6 * 60 + 20;                   // the clock starts at 06:20 on Thursday 8 November 2018
/** "Thu 8 Nov, 08:30" for minutes after ignition. */
export function clockLabel(t, short = false) {
  const m = Math.floor(START_MIN + t), day = Math.floor(m / 1440), hh = Math.floor((m % 1440) / 60), mm = m % 60;
  const time = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
  return short ? time : `${['Thu 8 Nov', 'Fri 9 Nov', 'Sat 10 Nov'][Math.min(2, day)]}, ${time}`;
}
export const minutesOf = (clock) => { const [a, b] = clock.split(':').map(Number); return a * 60 + b - START_MIN; };
const compass = (deg) => ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'][Math.round(((deg % 360) / 45)) % 8];

// ---------------------------------------------------------------- small controls
function slider({ label, min, max, step, value, fmt, hint, ticks, onInput, onCommit }) {
  const val = h('span', { class: 'field-value' });
  const input = h('input', { type: 'range', min, max, step, 'aria-label': label });
  input.value = value;
  const paint = () => { input.style.setProperty('--p', `${((input.value - min) / (max - min)) * 100}%`); val.textContent = fmt(+input.value); };
  input.addEventListener('input', () => { paint(); onInput?.(+input.value); });
  if (onCommit) input.addEventListener('change', () => onCommit(+input.value));
  paint();
  const f = h('div', { class: 'field' }, h('div', { class: 'field-row' }, h('label', { class: 'field-label', text: label }), val), input);
  if (ticks) {
    const t = h('div', { class: 'ticks' });
    for (const [v, lab] of ticks) t.append(h('span', { style: `left:${((v - min) / (max - min)) * 100}%`, text: lab }));
    f.append(t);
  }
  if (hint) f.append(h('div', { class: 'field-hint', text: hint }));
  f.set = (v) => { input.value = v; paint(); };
  return f;
}
function seg(options, value, onChange, cls = 'seg full') {
  const e = h('div', { class: cls, role: 'group' });
  const btns = options.map(([v, label, title]) => {
    const b = h('button', { type: 'button', 'aria-pressed': String(v === value), text: label, title });
    b.dataset.v = String(v);
    b.addEventListener('click', () => { set(v); onChange(v); });
    e.append(b);
    return b;
  });
  function set(v) { btns.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === String(v)))); }
  e.set = set;
  return e;
}
function toggle(label, checked, onChange, title) {
  const input = h('input', { type: 'checkbox', 'aria-label': label });
  input.checked = checked;
  input.addEventListener('change', () => onChange(input.checked));
  return h('label', { class: 'switch-row', title }, h('span', { class: 'field-label', text: label }), h('span', { class: 'switch' }, input, h('span')));
}
const field = (label, control, hint) => h('div', { class: 'field' }, h('div', { class: 'field-row' }, h('span', { class: 'field-label', text: label })), control, hint ? h('div', { class: 'field-hint', text: hint }) : null);
const sec = (title, sub, ...kids) => h('section', { class: 'sec' }, h('div', { class: 'sec-head' }, h('span', { class: 'sec-title', text: title }), sub ? h('span', { class: 'sec-sub', text: sub }) : null), ...kids);
function table(host, columns, rows, onRow) {
  const t = tableView(host, columns, rows);
  columns.forEach((c, k) => { if (k === 0 || c.text) t.tHead.rows[0].cells[k]?.classList.add('text'); });
  for (const tr of t.tBodies[0].rows) columns.forEach((c, k) => { if (k === 0 || c.text) tr.cells[k]?.classList.add('text'); });
  if (onRow) [...t.tBodies[0].rows].forEach((tr, k) => { tr.classList.add('clickable'); tr.tabIndex = 0;
    tr.addEventListener('click', () => onRow(rows[k], k));
    tr.addEventListener('keydown', (e) => { if (e.key === 'Enter') onRow(rows[k], k); }); });
  return t;
}
export function download(name, content, type = 'text/csv') {
  const url = URL.createObjectURL(content instanceof Blob ? content : new Blob([content], { type }));
  const a = h('a', { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

// ---------------------------------------------------------------- wording
export const EVENTS = {
  camp: { name: 'Camp Fire, as it happened', tag: 'Replay',
    note: '8 November 2018. A north-east wind of 37 mph through the Feather River canyon, fuels at record dryness, ignition above Poe Dam at about 06:20. The base run is calibrated to this fire.' },
  light: { name: 'The same day with half the wind', tag: 'What-if', note: 'The same ignition and fuels under an 18 mph wind, the lower end of what the weather station recorded that morning.' },
  damp: { name: 'The same wind after autumn rain', tag: 'What-if', note: 'The same wind with fine dead fuel at 12% moisture instead of 4%, as after the first rains of the season.' },
};
const SPEEDS = [[10, '600×', 'Ten simulated minutes per second'], [30, '1800×', 'Half a simulated hour per second'], [60, '3600×', 'One simulated hour per second'], [180, '10800×', 'Three simulated hours per second']];
const LAYERS = [[0, 'Fire', 'The fire front and the burned ground'], [1, 'Arrival', 'When the fire arrived, in three-hour bands'], [2, 'Fuels', 'The fuel types the model burns'], [3, 'Mapped', 'The perimeters mapped during the real fire']];

// ---------------------------------------------------------------- fire clock
class Timeline {
  constructor(host, onSeek) {
    this.host = host; this.onSeek = onSeek;
    host.replaceChildren();
    const head = h('div', { class: 'timeline-head' });
    this.title = h('div', { text: 'Burned area, thousand acres' });
    this.legend = h('div', { class: 'legend-row' });
    const key = (color, name, hollow) => h('span', { class: 'key' }, h('i', { style: hollow ? `background:transparent;box-shadow:inset 0 0 0 1.5px ${color}` : `background:${color}` }), name);
    this.legend.append(key('var(--series-1)', 'This run'), key('var(--fg)', 'Mapped perimeters', true));
    this.note = h('div', { class: 'timeline-note' });
    head.append(h('div', {}, this.title, this.legend), this.note);
    this.svg = svgEl('svg', { role: 'slider', tabindex: 0, 'aria-label': 'Time in the event' });
    this.tip = h('div', { class: 'chart-tip', hidden: true });
    host.append(head, this.svg, this.tip);
    this._bind();
    new ResizeObserver(() => this.draw()).observe(this.svg);
    this.t = 0;
  }
  setRun({ end, areaAt, stages, record }) { this.end = end; this.areaAt = areaAt; this.stages = stages; this.record = record; this.note.textContent = `${fmtAcres(areaAt(end))} by ${clockLabel(end)}`; this.draw(); }
  draw() {
    if (!this.areaAt) return;
    const svg = this.svg, W = Math.max(200, svg.clientWidth), H = Math.max(40, svg.clientHeight);
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.replaceChildren();
    const M = { l: 30, r: 8, t: 4, b: 14 }, y0 = M.t, y1 = H - M.b, D = this.end;
    const pts = [];
    for (let k = 0; k <= 180; k += 1) { const t = (k / 180) * D; pts.push([t, (this.areaAt(t) * ACRES) / 1000]); }
    let hi = Math.max(...pts.map((p) => p[1]), ...this.stages.map((s) => (s.km2 * ACRES) / 1000), 1);
    const yt = niceTicks(0, hi, 2);
    hi = Math.max(hi, yt.ticks.at(-1));
    const sx = (t) => M.l + (t / D) * (W - M.l - M.r), sy = (v) => y1 - (v / hi) * (y1 - y0);
    this.sx = sx; this.M = M; this.W = W; this.H = H;
    this.done = svgEl('rect', { x: M.l, y: M.t, height: H - M.t - M.b, width: 0, class: 'tl-done' }, svg);
    for (const v of yt.ticks) {
      svgEl('line', { x1: M.l, x2: W - M.r, y1: sy(v), y2: sy(v), class: 'chart-grid' }, svg);
      svgEl('text', { x: M.l - 5, y: sy(v) + 3.5, class: 'tl-label', 'text-anchor': 'end' }, svg).textContent = String(v);
    }
    const room = (W - M.l - M.r) / (D / 60), step = (room < 14 ? 6 : room < 26 ? 3 : 2) * 60;
    const first = (step - (START_MIN % step)) % step;      // ticks sit on round clock hours
    for (let t = first; t <= D + 1; t += step) {
      svgEl('line', { x1: sx(t), x2: sx(t), y1, y2: y1 + 3, class: 'chart-base' }, svg);
      svgEl('text', { x: sx(t), y: H - 2, class: 'tl-label', 'text-anchor': 'middle' }, svg).textContent = clockLabel(t, true);
    }
    for (const r of this.record) svgEl('line', { x1: sx(r.t), x2: sx(r.t), y1: y1 - 5, y2: y1, class: 'rec-tick' }, svg);
    svgEl('path', { d: pts.map((p, i) => `${i ? 'L' : 'M'}${sx(p[0]).toFixed(1)},${sy(p[1]).toFixed(1)}`).join(''), fill: 'none', stroke: 'var(--series-1)', 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }, svg);
    for (const s of this.stages) if (s.t <= D) svgEl('circle', { cx: sx(s.t), cy: sy((s.km2 * ACRES) / 1000), r: 4, class: 'obs-dot' }, svg);
    this.hoverLine = svgEl('line', { y1: M.t, y2: y1, class: 'tl-hover', visibility: 'hidden' }, svg);
    this.head = svgEl('line', { y1: M.t, y2: y1, class: 'tl-head' }, svg);
    this.knob = svgEl('circle', { r: 5, cy: M.t + 3, class: 'tl-knob' }, svg);
    this.update(this.t);
  }
  update(t) {
    this.t = t;
    if (!this.sx) return;
    const x = this.sx(Math.min(this.dragT ?? t, this.end));
    this.head.setAttribute('x1', x); this.head.setAttribute('x2', x); this.knob.setAttribute('cx', x);
    this.done.setAttribute('width', Math.max(0, this.sx(t) - this.M.l));
    this.svg.setAttribute('aria-valuenow', Math.round(t)); this.svg.setAttribute('aria-valuetext', clockLabel(t));
  }
  _tAt(clientX) { const r = this.svg.getBoundingClientRect(); return Math.max(0, Math.min(1, (clientX - r.left - this.M.l) / (r.width - this.M.l - this.M.r))) * this.end; }
  _bind() {
    const svg = this.svg;
    let drag = false;
    svg.addEventListener('pointerdown', (e) => { if (!this.sx) return; drag = true; svg.setPointerCapture(e.pointerId); this.dragT = this._tAt(e.clientX); this.onSeek(this.dragT); });
    svg.addEventListener('pointermove', (e) => {
      if (!this.sx) return;
      const t = this._tAt(e.clientX), x = this.sx(t);
      if (drag) { this.dragT = t; this.onSeek(t); }
      this.hoverLine.setAttribute('x1', x); this.hoverLine.setAttribute('x2', x); this.hoverLine.setAttribute('visibility', 'visible');
      const near = this.record.find((r) => Math.abs(this.sx(r.t) - x) < 5), obs = this.stages.find((s) => Math.abs(this.sx(s.t) - x) < 6);
      this.tip.replaceChildren(h('div', { class: 'chart-tip-title', text: clockLabel(t) }),
        h('div', { class: 'chart-tip-row' }, h('span', { class: 'chart-tip-key', style: 'background:var(--series-1)' }), h('strong', { text: fmtAcres(this.areaAt(t)) }), h('span', { class: 'chart-tip-name', text: 'this run' })),
        obs ? h('div', { class: 'chart-tip-row' }, h('span', { class: 'chart-tip-key', style: 'background:var(--fg)' }), h('strong', { text: fmtAcres(obs.km2) }), h('span', { class: 'chart-tip-name', text: `mapped, ${obs.label}` })) : null,
        near ? h('div', { class: 'chart-tip-row' }, h('span', { class: 'chart-tip-name', text: `${near.clock}: ${near.what}` })) : null);
      this.tip.hidden = false;
      const hw = this.host.clientWidth, tw = this.tip.offsetWidth;
      this.tip.style.left = `${Math.min(Math.max(0, x + 12), hw - tw)}px`; this.tip.style.top = `${-this.tip.offsetHeight - 4}px`;
    });
    const end = () => { if (drag) { drag = false; this.dragT = null; } };
    svg.addEventListener('pointerup', end); svg.addEventListener('pointercancel', end);
    svg.addEventListener('pointerleave', () => { this.hoverLine?.setAttribute('visibility', 'hidden'); this.tip.hidden = true; });
    svg.addEventListener('keydown', (e) => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { this.onSeek(Math.max(0, Math.min(this.end, this.t + (e.key === 'ArrowRight' ? 20 : -20)))); e.preventDefault(); } });
  }
}

export class UI {
  constructor(app) {
    this.app = app;
    this.tab = 'insurance';
    this._buildTop();
    this._buildTransport();
    this._buildViewPopover();
    this.timeline = new Timeline($('#timeline'), (t) => app.seek(t));
    this._buildTabs();
    this.renderLeft();
    this._bindKeys();
    this._bindCanvas();
    this.updateLegend();
    this._last = 0;
  }

  // ================================================================ top bar
  _buildTop() {
    const app = this.app;
    $('#btn-notes').addEventListener('click', () => this.openNotes());
    $('#btn-share').addEventListener('click', () => app.share());
    $('#btn-export').addEventListener('click', (e) => this._menu(e.currentTarget, this._exportItems()));
    $('#btn-more').addEventListener('click', (e) => this._menu(e.currentTarget, [
      { label: 'Model notes', sub: 'What is modelled, the fit and the limits', fn: () => this.openNotes() },
      { label: 'Share', sub: 'Copy a link to this scenario', fn: () => app.share() },
      'sep', ...this._exportItems(), 'sep', { label: 'Request access', href: '../#contact' },
    ]));
    const root = document.documentElement, btn = $('#btn-theme'), lab = $('#theme-label');
    const sync = () => {
      const light = root.dataset.theme !== 'dark', next = light ? 'black' : 'white';
      lab.textContent = light ? 'Black' : 'White';
      btn.setAttribute('aria-label', `Switch to the ${next} version`); btn.title = `Switch to the ${next} version`;
      $('#view-pop').classList.toggle('on-light', light);
    };
    btn.addEventListener('click', () => {
      const t = root.dataset.theme === 'dark' ? 'light' : 'dark';
      root.dataset.theme = t;
      try { localStorage.setItem('eci-theme', t); } catch { /* private mode: the choice lasts for this page only */ }
      sync();
    });
    sync();
    $('#scrim').addEventListener('click', () => this.closeOverlays());
    $('#notes-close').addEventListener('click', () => this.closeOverlays());
  }
  _exportItems() {
    const app = this.app;
    return [
      { label: 'Run over time', sub: 'CSV: area, structures reached, expected losses every 20 minutes', fn: () => download('firetwin_run.csv', app.seriesCSV()) },
      { label: 'Book results', sub: 'CSV, one row per loan', fn: () => download('firetwin_book.csv', app.bookCSV()) },
      { label: 'Pinned comparison', sub: 'CSV of the runs you pinned', fn: () => { if (app.pins.length) download('firetwin_comparison.csv', app.pinsCSV()); else { this.showTab('compare'); app.toast('Pin a run first, then export the comparison.'); } } },
      { label: 'Picture of the view', sub: 'PNG at the size on screen', fn: () => app.savePicture() },
    ];
  }
  _menu(anchor, items) {
    if (this._menuEl) { const same = this._menuAnchor === anchor; this._closeMenu(); if (same) return; }
    const r = anchor.getBoundingClientRect();
    const m = h('div', { class: 'menu', role: 'menu', style: `right:${Math.max(8, innerWidth - r.right)}px;top:${r.bottom + 6}px` });
    for (const it of items) {
      if (it === 'sep') { m.append(h('hr')); continue; }
      const kids = [h('span', { text: it.label }), it.sub ? h('small', { text: it.sub }) : null];
      m.append(it.href ? h('a', { href: it.href, role: 'menuitem' }, kids) : h('button', { type: 'button', role: 'menuitem', on: { click: () => { this._closeMenu(); it.fn(); } } }, kids));
    }
    document.body.appendChild(m);
    this._menuEl = m; this._menuAnchor = anchor;
    anchor.setAttribute('aria-expanded', 'true');
    setTimeout(() => {
      this._menuOff = (e) => { if (this._menuEl && !this._menuEl.contains(e.target) && !anchor.contains(e.target)) this._closeMenu(); };
      document.addEventListener('pointerdown', this._menuOff);
    }, 0);
  }
  _closeMenu() {
    this._menuEl?.remove(); this._menuEl = null;
    this._menuAnchor?.removeAttribute('aria-expanded'); this._menuAnchor = null;
    if (this._menuOff) { document.removeEventListener('pointerdown', this._menuOff); this._menuOff = null; }
  }

  // ================================================================ transport
  _buildTransport() {
    const app = this.app;
    $('#btn-play').addEventListener('click', () => app.togglePlay());
    $('#btn-restart').addEventListener('click', () => app.restart());
    const sp = seg(SPEEDS, app.speed, (v) => app.setSpeed(+v), 'seg num speed');
    sp.id = 'speed'; sp.setAttribute('aria-label', 'Playback speed');
    $('#speed').replaceWith(sp);
  }

  // ================================================================ view settings
  _buildViewPopover() {
    const app = this.app, v = app.view, pop = $('#view-pop'), btn = $('#btn-view');
    this.layerSeg = seg(LAYERS, v.layer, (x) => app.setView({ layer: +x }));
    this.structSeg = seg([['recorded', 'Recorded', 'What the CAL FIRE inspections found'], ['model', 'Model', 'Expected share destroyed in each unit']], v.model ? 'model' : 'recorded', (x) => app.setView({ model: x === 'model' }));
    const toggles = [['structures', 'Structures'], ['smoke', 'Smoke'], ['embers', 'Ember flights'], ['perimeters', 'Mapped perimeters'], ['labels', 'Place names']];
    const lay = h('div', { class: 'pop-grid' }, toggles.map(([k, label]) => toggle(label, v[k], (on) => app.setView({ [k]: on }))));
    const cams = [['Whole fire', () => app.scene.home()], ['Paradise', () => app.flyToPlace('Paradise', 15)], ['Concow', () => app.flyToPlace('Concow', 12)], ['Magalia', () => app.flyToPlace('Magalia', 12)], ['Origin', () => app.flyToOrigin()]];
    pop.append(
      field('Layer', this.layerSeg),
      field('Structures show', this.structSeg),
      field('Show', lay),
      field('Camera', h('div', { class: 'views' }, cams.map(([name, fn]) => h('button', { type: 'button', text: name, on: { click: fn } })))),
      h('div', { class: 'field-hint', text: 'Relief is drawn at 1.7 times its true height and structures larger than life, so they can be seen at this scale. Drag to turn, scroll to zoom, right-drag to move.' }));
    btn.addEventListener('click', () => { const open = pop.hidden; pop.hidden = !open; btn.setAttribute('aria-expanded', String(open)); });
    document.addEventListener('pointerdown', (e) => { if (!pop.hidden && !pop.contains(e.target) && !btn.contains(e.target)) { pop.hidden = true; btn.setAttribute('aria-expanded', 'false'); } });
  }

  updateLegend() {
    const v = this.app.view, el = $('#legend');
    const rampBar = (from, to) => h('div', { class: 'legend-bar', style: `background:linear-gradient(90deg, ${Array.from({ length: 7 }, (_, k) => `var(--wildfire-${from < to ? k + 1 : 7 - k})`).join(',')})` });
    const row = (color, name) => h('div', { class: 'legend-class' }, h('i', { style: `background:${color}` }), name);
    let kids;
    if (v.layer === 0) {
      kids = [h('div', { class: 'legend-title', text: v.model ? 'Expected share of structures destroyed' : 'Fire and structures' }),
        v.model ? [rampBar(1, 7), h('div', { class: 'legend-scale' }, h('span', { text: '0%' }), h('span', { text: '50%' }), h('span', { text: '100%' }))]
          : h('div', { class: 'legend-classes' }, row('#f6c27a', 'Flaming front'), row('#221c1a', 'Burned ground'), row('#e6e3db', 'Structure standing'), row('#2a211e', 'Structure recorded destroyed')),
        h('div', { class: 'legend-note', text: v.model ? 'Each structure takes the figure of its unit of at least five structures; the model gives no figure for a single building here.' : 'Structure outcomes are the CAL FIRE inspection record, shown once the modelled fire arrives.' })];
    } else if (v.layer === 1) {
      kids = [h('div', { class: 'legend-title', text: 'When the fire arrived' }), rampBar(7, 1), h('div', { class: 'legend-scale' }, h('span', { text: 'first 3 h' }), h('span', { text: '' }), h('span', { text: 'after 18 h' })),
        h('div', { class: 'legend-note', text: 'Three-hour bands from the ignition at 06:20, up to the time on the clock.' })];
    } else if (v.layer === 2) {
      const cls = [['GR', '#b0a468'], ['GS', '#8e8e5c'], ['SH', '#687852'], ['TU', '#3a6042'], ['TL', '#2c5046'], [91, '#96928c'], [93, '#aaa076'], [98, '#3e5c76']];
      kids = [h('div', { class: 'legend-title', text: 'Fuel type' }), h('div', { class: 'legend-classes' }, cls.map(([k, c]) => row(c, FUEL_NAMES[k]))),
        h('div', { class: 'legend-note', text: 'LANDFIRE 2016 fuel models, grouped. Farmland, water, bare ground and large built-up areas do not burn in the model.' })];
    } else {
      kids = [h('div', { class: 'legend-title', text: 'Perimeters mapped during the fire' }),
        h('div', { class: 'legend-classes' }, this.app.stages.map((s, k) => row(`var(--wildfire-${Math.max(1, 6 - Math.round(k * 1.6))})`, `By ${s.label}`))),
        h('div', { class: 'legend-note', text: 'From the national archive of fire perimeters. The modelled front is drawn over them.' })];
    }
    el.replaceChildren(...kids.flat());
    el.hidden = false;
  }

  // ================================================================ left rail
  renderLeft() {
    const app = this.app, s = app.scenario, body = $('#left-body');
    body.replaceChildren();
    const list = h('div', { class: 'opts', role: 'radiogroup', 'aria-label': 'Event' });
    for (const [id, t] of Object.entries(EVENTS)) {
      const on = s.preset === id;
      list.append(h('button', { class: 'opt', type: 'button', role: 'radio', 'aria-checked': String(on), on: { click: () => app.applyPreset(id) } },
        h('span', { class: 'opt-dot' }), h('span', { class: 'opt-top' }, h('span', { class: 'opt-name', text: t.name }), h('span', { class: 'tag', text: t.tag })),
        on ? h('span', { class: 'opt-note', text: t.note }) : null));
    }
    if (s.preset === 'custom') list.append(h('div', { class: 'opt', role: 'radio', 'aria-checked': 'true' }, h('span', { class: 'opt-dot' }), h('span', { class: 'opt-top' }, h('span', { class: 'opt-name', text: 'Your own conditions' }), h('span', { class: 'tag', text: 'What-if' })),
      h('span', { class: 'opt-note', text: 'A what-if run extrapolates from a model calibrated on one fire.' })));
    body.append(sec('Event', null, list));

    body.append(sec('Weather and fuel', 'the run restarts on release',
      slider({ label: 'Wind speed', min: 5, max: 60, step: 1, value: s.windMph, fmt: (v) => `${v} mph`, ticks: [[18, 'ignition'], [37, 'replay']], onCommit: (v) => app.setScenario({ windMph: v }),
        hint: 'Sustained wind at 20 ft on the ridges through the morning. The station at Jarbo Gap recorded 18 to 32 mph with gusts of 40 to 52.' }),
      slider({ label: 'Wind from', min: 0, max: 355, step: 5, value: s.windFrom, fmt: (v) => `${String(v).padStart(3, '0')}° ${compass(v)}`, onCommit: (v) => app.setScenario({ windFrom: v }) }),
      slider({ label: 'Fine dead fuel moisture', min: 3, max: 16, step: 1, value: Math.round(s.d1 * 100), fmt: (v) => `${v}%`, ticks: [[4, 'replay'], [12, 'after rain']], onCommit: (v) => app.setScenario({ d1: v / 100 }),
        hint: 'Moisture of twigs, needles and cured grass. Heavier dead fuel follows it; live fuel is left as it was in November 2018.' })));

    const sevOpts = [['own', `As the Camp Fire (${Math.round(app.ex.ownPct)}th percentile)`], ...app.ex.sevPct.map((p) => [String(p), `${p}th percentile of fires`])];
    const sel = h('select', { 'aria-label': 'Fire severity for the loss tables', on: { change: (e) => app.setLossOptions({ severity: e.target.value }) } }, sevOpts.map(([v, label]) => h('option', { value: v, text: label, selected: String(s.severity) === v })));
    body.append(sec('Housing stock', 'updates at once',
      slider({ label: 'Homes hardened', min: 0, max: 100, step: 5, value: Math.round(s.hardened * 100), fmt: (v) => `${v}%`, onInput: (v) => app.setLossOptions({ hardened: v / 100 }),
        hint: 'Share of structures given the mitigation the inspection record supports: built to the 2008 code, enclosed eaves, fine vent mesh, no wood roof.' }),
      field('Severity where the fire arrives', sel, 'Your assumption, not an output of the spread model: how destructive the fire is once it reaches a neighbourhood, against the 351 fires behind the loss model.')));

    const items = h('div', { class: 'list' });
    if (!s.breaks.length) items.append(h('div', { class: 'hint', text: 'No fuel break. Draw a line across the path of the fire to see what it holds and what jumps it.' }));
    s.breaks.forEach((b, k) => items.append(h('div', { class: 'list-item' }, h('div', { class: 'list-item-top' }, h('span', { text: `Fuel break ${k + 1} · ${(b.lengthM / 1000).toFixed(1)} km` }),
      h('button', { class: 'link-btn', type: 'button', text: 'Remove', on: { click: () => app.removeBreak(k) } })))));
    body.append(sec('Fuel break', 'illustrative', items,
      h('div', { class: 'row-2' }, h('button', { class: 'btn small', type: 'button', text: 'Draw a fuel break', on: { click: () => app.startDraw() } }),
        s.breaks.length ? h('button', { class: 'btn small quiet', type: 'button', text: 'Remove all', on: { click: () => app.clearBreaks() } }) : null),
      h('div', { class: 'sec-note', text: 'A strip 150 m wide with no fuel. The flames stop at it; embers can cross it. The line is illustrative, not a surveyed or planned alignment.' })));

    body.append(h('section', { class: 'sec' }, h('div', { class: 'sec-note' }, 'The spread model decides where the fire goes and when. The loss tables decide what is lost where it arrives. ',
      h('button', { class: 'link-btn', type: 'button', text: 'Model notes', on: { click: () => this.openNotes() } }))));
  }

  // ================================================================ tabs
  _buildTabs() {
    const tabs = [['scenario', 'Scenario'], ['insurance', 'Insurance'], ['lending', 'Lending'], ['place', 'Place'], ['compare', 'Compare']];
    const bar = $('#tabs'), body = $('#right-body');
    this.panels = {}; this.tabBtns = {};
    for (const [k, label] of tabs) {
      const b = h('button', { class: `tab${k === 'scenario' ? ' only-narrow' : ''}`, role: 'tab', type: 'button', 'aria-selected': String(k === this.tab), text: label, on: { click: () => this.showTab(k) } });
      bar.append(b); this.tabBtns[k] = b;
      if (k === 'scenario') continue;
      const p = h('div', { class: 'tabpanel', role: 'tabpanel', hidden: k !== this.tab });
      body.append(p); this.panels[k] = p;
    }
    this.pinCount = h('span', { class: 'count', hidden: true });
    this.tabBtns.compare.append(this.pinCount);
    this._buildInsurance();
    this._buildLending();
    this.renderPlace();
    this.renderCompare();
    addEventListener('resize', () => { if (innerWidth > 1140 && $('#app').dataset.mtab === 'scenario') this.showTab(this.tab); });
  }
  showTab(k) {
    const appEl = $('#app');
    if (k === 'scenario') { appEl.dataset.mtab = 'scenario'; for (const [n, b] of Object.entries(this.tabBtns)) b.setAttribute('aria-selected', String(n === 'scenario')); return; }
    if (!this.panels[k]) k = 'insurance';
    appEl.dataset.mtab = 'panel';
    this.tab = k;
    for (const [n, b] of Object.entries(this.tabBtns)) b.setAttribute('aria-selected', String(n === k));
    for (const [n, p] of Object.entries(this.panels)) p.hidden = n !== k;
    if (k === 'place') this.renderPlace();
    if (k === 'compare') this.renderCompare();
    this.updatePanels(true);
  }
  _kpi(label, { hero = false, key = null } = {}) {
    const v = h('div', { class: 'kpi-value', text: '–' }), s = h('div', { class: 'kpi-sub', text: ' ' });
    return { el: h('div', { class: `kpi${hero ? ' hero' : ''}` }, h('div', { class: 'kpi-label' }, key ? h('i', { style: `background:${key}` }) : null, label), v, s), v, s };
  }

  // ---------------------------------------------------------------- insurance
  _buildInsurance() {
    const I = (this.I = {}), p = this.panels.insurance;
    I.exp = this._kpi('Structures expected destroyed', { hero: true, key: 'var(--loss)' });
    I.reached = this._kpi('Structures reached');
    I.rec = this._kpi('Recorded destroyed');
    I.loss = this._kpi('Expected structure loss', { key: 'var(--loss)' });
    I.value = this._kpi('Home value reached');
    I.area = this._kpi('Burned area');
    I.saved = this._kpi('Kept by hardening', { key: 'var(--gain)' });
    const c1 = h('div');
    I.chart = lineChart(c1, { height: 132, title: 'Structures expected destroyed over the event, with the recorded count', yFmt: (v) => fmtInt(v), xFmt: (t, tip) => clockLabel(t, !tip),
      series: [{ key: 'model', name: 'Expected, model', color: 'var(--series-1)', area: true }, { key: 'rec', name: 'Recorded in inspections', color: 'var(--series-2)' }] });
    const places = h('div');
    I.places = bandList(places, { label: 'Community', n: 'Expected', loss: 'Loss' }, (v) => fmtInt(v), (v) => (v > 0 ? fmtMoney(v) : '–'));
    I.note = h('div', { class: 'sec-note' });
    p.append(
      h('section', { class: 'sec' }, h('div', { class: 'kpis' }, I.exp.el, I.reached.el, I.rec.el, I.loss.el, I.value.el, I.area.el, I.saved.el)),
      sec('Structures destroyed over the event', 'count',
        h('div', { class: 'legend-row' }, h('span', { class: 'key' }, h('i', { style: 'background:var(--series-1)' }), 'Expected, model'), h('span', { class: 'key' }, h('i', { style: 'background:var(--series-2)' }), 'Recorded in inspections')), c1),
      sec('By community', 'structures expected destroyed', places),
      h('section', { class: 'sec' }, I.note));
  }

  // ---------------------------------------------------------------- lending
  _buildLending() {
    const L = (this.L = {}), p = this.panels.lending, app = this.app;
    L.title = h('b'); L.badge = h('span', { class: 'tag' }); L.desc = h('div', { class: 'sec-note' });
    L.own = h('button', { class: 'btn small', type: 'button', text: 'Use your own book', on: { click: () => this.openOwnBook() } });
    L.back = h('button', { class: 'btn small quiet', type: 'button', text: 'Back to the sample', hidden: true, on: { click: () => app.useSampleBook() } });
    L.dl = h('button', { class: 'btn small quiet', type: 'button', text: 'Download results', on: { click: () => download('firetwin_book.csv', app.bookCSV()) } });
    L.lost = this._kpi('Homes expected lost', { hero: true, key: 'var(--loss)' });
    L.n = this._kpi('Loans');
    L.reached = this._kpi('Homes reached by the fire');
    L.atRisk = this._kpi('Balance behind homes expected lost', { key: 'var(--loss)' });
    L.loss = this._kpi('Expected structure loss');
    L.upb = this._kpi('Unpaid balance');
    L.value = this._kpi('Structure value');
    const c = h('div');
    L.chart = lineChart(c, { height: 120, title: 'Homes in the book expected lost over the event', yFmt: (v) => (v < 10 ? v.toFixed(1) : fmtInt(v)), xFmt: (t, tip) => clockLabel(t, !tip), series: [{ key: 'lost', name: 'Homes expected lost', color: 'var(--series-1)', area: true }] });
    L.top = h('div', { class: 'table-wrap' });
    L.foot = h('div', { class: 'sec-note' });
    p.append(
      h('section', { class: 'sec' }, h('div', { class: 'book-head' }, h('div', { class: 'book-title' }, L.title, L.badge), L.desc, h('div', { class: 'row-wrap' }, L.own, L.back, L.dl))),
      h('section', { class: 'sec' }, h('div', { class: 'kpis' }, L.lost.el, L.n.el, L.reached.el, L.atRisk.el, L.loss.el, L.upb.el, L.value.el)),
      sec('Homes expected lost over the event', 'count', c),
      sec('Largest expected losses', 'select a row to fly there', L.top),
      h('section', { class: 'sec' }, L.foot));
  }

  onBook() {
    const L = this.L, b = this.app.book;
    L.title.textContent = b.name;
    L.badge.textContent = b.synthetic ? 'Synthetic' : 'Your file';
    L.desc.textContent = b.synthetic
      ? '600 homes drawn from the inspected residential structures, each valued at the average structure value of its neighbourhood in the public inventory, with a synthetic loan at 55 to 90% of that value. No real borrowers or balances.'
      : `${fmtInt(b.rows.length)} rows read in this browser. ${b.outside ? `${fmtInt(b.outside)} outside the area with a loss table. ` : ''}${b.skipped ? `${fmtInt(b.skipped)} could not be read. ` : ''}Nothing was uploaded.`;
    L.back.hidden = b.synthetic;
    this.updatePanels(true);
  }

  // ---------------------------------------------------------------- per-frame and per-change updates
  frame(now) {
    const app = this.app;
    const playing = app.playing;
    if (playing !== this._playing) {
      this._playing = playing;
      $('#ico-play').toggleAttribute('hidden', playing); $('#ico-pause').toggleAttribute('hidden', !playing);
      $('#btn-play').setAttribute('aria-label', playing ? 'Pause' : 'Run');
    }
    const clock = clockLabel(app.t);
    if (clock !== this._clock) { this._clock = clock; $('#clock').firstChild.nodeValue = clock; }
    const el = Math.floor(app.t), sub = app.busy ? 'Computing the spread…' : app.t >= app.end ? 'End of the run' : playing ? `${Math.floor(el / 60)} h ${String(el % 60).padStart(2, '0')} min after ignition` : 'Paused';
    if (sub !== this._sub) { this._sub = sub; $('#clock-sub').textContent = sub; }
    this.timeline.update(app.t);
    if (now - this._last > 0.22 || this._dirty) { this._last = now; this._dirty = false; this.updatePanels(false); }
  }
  markDirty() { this._dirty = true; }

  onRun() {
    const app = this.app;
    this.timeline.setRun({ end: app.end, areaAt: app.areaAt, stages: app.stages.map((s) => ({ t: s.minutes, km2: s.km2, label: s.label })), record: app.record });
    this.updateChips();
    this._series = null;
    this.updatePanels(true);
    if (this.tab === 'place') this.renderPlace();
  }
  onLossOptions() { this._series = null; this.updatePanels(true); if (this.tab === 'place') this.renderPlace(); }

  updateChips() {
    const app = this.app, s = app.scenario, ev = EVENTS[s.preset];
    const chips = [h('span', { class: 'chip' }, h('i'), h('b', { text: ev ? ev.name.split(',')[0] : 'Your own conditions' }), h('span', { text: ev ? ev.tag.toLowerCase() : 'what-if' })),
      h('span', { class: 'chip' }, h('b', { text: `${s.windMph} mph` }), h('span', { text: `from the ${compass(s.windFrom)}` }))];
    if (s.breaks.length) chips.push(h('span', { class: 'chip' }, h('b', { text: `${s.breaks.length} fuel break${s.breaks.length > 1 ? 's' : ''}` })));
    if (s.hardened > 0) chips.push(h('span', { class: 'chip' }, h('b', { text: pct(s.hardened) }), h('span', { text: 'hardened' })));
    $('#chips').replaceChildren(...chips);
  }

  updatePanels(force) {
    const app = this.app;
    if (!app.acc) return;
    const t = app.t, tot = app.totals(t), S = app.ex.S;
    if (this.tab === 'insurance') {
      const I = this.I, asBuilt = app.totalsAsBuilt(t);
      I.exp.v.textContent = fmtInt(tot.expected);
      I.exp.s.textContent = tot.reached ? `${pct1(tot.expected / tot.reached)} of the structures reached · ${app.scenario.severity === 'own' ? 'severity as the Camp Fire' : `severity at the ${app.scenario.severity}th percentile`}` : 'The fire has not reached a structure yet';
      I.reached.v.textContent = fmtInt(tot.reached); I.reached.s.textContent = `of ${fmtInt(S.n)} inspected`;
      I.rec.v.textContent = fmtInt(tot.recorded); I.rec.s.textContent = 'in the inspection record, among those reached';
      I.loss.v.textContent = fmtMoney(tot.loss); I.loss.s.textContent = 'residential structure value';
      I.value.v.textContent = fmtMoney(tot.valueReached); I.value.s.textContent = `of ${fmtMoney(app.totalValue)} in the inventory`;
      I.area.v.textContent = fmtAcres(app.areaAt(t)); I.area.s.textContent = `${(app.areaAt(t)).toFixed(0)} km²`;
      const kept = asBuilt.expected - tot.expected;
      I.saved.v.textContent = app.scenario.hardened > 0 ? fmtInt(kept) : '–';
      I.saved.s.textContent = app.scenario.hardened > 0 ? `structures, and ${fmtMoney(asBuilt.loss - tot.loss)}, against the stock as built` : 'move the hardening slider to see';
      if (force || !this._series) {
        this._series = app.series();
        I.note.textContent = `Expected losses use the product's wildfire model, summed to ${fmtInt(app.ex.units.length)} units of at least five structures, at ${app.scenario.severity === 'own' ? "the Camp Fire's own fitted severity (in-sample)" : `the ${app.scenario.severity}th percentile of fire severity`}. A unit's loss is counted in as the modelled fire reaches its structures. Dollar loss is the expected share destroyed times the residential structure value of the unit in the public inventory; a destroyed structure is taken as a loss of its full structure value, and land is not valued.`;
      }
      I.chart.update({ model: this._series.map((r) => [r.t, r.expected]), rec: this._series.map((r) => [r.t, r.recorded]) }, 0, app.end, t);
      if (force || !this._tp || Math.abs(t - this._tp) > 4) {
        this._tp = t;
        I.places.update(app.places(t).filter((r) => r.n > 0).map((r) => ({ label: r.place, n: r.expected, loss: r.loss })));
      }
    } else if (this.tab === 'lending') {
      const L = this.L, b = app.bookTotals(t);
      L.lost.v.textContent = b.lost < 10 ? b.lost.toFixed(1) : fmtInt(b.lost);
      L.lost.s.textContent = b.reached ? `of ${fmtInt(b.reached)} reached · ${pct1(b.lost / b.loans)} of the book` : 'The fire has not reached a home in the book yet';
      L.n.v.textContent = fmtInt(b.loans); L.n.s.textContent = b.loans ? `${fmtMoney(b.upb / b.loans)} average balance` : ' ';
      L.reached.v.textContent = fmtInt(b.reached); L.reached.s.textContent = `${fmtMoney(b.reachedBalance)} of balance`;
      L.atRisk.v.textContent = fmtMoney(b.atRisk); L.atRisk.s.textContent = b.upb ? `${pct1(b.atRisk / b.upb)} of the unpaid balance` : 'no balance column';
      L.loss.v.textContent = fmtMoney(b.loss); L.loss.s.textContent = 'structure value in homes expected lost';
      L.upb.v.textContent = fmtMoney(b.upb); L.upb.s.textContent = 'current balance of the loans';
      L.value.v.textContent = fmtMoney(b.value); L.value.s.textContent = 'structure value, land not included';
      if (force || !this._bseries) this._bseries = app.bookSeries();
      L.chart.update({ lost: this._bseries.map((r) => [r.t, r.lost]) }, 0, app.end, t);
      if (force || !this._tb || Math.abs(t - this._tb) > 6) {
        this._tb = t;
        if (!b.top.length) L.top.replaceChildren(h('div', { class: 'hint', text: 'No home in the book has been reached so far.' }));
        else table(L.top, [{ key: 'id', label: 'Loan' }, { key: 'place', label: 'Place', text: true }, { key: 'p', label: 'Chance lost', fmt: (v) => pct(v) }, { key: 'loss', label: 'Expected loss', fmt: (v) => fmtMoney(v) }, { key: 'balance', label: 'Balance', fmt: (v) => fmtMoney(v) }],
          b.top, (r) => app.scene.flyTo(r.x, r.y, 6));
        L.foot.textContent = 'A home in a wildfire is lost or it is not, so the book is read in expectation: the chance each home is lost, from the loss table of its neighbourhood, times its structure value and its balance. Loan-to-value after the event is not shown, because land value is not modelled and an average over all-or-nothing outcomes would mislead.';
      }
    }
  }
  onBookChange() { this._bseries = null; this._tb = null; }

  // ---------------------------------------------------------------- place
  renderPlace() {
    const p = this.panels.place, app = this.app, sel = app.selection;
    p.replaceChildren();
    if (!sel) {
      p.append(h('section', { class: 'sec' }, h('div', { class: 'hint' }, h('strong', { text: 'Select any point' }), ' in the view to see when the fire arrives there, the fuel it burns, and the loss table of the nearest group of structures. Hover for a quick read-out.')));
      return;
    }
    const facts = h('dl', { class: 'facts' });
    const add = (dl, k, v) => dl.append(h('dt', { text: k }), h('dd', { text: v }));
    add(facts, 'Fire arrives', Number.isFinite(sel.arrival) ? clockLabel(sel.arrival) : 'Not in this run');
    add(facts, 'Fuel', sel.fuelName);
    add(facts, 'Fire type', sel.kindName);
    add(facts, 'Elevation', `${fmtInt(sel.elev)} m`);
    add(facts, 'Mapped in the real fire', sel.stage ? `By ${app.stages[sel.stage - 1].label}` : 'Outside the final perimeter');
    p.append(h('section', { class: 'sec' }, h('div', { class: 'sec-head' }, h('span', { class: 'book-title' }, h('b', { text: sel.place })), h('button', { class: 'link-btn', type: 'button', text: 'Clear', on: { click: () => app.select(null) } })),
      h('div', { class: 'sec-note', text: `${sel.lat.toFixed(4)}° N, ${Math.abs(sel.lon).toFixed(4)}° W` }), facts));
    if (sel.unit) {
      const u = sel.unit, dl = h('dl', { class: 'facts' });
      add(dl, 'Structures inspected', fmtInt(u.n));
      add(dl, 'Recorded destroyed', `${fmtInt(u.obs)} (${pct(u.obs / u.n)})`);
      add(dl, 'Expected destroyed, as built', `${u.expBase.toFixed(1)} (${pct(u.expBase / u.n)})`);
      add(dl, 'Expected destroyed, hardened', `${u.expHard.toFixed(1)} (${pct(u.expHard / u.n)})`);
      add(dl, 'Residential structure value', u.value == null ? 'Too few inventory records' : fmtMoney(u.value));
      add(dl, 'Reached in this run', `${pct(sel.reachedShare)} of its structures`);
      p.append(sec('Nearest group of structures', u.level === 0 ? '250 m cell' : u.level === 1 ? '1 km block' : 'wider unit', dl,
        h('div', { class: 'sec-note', text: 'Figures are for the group, at the severity chosen in the scenario. The model gives no figure for a single building here.' })));
    } else p.append(h('section', { class: 'sec' }, h('div', { class: 'hint', text: 'No inspected structures within 400 m, so there is no loss table here.' })));
  }

  // ---------------------------------------------------------------- compare
  renderCompare() {
    const app = this.app, p = this.panels.compare, pins = app.pins;
    this.pinCount.hidden = !pins.length; this.pinCount.textContent = String(pins.length);
    p.replaceChildren();
    p.append(h('section', { class: 'sec' },
      h('div', { class: 'hint', text: 'Pin the run on screen, change the scenario, and pin again. Each later run is measured against run A.' }),
      h('div', { class: 'row-wrap' },
        h('button', { class: 'btn small solid', type: 'button', text: 'Pin this run', on: { click: () => app.pin() } }),
        h('button', { class: 'btn small', type: 'button', text: 'Run the three hardening cases', on: { click: () => app.pinHardeningCases() } }))));
    if (!pins.length) { p.append(h('section', { class: 'sec' }, h('div', { class: 'hint' }, h('strong', { text: 'Nothing pinned yet.' }), ' The three hardening cases compare the stock as built with half and all of it hardened, for the fire on screen at the end of the run.'))); return; }
    const letter = (k) => 'ABCD'[k], base = pins[0];
    const runs = h('div', { class: 'runs' }, pins.map((q, k) => h('div', { class: 'run' }, h('span', { class: 'pin-key', text: letter(k) }),
      h('div', {}, h('div', { class: 'run-name', text: q.event }), h('div', { class: 'run-sub', text: `${q.detail}. At ${q.clock}.${k === 0 && pins.length > 1 ? ' Baseline.' : ''}` })),
      h('button', { class: 'link-btn', type: 'button', text: 'Remove', 'aria-label': `Remove run ${letter(k)}`, on: { click: () => app.removePin(q.id) } }))));
    const rows = [
      { label: 'Burned area, acres', v: (q) => q.acres, f: fmtInt },
      { label: 'Structures reached', v: (q) => q.reached, f: fmtInt },
      { label: 'Structures expected destroyed', v: (q) => q.expected, f: fmtInt },
      { label: 'Expected structure loss', v: (q) => q.loss, f: fmtMoney },
      { label: 'Book: homes expected lost', v: (q) => q.book.lost, f: (v) => v.toFixed(1), eps: 0.05 },
      { label: 'Book: balance behind them', v: (q) => q.book.atRisk, f: fmtMoney },
    ];
    const t = h('table', { class: 'cmp' });
    t.append(h('thead', {}, h('tr', {}, h('th', {}), pins.map((q, k) => h('th', {}, h('span', { class: 'pin-key', text: letter(k) }))))));
    const tb = h('tbody');
    for (const r of rows) tb.append(h('tr', {}, h('td', { text: r.label }), pins.map((q, k) => {
      const v = r.v(q), d = v - r.v(base);
      const dEl = k === 0 ? null : Math.abs(d) < (r.eps ?? 0.5) ? h('span', { class: 'd', text: 'no change' }) : h('span', { class: `d ${d < 0 ? 'down' : 'up'}` }, h('i'), `${d < 0 ? '−' : '+'}${r.f(Math.abs(d))}`);
      return h('td', {}, h('span', { class: 'v', text: r.f(v) }), dEl);
    })));
    t.append(tb);
    p.append(h('section', { class: 'sec' }, runs), h('section', { class: 'sec' },
      pins.length > 1 ? h('div', { class: 'sec-head' }, h('span', { class: 'sec-title', text: 'Side by side' }), h('span', { class: 'sec-sub', text: 'change against run A' })) : null,
      h('div', { class: 'table-wrap' }, t),
      h('div', { class: 'row-wrap' }, h('button', { class: 'btn small', type: 'button', text: 'Export CSV', on: { click: () => download('firetwin_comparison.csv', app.pinsCSV()) } }),
        h('button', { class: 'btn small quiet', type: 'button', text: 'Clear all', on: { click: () => app.clearPins() } })),
      h('div', { class: 'sec-note', text: `Each run is read at the moment it was pinned.${pins.some((q) => q.book.synthetic) ? ' Book figures are for the synthetic sample book.' : ''} Up to four runs are kept; they are not saved when the page closes.` })));
  }

  // ================================================================ model notes
  openNotes() {
    this._closeMenu();
    const body = $('#notes-body'), app = this.app, meta = app.data.meta, F = app.baseFit, T = meta.product.totals;
    if (!body.children.length) {
      const nsec = (title, ...kids) => h('section', { class: 'note-sec' }, h('h3', { text: title }), ...kids);
      const para = (t) => h('p', { text: t });
      const tile = (label, value, sub) => h('div', { class: 'kpi' }, h('div', { class: 'kpi-label', text: label }), h('div', { class: 'kpi-value', text: value }), h('div', { class: 'kpi-sub', text: sub }));
      const tab = (cols, rows) => { const w = h('div', { class: 'table-wrap' }); table(w, cols, rows); return w; };
      const end = F.end;
      body.append(
        nsec('What is modelled',
          para('FireTwin joins two models. A fire-spread model on a 60 m grid decides where the fire goes and when. The wildfire loss model behind the Entanglix product decides what share of structures is destroyed where the fire arrives. The first is physics with a few calibrated settings; the second is fitted to post-fire inspections.'),
          para('Spread: surface fire after Rothermel with the 40 standard fuel models, slope from the terrain and wind reduced under the canopy; crown fire after Van Wagner and Rothermel as combined by Scott and Reinhardt; elliptical fire shapes; arrival times by minimum travel time over the grid. Spotting is explicit: a cell that torches, crowns or holds buildings may throw one ember downwind, which lands after its flight and a set-up delay and lights the cell if it holds fuel. Ember draws are fixed by the cell and a seed, so a run repeats exactly.')),
        nsec('The record used',
          tab([{ key: 'clock', label: '8 Nov' }, { key: 'what', label: 'What is documented', text: true }], meta.record.timeline),
          para(`Wind: the ${meta.record.wind.station} recorded ${meta.record.wind.at_0400.sustained_mph} mph sustained and ${meta.record.wind.at_0400.gust_mph} mph gusts at 04:00, and ${meta.record.wind.at_ignition.sustained_mph} mph from the ${meta.record.wind.at_ignition.from} with ${meta.record.wind.at_ignition.gust_mph} mph gusts at ignition, at ${meta.record.wind.relative_humidity_pct}% relative humidity. Times and winds were read from the compiled timeline in the Wikipedia article on the fire, which cites the two NIST case studies and the National Weather Service assessment listed below.`)),
        nsec('How well the base run fits',
          h('div', { class: 'kpis' },
            tile('Overlap at 17:54 on 8 Nov', F.stages[0].sorensen.toFixed(2), 'Sørensen index against the mapped perimeter; 1 is a perfect match'),
            tile('Burned area at 17:54', `${F.stages[0].modelKm2 > F.stages[0].observedKm2 ? '+' : '−'}${Math.abs(Math.round((F.stages[0].modelKm2 / F.stages[0].observedKm2 - 1) * 100))}%`, `${fmtAcres(F.stages[0].modelKm2)} against ${fmtAcres(F.stages[0].observedKm2)} mapped`),
            tile('First fire in eastern Paradise', clockLabel(F.paradiseFirst, true), 'the record has spot fires from 07:44'),
            tile('Structures reached by 17:54', fmtInt(F.reached[0]), `${fmtInt(meta.stages[0].structures)} lie inside the mapped perimeter`)),
          tab([{ key: 'label', label: 'Mapped perimeter', text: true }, { key: 'obs', label: 'Mapped' }, { key: 'model', label: 'Model' }, { key: 's', label: 'Overlap' }, { key: 'str', label: 'Structures: model / mapped' }],
            F.stages.map((s, k) => ({ label: s.label, obs: fmtAcres(s.observedKm2), model: fmtAcres(s.modelKm2), s: s.sorensen.toFixed(2), str: `${fmtInt(F.reached[k])} / ${fmtInt(meta.stages[k].structures)}` }))),
          para(`In the base run the first structures near Concow are reached at ${clockLabel(F.concowFirst, true)} (the record has buildings burning by 07:25), half of the structures in eastern Paradise by ${clockLabel(F.paradiseEastHalf, true)} (the main front is recorded at the town's edge at 08:30), and upper Magalia is under-reached: by the end of the run at ${clockLabel(end)} the model has reached ${fmtInt(F.reachedEnd)} of the ${fmtInt(T.n)} inspected structures.`),
          para('The base run is calibrated to this one fire. A what-if run extrapolates from it: read the direction and rough size of a change, not a forecast.')),
        nsec('Settings fitted to this fire',
          tab([{ key: 'k', label: 'Setting', text: true }, { key: 'v', label: 'Value' }, { key: 'w', label: 'Why', text: true }], [
            { k: 'Morning wind', v: `${DEFAULTS.windMph} mph from ${DEFAULTS.windFrom}°`, w: 'Set inside the recorded band (32 to 35 mph sustained, gusts 40 to 52) and to the north-east' },
            { k: 'Wind after 13:00', v: `${Math.round(DEFAULTS.easeFactor * 100)}% of the morning wind`, w: 'The record says the wind slackened at about 13:00; the share is fitted' },
            { k: 'Wind on the valley floor', v: `${Math.round(DEFAULTS.valleyFactor * 100)}% below ${DEFAULTS.valleyLowM} m, full above ${DEFAULTS.valleyHighM} m`, w: 'A gap wind eases away from the canyon; fitted to the mapped perimeters' },
            { k: 'Ember distance', v: `median ${(DEFAULTS.spotMedianM / 1000).toFixed(1)} km at ${DEFAULTS.spotRefMph} mph`, w: 'Fitted to the arrival at Concow and Paradise' },
            { k: 'Ember scatter', v: `${DEFAULTS.spotLateralDeg}° either side`, w: 'Fitted to the width of the mapped burn' },
            { k: 'Embers that light', v: `${Math.round(DEFAULTS.spotProb * 100)}% of source cells`, w: 'Fitted with the two above' },
            { k: 'Set-up delay', v: `${DEFAULTS.spotDelayMin} min`, w: 'From landing to a spreading fire' },
          ]),
          para('Not fitted: the fuel models, the terrain, the spread equations, the fuel moistures (fine dead fuel 4%, live woody 70%), and the loss tables.')),
        nsec('What is at stake',
          h('div', { class: 'kpis' },
            tile('Inspected structures', fmtInt(T.n), 'CAL FIRE damage inspections'),
            tile('Recorded destroyed', fmtInt(T.obs_destroyed), 'destroyed, over 50% damage'),
            tile('Expected, as built', fmtInt(T.exp_base), "at the Camp Fire's own severity"),
            tile('Expected, hardened', fmtInt(T.exp_hardened), 'supported credits only')),
          para(`Loss tables come from the product's wildfire model, fitted to ${fmtInt(83900)} inspected structures in 351 fires. For the Camp Fire it is evaluated for every inspected structure and summed to ${fmtInt(T.units)} units of at least five structures: ${fmtInt(T.cells_250m)} cells of 250 m and ${fmtInt(T.coarser_units)} wider units for scattered structures. No coefficient and no figure for a single building is in this page. With every unit reached, the tables give ${fmtInt(T.units_exp_base)} destroyed as built against ${fmtInt(T.units_obs_destroyed)} recorded: that agreement is in-sample, because the severity of this fire was fitted to these inspections.`),
          para(`Severity is your assumption. The default is the Camp Fire's own fitted effect, which sits at the ${Math.round(meta.product.own_effect_pct)}th percentile of the fires in the model; other settings re-read the tables at another percentile. The spread model does not set it: there is no validated link from flame length to the share of homes lost.`),
          para("Hardening applies only the mitigation the inspection record supports: built 2008 or later (Chapter 7A), enclosed eaves, vent mesh of 1/8 inch or finer, and no wood roof. A credit is applied only where it lowers a structure\u2019s modelled probability; siding, windows, decks and fences earn nothing because the record does not support them."),
          para(`Dollar loss is the expected share destroyed times the residential structure value of the unit in the National Structure Inventory (August 2025 price level, ${fmtMoney(app.totalValue)} in all). A unit with fewer than five inventory records carries no value, a destroyed structure is taken as a loss of its full structure value, and land is not valued.`)),
        nsec('Limits',
          h('ul', {}, [
            'Wind is one speed and direction for the whole area, eased by elevation and after 13:00. Real canyon winds turn and gust.',
            'Suppression is not modelled. The real fire was held by crews, aircraft and, on 21 November, rain.',
            'House-to-house fire is not a separate process: buildings burn as the fuel model of their cell and act as ember sources.',
            'Developed cells take the fuel of their surroundings where at least a third of the neighbourhood burns; farmland, water and large built-up areas do not burn.',
            'Fuels are the 2016 map, read at 60 m. Structures are drawn larger than life and relief at 1.7 times its height.',
            'Structure outcomes shown in the view are the public inspection record. Positions are shown without addresses, owners or parcel numbers.',
          ].map((t) => h('li', { text: t })))),
        nsec('Sources', h('ul', {}, meta.sources.map((s) => h('li', {}, h('a', { href: s.url, target: '_blank', rel: 'noopener noreferrer', text: s.name }))))));
    }
    $('#scrim').hidden = false; $('#notes').hidden = false;
    $('#notes-close').focus();
  }

  // ================================================================ your own book
  openOwnBook() {
    const app = this.app, dlg = $('#own-book');
    const file = h('input', { type: 'file', accept: '.csv,text/csv,text/plain', hidden: true });
    const err = h('div', { class: 'form-error', role: 'alert', hidden: true });
    file.addEventListener('change', async () => {
      const f = file.files[0];
      if (!f) return;
      err.hidden = true;
      try { app.useOwnBook(await f.text(), f.name); this.closeOverlays(); } catch (e) { err.textContent = e.message; err.hidden = false; file.value = ''; }
    });
    dlg.replaceChildren(
      h('h2', { id: 'own-book-title', text: 'Use your own book' }),
      h('p', { text: 'Score your own loans or policies against the fire on screen: whether each home is reached, the chance it is lost, and the value and balance behind it.' }),
      h('div', { class: 'assure' }, icon('<path d="M8 1.8 13 3.6v4.1c0 3-2 5.3-5 6.5-3-1.2-5-3.5-5-6.5V3.6Z" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/><path d="M5.7 8.1l1.700 1.700 3-3.300" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>'),
        h('div', { text: 'The file is read by this page, in your browser. Nothing is uploaded, sent or stored, and it is gone when you close or reload the tab.' })),
      h('p', {}, 'A CSV with the columns ', h('code', { text: 'latitude' }), ', ', h('code', { text: 'longitude' }), ' and ', h('code', { text: 'value' }), ', and optionally ', h('code', { text: 'balance' }), ' and ', h('code', { text: 'id' }),
        '. The loss tables cover the neighbourhoods inspected after the Camp Fire: rows more than 400 m from an inspected group of structures, and rows that cannot be read, are skipped and counted. Up to 20,000 rows.'),
      err, file,
      h('div', { class: 'dialog-actions' },
        h('button', { class: 'btn solid', type: 'button', text: 'Choose a CSV file', on: { click: () => file.click() } }),
        h('button', { class: 'btn', type: 'button', text: 'Download a template', on: { click: () => download('firetwin_book_template.csv', BOOK_TEMPLATE) } }),
        h('button', { class: 'btn quiet', type: 'button', text: 'Cancel', on: { click: () => this.closeOverlays() } })));
    $('#scrim').hidden = false; dlg.hidden = false;
    dlg.querySelector('button').focus();
  }
  closeOverlays() { $('#scrim').hidden = true; $('#notes').hidden = true; $('#own-book').hidden = true; this._closeMenu(); }

  // ================================================================ drawing a fuel break
  showDraw(n) {
    const app = this.app, el = $('#draw-banner');
    if (n == null) { el.hidden = true; return; }
    el.replaceChildren(h('span', { text: n < 2 ? 'Click along the line of the fuel break. Two points or more.' : `${n} points. Add more, or finish.` }),
      h('button', { class: 'btn small solid', type: 'button', text: 'Finish', disabled: n < 2, on: { click: () => app.finishDraw() } }),
      h('button', { class: 'btn small', type: 'button', text: 'Undo', disabled: n < 1, on: { click: () => app.undoDraw() } }),
      h('button', { class: 'btn small quiet', type: 'button', text: 'Cancel', on: { click: () => app.cancelDraw() } }));
    el.hidden = false;
  }

  // ================================================================ keys and pointer
  _bindKeys() {
    addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === ' ') { this.app.togglePlay(); e.preventDefault(); }
      else if (e.key === 'r' || e.key === 'R') this.app.restart();
      else if (e.key === 'Escape') { if (this.app.drawing) this.app.cancelDraw(); else this.closeOverlays(); }
    });
  }
  _bindCanvas() {
    const app = this.app, cv = $('#view'), card = $('#hovercard');
    let down = null, last = 0;
    cv.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY }; app.scene.stopFly(); });
    cv.addEventListener('pointerup', (e) => {
      if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) { down = null; return; }
      down = null;
      const hit = app.scene.pick(e.clientX, e.clientY);
      if (!hit) return;
      if (app.drawing) app.addDrawPoint(hit); else { app.select(hit); this.showTab('place'); }
    });
    cv.addEventListener('pointermove', (e) => {
      const now = performance.now();
      if (now - last < 60 || e.buttons) { if (e.buttons) card.hidden = true; return; }
      last = now;
      const hit = app.scene.pick(e.clientX, e.clientY);
      if (!hit) { card.hidden = true; return; }
      const info = app.describe(hit);
      card.replaceChildren(h('div', { class: 'hovercard-title', text: info.place }),
        h('div', { class: 'hovercard-row' }, 'Fire arrives', h('b', { text: Number.isFinite(info.arrival) ? clockLabel(info.arrival) : 'Not in this run' })),
        h('div', { class: 'hovercard-row' }, 'Fuel', h('b', { text: info.fuelName })),
        info.unit ? h('div', { class: 'hovercard-row' }, 'Structures nearby', h('b', { text: `${fmtInt(info.unit.n)}, ${pct(info.unit.exp / info.unit.n)} expected lost` })) : null);
      card.hidden = false;
      const w = card.offsetWidth, hh = card.offsetHeight;
      card.style.left = `${Math.min(innerWidth - w - 8, e.clientX + 14)}px`; card.style.top = `${Math.max(8, Math.min(innerHeight - hh - 8, e.clientY + 14))}px`;
    });
    cv.addEventListener('pointerleave', () => { card.hidden = true; });
  }
}

export const fuelLabel = (code) => FUEL_NAMES[fuelGroup(code)] || 'Other';
