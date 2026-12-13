// Interface of StormTwin: scenario rail, storm clock, insurance and lending views, the place panel,
// pinned-run comparison, view settings, model notes and the "use your own book" dialog.
// Application state and actions live in main.js.
import { lineChart, tableView } from './charts.js';
import { columnChart } from './fincharts.js';
import { Timeline } from './timeline.js';
import { MS_TO_MPH, saffir } from './wind.js';
import { parseBookCSV, bookCSV, toCSV, TEMPLATE_CSV, MAX_ROWS } from './book.js';
import { pinsCSV, MAX_PINS } from './compare.js';
import { groupAt } from './model.js';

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
const fmtInt = v => Math.round(v).toLocaleString('en-US');
/** An expected count: one decimal below 100, whole numbers above. */
const fmtExp = v => (v < 99.95 ? (Math.round(v * 10) / 10).toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) : fmtInt(v));
const moneyAbs = a => (a >= 999.95e6 ? `$${(a / 1e9).toFixed(2)}B` : a >= 1e6 ? `$${(a / 1e6).toFixed(1)}M` : a >= 1e3 ? `$${Math.round(a / 1e3)}K` : `$${Math.round(a)}`);
const fmtMoney = v => (v < 0 ? '−' : '') + moneyAbs(Math.abs(v));
const pct = v => `${Math.round(v * 100)}%`;
const pct1 = v => `${(v * 100).toFixed(1)}%`;
const pct2 = v => `${(v * 100).toFixed(2)}%`;
const mph = v => `${Math.round(v * MS_TO_MPH)} mph`;
const now = () => performance.now() / 1000;
const svg = (path, vb = '0 0 16 16') => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', vb); s.setAttribute('aria-hidden', 'true'); s.innerHTML = path; return s; };
const chev = () => { const s = svg('<path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>'); s.setAttribute('class', 'chev'); return s; };
function download(name, text, type = 'text/csv') {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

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
const field = (label, control, hint) => h('div', { class: 'field' }, h('div', { class: 'field-row' }, h('span', { class: 'field-label', text: label })), control, hint ? h('div', { class: 'field-hint', text: hint }) : null);
function table(host, columns, rows, onRow) {
  const t = tableView(host, columns, rows);
  for (const tr of t.tBodies[0].rows) columns.forEach((c, k) => { if (k === 0 || c.text) tr.cells[k]?.classList.add('text'); });
  if (onRow) [...t.tBodies[0].rows].forEach((tr, k) => { tr.classList.add('clickable'); tr.tabIndex = 0;
    tr.addEventListener('click', () => onRow(rows[k], k));
    tr.addEventListener('keydown', e => { if (e.key === 'Enter') onRow(rows[k], k); }); });
  return t;
}

const LAYERS = [['model', 'Model', 'Expected share of buildings damaged, by 1 km cell'], ['observed', 'Recorded', 'What FEMA recorded after the storm'], ['wind', 'Wind', 'Peak sustained wind so far']];
const RATES = [[0.5, '30 min/s', 'Half an hour of the storm per second'], [1, '1 h/s', 'One hour of the storm per second'], [2, '2 h/s', 'Two hours per second'], [4, '4 h/s', 'Four hours per second']];
const SEVERE_NOTE = 'A what-if run reads a model fitted to one storm, and that model is very sensitive to wind. It is most reliable near the actual track. Nearly every building recorded as destroyed stood in the strongest wind at Mexico Beach, where the storm surge also struck, so the model reads surge losses as wind: away from the actual track, treat the severe figures as an upper reading.';

export class UI {
  constructor(app) {
    this.app = app;
    this.tab = 'insurance';
    this.open = new Set();
    this._t = {};
    this.colors = this._colors();
    this._buildTop();
    this._buildTransport();
    this._buildViewPopover();
    this.timeline = new Timeline($('#timeline'), app, t => app.seek(t));
    this.timeline.setSteps(app.R.steps);
    this._buildTabs();
    this.renderLeft();
    this._buildLabels();
    this._bindKeys();
    this._bindCanvas();
    this.updateLegend();
    this.onScenario();
    this.onBook();
    if (app.M.meta.surge) $('#surge-link').hidden = false;
  }

  /** Colours of the view come from the brand tokens in scope on the stage (dark in both versions). */
  _colors() {
    const cs = getComputedStyle($('#stage'));
    const hex = v => { const s = v.trim().replace('#', ''); const f = s.length === 3 ? s.split('').map(c => c + c).join('') : s; return [0, 2, 4].map(k => parseInt(f.slice(k, k + 2), 16) / 255); };
    const tok = (name, fb) => { const v = cs.getPropertyValue(name); return /^\s*#[0-9a-f]{3,8}\s*$/i.test(v) ? hex(v) : hex(fb); };
    const H = [1, 2, 3, 4, 5, 6, 7].map((k, i) => tok(`--hurricane-${k}`, ['#0f2d25', '#0d4439', '#076150', '#12816b', '#30a188', '#68c2ab', '#a8e3d2'][i]));
    const fg = tok('--fg', '#f5f4f0'), none = [0.42, 0.42, 0.4];
    this.css = { h: [1, 2, 3, 4, 5, 6, 7].map(k => `var(--hurricane-${k})`) };
    return { damage: [H[1], H[3], H[5], H[6]], damageB: [H[3], H[4], H[5], H[6]], loss: tok('--loss', '#ee6f66'), warn: tok('--warn', '#e0b24a'), none,
      wind: [[0.16, 0.16, 0.155], [0.42, 0.42, 0.4], fg], windB: [[0.3, 0.3, 0.29], [0.6, 0.6, 0.58], fg] };
  }

  // ================================================================ top bar
  _buildTop() {
    const app = this.app;
    $('#btn-notes').addEventListener('click', () => this.openNotes());
    $('#btn-share').addEventListener('click', () => app.share());
    $('#btn-export').addEventListener('click', e => this._menu(e.currentTarget, this._exportItems()));
    $('#btn-more').addEventListener('click', e => this._menu(e.currentTarget, [
      { label: 'Model notes', sub: 'What is modelled, checks and limits', fn: () => this.openNotes() },
      { label: 'Share', sub: 'Copy a link to this scenario', fn: () => app.share() },
      'sep', ...this._exportItems(), 'sep',
      { label: 'Request access', href: '../#contact' },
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
      { label: 'Book results', sub: 'CSV, one row per loan or property', fn: () => download('stormtwin_book.csv', bookCSV(app.book.assets, app.bookS)) },
      { label: 'Results by county', sub: 'CSV, 13 counties', fn: () => download('stormtwin_counties.csv', this._countyCSV()) },
      { label: 'Scenario comparison', sub: app.pins.length ? `CSV, ${app.pins.length} pinned ${app.pins.length === 1 ? 'run' : 'runs'}` : 'Pin a run in the Compare tab first',
        fn: () => { if (app.pins.length) download('stormtwin_comparison.csv', pinsCSV(app.pins)); else { this.showTab('compare'); app.toast('Pin a run first, then export the comparison.'); } } },
      { label: 'Time series', sub: 'CSV, every 15 minutes of the storm', fn: () => download('stormtwin_series.csv', this._seriesCSV()) },
      { label: 'Image', sub: 'PNG of the current view', fn: () => app.screenshot() },
    ];
  }
  _countyCSV() {
    return toCSV(['county', 'fips', 'buildings', 'structure_value_usd', 'expected_damaged', 'expected_severe', 'expected_loss_usd', 'recorded_damaged', 'recorded_severe'],
      this.app.byCounty().map(r => [r.name, r.fips, r.n, Math.round(r.value), +r.any.toFixed(1), +r.sev.toFixed(1), Math.round(r.loss), r.obsAny, r.obsSev]));
  }
  _seriesCSV() {
    const app = this.app, R = app.R, st = app.state;
    const rows = R.steps.map((s, j) => { const t = this._totals(j); return [app.clockLabel(s.tau), +(s.tau / st.sc.speed).toFixed(2), +(s.vmax * MS_TO_MPH).toFixed(1), +t.any.toFixed(1), +t.sev.toFixed(1), Math.round(t.loss)]; });
    return toCSV(['clock', 'hours_from_landfall', 'max_wind_mph', 'expected_damaged_so_far', 'expected_severe_so_far', 'expected_loss_usd_so_far'], rows);
  }
  _totals(j) {
    const S = this.app.R.series, c = this.app.state.codeShare, L = this.app.state.lgd, m = (a, b) => S[a][j] * (1 - c) + S[b][j] * c;
    const any = m('built_n_any', 'code_n_any'), sev = m('built_n_sev', 'code_n_sev'), va = m('built_v_any', 'code_v_any'), vs = m('built_v_sev', 'code_v_sev');
    return { any, sev, loss: L.minor * (va - vs) + L.severe * vs };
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
    const sp = seg(RATES, app.state.rate, v => app.setRate(+v), 'seg num speed');
    sp.id = 'speed'; sp.setAttribute('aria-label', 'Playback speed');
    $('#speed').replaceWith(sp);
  }
  setPlaying(on) {
    $('#ico-play').toggleAttribute('hidden', on); $('#ico-pause').toggleAttribute('hidden', !on);
    $('#btn-play').setAttribute('aria-label', on ? 'Pause' : 'Run');
  }

  // ================================================================ view settings
  _buildViewPopover() {
    const app = this.app, d = app.state.display, pop = $('#view-pop'), btn = $('#btn-view');
    const lay = [['labels', 'Place names'], ['wind', 'Wind streaks'], ['cells', '1 km cells'], ['buildings', 'Buildings'], ['lines', 'County and state lines']];
    pop.append(
      field('Layer', seg(LAYERS, d.layer, v => app.setLayer(v)), 'Model: what the fitted model expects. Recorded: the FEMA damage record. Wind: the peak wind so far.'),
      field('Show', h('div', { class: 'pop-grid' }, lay.map(([k, label]) => toggle(label, d.layers[k], on => app.setShow(k, on))))),
      field('Camera', h('div', { class: 'views' }, app.views.map(v => h('button', { type: 'button', text: v.name, title: v.name, on: { click: () => app.viewer.flyTo(v) } })))),
      h('div', { class: 'row-2' },
        h('button', { class: 'btn small', type: 'button', text: 'Face north', on: { click: () => { const v = app.viewer.currentView(); v.azim = 0; app.viewer.flyTo(v, 1.2); } } }),
        h('button', { class: 'btn small', type: 'button', text: 'Save image', on: { click: () => app.screenshot() } })));
    const set = (open) => { pop.hidden = !open; btn.setAttribute('aria-expanded', String(open)); };
    btn.addEventListener('click', () => set(pop.hidden));
    document.addEventListener('pointerdown', e => { if (!pop.hidden && !pop.contains(e.target) && !btn.contains(e.target)) set(false); });
  }

  updateLegend() {
    const layer = this.app.state.display.layer, L = $('#legend'), c = this.css.h;
    const parts = [];
    const bar = (title, css, labels, note) => {
      parts.push(h('div', { class: 'legend-title', text: title }), h('div', { class: 'legend-bar', style: `background:${css}` }), h('div', { class: 'legend-scale' }, labels.map(l => h('span', { text: l }))));
      if (note) parts.push(h('div', { class: 'legend-note', text: note }));
    };
    const ramp = `linear-gradient(90deg, ${c[1]}, ${c[3]}, ${c[5]}, ${c[6]})`;
    if (layer === 'model') bar('Expected share of buildings damaged', ramp, ['0', '20%', '40%', '60% +'], '1 km cells. The share rises as the wind arrives.');
    if (layer === 'observed') {
      bar('Share of buildings with a FEMA damage record', ramp, ['0', '20%', '40%', '60% +'], null);
      parts.push(h('div', { class: 'legend-classes' },
        h('div', { class: 'legend-class' }, h('i', { style: 'background:var(--warn)' }), h('span', { text: 'Affected or Minor' }), h('span')),
        h('div', { class: 'legend-class' }, h('i', { style: 'background:var(--loss)' }), h('span', { text: 'Major or Destroyed' }), h('span')),
        h('div', { class: 'legend-class' }, h('i', { style: 'background:#6b6b66' }), h('span', { text: 'No damage record' }), h('span'))));
    }
    if (layer === 'wind') bar('Peak sustained wind so far', 'linear-gradient(90deg, #292928, #6b6b66, var(--fg))', ['40', '100', '165 mph'], 'A parametric wind field. It is too strong far from the eye.');
    L.replaceChildren(...parts);
    L.hidden = false;
  }

  // ================================================================ scenario wording
  describeSettings(sc) {
    const parts = [];
    if (sc.shiftKm) parts.push(`track ${Math.abs(sc.shiftKm).toFixed(0)} km ${sc.shiftKm < 0 ? 'west' : 'east'}`);
    if (Math.abs(sc.intensity - 1) > 1e-6) parts.push(`landfall ${Math.round(this.app.landfallMph * sc.intensity)} mph`);
    if (Math.abs(sc.size - 1) > 1e-6) parts.push(`size ×${sc.size.toFixed(2)}`);
    if (Math.abs(sc.speed - 1) > 1e-6) parts.push(`forward speed ×${sc.speed.toFixed(2)}`);
    const st = this.app.state;
    if (st.codeShare > 0) parts.push(`${pct(st.codeShare)} built to the 2010 code`);
    parts.push(`loss given damage ${pct(st.lgd.minor)} and ${pct(st.lgd.severe)}`);
    return parts.join(' · ');
  }
  describeRun() {
    const app = this.app, st = app.state, p = app.presets.find(x => x.id === st.preset);
    return { event: p ? p.name : 'Hurricane Michael, adjusted', detail: this.describeSettings(st.sc), tag: p ? p.tag : 'What if' };
  }

  /** The storm changed: chips over the view, the timeline, the fitted-range note. */
  onScenario() {
    const app = this.app, st = app.state, d = this.describeRun(), sc = st.sc;
    const chips = [h('span', { class: 'chip live' }, h('i'), d.event, h('span', { text: d.tag.toLowerCase() }))];
    if (st.preset === 'custom') {
      if (sc.shiftKm) chips.push(h('span', { class: 'chip extra' }, 'Track', h('span', { text: `${Math.abs(sc.shiftKm).toFixed(0)} km ${sc.shiftKm < 0 ? 'west' : 'east'}` })));
      if (Math.abs(sc.intensity - 1) > 1e-6) chips.push(h('span', { class: 'chip extra' }, 'Landfall', h('span', { text: `${Math.round(app.landfallMph * sc.intensity)} mph` })));
    }
    $('#chips').replaceChildren(...chips);
    this.timeline.setSteps(app.R.steps);
    this._t = {};
    this.renderPlace();
  }

  // ================================================================ scenario rail
  renderLeft() {
    const app = this.app, st = app.state, sc = st.sc, body = $('#left-body');
    const scroll = body.scrollTop;
    body.replaceChildren();
    const sec = (title, sub, ...kids) => h('section', { class: 'sec' }, h('div', { class: 'sec-head' }, h('span', { class: 'sec-title', text: title }), sub ? h('span', { class: 'sec-sub', text: sub }) : null), ...kids);
    const fold = (key, title, ...kids) => {
      const d = h('details', { class: 'sec', open: this.open.has(key) }, h('summary', {}, h('span', { text: title }), chev()), h('div', { class: 'fold-body' }, ...kids));
      d.addEventListener('toggle', () => { if (d.open) this.open.add(key); else this.open.delete(key); });
      return d;
    };
    const commit = () => { app.commit(); this._syncPresets(); };

    // --- event
    this.presetList = h('div', { class: 'opts', role: 'radiogroup', 'aria-label': 'Event' });
    this._fillPresets();
    body.append(sec('Event', null, this.presetList));

    // --- storm
    const L = app.landfallMph;
    body.append(sec('Storm', null,
      slider({ label: 'Track', min: -40, max: 40, step: 2, value: sc.shiftKm, fmt: v => (v === 0 ? 'as it happened' : `${Math.abs(v)} km ${v < 0 ? 'west' : 'east'}`),
        ticks: [[0, 'actual']], onInput: v => { sc.shiftKm = v; }, onCommit: commit,
        hint: 'Moves the whole track sideways, at right angles to its motion at landfall. About 20 km west takes the eye across Panama City.' }),
      slider({ label: 'Wind at landfall', min: Math.round(L * 0.95), max: Math.round(L * 1.05), step: 1, value: Math.round(L * sc.intensity), fmt: v => `${v} mph · ${saffir(v / MS_TO_MPH) ? `category ${saffir(v / MS_TO_MPH)}` : 'tropical storm'}`,
        ticks: [[Math.round(L), 'actual']], onInput: v => { sc.intensity = v === Math.round(L) ? 1 : v / L; }, onCommit: commit,
        hint: 'Scales the maximum wind at every step of the track. The range is narrow on purpose: the model was fitted to one storm and cannot score winds it never saw.' }),
      slider({ label: 'Size', min: 0.6, max: 2, step: 0.05, value: sc.size, fmt: v => `radius of maximum wind ×${v.toFixed(2)}`, ticks: [[1, 'actual']],
        onInput: v => { sc.size = v; }, onCommit: commit }),
      slider({ label: 'Forward speed', min: 0.5, max: 2, step: 0.05, value: sc.speed, fmt: v => `×${v.toFixed(2)}`, ticks: [[1, 'actual']],
        onInput: v => { sc.speed = v; }, onCommit: commit,
        hint: 'A faster storm has stronger wind on the right of its track and weaker wind on the left.' })));

    // --- buildings
    this.codeNote = h('div', { class: 'callout', hidden: st.codeShare <= 0, text: 'The record supports the code effect for any damage. For the severe class the fitted model does not show a reduction, so read the severe figures in this case with care.' });
    body.append(sec('Buildings', null,
      slider({ label: 'Built to the 2010 code', min: 0, max: 1, step: 0.05, value: st.codeShare, fmt: v => (v === 0 ? 'as built' : `${pct(v)} of buildings`),
        onInput: v => { app.setStock(v); this.codeNote.hidden = v <= 0; },
        hint: 'Treats that share of every cell as if built in 2010 to 2018 under the Florida Building Code, with every other attribute unchanged.' }),
      this.codeNote));

    // --- loss given damage
    body.append(sec('Loss given damage', 'assumption',
      slider({ label: 'Affected or Minor', min: 0.01, max: 0.25, step: 0.01, value: st.lgd.minor, fmt: v => `${pct(v)} of structure value`, onInput: v => app.setLgd('minor', v) }),
      slider({ label: 'Major or Destroyed', min: 0.4, max: 1, step: 0.05, value: st.lgd.severe, fmt: v => `${pct(v)} of structure value`, onInput: v => app.setLgd('severe', v) }),
      h('div', { class: 'field-hint', text: 'The model gives the chance of damage, not its cost. These two shares turn it into dollars. They are assumptions, not fitted values: see Model notes.' })));

    body.append(fold('about', 'What moves and what does not',
      h('div', { class: 'hint', text: 'The storm controls change the wind at every cell. Damage then follows from tables of the fitted model for the buildings in that cell. Nothing else changes: the buildings stay where they are and as they were recorded.' })));
    body.scrollTop = scroll;
  }
  _fillPresets() {
    const app = this.app, st = app.state;
    this.presetList.replaceChildren(...app.presets.map(p => {
      const on = st.preset === p.id;
      return h('button', { class: 'opt', type: 'button', role: 'radio', 'aria-checked': String(on), on: { click: () => app.applyPreset(p.id) } },
        h('span', { class: 'opt-dot' }),
        h('span', { class: 'opt-top' }, h('span', { class: 'opt-name', text: p.name }), h('span', { class: 'tag', text: p.tag })),
        on ? h('span', { class: 'opt-note', text: p.note }) : null);
    }));
  }
  _syncPresets() { this._fillPresets(); }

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
    if (k === 'scenario') {
      appEl.dataset.mtab = 'scenario';
      for (const [n, b] of Object.entries(this.tabBtns)) b.setAttribute('aria-selected', String(n === 'scenario'));
      return;
    }
    if (!this.panels[k]) k = 'insurance';
    appEl.dataset.mtab = 'panel';
    this.tab = k;
    for (const [n, b] of Object.entries(this.tabBtns)) b.setAttribute('aria-selected', String(n === k));
    for (const [n, p] of Object.entries(this.panels)) p.hidden = n !== k;
    this._t = {};
    if (k === 'place') this.renderPlace();
    if (k === 'compare') this.renderCompare();
    this.onResults(true);
  }
  _kpi(label, { hero = false, key = null } = {}) {
    const v = h('div', { class: 'kpi-value', text: '–' }), s = h('div', { class: 'kpi-sub', text: ' ' });
    const l = h('div', { class: 'kpi-label' }, key ? h('i', { style: `background:${key}` }) : null, label);
    return { el: h('div', { class: `kpi${hero ? ' hero' : ''}` }, l, v, s), v, s, l };
  }

  // ---------------------------------------------------------------- insurance
  _buildInsurance() {
    const p = this.panels.insurance, I = this.I = {}, T = this.app.M.meta.totals.product;
    I.any = this._kpi('Buildings damaged, expected', { hero: true, key: 'var(--series-1)' });
    I.sev = this._kpi('Severe, expected'); I.share = this._kpi('Share of buildings');
    I.loss = this._kpi('Loss to structures', { key: 'var(--loss)' }); I.val = this._kpi('Structure value');
    I.val.v.textContent = fmtMoney(T.value_usd); I.val.s.textContent = `${fmtInt(T.n)} buildings in 13 counties`;
    I.state = h('div', { class: 'sec-note' });
    const c = h('div');
    I.chart = lineChart(c, { height: 150, title: 'Buildings expected to be damaged, so far', yFmt: (v, tip) => (tip ? `${fmtInt(v)} buildings` : v >= 1000 ? `${Math.round(v / 1000)}K` : String(Math.round(v))),
      xFmt: v => this.app.shortClock(v), yMin: 0, yMaxMin: 100,
      series: [{ key: 'any', name: 'Expected, so far', color: 'var(--series-1)', area: true }, { key: 'obs', name: 'Recorded by FEMA', color: 'var(--series-2)' }] });
    I.range = h('div', { class: 'callout', hidden: true });
    I.severe = h('div', { class: 'callout', hidden: true, text: SEVERE_NOTE });
    I.table = h('div', { class: 'table-wrap' });
    p.append(
      h('section', { class: 'sec' }, h('div', { class: 'kpis' }, I.any.el, I.sev.el, I.share.el, I.loss.el, I.val.el), I.state, I.range, I.severe),
      h('section', { class: 'sec' }, h('div', { class: 'sec-head' }, h('span', { class: 'sec-title', text: 'Damage through the event' }), h('span', { class: 'sec-sub', text: 'buildings, any FEMA level' })),
        h('div', { class: 'legend-row' }, h('span', { class: 'key' }, h('i', { style: 'background:var(--series-1)' }), 'Expected, so far'), I.obsKey = h('span', { class: 'key' }, h('i', { style: 'background:var(--series-2)' }), 'Recorded by FEMA')),
        c),
      h('section', { class: 'sec' }, h('div', { class: 'sec-head' }, h('span', { class: 'sec-title', text: 'By county' }), h('span', { class: 'sec-sub', text: 'expected against recorded' })), I.table,
        h('div', { class: 'sec-note', text: 'A cell counts in the county that holds most of its buildings. Recorded: buildings with a FEMA remote-sensing damage record. Loss follows the loss-given-damage assumption in the scenario rail.' })));
  }

  updateInsurance(force) {
    const app = this.app, I = this.I, t = app.totals, T = app.M.meta.totals.product, st = app.state, R = app.R;
    const actual = st.preset === 'actual' && st.codeShare === 0;
    I.any.v.textContent = fmtInt(t.any);
    I.any.s.textContent = actual ? `with any FEMA damage level · ${fmtInt(T.obs_any)} recorded after the storm` : `with any FEMA damage level · ${fmtInt(T.obs_any)} recorded for the actual storm`;
    I.sev.v.textContent = fmtInt(t.sev);
    I.sev.s.textContent = actual ? `Major or Destroyed · ${fmtInt(T.obs_sev)} recorded` : 'Major or Destroyed';
    I.share.v.textContent = pct1(t.any / T.n);
    I.share.s.textContent = `damaged, of ${fmtInt(T.n)}`;
    I.loss.v.textContent = fmtMoney(t.loss);
    I.loss.s.textContent = `if damage costs ${pct(st.lgd.minor)} and ${pct(st.lgd.severe)} of value: an assumption, not calibrated to claims`;
    I.state.textContent = app.done
      ? (actual ? 'End of the event. At the actual track the expected counts match the record closely because the model was fitted to this storm.' : 'End of the event.')
      : `So far, at ${app.clockLabel(app.tau)} (${app.relClock(app.tau)} from landfall). Damage accumulates as the peak wind at each cell rises.`;
    const capShare = R.capped / R.total, lowShare = R.below / R.total;
    I.range.hidden = capShare < 0.001 && lowShare < 0.001;
    if (!I.range.hidden) {
      I.range.textContent = [capShare >= 0.001 ? `${pct1(capShare)} of buildings see wind above the strongest in the fitting data (${mph(R.cap)}); their wind is held at that value for damage, so the model is not extrapolated upwards.` : '',
        lowShare >= 0.001 ? `${pct1(lowShare)} see a peak below the weakest wind in the fitting data (${mph(R.floor)}); the model is extrapolated downwards there.` : ''].filter(Boolean).join(' ');
    }
    I.severe.hidden = st.preset === 'actual';
    if (force || now() - (this._t.ins || 0) > 0.5) {
      this._t.ins = now();
      const any = R.steps.slice(0, app.j + 1).map((s, j) => [s.tau, this._totals(j).any]);
      const data = { any };
      data.obs = st.preset === 'actual' ? [[app.t0, T.obs_any], [app.t1, T.obs_any]] : [];
      I.obsKey.hidden = st.preset !== 'actual';
      I.chart.update(data, app.t0, app.t1, app.tau);
      const rows = app.byCounty().filter(r => r.n > 0).sort((a, b) => b.any - a.any);
      table(I.table, [{ key: 'name', label: 'County', fmt: v => v.replace(' County', '') }, { key: 'any', label: 'Expected', fmt: fmtInt },
        { key: 'obsAny', label: 'Recorded', fmt: fmtInt }, { key: 'sev', label: 'Severe', fmt: fmtExp }, { key: 'loss', label: 'Loss', fmt: fmtMoney }], rows);
    }
  }

  // ---------------------------------------------------------------- lending
  _buildLending() {
    const p = this.panels.lending, L = this.L = {};
    L.title = h('b'); L.badge = h('span', { class: 'tag' }); L.desc = h('div', { class: 'sec-note' });
    L.own = h('button', { class: 'btn small', type: 'button', text: 'Use your own book', on: { click: () => this.openOwnBook() } });
    L.back = h('button', { class: 'btn small', type: 'button', text: 'Back to the sample book', hidden: true, on: { click: () => this.app.useSampleBook() } });
    L.dl = h('button', { class: 'btn small quiet', type: 'button', text: 'Download results', on: { click: () => download('stormtwin_book.csv', bookCSV(this.app.book.assets, this.app.bookS)) } });
    L.loss = this._kpi('Expected loss on the book', { hero: true, key: 'var(--loss)' });
    L.n = this._kpi('Loans'); L.dmg = this._kpi('Homes damaged, expected');
    L.upb = this._kpi('Unpaid balance'); L.value = this._kpi('Collateral value');
    L.o100 = this._kpi('Loans over 100% LTV, expected'); L.o80 = this._kpi('Loans over 80% LTV, expected');
    L.wa = this._kpi('Average LTV, before and after'); L.wa.el.style.gridColumn = '1 / -1';
    const c = h('div');
    L.chart = columnChart(c, { height: 158, title: 'Loans by loan-to-value band, before and expected after the event', xTitle: 'Loan-to-value, %', yFmt: (v, tip) => (tip ? `${fmtExp(v)} loans` : fmtInt(v)),
      series: [{ key: 'before', name: 'Before the event', color: 'var(--series-2)' }, { key: 'after', name: 'Expected after', color: 'var(--series-1)' }] });
    L.ltvSec = h('section', { class: 'sec' },
      h('div', { class: 'sec-head' }, h('span', { class: 'sec-title', text: 'Loan-to-value, before and after' }), h('span', { class: 'sec-sub', text: 'number of loans' })),
      h('div', { class: 'legend-row' }, h('span', { class: 'key' }, h('i', { class: 'box', style: 'background:var(--series-2)' }), 'Before the event'),
        h('span', { class: 'key' }, h('i', { class: 'box', style: 'background:var(--series-1)' }), 'Expected after')),
      c, h('span', { class: 'field-hint', text: 'After: each home is undamaged, damaged or severely damaged with the shares of its cell, so the counts are expectations and need not be whole numbers.' }));
    L.noLtv = h('section', { class: 'sec', hidden: true }, h('div', { class: 'hint', text: 'This book has no balance column, so loan-to-value is not shown. Add a balance to each row to see it.' }));
    L.top = h('div', { class: 'table-wrap' });
    L.topSec = h('section', { class: 'sec' }, h('div', { class: 'sec-head' }, h('span', { class: 'sec-title', text: 'Largest expected losses' }), h('span', { class: 'sec-sub', text: 'select a row to fly there' })), L.top);
    L.foot = h('div', { class: 'sec-note' });
    p.append(
      h('section', { class: 'sec' }, h('div', { class: 'book-head' }, h('div', { class: 'book-title' }, L.title, L.badge), L.desc, h('div', { class: 'row-wrap' }, L.own, L.back, L.dl))),
      h('section', { class: 'sec' }, h('div', { class: 'kpis' }, L.loss.el, L.n.el, L.dmg.el, L.upb.el, L.value.el, L.o100.el, L.o80.el, L.wa.el)),
      L.ltvSec, L.noLtv, L.topSec, h('section', { class: 'sec' }, L.foot));
  }

  onBook() {
    const app = this.app, L = this.L, b = app.book;
    if (!L || !b) return;
    const own = b.kind === 'own';
    L.title.textContent = own ? b.name : 'Sample mortgage book';
    L.badge.textContent = own ? 'In your browser' : 'Synthetic';
    L.desc.textContent = own
      ? `${fmtInt(b.assets.length)} of ${fmtInt(b.total)} rows are inside the model area${b.outside || b.unreadable ? `; ${fmtInt(b.outside)} outside it and ${fmtInt(b.unreadable)} unreadable were skipped` : ''}. The file was read by this page in your browser. Nothing was uploaded.`
      : '600 single-family homes drawn at random from the buildings in the model, each with a synthetic loan at 55 to 90% loan-to-value. Values are structure values from the public inventory. No real borrowers or balances.';
    L.back.hidden = !own;
    L.own.textContent = own ? 'Load another file' : 'Use your own book';
    L.foot.textContent = `${own ? '' : 'Loan ids, balances and loan-to-value in this book are synthetic. '}Each property takes the expected damage shares of its 1 km cell, not a figure of its own, and the loss uses the loss-given-damage assumption in the scenario rail.`;
    this._t = {}; this._ltvKey = '';
    this.onResults(true);
  }

  updateLending(force) {
    const app = this.app, L = this.L, S = app.bookS, P = app.book.assets, loans = S.withLoan > 0;
    L.loss.v.textContent = fmtMoney(S.loss);
    L.loss.s.textContent = `${loans ? `${pct2(S.lossLoans / S.upb)} of unpaid balance` : `${pct2(S.loss / S.value)} of ${fmtMoney(S.value)} value`} · under the loss-given-damage assumption, not calibrated to claims`;
    L.n.l.lastChild.nodeValue = loans ? 'Loans' : 'Properties';
    L.n.v.textContent = fmtInt(S.n);
    L.n.s.textContent = loans ? `${fmtMoney(S.upb / S.withLoan)} average balance` : `${fmtMoney(S.value / S.n)} average value`;
    L.dmg.v.textContent = fmtExp(S.damaged);
    L.dmg.s.textContent = `of ${fmtInt(S.n)} · ${fmtExp(S.severe)} severe`;
    L.upb.v.textContent = loans ? fmtMoney(S.upb) : '–';
    L.upb.s.textContent = loans ? 'current balance of the loans' : 'no balance column';
    L.value.v.textContent = fmtMoney(S.value);
    L.value.s.textContent = app.book.kind === 'own' ? 'as given in the file' : 'structure value per home';
    L.o100.v.textContent = loans ? fmtExp(S.over100After) : '–';
    L.o100.s.textContent = loans ? `${fmtInt(S.over100Before)} before the event` : ' ';
    L.o80.v.textContent = loans ? fmtExp(S.over80After) : '–';
    L.o80.s.textContent = loans ? `${fmtInt(S.over80Before)} before the event` : ' ';
    L.wa.v.replaceChildren(...(loans ? [pct1(S.waBefore), h('small', { text: 'to' }), pct1(S.waAfter)] : ['–']));
    L.wa.s.textContent = loans ? 'balance over value across the book; after uses value less the expected loss' : ' ';
    L.ltvSec.hidden = !loans; L.noLtv.hidden = loans;
    if (loans) {
      const key = S.bins.map(b => `${b.before}/${b.after.toFixed(1)}`).join(',');
      if (key !== this._ltvKey) {
        this._ltvKey = key;
        L.chart.update(S.bins.map(b => ({ label: `${b.label}% loan-to-value`, short: b.key === 'u60' ? '<60' : b.key === 'o100' ? '>100' : b.label.replace(' to ', '–'), values: { before: b.before, after: b.after } })));
      }
    }
    if (force || now() - (this._t.lend || 0) > 1) {
      this._t.lend = now();
      const rows = S.rows.filter(r => r.loss > 1).sort((a, b) => b.loss - a.loss).slice(0, 10);
      if (!rows.length) L.top.replaceChildren(h('div', { class: 'hint', text: 'No expected loss yet. The wind reaches the first homes as the storm nears the coast.' }));
      else table(L.top, [{ key: 'id', label: loans ? 'Loan' : 'Property' }, { key: 'wind', label: 'Peak wind', fmt: v => mph(v) }, { key: 'pAny', label: 'Damage', fmt: pct },
        { key: 'pSev', label: 'Severe', fmt: v => (v < 0.005 ? '<1%' : pct(v)) }, { key: 'loss', label: 'Loss', fmt: fmtMoney }], rows,
      r => { const a = P[r.k]; app.selectGroup(a.g, false); app.flyToGroup(a.g); });
    }
  }

  // ---------------------------------------------------------------- place
  renderPlace() {
    const app = this.app, p = this.panels?.place; if (!p) return;
    const g = app.selected, G = app.M.G;
    p.replaceChildren();
    if (g == null) {
      p.append(h('section', { class: 'sec' }, h('div', { class: 'hint' }, h('strong', { text: 'No place selected.' }), ' Click the map to read one 1 km cell: its buildings, the peak wind, the expected damage and what FEMA recorded there.'),
        h('div', { class: 'row-wrap' }, app.M.meta.places.filter(q => q.rank === 0).map(q => h('button', { class: 'btn small', type: 'button', text: q.name,
          on: { click: () => { const k = groupAt(G, q.lon, q.lat); if (k >= 0) { app.selectGroup(k); app.flyToGroup(k); } } } })))));
      this.P = null; return;
    }
    const near = app.nearestPlace(G.lon[g], G.lat[g]), P = this.P = { g };
    const kind = G.kind[g] === 0 ? '1 km cell' : G.kind[g] === 1 ? '5 km block' : 'County remainder';
    P.wind = this._kpi('Peak wind so far', { hero: true });
    P.any = this._kpi('Damaged, expected'); P.sev = this._kpi('Severe, expected');
    P.n = this._kpi('Buildings'); P.loss = this._kpi('Loss, under the assumption', { key: 'var(--loss)' });
    P.n.v.textContent = fmtInt(G.n[g]); P.n.s.textContent = `${fmtMoney(G.value[g])} structure value`;
    const c = h('div');
    P.chart = lineChart(c, { height: 140, title: 'Sustained wind at this place through the event', yFmt: (v, tip) => (tip ? `${Math.round(v)} mph` : String(Math.round(v))), xFmt: v => app.shortClock(v), yMin: 0, yMaxMin: 60,
      series: [{ key: 'w', name: 'Sustained wind', color: 'var(--series-1)', area: true }] });
    P.series = app.windSeries(g);
    p.append(
      h('section', { class: 'sec' }, h('div', { class: 'book-head' }, h('div', { class: 'book-title' }, h('b', { text: near.km < 1.5 ? near.name : `${Math.round(near.km)} km from ${near.name}` }), h('span', { class: 'tag', text: kind })),
        h('div', { class: 'sec-note', text: `${app.M.meta.counties[G.county[g]].name} · ${Math.abs(G.lat[g]).toFixed(2)}°N ${Math.abs(G.lon[g]).toFixed(2)}°W` }))),
      h('section', { class: 'sec' }, h('div', { class: 'kpis' }, P.wind.el, P.any.el, P.sev.el, P.n.el, P.loss.el)),
      h('section', { class: 'sec' }, h('div', { class: 'sec-head' }, h('span', { class: 'sec-title', text: 'Wind at this place' }), h('span', { class: 'sec-sub', text: 'mph, sustained' })), c),
      h('section', { class: 'sec' }, h('div', { class: 'sec-head' }, h('span', { class: 'sec-title', text: 'Recorded by FEMA' })),
        h('dl', { class: 'facts' }, h('dt', { text: 'Buildings with a damage record' }), h('dd', { text: `${fmtInt(G.obsAny[g])} of ${fmtInt(G.n[g])}` }),
          h('dt', { text: 'Major or Destroyed' }), h('dd', { text: fmtInt(G.obsSev[g]) })),
        h('div', { class: 'row-wrap' }, h('button', { class: 'btn small quiet', type: 'button', text: 'Clear selection', on: { click: () => app.selectGroup(null) } }))));
    this.updatePlace();
  }
  updatePlace() {
    const app = this.app, P = this.P; if (!P) return;
    const g = P.g, grp = app.grp, G = app.M.G, v = grp.wind[g], cat = saffir(v);
    P.wind.v.textContent = mph(v);
    P.wind.s.textContent = `${cat ? `category ${cat} wind` : 'below hurricane force'}${v > app.R.cap + 1e-6 ? ` · held at ${mph(app.R.cap)} for damage` : ''}`;
    P.any.v.textContent = fmtExp(grp.any[g] * G.n[g]); P.any.s.textContent = `${pct1(grp.any[g])} of buildings`;
    P.sev.v.textContent = fmtExp(grp.sev[g] * G.n[g]); P.sev.s.textContent = `${pct2(grp.sev[g])} of buildings`;
    P.loss.v.textContent = fmtMoney(grp.loss[g]); P.loss.s.textContent = `${pct2(grp.loss[g] / G.value[g])} of value`;
    P.chart.update({ w: P.series }, app.t0, app.t1, app.tau);
  }

  // ---------------------------------------------------------------- compare
  renderCompare() {
    const app = this.app, p = this.panels.compare, pins = app.pins;
    this.pinCount.hidden = !pins.length; this.pinCount.textContent = String(pins.length);
    p.replaceChildren();
    p.append(h('section', { class: 'sec' },
      h('div', { class: 'hint', text: 'Pin the run on screen, change the scenario, and pin again. Each later run is measured against run A.' }),
      h('div', { class: 'row-wrap' },
        h('button', { class: 'btn small solid', type: 'button', text: 'Pin this run', on: { click: () => app.pinRun() } }),
        h('button', { class: 'btn small', type: 'button', text: 'Run four standard cases', title: 'The actual storm, its track 20 km west and 20 km east, and a larger storm, each to the end of the event', on: { click: () => app.compareCases() } }))));
    if (!pins.length) {
      p.append(h('section', { class: 'sec' }, h('div', { class: 'hint' }, h('strong', { text: 'Nothing pinned yet.' }),
        ' The four standard cases are the storm as it happened, its track moved 20 km west and 20 km east, and a storm one and a half times as wide, each taken to the end of the event with the stock and loss assumption now in the rail.')));
      return;
    }
    const base = pins[0], letter = k => String.fromCharCode(65 + k);
    const hasBook = pins.every(q => q.book), loans = hasBook && pins.every(q => q.book.withLoan > 0);
    const runs = h('div', { class: 'runs' }, pins.map((q, k) => h('div', { class: 'run' },
      h('span', { class: 'pin-key', text: letter(k) }),
      h('div', {}, h('div', { class: 'run-name', text: q.event }), h('div', { class: 'run-sub', text: `${q.detail}. ${q.clock}.${k === 0 && pins.length > 1 ? ' Baseline.' : ''}` })),
      h('button', { class: 'link-btn', type: 'button', text: 'Remove', 'aria-label': `Remove run ${letter(k)}`, on: { click: () => app.removePin(q.id) } }))));
    const rows = [
      { label: 'Expected loss to structures', v: q => q.loss, f: fmtMoney },
      { label: 'Buildings damaged', v: q => q.any, f: fmtInt },
      { label: 'Severe damage', v: q => q.sev, f: fmtInt },
      ...(hasBook ? [{ label: 'Loss on the book', v: q => q.book.loss, f: fmtMoney }, { label: 'Homes damaged in the book', v: q => q.book.damaged, f: fmtExp, eps: 0.05 }] : []),
      ...(loans ? [{ label: 'Loans over 100% LTV', v: q => q.book.over100, f: fmtExp, eps: 0.05 }, { label: 'Loans over 80% LTV', v: q => q.book.over80, f: fmtExp, eps: 0.05 },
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
          h('button', { class: 'btn small', type: 'button', text: 'Export CSV', on: { click: () => download('stormtwin_comparison.csv', pinsCSV(pins)) } }),
          h('button', { class: 'btn small quiet', type: 'button', text: 'Clear all', on: { click: () => app.clearPins() } })),
        h('div', { class: 'sec-note', text: `Counts are expectations over all 130,744 buildings. Dollar figures depend on the loss-given-damage assumption of each run.${hasBook && pins.some(q => q.book.synthetic) ? ' Book figures are for the synthetic sample book.' : ''} ${SEVERE_NOTE} Up to ${MAX_PINS} runs are kept; they are not saved when the page closes.` })));
  }
  onPins() { this.renderCompare(); if (this.app.pins.length) this.showTab('compare'); }

  // ================================================================ model notes
  openNotes() {
    this._closeMenu();
    const body = $('#notes-body'), app = this.app, meta = app.M.meta, T = meta.totals, W = meta.wind, C = meta.context;
    if (!body.children.length) {
      const sec = (title, ...kids) => h('section', { class: 'note-sec' }, h('h3', { text: title }), ...kids);
      const para = (t) => h('p', { text: t });
      const tile = (label, value, sub) => h('div', { class: 'kpi' }, h('div', { class: 'kpi-label', text: label }), h('div', { class: 'kpi-value', text: value }), h('div', { class: 'kpi-sub', text: sub }));
      const lv = meta.fema_levels_michael || {};
      body.append(
        sec('What it is',
          para('StormTwin replays Hurricane Michael over the Florida Panhandle and south-west Georgia and lets you change the storm. A wind field gives the peak wind at every place; a fragility model fitted to the damage FEMA recorded after the storm gives what is lost there. The insurance and lending tabs read those results for all buildings or for a book.')),
        sec('Scale',
          h('div', { class: 'kpis' },
            tile('Buildings', fmtInt(T.product.n), '13 counties in Florida and Georgia that FEMA assessed'),
            tile('Structure value', fmtMoney(T.product.value_usd), 'public structure inventory (USACE NSI)'),
            tile('Cells', fmtInt(app.M.G.count), '1 km cells with five buildings or more, and coarser groups for the rest'))),
        sec('Wind',
          h('ul', {},
            h('li', { text: 'A Holland (1980) radial profile scaled to the best-track intensity, plus half the forward speed on the right of the motion, evaluated every 15 minutes along the NOAA best track. The result is the 1-minute sustained wind at 10 m in open terrain.' }),
            h('li', { text: 'The best track has no wind radius for 2018, so the radius of maximum wind follows Willoughby and others (2006) and the profile shape follows Vickery and Wadhera (2008).' }),
            h('li', { text: 'This field is too strong far from the eye: in the model every one of the 130,744 buildings reaches hurricane force, including those well inland in Georgia. Read the wind map as a pattern, and do not count exposure by wind band from it.' }),
            h('li', { text: 'The streaks in the view show the direction of the flow as a drawing convention. The model itself uses wind speed only.' }))),
        sec('Damage',
          h('ul', {},
            h('li', { text: 'Two stages, each a logistic curve in wind with the building\'s construction, use, storeys, design era and foundation: the chance of any FEMA damage level, and the chance that a damaged building is Major or Destroyed.' }),
            h('li', { text: 'The model itself is not in this page. For each 1 km cell with five buildings or more, the page holds a table of the expected share damaged against the wind at that cell, worked out from the model for the buildings standing there. Buildings in sparser cells are pooled into larger groups, so the totals cover all buildings.' }),
            h('li', { text: `In the Michael record every damage point is either Affected (${fmtInt(lv.AFF || 0)} points) or Destroyed (${fmtInt(lv.DES || 0)} points). The two model classes are named for the wider FEMA scale: Affected or Minor, and Major or Destroyed.` }))),
        sec('Fitted to this storm',
          para('The model was fitted to Hurricane Michael, and the replay uses the fitted effect of each county. At the actual track the expected counts therefore match the record closely. This is an in-sample match, not a forecast test.'),
          h('div', { class: 'kpis' },
            tile('Damaged, any level', fmtInt(T.product.exp_any), `expected; ${fmtInt(T.product.obs_any)} recorded`),
            tile('Major or Destroyed', fmtInt(T.product.exp_sev), `expected; ${fmtInt(T.product.obs_sev)} recorded`),
            tile('This page', fmtInt(T.browser.exp_any), `expected from the cell tables, against ${fmtInt(T.product.exp_any)} building by building`)),
          this._valHost = h('div', { class: 'table-wrap' })),
        sec('What-if runs',
          h('ul', {},
            h('li', { text: 'Track: the whole best track is moved sideways. Wind at landfall: every maximum wind is scaled. Size: the radius of maximum wind is scaled and the profile shape recomputed. Forward speed: the storm follows the same path faster or slower, which changes the wind on each side of the track.' }),
            h('li', { text: 'The fitted model is very sensitive to wind: within its data, three percent more wind adds almost half again to the count of damaged buildings. That is the response fitted within one storm, where wind, distance from the coast and the assessment itself move together; it should not be read as a general rule. For this reason the wind at landfall can only be moved by five percent either way, and there is no weaker-storm case.' }),
            h('li', { text: `The fitting data span ${mph(W.fitted_range_ms[0])} to ${mph(W.fitted_range_ms[1])}. Wind above that range is held at its top for damage, so the model is never extrapolated upwards; the Insurance tab says what share of buildings this applies to. Below the range the curves are extrapolated downwards.` }),
            h('li', { text: SEVERE_NOTE }),
            h('li', { text: 'Built to the 2010 code sets the design era of that share of buildings to 2010 to 2018. The record supports this effect for any damage; for the severe class the fitted model does not show a reduction.' }),
            h('li', { text: 'County effects stay with the place, so a moved storm meets the same county effects that were fitted to the actual one.' }))),
        sec('Dollars',
          h('ul', {},
            h('li', { text: 'The model gives the chance of damage, not its cost. Dollar figures multiply the expected value of buildings in each class by a loss given damage that you set in the scenario rail.' }),
            h('li', { text: `Defaults: 5% of structure value for Affected or Minor, and 100% for Major or Destroyed. FEMA defines Affected as cosmetic or non-structural damage and Destroyed as a total loss. For scale, FEMA verified an average of ${fmtMoney(C.ihp_mean_verified_loss_damaged_usd)} of real-property loss per damaged owner-occupied home it inspected after Michael (${fmtInt(C.ihp_homes)} homes inspected), about ${pct(C.ihp_mean_verified_loss_damaged_usd / C.median_single_family_value_usd)} of the median single-family structure value here; that figure covers only what makes a home habitable, so the default sits a little above it. Neither default is fitted or validated.` }),
            h('li', { text: 'The dollar figures are not calibrated to insurance claims and will be well below what insurers paid for Michael: the FEMA record counts only damage that can be seen from above, and contents, business interruption, storm surge and vehicles are outside it.' }),
            h('li', { text: 'Values are structure values from the public inventory, without contents. They are estimates, not appraisals.' }),
            h('li', { text: 'In the lending view each property takes the expected shares of its cell. Counts of loans over a loan-to-value threshold are expectations, so they need not be whole numbers. The sample mortgage book is synthetic.' }))),
        sec('Checks',
          h('dl', { class: 'facts' },
            h('dt', { text: 'Wind against the product' }), h('dd', { style: 'text-align:left;color:var(--fg-2)', id: 'chk-wind', text: 'Running' }),
            h('dt', { text: 'Totals against the product' }), h('dd', { style: 'text-align:left;color:var(--fg-2)', id: 'chk-total', text: 'Running' }))),
        sec('Limits',
          h('ul', {},
            h('li', { text: 'Wind only. Storm surge, which destroyed much of Mexico Beach, rain and flooding are not modelled here.' }),
            h('li', { text: 'One event at a time. The figures are for the scenario on screen, not an annual average or a return-period loss.' }),
            h('li', { text: 'Terrain and land cover do not change the wind. The field is the same over sea, forest and town.' }),
            h('li', { text: 'The FEMA record comes from imagery, which sees roofs. Damage that cannot be seen from above is not in it.' }))),
        sec('Data',
          h('ul', {},
            h('li', { text: 'NOAA National Hurricane Center, HURDAT2 best track: the storm.' }),
            h('li', { text: 'FEMA remote-sensing damage assessments for Hurricane Michael: the damage record.' }),
            h('li', { text: 'USACE National Structure Inventory and Florida county parcel records: the buildings, their attributes and structure values.' }),
            h('li', { text: 'USGS 3DEP elevation and Annual NLCD land cover: the relief and the water in the view.' }),
            h('li', { text: 'US Census Bureau cartographic boundary files: county and state lines.' }))));
      const rows = meta.by_county.filter(r => r.n > 0).map(r => ({ ...r, name: (meta.counties.find(c => c.fips === r.fips)?.name || r.fips).replace(' County', '') }));
      table(this._valHost, [{ key: 'name', label: 'County' }, { key: 'n', label: 'Buildings', fmt: fmtInt }, { key: 'exp_any', label: 'Expected', fmt: fmtInt }, { key: 'obs_any', label: 'Recorded', fmt: fmtInt },
        { key: 'exp_sev', label: 'Severe, expected', fmt: fmtExp }, { key: 'obs_sev', label: 'Severe, recorded', fmt: fmtInt }], rows);
      // live checks, run in this browser
      const chk = app.selfCheck();
      if (chk) {
        $('#chk-wind').textContent = `${chk.points} points, largest difference ${chk.windMax.toFixed(4)} m/s`;
        $('#chk-total').textContent = `actual track: ${fmtInt(chk.any)} damaged and ${fmtExp(chk.sev)} severe expected here, ${fmtInt(T.product.exp_any)} and ${fmtExp(T.product.exp_sev)} building by building`;
      }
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
      const f = file.files[0]; if (!f) return;
      err.hidden = true;
      let res;
      try { res = parseBookCSV(await f.text(), app.M.G); } catch (e) { res = { errors: [`The file could not be read: ${e.message}`] }; }
      if (res.errors.length) { err.textContent = res.errors.join(' '); err.hidden = false; file.value = ''; return; }
      this.closeOverlays();
      app.useOwnBook(res.assets, { name: f.name, total: res.total, outside: res.outside, unreadable: res.unreadable, truncated: res.truncated });
    });
    dlg.replaceChildren(
      h('h2', { id: 'own-book-title', text: 'Use your own book' }),
      h('p', { text: 'Score your own loans or policies against the storm on screen: the peak wind at each property, the chance of damage, the expected loss and loan-to-value after the event.' }),
      h('div', { class: 'assure' }, svg('<path d="M8 1.8 13 3.6v4.1c0 3-2 5.3-5 6.5-3-1.2-5-3.5-5-6.5V3.6Z" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/><path d="M5.7 8.1l1.7 1.7 3-3.3" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>'),
        h('div', { text: 'The file is read by this page, in your browser. Nothing is uploaded, sent or stored, and it is gone when you close or reload the tab.' })),
      h('p', {}, 'A CSV with the columns ', h('code', { text: 'latitude' }), ', ', h('code', { text: 'longitude' }), ' and ', h('code', { text: 'value' }), ', and optionally ', h('code', { text: 'balance' }), ' and ', h('code', { text: 'id' }),
        `. The model covers 13 counties around Panama City, Marianna and Bainbridge: rows outside it, and rows that cannot be read, are skipped and counted. Up to ${fmtInt(MAX_ROWS)} rows.`),
      err, file,
      h('div', { class: 'dialog-actions' },
        h('button', { class: 'btn solid', type: 'button', text: 'Choose a CSV file', on: { click: () => file.click() } }),
        h('button', { class: 'btn', type: 'button', text: 'Download a template', on: { click: () => download('stormtwin_book_template.csv', TEMPLATE_CSV) } }),
        h('button', { class: 'btn quiet', type: 'button', text: 'Cancel', on: { click: () => this.closeOverlays() } })));
    $('#scrim').hidden = false; dlg.hidden = false;
    dlg.querySelector('button').focus();
  }
  closeOverlays() {
    $('#scrim').hidden = true; $('#notes').hidden = true; $('#own-book').hidden = true;
    this._closeMenu();
  }

  // ================================================================ labels, per-frame updates
  _buildLabels() {
    const host = $('#labels');
    this.pois = [...this.app.M.meta.places].sort((a, b) => a.rank - b.rank).map(p => { const e = h('div', { class: 'poi place', text: p.name }); host.append(e); return { p, e }; });
    this.eyeLabel = h('div', { class: 'poi', text: 'Eye' }); host.append(this.eyeLabel);
  }

  frame() {
    const app = this.app, v = app.viewer, t = now();
    // clock
    if (t - (this._t.clock || 0) > 0.08) {
      this._t.clock = t;
      const st = app.R.steps[app.j], cat = saffir(st.vmax);
      $('#clock').firstChild.nodeValue = app.clockLabel(app.tau);
      $('#clock-sub').textContent = innerWidth < 620 ? `${app.relClock(app.tau)} · ${mph(st.vmax)}`
        : `${app.relClock(app.tau)} from landfall · ${mph(st.vmax)}${cat ? `, category ${cat}` : ''}${app.playing ? '' : app.done ? ' · end of the event' : ' · paused'}`;
      this.timeline.update();
    }
    // labels
    if (!$('#labels').hidden) {
      const d = v.dist || 400, placed = [];
      // the pois are listed by rank; a name that would sit on one already placed is left out
      for (const { p, e } of this.pois) {
        const show = p.rank === 0 || (p.rank === 1 && d < 260) || (p.rank === 2 && d < 110);
        const s = show ? v.project(p.lon, p.lat, 0.6) : null, w = p.name.length * 7.4 + 12;
        if (!s || s[0] < 30 || s[1] < 60 || s[0] > v.canvas.clientWidth - 30 || s[1] > v.canvas.clientHeight - 10
          || placed.some(q => Math.abs(q[0] - s[0]) < (q[2] + w) / 2 && Math.abs(q[1] - s[1]) < 19)) { e.style.opacity = '0'; continue; }
        placed.push([s[0], s[1], w]);
        e.style.opacity = '1'; e.style.left = `${s[0]}px`; e.style.top = `${s[1]}px`;
      }
      const cur = app.stateNow();
      const s = cur ? v.project(cur.lon, cur.lat, 1.4) : null;
      if (s && s[0] > 20 && s[1] > 50 && s[0] < v.canvas.clientWidth - 20 && s[1] < v.canvas.clientHeight && !placed.some(q => Math.abs(q[0] - s[0]) < (q[2] + 30) / 2 && Math.abs(q[1] - s[1]) < 19)) { this.eyeLabel.style.opacity = '1'; this.eyeLabel.style.left = `${s[0]}px`; this.eyeLabel.style.top = `${s[1] - 6}px`; }
      else this.eyeLabel.style.opacity = '0';
    }
  }

  onResults(force) {
    if (!this.app.totals) return;                      // before the first evaluation
    if (this.tab === 'insurance') this.updateInsurance(force);
    else if (this.tab === 'lending') this.updateLending(force);
    else if (this.tab === 'place') this.updatePlace();
  }

  // ================================================================ map interaction
  _bindCanvas() {
    const app = this.app, cv = $('#view'), card = $('#hovercard');
    let down = null;
    cv.addEventListener('pointerdown', e => { down = [e.clientX, e.clientY]; card.hidden = true; });
    cv.addEventListener('pointerup', e => {
      if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) { down = null; return; }
      down = null;
      const ll = app.viewer.lonLatAt(e.clientX, e.clientY);
      const g = ll ? app.M.G.cellOf.get(`${Math.floor(ll[0] / app.M.G.cellDeg)},${Math.floor(ll[1] / app.M.G.cellDeg)}`) : null;
      app.selectGroup(g ?? null, g != null);
    });
    cv.addEventListener('pointermove', e => {
      if (e.buttons) return;
      const t = now(); if (t - (this._t.hover || 0) < 0.05) return; this._t.hover = t;
      const ll = app.viewer.lonLatAt(e.clientX, e.clientY), G = app.M.G;
      const g = ll ? G.cellOf.get(`${Math.floor(ll[0] / G.cellDeg)},${Math.floor(ll[1] / G.cellDeg)}`) : null;
      if (g == null) { card.hidden = true; cv.style.cursor = ''; return; }
      const grp = app.grp, near = app.nearestPlace(G.lon[g], G.lat[g]);
      const row = (k, v) => h('div', { class: 'hovercard-row' }, h('span', { text: k }), h('b', { text: v }));
      card.replaceChildren(h('div', { class: 'hovercard-title', text: near.km < 1.5 ? near.name : `${Math.round(near.km)} km from ${near.name}` }),
        row('Buildings', fmtInt(G.n[g])), row('Peak wind so far', mph(grp.wind[g])), row('Expected damaged', `${pct1(grp.any[g])} · ${fmtExp(grp.any[g] * G.n[g])}`),
        row('Recorded by FEMA', `${fmtInt(G.obsAny[g])}`), row('Loss, under the assumption', fmtMoney(grp.loss[g])));
      card.hidden = false; cv.style.cursor = 'pointer';
      const w = card.offsetWidth, hgt = card.offsetHeight;
      card.style.left = `${Math.min(innerWidth - w - 8, e.clientX + 16)}px`; card.style.top = `${Math.min(innerHeight - hgt - 8, e.clientY + 16)}px`;
    });
    cv.addEventListener('pointerleave', () => { card.hidden = true; });
  }

  _bindKeys() {
    addEventListener('keydown', e => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'Escape') this.closeOverlays();
      if (e.key === ' ' && !(e.target instanceof HTMLButtonElement)) { this.app.togglePlay(); e.preventDefault(); }
      if (e.key === 'r' || e.key === 'R') this.app.restart();
    });
  }
}
