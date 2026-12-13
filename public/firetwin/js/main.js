// FireTwin: application state and actions. The fire-spread model is in fire.js (run in a worker), the loss
// and book arithmetic in model.js, the 3D view in scene.js and the interface in ui.js.
import { loadData, projector } from './data.js';
import { DEFAULTS, prepareTerrain, simulate, fit } from './fire.js';
import { buildExposure, reachOrder, accumulate, totalsAt, byPlace, series, areaFunction, sampleBook, bookAt, parseBook, unitExpected, severityIndex, countReached } from './model.js';
import { Scene } from './scene.js';
import { UI, EVENTS, clockLabel, minutesOf, fmtInt, ACRES, fuelLabel } from './ui.js';

const $ = (s) => document.querySelector(s);
const Q = new URLSearchParams(location.search);
const STAGE_MIN = [694, 1060, 2202];               // 8 Nov 17:54, 9 Nov 00:00, 9 Nov 19:02, in minutes after 06:20 on 8 Nov
const KIND = ['Does not burn in this run', 'Surface fire', 'Torching', 'Crown fire'];

/** The model off the main thread, or on it where module workers are not available. */
class Engine {
  constructor(grid) { this.grid = grid; this.id = 0; this.waiting = new Map(); }
  async init() {
    try {
      this.worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
      await new Promise((resolve, reject) => {
        const to = setTimeout(() => reject(new Error('worker timeout')), 6000);
        this.worker.onerror = (e) => { clearTimeout(to); reject(e); };
        this.worker.onmessage = (e) => {
          if (e.data.type === 'ready') { clearTimeout(to); resolve(); }
          else if (e.data.type === 'done') { this.waiting.get(e.data.id)?.(e.data); this.waiting.delete(e.data.id); }
        };
        const g = this.grid;
        this.worker.postMessage({ type: 'init', grid: { cols: g.cols, rows: g.rows, cell: g.cell, elev: g.elev, fuel: g.fuel, cover: g.cover, height: g.height, base: g.base, bulk: g.bulk, wui: g.wui } });
      });
    } catch {
      this.worker?.terminate();
      this.worker = null;
      this.terr = prepareTerrain(this.grid);
    }
  }
  run(scenario, ign, block) {
    if (this.worker) return new Promise((resolve) => { const id = (this.id += 1); this.waiting.set(id, resolve); this.worker.postMessage({ type: 'run', id, scenario, ign, block }); });
    return new Promise((resolve) => setTimeout(() => {
      const t0 = performance.now();
      this.grid.block = block || null;
      const r = simulate(this.grid, this.terr, scenario, ign);
      resolve({ arrival: r.arrival, kind: r.kind, lit: r.lit, spots: r.spots, burned: r.burned, ms: performance.now() - t0 });
    }, 30));
  }
}

class App {
  constructor() {
    this.qa = Q.has('qa');
    this.scenario = { preset: 'camp', windMph: DEFAULTS.windMph, windFrom: DEFAULTS.windFrom, d1: DEFAULTS.d1, hardened: 0, severity: 'own', breaks: [] };
    this.view = { layer: 0, model: false, structures: true, smoke: true, embers: true, perimeters: false, labels: true };
    this.t = 0; this.end = DEFAULTS.durationMin; this.playing = false; this.speed = 30;
    this.pins = []; this.selection = null; this.drawing = null; this.busy = false;
  }

