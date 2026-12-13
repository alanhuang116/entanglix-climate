// Interface of the finance and insurance edition: scenario rail, storm clock,
// lending and insurance views of the results, pinned-run comparison, view
// settings, model notes and the "use your own book" dialog.
// Application state and actions live in main.js; the model is untouched.
import { PRESETS, clockLabel, shortClock, WAVE_ALLOWANCE } from './scenarios.js';
import { RAMPS, HAZARD, cssGradient } from './ramps.js';
import { lineChart, scatterChart, curveChart, tableView } from './charts.js';
import { columnChart, bandList, splitBar } from './fincharts.js';
import { Timeline } from './timeline.js';
import { download, seriesCSV, portfolioCSV } from './exports.js';
import { bookStats, depthBands, parseBookCSV, TEMPLATE_CSV, MAX_ROWS } from './book.js';
import { pinsCSV, MAX_PINS } from './compare.js';

const $ = (s) => document.querySelector(s);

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

// ---------------------------------------------------------------- formats
export const fmtInt = v => Math.round(v).toLocaleString('en-US');
const moneyAbs = a => (a >= 999.95e6 ? `$${(a / 1e9).toFixed(2)}B` : a >= 1e6 ? `$${(a / 1e6).toFixed(1)}M` : a >= 1e3 ? `$${Math.round(a / 1e3)}K` : `$${Math.round(a)}`);
/** Short money for axis ticks: $500M, $1B, $1.5B. */
const axisMoney = v => (v <= 0 ? '0' : v >= 1e9 ? `$${+(v / 1e9).toFixed(2)}B` : v >= 1e6 ? `$${+(v / 1e6).toFixed(1)}M` : v >= 1e3 ? `$${Math.round(v / 1e3)}K` : `$${Math.round(v)}`);
export const fmtMoney = v => (v < 0 ? '−' : '') + moneyAbs(Math.abs(v));
const fmtM = (v, d = 2) => `${v.toFixed(d)} m`;
const pct = v => `${Math.round(v * 100)}%`;
const pct1 = v => `${(v * 100).toFixed(1)}%`;
const pct2 = v => `${(v * 100).toFixed(2)}%`;
/** Money for a difference: a little shorter than fmtMoney, so that it fits under a value. */
const deltaMoney = a => (a >= 999.5e6 ? `$${(a / 1e9).toFixed(2)}B` : a >= 99.95e6 ? `$${Math.round(a / 1e6)}M` : a >= 1e6 ? `$${(a / 1e6).toFixed(1)}M` : a >= 1e3 ? `$${Math.round(a / 1e3)}K` : `$${Math.round(a)}`);
const now = () => performance.now() / 1000;
const svg = (path, vb = '0 0 16 16') => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', vb); s.setAttribute('aria-hidden', 'true'); s.innerHTML = path; return s; };
const chev = () => { const s = svg('<path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>'); s.setAttribute('class', 'chev'); return s; };

// ---------------------------------------------------------------- small controls
function slider({ label, min, max, step, value, fmt, hint, ticks, onInput, onCommit }) {
  const val = h('span', { class: 'field-value' });
  const input = h('input', { type: 'range', min, max, step, 'aria-label': label });
  input.value = value;
  const paint = () => { input.style.setProperty('--p', `${((input.value - min) / (max - min)) * 100}%`); val.textContent = fmt(+input.value); };
  input.addEventListener('input', () => { paint(); onInput(+input.value); });
  if (onCommit) input.addEventListener('change', () => onCommit(+input.value));
  paint();
  const f = h('div', { class: 'field' }, h('div', { class: 'field-row' }, h('label', { class: 'field-label', text: label }), val), input);
  if (ticks) {
    const t = h('div', { class: 'ticks' });
    for (const [v, lab] of ticks) t.append(h('span', { style: `left:${((v - min) / (max - min)) * 100}%`, text: lab }));
    f.append(t);
  }
  if (hint) f.append(h('div', { class: 'field-hint', text: hint }));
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
  function set(v) { btns.forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === String(v)))); }
  e.set = set;
  return e;
}

function toggle(label, checked, onChange, title) {
  const input = h('input', { type: 'checkbox', 'aria-label': label });
  input.checked = checked;
  input.addEventListener('change', () => onChange(input.checked));
  return h('label', { class: 'switch-row', title }, h('span', { class: 'field-label', text: label }), h('span', { class: 'switch' }, input, h('span')));
}

function field(label, control, hint) {
  return h('div', { class: 'field' }, h('div', { class: 'field-row' }, h('span', { class: 'field-label', text: label })), control, hint ? h('div', { class: 'field-hint', text: hint }) : null);
}

/** tableView with the first column (and any column marked text) set in the text face, and optional row clicks. */
function table(host, columns, rows, onRow) {
  const t = tableView(host, columns, rows);
  for (const tr of t.tBodies[0].rows) columns.forEach((c, k) => { if (k === 0 || c.text) tr.cells[k]?.classList.add('text'); });
  if (onRow) [...t.tBodies[0].rows].forEach((tr, k) => { tr.classList.add('clickable'); tr.tabIndex = 0;
    tr.addEventListener('click', () => onRow(rows[k], k));
    tr.addEventListener('keydown', e => { if (e.key === 'Enter') onRow(rows[k], k); }); });
  return t;
}

// ---------------------------------------------------------------- wording
// Display names for the events in scenarios.js (the model file keeps its own).
const EVENT_TEXT = {
  michael: { name: 'Hurricane Michael', tag: 'Replay',
    note: '10 October 2018, as the USGS storm-tide sensor on the Mexico Beach pier recorded it: still water that peaked at 4.74 m NAVD88 at 12:39 CDT. The waves on top of it are not modelled.' },
  michaelwaves: { name: 'Michael with wave allowance', tag: 'Replay',
    note: 'The sensor record raised by 0.72 m at the peak, to the mean of seven marks surveyed in the town, which include the waves. Closer to the marks near the shore, too high where the flood ended.' },
  michaelslr: { name: 'Michael with sea level rise', tag: 'Climate',
    note: 'The same storm with 0.30 m of sea level rise added to the boundary: the NOAA 2022 intermediate projection for 2050 at Apalachicola.' },
  coastal100: { name: '1-in-100-year coastal flood', tag: 'Design',
    note: 'Peak still-water level of 3.23 m NAVD88, the highest FEMA base flood elevation mapped for an AE zone in the model area (10.6 ft), on a high tide.' },
  cloudburst: { name: '1-in-100-year cloudburst', tag: 'Design',
    note: '122 mm of rain in one hour, the NOAA Atlas 14 1% annual chance depth at Mexico Beach, with drainage at 25 mm/h.' },
  compound: { name: 'Compound surge and rain', tag: 'Design',
    note: 'An illustrative 2.3 m NAVD88 surge on a high tide with the 1-in-10-year six-hour rainfall (147 mm, NOAA Atlas 14).' },
};
const DEFENCE_TEXT = {
  none: { name: 'No defences', short: 'No defences', note: 'The shore as it was in the survey of May 2017.' },
  wall: { name: 'Raised dune', short: 'Raised dune',
    note: 'A dune raised to one crest along the whole beach, 55 m behind the water\'s edge. The canal mouth and the eastern outfall stay open. Illustrative alignment, not a surveyed one.' },
  tie: { name: 'Dune and canal gates', short: 'Dune and gates',
    note: 'The dune plus gates across the canal mouth and the eastern outfall, where water otherwise comes in behind the dune. Illustrative alignment, not a surveyed one.' },
};
const MARK_KIND = { edge: 'Edge of the flood', inside: 'Inside a building', outside: 'Outside wall, eyewitness', usgs: 'USGS mark' };
const MODES = [[0, 'Photo', 'Photoreal view'], [1, 'Depth', 'Water depth now'], [4, 'Peak', 'Peak depth so far'], [2, 'Speed', 'Flow speed'], [6, 'Damage', 'Building damage ratio']];
const SPEEDS = [[60, '60×', 'One simulated minute per second'], [300, '300×', 'Five simulated minutes per second'], [600, '600×', 'Ten simulated minutes per second'],
  [1200, '1200×', 'Twenty simulated minutes per second'], [Infinity, 'Max', 'As fast as your graphics card allows']];

export class UI {
  constructor(app) {
    this.app = app;
    this.tab = 'lending';
    this.open = new Set();
    this._t = {};
    this._buildTop();
    this._buildTransport();
    this._buildViewPopover();
    this.timeline = new Timeline($('#timeline'), app.sim, t => app.seek(t));
    this._buildTabs();
    this.renderLeft();
    this._bindKeys();
    this._bindCanvas();
    this.updateLegend();
    this.onScenario();
    this.onBook();
    this._last = 0;
  }