  async start() {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return this.fallback('This browser does not offer WebGL 2.');
    const bar = $('#loader-bar'), txt = $('#loader-text'), pc = $('#loader-pct');
    const progress = (f, label) => { bar.style.width = `${Math.round(f * 100)}%`; pc.textContent = `${Math.round(f * 100)}%`; if (label) txt.textContent = label; };
    try {
      this.data = await loadData('data', (f, label) => progress(f * 0.7, label));
    } catch (e) { return this.fallback(`The data could not be loaded (${e.message}).`); }
    const { meta, grid } = this.data;
    this.proj = projector(meta);
    this.ex = buildExposure(this.data);
    this.totalValue = this.ex.units.reduce((s, u) => s + (u.value || 0), 0);
    this.unitXY = this.ex.units.map((u) => this.proj.toXY(u.lon, u.lat));
    this.placeXY = meta.places.map((p) => ({ name: p.name, xy: this.proj.toXY(p.lon, p.lat) }));
    this.ign = this.proj.toIJ(meta.ignition.lon, meta.ignition.lat);
    this.stages = meta.stages.slice(0, 3).map((s, k) => ({ stage: s.stage, label: s.label, minutes: STAGE_MIN[k], km2: s.acres / ACRES, structures: s.structures }));
    this.record = meta.record.timeline.map((r) => ({ ...r, t: minutesOf(r.clock) }));
    this.book = sampleBook(this.ex);
    this.readAddress();
    progress(0.74, 'Building the terrain');
    await new Promise((r) => setTimeout(r, 30));
    try { this.scene = new Scene($('#view'), this.data, this.proj); } catch (e) { return this.fallback(`The 3D view could not start (${e.message}).`); }
    this.scene.attachLabels($('#labels'));
    this.scene.setOptions(this.view);
    progress(0.82, 'Starting the fire model');
    this.engine = new Engine(grid);
    await this.engine.init();
    progress(0.9, 'Running the Camp Fire');
    // the base run is always computed first: the model notes report its fit to the record
    const base = await this.engine.run(this.modelScenario({ preset: 'camp', windMph: DEFAULTS.windMph, windFrom: DEFAULTS.windFrom, d1: DEFAULTS.d1, breaks: [] }), this.ign, null);
    this.baseFit = this.fitOf(base);
    const isBase = this.scenario.preset === 'camp' && !this.scenario.breaks.length;
    this.ui = new UI(this);
    this.setRun(isBase ? base : await this.engine.run(this.modelScenario(this.scenario), this.ign, this.blockMask()));
    this.ui.onBook();
    progress(1, 'Ready');
    $('#loader').classList.add('done');
    setTimeout(() => $('#loader').remove(), 700);
    if (this.qa) { this.scene.home(false); } else this.scene.intro();
    const t = Q.get('t');
    if (t != null) this.seek(+t); else if (!this.qa || Q.has('play')) this.playing = true;
    if (Q.get('tab')) this.ui.showTab(Q.get('tab'));
    if (Q.get('cam') === 'paradise') { const [x, y] = this.placeXY.find((p) => p.name === 'Paradise').xy; this.scene.flyTo(x, y, 15, {}, false); }
    if (Q.has('notes')) this.ui.openNotes();
    if (Q.has('clean')) { document.body.classList.add('clean'); if (Q.has('labels')) document.body.classList.add('keep-labels'); this.scene.resize(); }
    window.firetwin = this;
    this.ready = true;
    let last = performance.now();
    const loop = (now) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      if (this.playing && !this.busy) {
        this.t = Math.min(this.end, this.t + dt * this.speed);
        if (this.t >= this.end) this.playing = false;
        this.scene.setTime(this.t);
      }
      this.ui.frame(now / 1000);
      this.scene.frame();
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  fallback(reason) {
    $('#loader')?.remove();
    $('#app').hidden = true;
    $('#fallback-reason').textContent = reason;
    $('#fallback').hidden = false;
  }

  // ------------------------------------------------------------ scenario
  readAddress() {
    const s = this.scenario, num = (k, lo, hi) => (Q.get(k) != null && Number.isFinite(+Q.get(k)) ? Math.min(hi, Math.max(lo, +Q.get(k))) : null);
    if (EVENTS[Q.get('p')]) Object.assign(s, this.presetValues(Q.get('p')));
    const w = num('w', 5, 60), d = num('d', 0, 355), m = num('m', 3, 16), hd = num('h', 0, 100);
    if (w != null) s.windMph = w;
    if (d != null) s.windFrom = d;
    if (m != null) s.d1 = m / 100;
    if (hd != null) s.hardened = hd / 100;
    if (Q.get('s') && (Q.get('s') === 'own' || this.ex.sevPct.includes(+Q.get('s')))) s.severity = Q.get('s');
    if (w != null || d != null || m != null) s.preset = this.matchPreset();
    if (Q.get('layer')) this.view.layer = Math.min(3, Math.max(0, +Q.get('layer')));
    if (Q.has('model')) this.view.model = true;
  }
  presetValues(id) {
    return { preset: id, windMph: id === 'light' ? 18 : DEFAULTS.windMph, windFrom: DEFAULTS.windFrom, d1: id === 'damp' ? 0.12 : DEFAULTS.d1 };
  }
  matchPreset() {
    const s = this.scenario;
    for (const id of Object.keys(EVENTS)) { const p = this.presetValues(id); if (p.windMph === s.windMph && p.windFrom === s.windFrom && Math.abs(p.d1 - s.d1) < 1e-9) return id; }
    return 'custom';
  }
  /** Scenario of the interface -> settings of the spread model. Heavier dead fuel follows the fine fuel. */
  modelScenario(s) {
    return { windMph: s.windMph, windFrom: s.windFrom, d1: s.d1, d10: s.d1 + 0.01, d100: s.d1 + 0.03 };
  }
  blockMask() {
    const br = this.scenario.breaks;
    if (!br.length) return null;
    const g = this.data.grid, mask = new Uint8Array(g.cols * g.rows), R = 75, rc = Math.ceil(R / g.cell);
    for (const b of br) for (let k = 0; k < b.pts.length - 1; k += 1) {
      const [x0, y0] = b.pts[k], [x1, y1] = b.pts[k + 1], n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 20));
      for (let s = 0; s <= n; s += 1) {
        const x = x0 + ((x1 - x0) * s) / n, y = y0 + ((y1 - y0) * s) / n, ci = Math.floor(x / g.cell), cj = Math.floor(y / g.cell);
        for (let dj = -rc; dj <= rc; dj += 1) for (let di = -rc; di <= rc; di += 1) {
          const i = ci + di, j = cj + dj;
          if (i < 0 || j < 0 || i >= g.cols || j >= g.rows) continue;
          if (Math.hypot((i + 0.5) * g.cell - x, (j + 0.5) * g.cell - y) <= R) mask[j * g.cols + i] = 1;
        }
      }
    }
    return mask;
  }
  async rerun() {
    this.busy = true; $('#busy').hidden = false;
    const r = await this.engine.run(this.modelScenario(this.scenario), this.ign, this.blockMask());
    this.busy = false; $('#busy').hidden = true;
    this.t = 0;
    this.setRun(r);
    this.playing = true;                 // a changed scenario restarts and plays
  }
  applyPreset(id) {
    if (this.scenario.preset === id) return;
    Object.assign(this.scenario, this.presetValues(id));
    this.ui.renderLeft();
    this.rerun();
  }
  setScenario(change) {
    Object.assign(this.scenario, change);
    const was = this.scenario.preset;
    this.scenario.preset = this.matchPreset();
    if (was !== this.scenario.preset) this.ui.renderLeft();
    this.rerun();
  }
  setLossOptions(change) {
    Object.assign(this.scenario, change);
    this.acc = accumulate(this.ex, this.reach, this.lossOpts());
    this.scene.setShares(this.acc.share);
    this.ui.onBookChange();
    this.ui.onLossOptions();
    this.ui.updateChips();
  }
  lossOpts(over = {}) { return { hardened: this.scenario.hardened, severity: this.scenario.severity, ...over }; }

  // ------------------------------------------------------------ a run and what it costs
  setRun(r) {
    this.run = r;
    this.reach = reachOrder(this.ex, r.arrival);
    this.acc = accumulate(this.ex, this.reach, this.lossOpts());
    this.accBuilt = accumulate(this.ex, this.reach, this.lossOpts({ hardened: 0 }));
    this.areaAt = areaFunction(r.arrival, this.data.grid.cell, this.end);
    this.scene.setRun(r, { from: this.scenario.windFrom, mph: this.scenario.windMph });
    this.scene.setShares(this.acc.share);
    this.scene.setTime(this.t);
    this.scene.setBreaks(this.scenario.breaks.map((b) => b.pts));
    this.ui.onBookChange();
    this.ui.onRun();
    if (this.selection) this.select({ x: this.selection.x, y: this.selection.y });
  }
  fitOf(r) {
    const g = this.data.grid, S = this.ex.S, reach = reachOrder(this.ex, r.arrival);
    const pe = this.proj.toIJ(-121.58, 39.765);
    const f = fit(r, g, this.data.observed, this.stages, [{ name: 'Paradise east', i: pe.i, j: pe.j, radiusM: 1200 }]);
    const pick = (test) => { const ts = []; for (let k = 0; k < S.n; k += 1) if (test(k)) ts.push(reach.t[k]); return ts.sort((a, b) => a - b); };
    const lonOf = (k) => this.proj.toLonLat(S.x[k], S.y[k])[0];
    const concow = pick((k) => this.ex.units[S.unit[k]].place === 'Concow'), east = pick((k) => this.ex.units[S.unit[k]].place === 'Paradise' && lonOf(k) >= -121.59);
    return { stages: f.stages, paradiseFirst: f.probes[0].first, concowFirst: concow[Math.floor(concow.length * 0.02)], paradiseEastHalf: east[Math.floor(east.length * 0.5)],
      reached: this.stages.map((s) => countReached(reach, s.minutes)), reachedEnd: countReached(reach, this.end), end: this.end, burned: r.burned };
  }
  totals(t) { return totalsAt(this.reach, this.acc, t); }
  totalsAsBuilt(t) { return totalsAt(this.reach, this.accBuilt, t); }
  places(t) { return byPlace(this.ex, this.reach, this.acc, t).rows; }
  series() { return series(this.reach, this.acc, this.areaAt, this.end, 20); }
  bookTotals(t) { return bookAt(this.book, this.ex, this.acc, this.run.arrival, t); }
  bookSeries() { const out = []; for (let t = 0; t <= this.end; t += 30) { const b = this.bookTotals(t); out.push({ t, lost: b.lost, atRisk: b.atRisk, reached: b.reached }); } return out; }

  // ------------------------------------------------------------ clock
  togglePlay() { if (this.busy) return; if (!this.playing && this.t >= this.end) this.t = 0; this.playing = !this.playing; this.scene.setTime(this.t); }
  restart() { this.t = 0; this.playing = true; this.scene.setTime(0); this.ui.markDirty(); }
  seek(t) { this.t = Math.max(0, Math.min(this.end, t)); this.scene.setTime(this.t); this.ui.markDirty(); }
  setSpeed(v) { this.speed = v; }

  // ------------------------------------------------------------ view
  setView(change) {
    Object.assign(this.view, change);
    this.scene.setOptions(this.view);
    this.ui.updateLegend();
  }
  flyToPlace(name, dist) { const p = this.placeXY.find((q) => q.name === name); if (p) this.scene.flyTo(p.xy[0], p.xy[1], dist); }
  flyToOrigin() { const ig = this.data.meta.ignition, [x, y] = this.proj.toXY(ig.lon, ig.lat); this.scene.flyTo(x, y, 10); }

  /** What is at a point: place, arrival, fuel, and the nearest group of structures within 400 m. */
  describe(hit) {
    const g = this.data.grid, i = Math.min(g.cols - 1, Math.max(0, Math.floor(hit.x / g.cell))), j = Math.min(g.rows - 1, Math.max(0, Math.floor(hit.y / g.cell))), k = j * g.cols + i;
    const [lon, lat] = this.proj.toLonLat(hit.x, hit.y);
    let place = 'Open country', pd = 5000;
    for (const p of this.placeXY) { const d = Math.hypot(p.xy[0] - hit.x, p.xy[1] - hit.y); if (d < pd) { pd = d; place = p.name; } }
    let ui = -1, ud = 400;
    this.unitXY.forEach((xy, u) => { const d = Math.hypot(xy[0] - hit.x, xy[1] - hit.y); if (d < ud) { ud = d; ui = u; } });
    let unit = null;
    if (ui >= 0) {
      const u = this.ex.units[ui], q = severityIndex(this.ex, this.scenario.severity);
      unit = { n: u.n, obs: u.obs, expBase: u.base[q], expHard: u.hard[q], exp: unitExpected(u, this.lossOpts(), q), value: u.value, level: u.level, index: ui };
    }
    return { x: hit.x, y: hit.y, lon, lat, place: pd < 5000 ? `Near ${place}` : place, arrival: this.run.arrival[k], fuelName: fuelLabel(g.fuel[k]), kindName: KIND[this.run.kind[k]] || KIND[0],
      elev: g.elev[k], stage: this.data.observed[k], unit };
  }
  select(hit) {
    if (!hit) { this.selection = null; this.ui.renderPlace(); return; }
    const info = this.describe(hit);
    if (info.unit) {
      const S = this.ex.S;
      let n = 0, r = 0;
      for (let k = 0; k < S.n; k += 1) if (S.unit[k] === info.unit.index) { n += 1; if (this.reach.t[k] <= this.t) r += 1; }
      info.reachedShare = n ? r / n : 0;
    }
    this.selection = info;
    this.ui.renderPlace();
  }

  // ------------------------------------------------------------ fuel breaks
  startDraw() { this.drawing = []; this.ui.showDraw(0); if (innerWidth <= 1140) this.ui.showTab(this.ui.tab); this.toast('Click on the terrain to place the fuel break.'); }
  addDrawPoint(hit) { this.drawing.push([hit.x, hit.y]); this.ui.showDraw(this.drawing.length); this.scene.setBreaks([...this.scenario.breaks.map((b) => b.pts), this.drawing]); }
  undoDraw() { this.drawing.pop(); this.ui.showDraw(this.drawing.length); this.scene.setBreaks([...this.scenario.breaks.map((b) => b.pts), this.drawing]); }
  cancelDraw() { this.drawing = null; this.ui.showDraw(null); this.scene.setBreaks(this.scenario.breaks.map((b) => b.pts)); }
  finishDraw() {
    const pts = this.drawing;
    this.drawing = null; this.ui.showDraw(null);
    if (!pts || pts.length < 2) return;
    let len = 0;
    for (let k = 0; k < pts.length - 1; k += 1) len += Math.hypot(pts[k + 1][0] - pts[k][0], pts[k + 1][1] - pts[k][1]);
    this.scenario.breaks.push({ pts, lengthM: len });
    this.ui.renderLeft();
    this.rerun();
  }
  removeBreak(k) { this.scenario.breaks.splice(k, 1); this.ui.renderLeft(); this.rerun(); }
  clearBreaks() { this.scenario.breaks = []; this.ui.renderLeft(); this.rerun(); }

  // ------------------------------------------------------------ the book
  useOwnBook(text, name) {
    const b = parseBook(text, this.ex, this.proj, this.data.grid);
    b.name = name || 'Your book';
    this.book = b;
    this.ui.onBookChange(); this.ui.onBook();
    this.toast(`${fmtInt(b.rows.length)} rows scored in this browser.`);
  }
  useSampleBook() { this.book = sampleBook(this.ex); this.ui.onBookChange(); this.ui.onBook(); }

  // ------------------------------------------------------------ pins
  describeRun() {
    const s = this.scenario, ev = EVENTS[s.preset];
    const parts = [`${s.windMph} mph from ${String(s.windFrom).padStart(3, '0')}°`, `fine fuel at ${Math.round(s.d1 * 100)}%`];
    if (s.breaks.length) parts.push(`${s.breaks.length} fuel break${s.breaks.length > 1 ? 's' : ''}`);
    parts.push(s.hardened > 0 ? `${Math.round(s.hardened * 100)}% of homes hardened` : 'homes as built');
    if (s.severity !== 'own') parts.push(`severity at the ${s.severity}th percentile`);
    return { event: ev ? ev.name : 'Your own conditions', detail: parts.join(', ') };
  }
  pinAt(t, lossOver = null, label = null) {
    const acc = lossOver ? accumulate(this.ex, this.reach, this.lossOpts(lossOver)) : this.acc;
    const tot = totalsAt(this.reach, acc, t), b = bookAt(this.book, this.ex, acc, this.run.arrival, t), d = this.describeRun();
    return { id: `${Date.now()}-${Math.random()}`, event: d.event, detail: label || d.detail, clock: clockLabel(t), t,
      acres: Math.round(this.areaAt(t) * ACRES), reached: tot.reached, expected: tot.expected, loss: tot.loss, recorded: tot.recorded,
      book: { lost: b.lost, atRisk: b.atRisk, loss: b.loss, synthetic: this.book.synthetic } };
  }
  pin() {
    if (this.pins.length >= 4) return this.toast('Four runs are pinned. Remove one to pin another.');
    this.pins.push(this.pinAt(this.t));
    this.ui.renderCompare(); this.ui.showTab('compare');
  }
  /** The stock as built, half hardened and all hardened, for the fire on screen at the end of the run. */
  pinHardeningCases() {
    const s = this.scenario, wind = `${s.windMph} mph from ${String(s.windFrom).padStart(3, '0')}°`;
    this.pins = [0, 0.5, 1].map((hd) => this.pinAt(this.end, { hardened: hd }, `${wind}, ${hd === 0 ? 'homes as built' : `${Math.round(hd * 100)}% of homes hardened`}`));
    this.ui.renderCompare(); this.ui.showTab('compare');
  }
  removePin(id) { this.pins = this.pins.filter((p) => p.id !== id); this.ui.renderCompare(); }
  clearPins() { this.pins = []; this.ui.renderCompare(); }

  // ------------------------------------------------------------ exports
  seriesCSV() {
    const rows = this.series().map((r) => [clockLabel(r.t), Math.round(r.t), Math.round(r.areaKm2 * ACRES), r.reached, r.expected.toFixed(1), Math.round(r.loss), r.recorded].join(','));
    return `# FireTwin, ${this.describeRun().event}: ${this.describeRun().detail}\nclock,minutes_after_ignition,burned_acres,structures_reached,structures_expected_destroyed,expected_structure_loss_usd,recorded_destroyed_among_reached\n${rows.join('\n')}\n`;
  }
  bookCSV() {
    const t = this.t, head = 'id,value_usd,balance_usd,reached,arrival_clock,chance_lost,expected_loss_usd';
    const rows = this.book.rows.map((r) => { const a = this.run.arrival[r.cell], hit = a <= t, p = hit ? this.acc.share[r.unit] : 0;
      return [r.id, r.value, r.balance, hit ? 1 : 0, Number.isFinite(a) ? clockLabel(a) : '', p.toFixed(4), Math.round(p * r.value)].join(','); });
    return `# FireTwin book at ${clockLabel(t)}${this.book.synthetic ? ', synthetic sample book' : ''}\n${head}\n${rows.join('\n')}\n`;
  }
  pinsCSV() {
    const head = 'run,event,detail,clock,burned_acres,structures_reached,structures_expected_destroyed,expected_structure_loss_usd,book_homes_expected_lost,book_balance_behind_usd';
    return `${head}\n${this.pins.map((q, k) => ['ABCD'[k], `"${q.event}"`, `"${q.detail}"`, `"${q.clock}"`, q.acres, q.reached, q.expected.toFixed(1), Math.round(q.loss), q.book.lost.toFixed(2), Math.round(q.book.atRisk)].join(',')).join('\n')}\n`;
  }
  savePicture() { const a = document.createElement('a'); a.href = this.scene.snapshot('image/png'); a.download = 'firetwin.png'; a.click(); }
  async share() {
    const s = this.scenario, u = new URL(location.href);
    u.search = '';
    if (EVENTS[s.preset]) u.searchParams.set('p', s.preset); else { u.searchParams.set('w', s.windMph); u.searchParams.set('d', s.windFrom); u.searchParams.set('m', Math.round(s.d1 * 100)); }
    if (s.hardened > 0) u.searchParams.set('h', Math.round(s.hardened * 100));
    if (s.severity !== 'own') u.searchParams.set('s', s.severity);
    try { await navigator.clipboard.writeText(u.href); this.toast('Link copied. Fuel breaks are not part of the link.'); } catch { this.toast(u.href); }
  }
  toast(text) {
    const el = $('#toast');
    el.textContent = text; el.hidden = false;
    clearTimeout(this._toast);
    this._toast = setTimeout(() => { el.hidden = true; }, 3800);
  }
}

new App().start();