  // ================================================================ top bar
  _buildTop() {
    const app = this.app;
    $('#btn-notes').addEventListener('click', () => this.openNotes());
    $('#btn-share').addEventListener('click', () => app.share());
    $('#btn-export').addEventListener('click', e => this._menu(e.currentTarget, this._exportItems()));
    $('#btn-more').addEventListener('click', e => this._menu(e.currentTarget, [
      { label: 'Wind twin', sub: 'StormTwin: the wind field over the Panhandle', href: '../' },
      { label: 'Model notes', sub: 'What is solved, validation and limits', fn: () => this.openNotes() },
      { label: 'Share', sub: 'Copy a link to this scenario', fn: () => app.share() },
      'sep', ...this._exportItems(), 'sep',
      { label: 'Request access', href: '../../#contact' },
    ]));
    // white version by default, black as the alternative: same key and wording as the site
    const root = document.documentElement, btn = $('#btn-theme'), lab = $('#theme-label');
    const sync = () => {
      const light = root.dataset.theme !== 'dark', next = light ? 'black' : 'white';
      lab.textContent = light ? 'Black' : 'White';
      btn.setAttribute('aria-label', `Switch to the ${next} version`); btn.title = `Switch to the ${next} version`;
      // view settings follow the page; chips, legend and read-outs stay dark because they sit on the imagery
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
    const app = this.app, sim = app.sim, sc = sim.scenario;
    const slug = `stormtwin_surge_${app.state.preset}_${Math.round(sim.t / 60)}min`;
    return [
      { label: 'Book results', sub: 'CSV, one row per loan or property', fn: () => { const c = portfolioCSV(sim); if (c) download(`${slug}_book.csv`, c); else app.toast('The book has no results yet. Run the scenario first.'); } },
      { label: 'Scenario comparison', sub: app.pins.length ? `CSV, ${app.pins.length} pinned ${app.pins.length === 1 ? 'run' : 'runs'}` : 'Pin a run in the Compare tab first',
        fn: () => { if (app.pins.length) download('stormtwin_surge_comparison.csv', pinsCSV(app.pins)); else { this.showTab('compare'); app.toast('Pin a run first, then export the comparison.'); } } },
      { label: 'Time series', sub: 'CSV, every five simulated minutes', fn: () => download(`${slug}_series.csv`, seriesCSV(sim, t => clockLabel(sc, t))) },
      { label: 'Image', sub: 'PNG of the current view', fn: () => app.screenshot() },
    ];
  }

  _menu(anchor, items) {
    if (this._menuEl) { const same = this._menuAnchor === anchor; this._closeMenu(); if (same) return; }
    const r = anchor.getBoundingClientRect();
    const m = h('div', { class: 'menu', role: 'menu', style: `right:${Math.max(8, innerWidth - r.right)}px;top:${r.bottom + 6}px` });
    for (const it of items) {
      if (it === 'sep') { m.append(h('hr')); continue; }
      const kids = [h('span', { text: it.label }), it.sub ? h('small', { text: it.sub }) : null];
      m.append(it.href ? h('a', { href: it.href, role: 'menuitem' }, kids)
        : h('button', { type: 'button', role: 'menuitem', on: { click: () => { this._closeMenu(); it.fn(); } } }, kids));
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
    const sp = seg(SPEEDS, app.state.speed, v => app.setSpeed(v), 'seg num speed');
    sp.id = 'speed'; sp.setAttribute('aria-label', 'Playback speed');
    $('#speed').replaceWith(sp);
    this.speedEl = sp;
  }

  // ================================================================ view settings
  _buildViewPopover() {
    const app = this.app, d = app.state.display, pop = $('#view-pop'), btn = $('#btn-view');
    this.modesEl = seg(MODES, d.mode, v => app.setMode(+v));
    const L = d.layers;
    const layers = [['labels', 'Place names'], ['tracers', 'Flow tracers'], ['trees', 'Trees'], ['hwm', 'Michael high-water marks'], ['fema', 'FEMA flood zones']];
    this.layerEls = {};
    const lay = h('div', { class: 'pop-grid' }, layers.map(([k, label]) => {
      const t = toggle(label, L[k], on => app.setLayer(k, on));
      this.layerEls[k] = t.querySelector('input');
      return t;
    }));
    const views = h('div', { class: 'views' }, app.views.map(v => h('button', { type: 'button', text: v.name, title: v.name, on: { click: () => { app.viewer.flyTo(v); } } })));
    pop.append(
      field('Layer', this.modesEl),
      field('Lighting', seg([['day', 'Day'], ['dusk', 'Dusk'], ['night', 'Night'], ['event', 'Clock', 'Follow the clock of the event']], d.lighting, v => app.setLighting(v))),
      field('Weather', seg([['auto', 'Auto'], ['clear', 'Clear'], ['overcast', 'Overcast'], ['storm', 'Storm']], d.weather, v => app.setWeather(v))),
      field('Show', lay),
      field('Camera', views),
      h('div', { class: 'row-2' },
        h('button', { class: 'btn small', type: 'button', text: 'Face north', on: { click: () => { const v = app.viewer.currentView(); v.azim = 0; app.viewer.flyTo(v, 1.2); } } }),
        h('button', { class: 'btn small', type: 'button', text: 'Save image', on: { click: () => app.screenshot() } })),
      field('Render quality', seg([['high', 'High'], ['balanced', 'Balanced'], ['performance', 'Fast']], d.quality, v => app.setQuality(v)),
        'High adds river reflections and sharper shadows. Fast suits integrated graphics.'));
    const set = (open) => { pop.hidden = !open; btn.setAttribute('aria-expanded', String(open)); };
    btn.addEventListener('click', () => set(pop.hidden));
    document.addEventListener('pointerdown', e => { if (!pop.hidden && !pop.contains(e.target) && !btn.contains(e.target)) set(false); });
    this.closeView = () => set(false);
  }

  updateLegend() {
    const app = this.app, m = app.state.display.mode, L = $('#legend');
    const parts = [];
    const bar = (title, stops, labels, note) => {
      parts.push(h('div', { class: 'legend-title', text: title }), h('div', { class: 'legend-bar', style: `background:${cssGradient(stops)}` }),
        h('div', { class: 'legend-scale' }, labels.map(l => h('span', { text: l }))));
      if (note) parts.push(h('div', { class: 'legend-note', text: note }));
    };
    if (m === 1) bar('Water depth', RAMPS.depth.stops, ['0', '1 m', '2 m', '3 m +'], 'Deeper than 3 m shows as the darkest blue.');
    if (m === 2) bar('Flow speed', RAMPS.speed.stops, ['0', '1 m/s', '2 m/s', '3 m/s +'], app.state.display.layers.tracers ? 'Tracers move 10 times faster than the water.' : null);
    if (m === 3) {
      parts.push(h('div', { class: 'legend-title', text: 'Hazard to people' }), h('div', { class: 'legend-classes' },
        HAZARD.map(c => h('div', { class: 'legend-class' }, h('i', { style: `background:${c.color}` }), h('span', { text: c.label }), h('span', { class: 'legend-note', text: c.note })))));
    }
    if (m === 4) bar('Peak depth so far', RAMPS.depth.stops, ['0', '1 m', '2 m', '3 m +'], 'Highest water depth reached at each cell up to now.');
    if (m === 5) {
      const sc = app.sim.scenario;
      bar('Flood arrival', RAMPS.arrival.stops, [shortClock(sc, 0), shortClock(sc, sc.duration / 2), shortClock(sc, sc.duration)], 'Time each cell first held 10 cm of water. Dark is early.');
    }
    if (m === 6) {
      bar('Building damage ratio', RAMPS.damage.stops, ['0', '15%', '30%', '45%', '60% +'], null);
      parts.push(h('div', { class: 'legend-classes' },
        h('div', { class: 'legend-class' }, h('i', { style: 'background:#a4a8a6' }), h('span', { text: 'Water at the building, no damage data' }), h('span')),
        h('div', { class: 'legend-class' }, h('i', { style: 'background:#5c5e5f' }), h('span', { text: 'Dry' }), h('span'))));
    }
    if (app.state.display.layers.fema) {
      parts.push(h('div', { class: 'legend-title', text: 'FEMA effective flood zones' }), h('div', { class: 'legend-classes' },
        [['#3987e5', '1% annual chance (AE)'], ['#d95926', 'Coastal high hazard (VE)'], ['#199e70', '0.2% annual chance']].map(([c, l]) =>
          h('div', { class: 'legend-class' }, h('i', { style: `background:${c}` }), h('span', { text: l }), h('span')))));
    }
    L.replaceChildren(...parts);
    L.hidden = parts.length === 0;
  }

  // ================================================================ scenario wording
  eventText() {
    const st = this.app.state, t = EVENT_TEXT[st.preset];
    if (!t) return { name: 'Custom event', tag: 'Custom', changed: false };
    const base = PRESETS.find(p => p.id === st.preset).p, ev = st.ev;
    const keys = ['mode', 'peak', 'duration', 'timing', 'rain', 'rainDur', 'rainStart', 'offset'];
    const changed = keys.some(k => (ev[k] ?? null) !== (base[k] ?? null)) || st.model.drainage !== base.drainage;
    return { ...t, changed, slrBase: base.slr || 0 };
  }

  /** Labels for the run on screen: the event, and everything that was changed around it. */
  describeRun() {
    const app = this.app, st = app.state, ev = st.ev, df = st.defences, et = this.eventText();
    const c = app.defenceCase;
    const parts = [c === 'none' ? DEFENCE_TEXT.none.name : `${DEFENCE_TEXT[c].name}, crest ${df.waterfront.crest.toFixed(2)} m`];
    const custom = df.barriers.filter(b => !b.tie).length;
    if (custom) parts.push(`${custom} drawn ${custom === 1 ? 'barrier' : 'barriers'}`);
    if (df.pumps.length) parts.push(`${df.pumps.length} ${df.pumps.length === 1 ? 'pump' : 'pumps'}`);
    if ((ev.slr || 0) > 0) parts.push(`sea level +${ev.slr.toFixed(2)} m`);
    return { event: et.changed ? `${et.name}, adjusted` : et.name, detail: parts.join(' · '), tag: et.tag };
  }

  /** The scenario changed: chips over the view, the timeline, the rail. */
  onScenario() {
    const app = this.app, st = app.state, d = this.describeRun(), c = app.defenceCase;
    const chips = [h('span', { class: 'chip live' }, h('i'), d.event, h('span', { text: d.tag.toLowerCase() }))];
    if (c !== 'none') chips.push(h('span', { class: 'chip extra' }, DEFENCE_TEXT[c].short, h('span', { text: `${st.defences.waterfront.crest.toFixed(2)} m` })));
    if ((st.ev.slr || 0) > 0) chips.push(h('span', { class: 'chip extra' }, 'Sea level', h('span', { text: `+${st.ev.slr.toFixed(2)} m` })));
    $('#chips').replaceChildren(...chips);
    this.speedEl.set(st.speed);
    this._t = {};
    this._ltvKey = '';
  }

  // ================================================================ scenario rail
  renderLeft() {
    const app = this.app, st = app.state, body = $('#left-body');
    const scroll = body.scrollTop;
    body.replaceChildren();
    const sec = (title, sub, ...kids) => h('section', { class: 'sec' }, h('div', { class: 'sec-head' }, h('span', { class: 'sec-title', text: title }), sub ? h('span', { class: 'sec-sub', text: sub }) : null), ...kids);
    const fold = (key, title, ...kids) => {
      const d = h('details', { class: 'sec', open: this.open.has(key) }, h('summary', {}, h('span', { text: title }), chev()), h('div', { class: 'fold-body' }, ...kids));
      d.addEventListener('toggle', () => { if (d.open) this.open.add(key); else this.open.delete(key); });
      return d;
    };
    const commit = () => app.commit();

    // --- event
    const list = h('div', { class: 'opts', role: 'radiogroup', 'aria-label': 'Event' });
    for (const p of PRESETS) {
      const t = EVENT_TEXT[p.id] || { name: p.name, tag: p.tag, note: p.note }, on = st.preset === p.id;
      list.append(h('button', { class: 'opt', type: 'button', role: 'radio', 'aria-checked': String(on), on: { click: () => app.applyPreset(p.id) } },
        h('span', { class: 'opt-dot' }),
        h('span', { class: 'opt-top' }, h('span', { class: 'opt-name', text: t.name }), h('span', { class: 'tag', text: t.tag })),
        on ? h('span', { class: 'opt-note', text: t.note }) : null));
    }
    body.append(sec('Event', null, list));

    // --- sea level
    const ev = st.ev;
    body.append(sec('Sea level', null,
      slider({ label: 'Sea level rise', min: 0, max: 1.5, step: 0.05, value: ev.slr || 0, fmt: v => `+${v.toFixed(2)} m`,
        ticks: [[0.3, '2050'], [1.04, '2100']], onInput: v => { ev.slr = v; }, onCommit: commit,
        hint: 'Added to the whole boundary record. NOAA 2022 projection at Apalachicola, intermediate scenario: 0.30 m by 2050 and 1.04 m by 2100, measured from 2000.' })));

    // --- defences
    const df = st.defences, c = app.defenceCase;
    const dlist = h('div', { class: 'opts', role: 'radiogroup', 'aria-label': 'Defences' });
    for (const k of ['none', 'wall', 'tie']) {
      const t = DEFENCE_TEXT[k], on = c === k;
      dlist.append(h('button', { class: 'opt', type: 'button', role: 'radio', 'aria-checked': String(on), on: { click: () => { if (app.defenceCase !== k) app.setDefenceCase(k); } } },
        h('span', { class: 'opt-dot' }),
        h('span', { class: 'opt-top' }, h('span', { class: 'opt-name', text: t.name })),
        on && k !== 'none' ? h('span', { class: 'opt-note', text: t.note }) : k !== 'none' ? h('span', { class: 'opt-note', text: 'Illustrative alignment, not a surveyed one.' }) : null));
    }
    const dsec = sec('Defences', null, dlist);
    if (c !== 'none') dsec.append(slider({ label: 'Crest elevation', min: 3.5, max: 7.5, step: 0.05, value: df.waterfront.crest, fmt: v => `${v.toFixed(2)} m NAVD88`,
      ticks: [[4.74, 'Sensor peak'], [5.46, 'With waves']], onInput: v => app.setCrest(v), onCommit: commit }));
    body.append(dsec);

    // --- event detail
    const detail = [];
    if (ev.mode === 'replay') {
      detail.push(toggle(`Wave allowance, +${WAVE_ALLOWANCE.toFixed(2)} m`, (ev.offset || 0) !== 0, on => { ev.offset = on ? WAVE_ALLOWANCE : 0; commit(); },
        'Raises the peak of the sensor record to the level of the marks surveyed in the town'),
      h('div', { class: 'field-hint', text: 'The sensor record is filtered and leaves out the waves riding on the surge. Seven marks surveyed in the town average 0.72 m above its peak. On, the boundary is raised to their level: closer to the marks near the shore, and too high where the flood ended further inland. Model notes has the comparison.' }));
    }
    if (ev.mode === 'surge') {
      detail.push(slider({ label: 'Peak water level', min: 1.5, max: 6.5, step: 0.05, value: ev.peak, fmt: v => `${v.toFixed(2)} m NAVD88`,
        ticks: [[3.23, 'FEMA 1%'], [4.74, 'Michael']], onInput: v => { ev.peak = v; }, onCommit: commit }));
      detail.push(slider({ label: 'Storm duration', min: 3, max: 24, step: 1, value: ev.duration, fmt: v => `${v} h`,
        hint: 'Width of the surge, as four standard deviations of a Gaussian pulse', onInput: v => { ev.duration = v; }, onCommit: commit }));
      detail.push(field('Peak timing', seg([['high', 'High tide'], ['mid', 'Mid tide'], ['low', 'Low tide']], ev.timing || 'high', v => { ev.timing = v; commit(); })));
    }
    if (ev.mode === 'tide') detail.push(h('div', { class: 'field-hint', text: 'Astronomical tide only at the boundary: a diurnal tide of ±0.20 m about mean sea level, as at NOAA Panama City.' }));
    const a14 = app.data.events.atlas14;
    const durs = ['15-min', '30-min', '60-min', '2-hr', '3-hr', '6-hr', '12-hr', '24-hr'];
    const rps = [2, 5, 10, 25, 50, 100, 200, 500, 1000];
    const selRp = h('select', { 'aria-label': 'Return period' }, rps.map(r => h('option', { value: r, text: `1 in ${r} years` })));
    const selD = h('select', { 'aria-label': 'Duration' }, durs.map(d => h('option', { value: d, text: d.replace('-min', ' min').replace('-hr', ' h') })));
    selRp.value = '100'; selD.value = '60-min';
    const depthOf = () => a14.depth[a14.durations.indexOf(selD.value)][a14.return_periods_yr.indexOf(+selRp.value)];
    const hoursOf = d => (d.endsWith('-min') ? parseInt(d) / 60 : parseInt(d));
    const preview = h('div', { class: 'field-hint' });
    const upd = () => { preview.textContent = `NOAA Atlas 14 at Mexico Beach: ${depthOf()} mm in ${selD.selectedOptions[0].textContent}`; };
    selRp.addEventListener('change', upd); selD.addEventListener('change', upd); upd();
    this.rainNoteEl = h('div', { class: 'callout' });
    detail.push(
      field('Rainfall, design storm', h('div', { class: 'row-2' }, selRp, selD)), preview,
      h('button', { class: 'btn small', type: 'button', text: 'Use this storm', on: { click: () => {
        const hr = hoursOf(selD.value);
        ev.rain = +(depthOf() / hr).toFixed(1); ev.rainDur = hr; if (!(ev.rainStart >= 0)) ev.rainStart = 0.25;
        this.open.add('detail'); app.applyChanges(true);
      } } }),
      slider({ label: 'Rain intensity', min: 0, max: 120, step: 1, value: ev.rain || 0, fmt: v => `${v} mm/h`, onInput: v => { ev.rain = v; this._rainNote(); }, onCommit: commit }),
      slider({ label: 'Rain duration', min: 0.25, max: 12, step: 0.25, value: ev.rainDur || 1, fmt: v => `${v} h`, onInput: v => { ev.rainDur = v; this._rainNote(); }, onCommit: commit }),
      slider({ label: 'Rain starts after', min: 0, max: 8, step: 0.25, value: ev.rainStart || 0, fmt: v => `${v} h`, onInput: v => { ev.rainStart = v; }, onCommit: commit }),
      this.rainNoteEl,
      slider({ label: 'Drainage capacity', min: 0, max: 50, step: 1, value: st.model.drainage, fmt: v => `${v} mm/h`,
        hint: 'Water removed by inlets and sewers from every land cell while it is wet', onInput: v => { st.model.drainage = v; }, onCommit: commit }));
    body.append(fold('detail', 'Event detail', ...detail));
    this._rainNote();

    // --- drawn defences
    const items = h('div', { class: 'list' });
    df.barriers.forEach((bar, k) => {
      if (bar.tie) return;
      let len = 0;
      for (let i = 1; i < bar.points.length; i++) len += Math.hypot(bar.points[i][0] - bar.points[i - 1][0], bar.points[i][1] - bar.points[i - 1][1]);
      items.append(h('div', { class: 'list-item' },
        h('div', { class: 'list-item-top' }, h('span', { text: `Drawn barrier · ${Math.round(len)} m` }),
          h('button', { class: 'link-btn', type: 'button', text: 'Remove', on: { click: () => { df.barriers.splice(k, 1); app.refreshDefences(); app.applyChanges(true); } } })),
        slider({ label: 'Crest', min: 1, max: 6, step: 0.05, value: bar.crest, fmt: v => `${v.toFixed(2)} m`, onInput: v => { bar.crest = v; app.refreshDefences(); }, onCommit: commit })));
    });
    df.pumps.forEach((p, k) => {
      items.append(h('div', { class: 'list-item' },
        h('div', { class: 'list-item-top' }, h('span', { text: `Pump ${k + 1}` }),
          h('button', { class: 'link-btn', type: 'button', text: 'Remove', on: { click: () => { df.pumps.splice(k, 1); app.refreshDefences(); app.applyChanges(true); } } })),
        slider({ label: 'Capacity', min: 0.5, max: 10, step: 0.1, value: p.rate, fmt: v => `${v.toFixed(1)} m³/s · ${Math.round(v * 22.82)} MGD`, onInput: v => { p.rate = v; }, onCommit: commit })));
    });
    body.append(fold('custom', 'Draw your own defences',
      items.children.length ? items : null,
      h('div', { class: 'row-2' },
        h('button', { class: 'btn small', type: 'button', 'aria-pressed': String(app.tool === 'draw'), text: app.tool === 'draw' ? 'Drawing…' : 'Draw a barrier', on: { click: () => app.setTool(app.tool === 'draw' ? 'select' : 'draw') } }),
        h('button', { class: 'btn small', type: 'button', 'aria-pressed': String(app.tool === 'pump'), text: app.tool === 'pump' ? 'Click the map…' : 'Place a pump', on: { click: () => app.setTool(app.tool === 'pump' ? 'select' : 'pump') } })),
      h('div', { class: 'sec-note', text: 'Barriers raise the ground to their crest. Pumps remove water and discharge it outside the model. The run restarts when a defence changes.' })));

    body.append(h('section', { class: 'sec' }, h('div', { class: 'sec-note' },
      'Terrain and buildings: USGS 3DEP lidar flown in May 2017, before the storm. Values: USACE National Structure Inventory. ',
      h('button', { class: 'link-btn', type: 'button', text: 'Model notes', on: { click: () => this.openNotes() } }))));
    body.scrollTop = scroll;
  }

  _rainNote() {
    const ev = this.app.state.ev, el = this.rainNoteEl;
    if (!el) return;
    if (!(ev.rain > 0)) { el.textContent = 'No rain in this event. Set an intensity or pick a design storm.'; return; }
    const total = ev.rain * ev.rainDur;
    const rp = this.app.returnPeriod(total, ev.rainDur);
    el.textContent = `${Math.round(total)} mm over ${ev.rainDur} h at a uniform ${ev.rain} mm/h. ` +
      (rp ? (rp.over ? `Rarer than 1 in ${rp.rp} years at Mexico Beach (NOAA Atlas 14).` : rp.under ? 'More frequent than once a year.' : `About 1 in ${rp.rp} years at Mexico Beach (NOAA Atlas 14).`) : '');
  }

  // ================================================================ tabs
  _buildTabs() {
    const tabs = [['scenario', 'Scenario'], ['lending', 'Lending'], ['insurance', 'Insurance'], ['property', 'Property'], ['compare', 'Compare']];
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
    this._buildLending();
    this._buildInsurance();
    this.renderProperty();
    this.renderCompare();
    // a narrow window that is widened again shows the last results tab
    addEventListener('resize', () => { if (innerWidth > 1140 && $('#app').dataset.mtab === 'scenario') this.showTab(this.tab); });
  }

  showTab(k) {
    const appEl = $('#app');
    if (k === 'scenario') {
      appEl.dataset.mtab = 'scenario';
      for (const [n, b] of Object.entries(this.tabBtns)) b.setAttribute('aria-selected', String(n === 'scenario'));
      return;
    }
    if (!this.panels[k]) k = 'lending';
    appEl.dataset.mtab = 'panel';
    this.tab = k;
    for (const [n, b] of Object.entries(this.tabBtns)) b.setAttribute('aria-selected', String(n === k));
    for (const [n, p] of Object.entries(this.panels)) p.hidden = n !== k;
    this._t = {};
    this._ltvKey = '';
    if (k === 'property') this.renderProperty();
    if (k === 'compare') this.renderCompare();
    this.updateTab(true);
  }

  updateTab(force) {
    if (this.tab === 'lending') this.updateLending(force);
    else if (this.tab === 'insurance') this.updateInsurance(force);
  }

  _kpi(label, { hero = false, key = null } = {}) {
    const v = h('div', { class: 'kpi-value', text: '–' }), s = h('div', { class: 'kpi-sub', text: ' ' });
    const l = h('div', { class: 'kpi-label' }, key ? h('i', { style: `background:${key}` }) : null, label);
    return { el: h('div', { class: `kpi${hero ? ' hero' : ''}` }, l, v, s), v, s, l };
  }

  // ---------------------------------------------------------------- lending
  _buildLending() {
    const p = this.panels.lending, L = this.L = {};
    L.title = h('b'); L.badge = h('span', { class: 'tag' }); L.desc = h('div', { class: 'sec-note' });
    L.own = h('button', { class: 'btn small', type: 'button', text: 'Use your own book', on: { click: () => this.openOwnBook() } });
    L.back = h('button', { class: 'btn small', type: 'button', text: 'Back to the sample book', hidden: true, on: { click: () => this.app.useSampleBook() } });
    L.dl = h('button', { class: 'btn small quiet', type: 'button', text: 'Download results', on: { click: () => { const c = portfolioCSV(this.app.sim); if (c) download('stormtwin_surge_book_results.csv', c); else this.app.toast('The book has no results yet. Run the scenario first.'); } } });
    L.loss = this._kpi('Expected loss on the book', { hero: true, key: 'var(--loss)' });
    L.loss.el.append(h('div', { class: 'kpi-sub', text: 'Still water only: no waves and no wind. For Hurricane Michael this is not what the storm cost.' }));
    L.n = this._kpi('Loans'); L.flooded = this._kpi('Properties flooded');
    L.upb = this._kpi('Unpaid balance'); L.value = this._kpi('Collateral value');
    L.o100 = this._kpi('Loans over 100% LTV'); L.o80 = this._kpi('Loans over 80% LTV');
    L.wa = this._kpi('Average LTV, before and after'); L.wa.el.style.gridColumn = '1 / -1';
    const c = h('div');
    L.chart = columnChart(c, { height: 158, title: 'Loans by loan-to-value band, before and after the event', xTitle: 'Loan-to-value, %', yFmt: (v, tip) => (tip ? `${fmtInt(v)} loans` : fmtInt(v)),
      series: [{ key: 'before', name: 'Before the event', color: 'var(--series-2)' }, { key: 'after', name: 'After the event', color: 'var(--series-1)' }] });
    L.tableToggle = h('button', { class: 'link-btn', type: 'button', text: 'Show as table' });
    L.table = h('div', { class: 'table-wrap', hidden: true });
    L.tableToggle.addEventListener('click', () => { L.table.hidden = !L.table.hidden; L.tableToggle.textContent = L.table.hidden ? 'Show as table' : 'Hide table'; this._ltvKey = ''; this.updateLending(true); });
    L.ltvSec = h('section', { class: 'sec' },
      h('div', { class: 'sec-head' }, h('span', { class: 'sec-title', text: 'Loan-to-value, before and after' }), h('span', { class: 'sec-sub', text: 'number of loans' })),
      h('div', { class: 'legend-row' }, h('span', { class: 'key' }, h('i', { class: 'box', style: 'background:var(--series-2)' }), 'Before the event'),
        h('span', { class: 'key' }, h('i', { class: 'box', style: 'background:var(--series-1)' }), 'After the event')),
      c, h('div', { style: 'display:flex;justify-content:space-between;gap:12px;align-items:baseline' },
        h('span', { class: 'field-hint', text: 'After: balance over value less the expected loss.' }), L.tableToggle), L.table);
    L.noLtv = h('section', { class: 'sec', hidden: true }, h('div', { class: 'hint', text: 'This book has no balance column, so loan-to-value is not shown. Add a balance to each row to see it.' }));
    L.top = h('div', { class: 'table-wrap' });
    L.topSec = h('section', { class: 'sec' }, h('div', { class: 'sec-head' }, h('span', { class: 'sec-title', text: 'Largest losses' }), h('span', { class: 'sec-sub', text: 'select a row to fly there' })), L.top);
    L.foot = h('div', { class: 'sec-note' });
    p.append(
      h('section', { class: 'sec' }, h('div', { class: 'book-head' }, h('div', { class: 'book-title' }, L.title, L.badge), L.desc, h('div', { class: 'row-wrap' }, L.own, L.back, L.dl))),
      h('section', { class: 'sec' }, h('div', { class: 'kpis' }, L.loss.el, L.n.el, L.flooded.el, L.upb.el, L.value.el, L.o100.el, L.o80.el, L.wa.el)),
      L.ltvSec, L.noLtv, L.topSec, h('section', { class: 'sec' }, L.foot));
  }

  /** The book changed (sample or the user's own). */
  onBook() {
    const app = this.app, L = this.L, b = app.book;
    if (!L || !b) return;
    const own = b.kind === 'own';
    L.title.textContent = own ? b.name : 'Sample mortgage book';
    L.badge.textContent = own ? 'In your browser' : 'Synthetic';
    L.desc.textContent = own
      ? `${fmtInt(b.n)} of ${fmtInt(b.total)} rows are inside the model area${b.outside || b.unreadable ? `; ${fmtInt(b.outside)} outside it and ${fmtInt(b.unreadable)} unreadable were skipped` : ''}. The file was read by this page in your browser. Nothing was uploaded.`
      : '600 residential properties drawn from the buildings in the model, each with a synthetic loan at 55 to 90% loan-to-value. Values are structure values from the public inventory. No real borrowers or balances.';
    L.back.hidden = !own;
    L.own.textContent = own ? 'Load another file' : 'Use your own book';
    L.foot.textContent = own
      ? 'Depth is read at each property location. Damage uses the curve for the property type, or a two-storey single-family home where no type is given.'
      : 'Loan ids, balances and loan-to-value in this book are synthetic. Depth is read at each property; damage uses the curve for its building type.';
    this._t = {}; this._ltvKey = '';
    this.updateTab(true);
  }

  updateLending(force) {
    const app = this.app, sim = app.sim, L = this.L, P = sim.portfolio;
    if (!P.length) return;
    const S = bookStats(P, sim.results?.portfolio), loans = S.withLoan > 0;
    L.loss.v.textContent = fmtMoney(S.loss);
    L.loss.s.textContent = loans ? `${pct2(S.lossLoans / S.upb)} of unpaid balance · ${pct2(S.loss / S.value)} of collateral value` : `${pct2(S.loss / S.value)} of ${fmtMoney(S.value)} value`;
    L.n.l.lastChild.nodeValue = loans ? 'Loans' : 'Properties';
    L.n.v.textContent = fmtInt(S.n);
    L.n.s.textContent = loans ? (S.withLoan < S.n ? `${fmtInt(S.withLoan)} with a balance` : `${fmtMoney(S.upb / S.withLoan)} average balance`) : `${fmtMoney(S.value / S.n)} average value`;
    L.flooded.v.textContent = fmtInt(S.flooded);
    L.flooded.s.textContent = `of ${fmtInt(S.n)} · ${fmtInt(S.withLoss)} with a loss`;
    L.upb.v.textContent = loans ? fmtMoney(S.upb) : '–';
    L.upb.s.textContent = loans ? 'current balance of the loans' : 'no balance column';
    L.value.v.textContent = fmtMoney(S.value);
    L.value.s.textContent = app.book.kind === 'own' ? 'as given in the file' : 'structure value per home';
    L.o100.v.textContent = loans ? fmtInt(S.over100After) : '–';
    L.o100.s.textContent = loans ? `${fmtInt(S.over100Before)} before the event` : ' ';
    L.o80.v.textContent = loans ? fmtInt(S.over80After) : '–';
    L.o80.s.textContent = loans ? `${fmtInt(S.over80Before)} before the event` : ' ';
    L.wa.v.replaceChildren(...(loans ? [pct1(S.waBefore), h('small', { text: 'to' }), pct1(S.waAfter)] : ['–']));
    L.wa.s.textContent = loans ? 'balance over value across the book; after uses value less the expected loss' : ' ';
    L.ltvSec.hidden = !loans; L.noLtv.hidden = loans;
    if (loans) {
      const key = S.bins.map(b => `${b.before}/${b.after}`).join(',');
      if (key !== this._ltvKey) {
        this._ltvKey = key;
        L.chart.update(S.bins.map(b => ({ label: `${b.label}% loan-to-value`, short: b.key === 'u60' ? '<60' : b.key === 'o100' ? '>100' : b.label.replace(' to ', '–'), values: { before: b.before, after: b.after } })));
        if (!L.table.hidden) table(L.table, [{ key: 'label', label: 'Loan-to-value', fmt: v => `${v}%` }, { key: 'before', label: 'Before', fmt: fmtInt }, { key: 'after', label: 'After', fmt: fmtInt },
          { key: 'd', label: 'Change', fmt: (v, r) => { const d = r.after - r.before; return d === 0 ? '0' : `${d > 0 ? '+' : '−'}${fmtInt(Math.abs(d))}`; } }], S.bins);
      }
    }
    if (force || now() - (this._t.lend || 0) > 1.2) {
      this._t.lend = now();
      const rows = S.rows.filter(r => r.loss > 0).sort((a, b) => b.loss - a.loss).slice(0, 10);
      L.topSec.hidden = false;
      if (!rows.length) L.top.replaceChildren(h('div', { class: 'hint', text: sim.t < 60 ? 'No losses yet. The water reaches the first properties as the storm builds.' : 'No property in the book has taken a loss so far.' }));
      else table(L.top, [{ key: 'id', label: loans ? 'Loan' : 'Property' }, { key: 'depth', label: 'Depth', fmt: v => fmtM(v) }, { key: 'dr', label: 'Damage', fmt: pct }, { key: 'loss', label: 'Loss', fmt: fmtMoney },
        ...(loans ? [{ key: 'after', label: 'LTV', fmt: (v, r) => (v == null ? '–' : `${pct(r.before)} to ${pct(v)}`) }] : [])], rows,
      r => { const a = sim.portfolio[r.k]; app.flyToPoint(a.x, a.y); if (a.b != null) app.selectBuilding(a.b, false); });
    }
  }

  // ---------------------------------------------------------------- insurance
  _buildInsurance() {
    const p = this.panels.insurance, I = this.I = {};
    I.loss = this._kpi('Expected building loss', { hero: true, key: 'var(--loss)' });
    I.loss.el.append(h('div', { class: 'kpi-sub', text: 'Still water only: no waves and no wind. For Hurricane Michael this is not what the storm cost.' }));
    I.wet = this._kpi('Buildings flooded'); I.ff = this._kpi('Above the first floor');
    I.res = this._kpi('Residents affected'); I.peak = this._kpi('Peak water level');
    I.area = this._kpi('Flooded land'); I.share = this._kpi('Loss as a share of value');
    const bands = h('div'), split = h('div', { style: 'display:grid;gap:12px' }), c2 = h('div');
    I.bands = bandList(bands, { label: 'Peak depth', n: 'Buildings', loss: 'Loss' }, fmtInt, fmtMoney);
    I.split = splitBar(split, [{ name: 'Structure' }, { name: 'Contents' }], fmtMoney);
    const fmtT = (t) => shortClock(this.app.sim.scenario, t);
    const xTicks = (a, b) => { const out = [], step = b > 6 * 3600 ? 3 * 3600 : b > 3 * 3600 ? 3600 : 1800; for (let t = 0; t <= b + 1; t += step) out.push(t); return out; };
    I.chart = lineChart(c2, { height: 116, title: 'Expected building loss over the event', series: [{ key: 'loss', name: 'Expected loss', color: 'var(--loss)', area: true }],
      xFmt: fmtT, xTicks, yFmt: (v, tip) => (tip ? fmtMoney(v) : axisMoney(v)), yMaxMin: 1e8 });
    I.region = h('div', { class: 'table-wrap' });
    I.top = h('div', { class: 'table-wrap' });
    p.append(
      h('section', { class: 'sec' }, h('div', { class: 'kpis' }, I.loss.el, I.wet.el, I.ff.el, I.res.el, I.peak.el, I.area.el, I.share.el)),
      h('section', { class: 'sec' }, h('div', { class: 'sec-head' }, h('span', { class: 'sec-title', text: 'Buildings flooded by depth' }), h('span', { class: 'sec-sub', text: 'peak so far' })), bands),
      h('section', { class: 'sec' }, h('div', { class: 'sec-head' }, h('span', { class: 'sec-title', text: 'Structure and contents' }), h('span', { class: 'sec-sub', text: 'expected loss' })), split),
      h('section', { class: 'sec' }, h('div', { class: 'sec-head' }, h('span', { class: 'sec-title', text: 'Loss over the event' }), h('span', { class: 'sec-sub', text: 'structure and contents' })), c2),
      h('section', { class: 'sec' }, h('div', { class: 'sec-head' }, h('span', { class: 'sec-title', text: 'By distance from the water' })), I.region),
      h('section', { class: 'sec' }, h('div', { class: 'sec-head' }, h('span', { class: 'sec-title', text: 'Largest losses' }), h('span', { class: 'sec-sub', text: 'select a row to fly there' })), I.top),
      h('section', { class: 'sec' }, h('div', { class: 'sec-note', text: 'Losses use FloodVuln Global damage curves on National Structure Inventory values, for the buildings matched to the inventory. A building counts as flooded once 15 cm of water stands against it. The curves describe standing water. Waves and wind, which did much of the damage in this storm, are not in the model: the loss is what still water alone would cause, not an estimate of what the storm cost.' })));
  }

  /** Structure and contents value of the buildings that can take damage (those matched to the inventory). */
  _exposure() {
    if (this._exp == null) {
      let s = 0;
      for (const a of this.app.data.buildings.attrs) if (a?.arch) s += (a.vs || 0) + (a.vc || 0);
      this._exp = s;
    }
    return this._exp;
  }

  updateInsurance(force) {
    const app = this.app, sim = app.sim, sc = sim.scenario, s = sim.solver, R = sim.results, I = this.I;
    if (!sc || !s) return;
    I.area.v.textContent = `${(s.wetArea / 1e6).toFixed(2)} km²`;
    I.area.s.textContent = `peak ${Math.max(sim.maxArea, s.wetArea / 1e6).toFixed(2)} km², deeper than 10 cm`;
    I.peak.v.textContent = `${sc.peakStage.toFixed(2)} m`; I.peak.s.textContent = 'at the shore in this event, NAVD88';
    if (R) {
      const loss = R.struct + R.contents, exposed = this._exposure();
      I.loss.v.textContent = fmtMoney(loss);
      I.loss.s.textContent = `Range ${fmtMoney(R.low)} to ${fmtMoney(R.high)}, with every building at the 10th or the 90th percentile of its damage curve`;
      I.wet.v.textContent = fmtInt(R.wet); I.wet.s.textContent = '15 cm or more at the walls';
      I.ff.v.textContent = fmtInt(R.aboveFF); I.ff.s.textContent = 'water over the floor';
      I.res.v.textContent = fmtInt(R.residents); I.res.s.textContent = 'night population of those buildings';
      I.share.v.textContent = exposed > 0 ? pct2(loss / exposed) : '–';
      I.share.s.textContent = `of ${fmtMoney(exposed)} structure and contents value`;
      I.split.update([R.struct, R.contents]);
      // deeper water takes a stronger step of the one-hue flood ramp
      I.bands.update(depthBands(sim).map((b, k) => ({ ...b, color: `var(--flood-${k + 3}, var(--series-1))` })));
    }
    I.chart.update({ loss: sim.series.map(p => [p.t, p.loss]) }, 0, sc.duration, sim.t);
    if (R && (force || now() - (this._t.ins || 0) > 1.2)) {
      this._t.ins = now();
      table(I.region, [{ key: 'name', label: 'Belt' }, { key: 'wet', label: 'Flooded', fmt: fmtInt }, { key: 'aboveFF', label: 'Over floor', fmt: fmtInt },
        { key: 'loss', label: 'Loss', fmt: fmtMoney }, { key: 'residents', label: 'Residents', fmt: fmtInt }],
      [{ name: 'Within 200 m', ...R.region.front }, { name: 'Further inland', ...R.region.inland }]);
      if (!R.top?.length) I.top.replaceChildren(h('div', { class: 'hint', text: 'No building has taken a loss so far.' }));
      else table(I.top, [{ key: 'name', label: 'Building' }, { key: 'depth', label: 'Peak depth', fmt: v => fmtM(v) }, { key: 'loss', label: 'Loss', fmt: fmtMoney }],
        R.top.map(bb => { const i = sim.buildingInfo(bb); return { name: (i.name || i.cls).slice(0, 28), depth: i.depthMax, loss: sim.bLoss[bb], b: bb }; }),
        r => { app.selectBuilding(r.b); app.flyToBuilding(r.b); });
    }
  }

  // ---------------------------------------------------------------- property
  renderProperty() {
    const app = this.app, p = this.panels.property, sim = app.sim, b = app.selected;
    p.replaceChildren();
    if (!(b != null && b >= 0)) {
      p.append(h('section', { class: 'sec' }, h('div', { class: 'hint' }, h('strong', { text: 'Select any building' }), ' in the view to see the water at its walls, its damage ratio and its expected loss. Hover for a quick read-out.')));
      return;
    }
    const info = sim.buildingInfo(b), a = info.attrs;
    const facts = h('dl', { class: 'facts' });
    const add = (k, v) => facts.append(h('dt', { text: k }), h('dd', { text: v }));
    add('Class', info.cls);
    add('Height', `${info.h.toFixed(1)} m`);
    add('Ground', `${info.g.toFixed(2)} m NAVD88`);
    add('Footprint', `${fmtInt(info.area)} m²`);
    if (a) {
      add('Occupancy', a.occ);
      if (a.stories) add('Storeys', String(a.stories));
      if (a.yr) add('Year built', String(a.yr));
      add('First floor', `${a.ffh.toFixed(2)} m above ground`);
      add('Foundation', { C: 'Crawlspace', B: 'Basement', S: 'Slab', P: 'Pier', I: 'Pile', F: 'Fill', W: 'Solid wall' }[a.found] || a.found || 'Unknown');
      add('Structure value', fmtMoney(a.vs));
      add('Contents value', fmtMoney(a.vc));
      if (a.pn) add('Residents', fmtInt(a.pn));
    }
    const water = h('dl', { class: 'facts' });
    const addW = (k, v) => water.append(h('dt', { text: k }), h('dd', { text: v }));
    addW('Depth now', info.depthNow > 0.005 ? fmtM(info.depthNow) : 'Dry');
    addW('Peak depth', info.depthMax > 0.005 ? fmtM(info.depthMax) : 'Dry');
    if (info.wseMax > -90) addW('Peak water surface', `${info.wseMax.toFixed(2)} m NAVD88`);
    p.append(h('section', { class: 'sec' },
      h('div', { class: 'sec-head' }, h('span', { class: 'book-title' }, h('b', { text: info.name || info.cls })), h('button', { class: 'link-btn', type: 'button', text: 'Clear', on: { click: () => app.selectBuilding(-1) } })),
      h('div', { class: 'sec-note', text: info.side === 'inland' ? 'More than 200 m from the water\'s edge' : 'Within 200 m of the water\'s edge' }), facts));
    p.append(h('section', { class: 'sec' }, h('div', { class: 'sec-head' }, h('span', { class: 'sec-title', text: 'Water at the building' })), water));
    if (info.damage) {
      const d = info.damage;
      const dm = h('dl', { class: 'facts' });
      const addD = (k, v) => dm.append(h('dt', { text: k }), h('dd', { text: v }));
      addD('Depth above the first floor', info.wseMax > -90 ? fmtM(d.d) : '–');
      addD('Damage ratio', `${pct(d.mean)} (10th to 90th: ${pct(d.p10)} to ${pct(d.p90)})`);
      if (info.share < 1) addD('Value exposed', `${pct(info.share)} (two lowest of ${a.stories || Math.round(info.h / 3.1)} storeys)`);
      addD('Expected loss', fmtMoney(info.loss));
      const cv = h('div');
      p.append(h('section', { class: 'sec' }, h('div', { class: 'sec-head' }, h('span', { class: 'sec-title', text: 'Damage' }),
        h('span', { class: 'sec-sub', text: app.data.events.vulnerability.archetypes[a.arch] })), dm, cv,
      h('div', { class: 'sec-note', text: 'Curve for this building type and state. Band: 10th to 90th percentile. The marker is this building at its peak depth.' })));
      requestAnimationFrame(() => curveChart(cv, { depth: info.curve.depth, mean: info.curve.mean, p10: info.curve.p10, p90: info.curve.p90, at: info.wseMax > -90 && info.depthMax > 0.005 ? d : null }));
    } else p.append(h('section', { class: 'sec' }, h('div', { class: 'hint', text: 'No inventory record is matched to this footprint, so no value or damage is estimated.' })));
  }

  // ---------------------------------------------------------------- compare
  renderCompare() {
    const app = this.app, p = this.panels.compare, pins = app.pins, batch = app.batch;
    this.pinCount.hidden = !pins.length; this.pinCount.textContent = String(pins.length);
    p.replaceChildren();
    const intro = h('section', { class: 'sec' },
      h('div', { class: 'hint', text: 'Pin the run on screen, change the scenario, and pin again. Each later run is measured against run A.' }),
      h('div', { class: 'row-wrap' },
        h('button', { class: 'btn small solid', type: 'button', text: 'Pin this run', disabled: !!batch, on: { click: () => app.pinRun() } }),
        h('button', { class: 'btn small', type: 'button', text: 'Run the three defence cases', disabled: !!batch, title: 'No defences, the raised dune, and the dune with its gates, each run to the same moment and pinned', on: { click: () => app.compareDefences() } })));
    if (batch) intro.append(h('div', { class: 'callout', style: 'display:grid;gap:8px' },
      h('div', { style: 'display:flex;justify-content:space-between;gap:10px;align-items:baseline' },
        h('span', { text: `Running case ${batch.i} of ${batch.n}: ${batch.label}` }), h('button', { class: 'link-btn', type: 'button', text: 'Stop', on: { click: () => app.cancelBatch() } })),
      h('div', { class: 'progress' }, this._batchBar = h('i'))));
    p.append(intro);
    if (!pins.length) {
      if (!batch) p.append(h('section', { class: 'sec' }, h('div', { class: 'hint' }, h('strong', { text: 'Nothing pinned yet.' }),
        ' The three defence cases replay the event on screen with no defences, with the raised dune, and with the dune and its gates, and pin each an hour after the peak at the shore, when the water has spread.')));
      return;
    }
    const base = pins[0], letter = k => String.fromCharCode(65 + k);
    const hasBook = pins.every(q => q.book), loans = hasBook && pins.every(q => q.book.withLoan > 0);
    const runs = h('div', { class: 'runs' }, pins.map((q, k) => h('div', { class: 'run' },
      h('span', { class: 'pin-key', text: letter(k) }),
      h('div', {}, h('div', { class: 'run-name', text: q.event }),
        h('div', { class: 'run-sub', text: `${q.detail}. ${q.complete ? 'End of the event' : `At ${q.clock}`}.${k === 0 && pins.length > 1 ? ' Baseline.' : ''}` })),
      h('button', { class: 'link-btn', type: 'button', text: 'Remove', 'aria-label': `Remove run ${letter(k)}`, on: { click: () => app.removePin(q.id) } }))));
    const rows = [
      { label: 'Expected building loss', v: q => q.loss, f: fmtMoney, d: deltaMoney },
      { label: 'Buildings flooded', v: q => q.wet, f: fmtInt },
      { label: 'Above the first floor', v: q => q.aboveFF, f: fmtInt },
      ...(hasBook ? [{ label: 'Loss on the book', v: q => q.book.loss, f: fmtMoney, d: deltaMoney }, { label: 'Properties flooded', v: q => q.book.flooded, f: fmtInt }] : []),
      ...(loans ? [{ label: 'Loans over 100% LTV', v: q => q.book.over100, f: fmtInt }, { label: 'Loans over 80% LTV', v: q => q.book.over80, f: fmtInt },
        { label: 'Average LTV after', v: q => q.book.waAfter, f: pct1, d: v => `${(v * 100).toFixed(1)} pts`, eps: 0.0005 }] : []),
    ];
    const t = h('table', { class: 'cmp' });
    t.append(h('thead', {}, h('tr', {}, h('th', {}), pins.map((q, k) => h('th', {}, h('span', { class: 'pin-key', text: letter(k) }))))));
    const tb = h('tbody');
    for (const r of rows) {
      tb.append(h('tr', {}, h('td', { text: r.label }), pins.map((q, k) => {
        const v = r.v(q), d = v - r.v(base);
        const dEl = k === 0 ? null
          : Math.abs(d) < (r.eps ?? 0.5) ? h('span', { class: 'd', text: 'no change' })
            : h('span', { class: `d ${d < 0 ? 'down' : 'up'}` }, h('i'), `${d < 0 ? '−' : '+'}${(r.d || r.f)(Math.abs(d))}`);
        return h('td', {}, h('span', { class: 'v', text: r.f(v) }), dEl);
      })));
    }
    t.append(tb);
    p.append(h('section', { class: 'sec' }, runs),
      h('section', { class: 'sec' },
        pins.length > 1 ? h('div', { class: 'sec-head' }, h('span', { class: 'sec-title', text: 'Side by side' }), h('span', { class: 'sec-sub', text: 'change against run A' })) : null,
        h('div', { class: 'table-wrap' }, t),
        h('div', { class: 'row-wrap' },
          h('button', { class: 'btn small', type: 'button', text: 'Export CSV', on: { click: () => download('stormtwin_surge_comparison.csv', pinsCSV(pins)) } }),
          h('button', { class: 'btn small quiet', type: 'button', text: 'Clear all', on: { click: () => app.clearPins() } })),
        h('div', { class: 'sec-note', text: `Counts and losses use the peak water up to the moment each run was pinned.${hasBook && pins.some(q => q.book.synthetic) ? ' Book figures are for the synthetic sample book.' : ''} Up to ${MAX_PINS} runs are kept; they are not saved when the page closes.` })));
  }

  onPins() { this.renderCompare(); }
  onBatch() { this.renderCompare(); }

  // ================================================================ model notes
  openNotes() {
    this._closeMenu();
    const body = $('#notes-body'), app = this.app, V = app.validation, meta = app.data.meta, S = V.stats;
    if (!body.children.length) {
      const sec = (title, ...kids) => h('section', { class: 'note-sec' }, h('h3', { text: title }), ...kids);
      const para = (t) => h('p', { text: t });
      const tile = (label, value, sub) => h('div', { class: 'kpi' }, h('div', { class: 'kpi-label', text: label }), h('div', { class: 'kpi-value', text: value }), h('div', { class: 'kpi-sub', text: sub }));
      const g = app.sim.grid;
      this._valHost = h('div');
      const vt = h('div', { class: 'table-wrap' }), kt = h('div', { class: 'table-wrap' });
      const SM = V.stats, seen = V.observed;
      const sgn = v => `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(2)}`;
      const cell = (v, r, near) => (v == null ? (near == null ? 'Dry' : `Dry, ${near.toFixed(2)} nearby`) : `${v.toFixed(2)} (${sgn(v - r.obs)})`);
      const SHORT = { edge: 'Edge', inside: 'Inside', outside: 'Outside', usgs: 'USGS' };
      table(vt, [{ key: 'id', label: 'Mark' }, { key: 'kind', label: 'Kind', text: true, fmt: v => SHORT[v] }, { key: 'from_gulf_m', label: 'From Gulf', fmt: v => `${fmtInt(v)} m` },
        { key: 'obs', label: 'Surveyed', fmt: v => v.toFixed(2) },
        { key: 'raw', label: 'Sensor record', fmt: (v, r) => cell(v, r, r.nearby_raw) }, { key: 'corrected', label: 'With allowance', fmt: (v, r) => cell(v, r, r.nearby) }], V.hwm);
      const st = q => (q.n ? `${q.n} · ${sgn(q.bias)} / ${q.mae.toFixed(2)}` : '0');
      table(kt, [{ key: 'name', label: 'Marks' }, { key: 'n', label: 'Count', fmt: fmtInt },
        { key: 'raw', label: 'Sensor record', fmt: st }, { key: 'cor', label: 'With allowance', fmt: st }],
      [['all', 'All marks'], ['inside', MARK_KIND.inside], ['outside', MARK_KIND.outside], ['usgs_other', MARK_KIND.usgs], ['edge', MARK_KIND.edge]]
        .map(([k, name]) => ({ name, n: SM[k].n_marks, raw: SM[k].raw, cor: SM[k].corrected })));
      // the marks where the water was shallow: what each run does there
      const edge = V.hwm.filter(r => r.kind === 'edge');
      const er = edge.filter(r => r.raw != null).map(r => r.raw - r.obs), ec = edge.filter(r => r.corrected != null).map(r => r.corrected - r.obs);
      const short = edge.filter(r => r.raw == null && r.nearby_raw != null).map(r => (r.obs - r.nearby_raw).toFixed(2));
      const word = n => ['none', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'][n] ?? String(n);
      const cap = t => t.charAt(0).toUpperCase() + t.slice(1);
      const G = app.data.events.gauge, endAt = new Date(Date.parse(G.t0) + G.sensor_window_min[1] * 60000 - 5 * 3600000);
      const endClock = `${String(endAt.getUTCHours()).padStart(2, '0')}:${String(endAt.getUTCMinutes()).padStart(2, '0')}`;
      const edgeText = `${cap(word(edge.length))} marks lie less than ${V.edge_rule_m} m above the ground: wrack and debris lines and marks at floor level, where the flood ended. `
        + `The sensor run reaches ${word(er.length)} of them, within ${Math.max(...er.map(Math.abs)).toFixed(2)} m, and stops short of ${word(edge.length - er.length)}`
        + `${short.length ? ` (its water stands ${short.join(' and ')} m lower nearby)` : ''}. `
        + `The run with the allowance reaches ${word(ec.length)} and is ${sgn(Math.min(...ec))} to ${sgn(Math.max(...ec))} m from them${Math.min(...ec) > 0 ? ', so it carries the flood too far behind the town' : ''}.`;
      const far = V.hwm.find(r => r.id === 27665);
      const farText = far && far.raw == null && far.corrected == null
        ? ` Mark 27665 stands at ${far.obs.toFixed(2)} m beside the highway in the north-west corner, ${fmtInt(far.from_gulf_m)} m from the Gulf across open low ground. Neither run reaches it.` : '';
      body.append(
        sec('What it is',
          para('This is the storm-surge module of StormTwin: a hydrodynamic flood model of Mexico Beach, Florida, as the town stood before Hurricane Michael. It runs in this browser, on your graphics card, and turns the still water at each building into a damage ratio and a dollar loss. The lending and insurance tabs read those results for a book of loans or properties. The wind field of the storm is in the wind twin.')),
        sec('Resolution',
          h('div', { class: 'kpis' },
            tile('Grid', `${g.dx} m`, `${fmtInt(g.nx)} by ${fmtInt(g.ny)} cells, ${(meta.grid.width_m / 1000).toFixed(2)} by ${(meta.grid.height_m / 1000).toFixed(2)} km`),
            tile('Buildings', fmtInt(meta.city.buildings), `${fmtInt(meta.city.with_nsi)} matched to the structure inventory`),
            tile('Terrain', '1 m lidar', 'USGS 3DEP, flown in May 2017')),
          para('Terrain, building outlines and building heights come from the lidar survey of May 2017, and the imagery from October and November 2017, because the storm destroyed much of the town. Every building is in the model as an obstacle to the flow. Water depth is read at the open cells around each building, which is the street or yard at its doors.')),
        sec('What is solved',
          h('ul', {},
            h('li', { text: 'Two-dimensional shallow-water flow over land, in a local-inertia form, advanced in small time steps on the graphics card.' }),
            h('li', { text: `The Gulf boundary follows a water level record or a design surge. The Michael replay uses the USGS storm-tide sensor on the Mexico Beach pier (FLBAY03283), traced from the plot published in the National Hurricane Center report. The sensor sat at ${V.sensor.floor_m.toFixed(2)} m NAVD88; before the water reached it, the boundary follows the NOAA gauge at Apalachicola. The record ends at the sensor's floor: it is used until it comes within ${(G.sensor.tail_ft * 0.3048).toFixed(2)} m of that floor, at ${endClock} CDT, and from there the boundary falls over one hour to the NOAA gauge at Panama City.` }),
            h('li', { text: `The sensor record is filtered to take out the waves and peaks at ${V.sensor.filtered_peak_m.toFixed(2)} m. It is the still water this model solves, and the default replay uses it as it is. ${cap(word(V.offset_marks.length))} USGS marks surveyed in the town average ${V.offset_marks_mean_m.toFixed(2)} m, because they include the waves riding on the surge. The event "Michael with wave allowance" raises the peak of the boundary by the difference, ${V.offset_m.toFixed(2)} m.` }),
            h('li', { text: 'The canal and the lagoons are terrain that fills from the Gulf, not a boundary. Scrub and pine forest take the roughness used for those covers in storm-surge models of this coast.' }),
            h('li', { text: 'Rain falls uniformly. Drainage and infiltration are removal rates on wet land cells, not a sewer network.' }),
            h('li', { text: 'The raised dune and its gates raise the ground to their crest. Pumps remove water at a point.' }))),
        sec('Losses',
          h('ul', {},
            h('li', { text: 'A building takes damage once 15 cm of water stands against it. Damage ratios come from FloodVuln Global curves by building type, with the Florida calibration, as a function of depth above the first floor.' }),
            h('li', { text: `Values are structure and contents values from the USACE National Structure Inventory, matched to the outlines of 2017: ${fmtInt(meta.city.with_nsi)} of ${fmtInt(meta.city.buildings)} buildings carry a value. The inventory is the current one, so a building that was not rebuilt may carry none.` }),
            h('li', { text: 'The curves describe damage from standing water. They do not describe a house knocked off its piles by waves, which is what happened to much of the first rows here. The loss shown for this storm is the part that still water explains, not an estimate of what the storm cost.' }),
            h('li', { text: 'The range shown with each loss is the 10th to 90th percentile of the damage curves. It does not include uncertainty in the water levels.' }),
            h('li', { text: 'Loan-to-value after the event is the balance over the value less the expected loss. The sample mortgage book is synthetic.' }))),
        sec('Validation against Hurricane Michael',
          para(`Two surveys measured high-water marks after the storm. ${cap(word(SM.usgs.n_marks))} USGS marks (Open-File Report 2019-1059) and ${fmtInt(SM.kennedy.n_marks)} marks measured by Kennedy and others (2020) have published positions inside the model. None of the ${fmtInt(SM.all.n_marks)} was used to build the model or to set the wave allowance, which comes from ${word(V.offset_marks.length)} other USGS marks that are published without usable positions.`),
          h('div', { class: 'kpis' },
            tile('Sensor record, the default', `${SM.all.raw.mae.toFixed(2)} m`, `mean absolute error at ${SM.all.raw.n} of ${SM.all.n_marks} marks, bias ${sgn(SM.all.raw.bias)} m`),
            tile('With the wave allowance', `${SM.all.corrected.mae.toFixed(2)} m`, `mean absolute error at ${SM.all.corrected.n} of ${SM.all.n_marks} marks, bias ${sgn(SM.all.corrected.bias)} m`),
            tile('Marks inside buildings', `${SM.inside.raw.mae.toFixed(2)} / ${SM.inside.corrected.mae.toFixed(2)} m`, `error with the sensor record / with the allowance, ${SM.inside.n_marks} marks`)),
          h('div', { class: 'legend-row' },
            h('span', { class: 'key' }, h('i', { class: 'dot', style: 'background:var(--fg)' }), 'Sensor record'),
            h('span', { class: 'key' }, h('i', { class: 'dot', style: 'background:var(--series-1)' }), 'With the wave allowance')),
          this._valHost, kt,
          h('p', { class: 'field-hint', text: 'Each cell: marks the water reaches, then bias and mean absolute error in metres, model less survey.' }),
          para(`The sensor record is the still water, and the model run on it stands ${Math.abs(SM.inside.raw.bias).toFixed(1)} m below the marks inside buildings and ${Math.abs(SM.outside.raw.bias).toFixed(1)} m below the marks on outside walls. That gap is the waves, which the model leaves out: the same gauge shows waves about 2 m high at the peak (Kennedy and others, 2020). With the wave allowance the model is within ${SM.inside.corrected.mae.toFixed(1)} m of the marks inside buildings, but the extra height travels inland as if it were surge.`),
          para(edgeText + farText),
          vt,
          h('p', { class: 'field-hint', text: 'Metres NAVD88, with the difference from the survey in brackets. Dry: the water does not reach the mark; the figure is the highest water within 150 m of it.' }),
          h('div', { class: 'row-wrap' }, h('button', { class: 'btn small', type: 'button', text: 'Show the marks in the view', on: { click: () => { app.setLayer('hwm', true); this.layerEls.hwm.checked = true; this.closeOverlays(); app.toast('High-water marks are on. Turn them off under View.'); } } })),
          para(`Peak flooded land: ${V.flooded_area_km2_peak_raw.toFixed(2)} km² with the sensor record, ${V.flooded_area_km2_peak.toFixed(2)} km² with the allowance. No surveyed outline of the flooding was available, so the extent is checked only at the marks. Kennedy and others take a 15-minute mean of the same gauge as the surge; it peaks at ${V.sensor.mean_15min_peak_m.toFixed(2)} m, between the two runs. Elevations are in metres NAVD88.`)),
        sec('Model against what happened',
          para(`The National Hurricane Center reports ${fmtInt(seen.damaged)} of ${fmtInt(seen.town_buildings)} buildings in the town damaged and ${fmtInt(seen.destroyed)} of them destroyed, by wind, waves and surge together. By the end of the replay ${fmtInt(V.end.sensor.bldg_wet)} of the ${fmtInt(meta.city.buildings)} buildings in the model have had water at their walls and ${fmtInt(V.end.sensor.bldg_aboveff)} water over the first floor (${fmtInt(V.end.allowance.bldg_wet)} and ${fmtInt(V.end.allowance.bldg_aboveff)} with the wave allowance). The model has no wind and no wave forces, and the two counts are not the same list of buildings, so the gap is expected and is left as it is.`)),
        sec('Checks on the solver',
          h('dl', { class: 'facts' }, V.tests.flatMap(tt => [h('dt', { text: tt.name }), h('dd', { style: 'text-align:left;color:var(--fg-2)', text: tt.result })])),
          para(V.tests_note)),
        sec('Limits',
          h('ul', {},
            h('li', { text: 'One event at a time. The figures are losses for the scenario on screen, not an annual average or a return-period loss.' }),
            h('li', { text: 'Still water only: no wave forces, no erosion of the dunes during the storm, no wind damage and no failure of defences.' }),
            h('li', { text: 'The sea boundary is one water level for the whole shore, from one sensor. The surge was not the same along the coast.' }),
            h('li', { text: `Values are inventory estimates, not appraisals, and cover the ${fmtInt(meta.city.with_nsi)} buildings matched to the inventory.` }),
            h('li', { text: `The dune line and its gates are an illustrative alignment drawn parallel to the shore, ${meta.dune_line.setback_m} m behind the water's edge, not a surveyed or designed one. ${fmtInt(meta.dune_line.buildings_seaward)} buildings stand in front of it and stay exposed.` }),
            h('li', { text: 'Results vary slightly between graphics cards and playback speeds, because the time step adapts to the flow.' }))),
        sec('Data',
          h('ul', {}, meta.sources.map(s => h('li', { text: `${s.name.replace(' (Entanglix)', '')}: ${s.use.charAt(0).toLowerCase()}${s.use.slice(1)}` })))));
    }
    $('#scrim').hidden = false; $('#notes').hidden = false;
    $('#notes-close').focus();
    const pts = [];
    for (const r of V.hwm) {
      const label = `Mark ${r.id} · ${MARK_KIND[r.kind].toLowerCase()} · ${r.from_gulf_m} m from the Gulf`;
      if (r.raw != null) pts.push({ x: r.obs, y: r.raw, cat: 'raw', label });
      if (r.corrected != null) pts.push({ x: r.obs, y: r.corrected, cat: 'cor', label });
    }
    requestAnimationFrame(() => scatterChart(this._valHost, {
      points: pts, cats: [{ key: 'raw', name: 'Sensor record', color: 'var(--fg)' }, { key: 'cor', name: 'With the wave allowance', color: 'var(--series-1)' }],
      domain: [3.2, 6.6], height: 260, fmt: (v, tip) => (tip ? `${v.toFixed(2)} m` : v.toFixed(1)), xLabel: 'Surveyed mark, m NAVD88', yLabel: 'Model' }));
  }

  // ================================================================ your own book
  openOwnBook() {
    const app = this.app, dlg = $('#own-book');
    const file = h('input', { type: 'file', accept: '.csv,text/csv,text/plain', hidden: true });
    const err = h('div', { class: 'form-error', role: 'alert', hidden: true });
    file.addEventListener('change', async () => {
      const f = file.files[0]; if (!f) return;
      err.hidden = true;
      let res;
      try { res = parseBookCSV(await f.text(), app.data, app.geo, (x, y) => app.terrain.heightAt(x, y), y => app.riverMidX(y)); }
      catch (e) { res = { errors: [`The file could not be read: ${e.message}`] }; }
      if (res.errors.length) { err.textContent = res.errors.join(' '); err.hidden = false; file.value = ''; return; }
      this.closeOverlays();
      app.useOwnBook(res.assets, { name: f.name, total: res.total, outside: res.outside, unreadable: res.unreadable, truncated: res.truncated });
    });
    dlg.replaceChildren(
      h('h2', { id: 'own-book-title', text: 'Use your own book' }),
      h('p', { text: 'Score your own loans or policies against the scenario on screen: water depth at each property, damage, expected loss and loan-to-value after the event.' }),
      h('div', { class: 'assure' }, svg('<path d="M8 1.8 13 3.6v4.1c0 3-2 5.3-5 6.5-3-1.200-5-3.500-5-6.500V3.600Z" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/><path d="M5.700 8.100l1.700 1.700 3-3.300" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>'),
        h('div', { text: 'The file is read by this page, in your browser. Nothing is uploaded, sent or stored, and it is gone when you close or reload the tab.' })),
      h('p', {}, 'A CSV with the columns ', h('code', { text: 'latitude' }), ', ', h('code', { text: 'longitude' }), ' and ', h('code', { text: 'value' }), ', and optionally ',
        h('code', { text: 'balance' }), ', ', h('code', { text: 'id' }), ', ', h('code', { text: 'type' }), ' and ', h('code', { text: 'first_floor_m' }),
        `. The model covers Mexico Beach, Florida: rows outside it, and rows that cannot be read, are skipped and counted. Up to ${fmtInt(MAX_ROWS)} rows.`),
      err, file,
      h('div', { class: 'dialog-actions' },
        h('button', { class: 'btn solid', type: 'button', text: 'Choose a CSV file', on: { click: () => file.click() } }),
        h('button', { class: 'btn', type: 'button', text: 'Download a template', on: { click: () => download('stormtwin_surge_book_template.csv', TEMPLATE_CSV) } }),
        h('button', { class: 'btn quiet', type: 'button', text: 'Cancel', on: { click: () => this.closeOverlays() } })));
    $('#scrim').hidden = false; dlg.hidden = false;
    dlg.querySelector('button').focus();
  }

  closeOverlays() {
    $('#scrim').hidden = true; $('#notes').hidden = true; $('#own-book').hidden = true;
    this._closeMenu();
  }

  // ================================================================ per-frame updates
  frame(t) {
    const app = this.app, sim = app.sim, sc = sim.scenario;
    if (!sc) return;
    const playing = sim.status === 'running' || (sim.status === 'seeking' && sim.resumeAfterSeek);
    if (playing !== this._playing) {
      this._playing = playing;
      $('#ico-play').toggleAttribute('hidden', playing); $('#ico-pause').toggleAttribute('hidden', !playing);
      $('#btn-play').setAttribute('aria-label', playing ? 'Pause' : 'Run');
    }
    const clock = clockLabel(sc, sim.t);
    if (clock !== this._clock) { this._clock = clock; $('#clock').firstChild.nodeValue = clock; }
    const sub = app.batch ? `Computing case ${app.batch.i} of ${app.batch.n}…` : sim.status === 'seeking' ? `Computing to ${shortClock(sc, sim.seekTarget)}…` : sim.status === 'done' ? 'Event complete' :
      sim.status === 'paused' ? 'Paused' : sim.status === 'idle' ? 'Ready' : sim.status === 'error' ? 'Stopped' : `${fmtInt(sim.simRate)}× real time`;
    if (sub !== this._sub) { this._sub = sub; $('#clock-sub').textContent = sub; }
    this.timeline.update();
    if (app.batch && this._batchBar) this._batchBar.style.width = `${Math.round(app.batchProgress() * 100)}%`;
    if (t - this._last > 0.25) {
      this._last = t;
      if (this._resDirty || this.tab === 'insurance') { this._resDirty = false; this.updateTab(false); }
    }
  }

  onResults() {
    this._resDirty = true;
    if (this.tab === 'property' && now() - (this._t.prop || 0) > 1.5) { this._t.prop = now(); this.renderProperty(); }
  }

  // ================================================================ map interaction
  _bindCanvas() {
    const app = this.app, cv = $('#view'), card = $('#hovercard');
    let down = null, lastPick = 0, pend = null;
    cv.addEventListener('pointerdown', e => { down = { x: e.clientX, y: e.clientY, b: e.button }; app.viewer.cancelFly(); });
    cv.addEventListener('pointerup', e => {
      if (!down || e.button !== 0) { down = null; return; }
      const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
      down = null;
      if (moved > 5) return;
      const r = cv.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
      if (app.tool === 'select') { app.selectBuilding(app.viewer.pickBuilding(x, y)); return; }
      const g = app.viewer.groundAt(x, y);
      if (!g) return;
      if (app.tool === 'pump') app.addPump(g.x, g.y);
      else if (app.tool === 'draw') app.addDraftPoint(g.x, g.y);
    });
    cv.addEventListener('dblclick', e => { if (app.tool === 'draw') { e.preventDefault(); app.finishDraft(); } });
    cv.addEventListener('pointermove', e => {
      if (e.buttons || app.tool !== 'select' || e.pointerType === 'touch') { card.hidden = true; return; }
      pend = e;
      const t = performance.now();
      if (t - lastPick < 90) return;
      lastPick = t;
      const r = cv.getBoundingClientRect();
      const b = app.viewer.pickBuilding(pend.clientX - r.left, pend.clientY - r.top);
      if (b < 0) { card.hidden = true; return; }
      const info = app.sim.buildingInfo(b);
      card.replaceChildren(h('div', { class: 'hovercard-title', text: info.name || info.cls }),
        h('div', { class: 'hovercard-row' }, 'Water now', h('b', { text: info.depthNow > 0.005 ? fmtM(info.depthNow) : 'Dry' })),
        h('div', { class: 'hovercard-row' }, 'Peak depth', h('b', { text: info.depthMax > 0.005 ? fmtM(info.depthMax) : 'Dry' })),
        info.damage ? h('div', { class: 'hovercard-row' }, 'Damage', h('b', { text: info.depthMax > 0.005 && info.damage.mean > 0 ? pct(info.damage.mean) : 'None' })) : null,
        info.damage ? h('div', { class: 'hovercard-row' }, 'Expected loss', h('b', { text: info.loss > 0 ? fmtMoney(info.loss) : '–' })) : h('div', { class: 'hovercard-row' }, 'No inventory record'));
      card.hidden = false;
      card.style.left = `${Math.min(innerWidth - card.offsetWidth - 10, pend.clientX + 14)}px`;
      card.style.top = `${Math.min(innerHeight - card.offsetHeight - 10, pend.clientY + 14)}px`;
    });
    cv.addEventListener('pointerleave', () => { card.hidden = true; });
  }

  setToolBanner(tool, n = 0) {
    const b = $('#draw-banner'), cv = $('#view');
    cv.classList.toggle('drawing', tool === 'draw' || tool === 'pump');
    if (tool === 'select') { b.hidden = true; return; }
    const msg = tool === 'draw' ? (n < 2 ? 'Click the view to place barrier points.' : `${n} points. Double-click or press Enter to finish.`) : 'Click the view where the pump should draw water.';
    b.replaceChildren(h('span', { text: msg }),
      tool === 'draw' && n >= 2 ? h('button', { class: 'btn small solid', type: 'button', text: 'Finish', on: { click: () => this.app.finishDraft() } }) : null,
      h('button', { class: 'btn small', type: 'button', text: 'Cancel', on: { click: () => this.app.setTool('select') } }));
    b.hidden = false;
  }

  _bindKeys() {
    const app = this.app;
    window.addEventListener('keydown', e => {
      if (e.key === 'Escape') { app.setTool('select'); this.closeView(); this.closeOverlays(); return; }
      if (e.target.closest?.('input, select, textarea, button, a, [role="slider"]') && e.key !== 'Enter') return;
      if (!$('#scrim').hidden) return;
      if (e.key === ' ') { e.preventDefault(); app.togglePlay(); }
      else if (e.key === 'r' || e.key === 'R') { if (!e.ctrlKey && !e.metaKey) app.restart(); }
      else if (e.key === 'Enter' && app.tool === 'draw') app.finishDraft();
    });
  }
}
