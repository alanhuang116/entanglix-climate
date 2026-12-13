// StormTwin: application state, the replay loop and the actions the interface calls.
// The wind field is evaluated here in the browser; damage comes from tables per 1 km cell (see model.js).
import { loadData, runScenario, totalsAt, groupsAt, byCounty, groupAt } from './model.js';
import { stateAt, speedAt, makeSteps, MS_TO_MPH, saffir } from './wind.js';
import { Viewer } from './scene.js';
import { UI } from './ui.js';
import { bookStats } from './book.js';
import { makePin, MAX_PINS } from './compare.js';

const q = new URLSearchParams(location.search);
const $ = s => document.querySelector(s);
const RAD = Math.PI / 180;

export const NEUTRAL = { shiftKm: 0, intensity: 1, size: 1, speed: 1 };
export const VIEWS = [
  { name: 'Region', lon: -85.3, lat: 30.3, dist: 410, polar: 41, azim: 0 },
  { name: 'Landfall coast', lon: -85.47, lat: 30.06, dist: 120, polar: 50, azim: -14 },
  { name: 'Panama City', lon: -85.64, lat: 30.17, dist: 44, polar: 54, azim: 12 },
  { name: 'Mexico Beach', lon: -85.41, lat: 29.95, dist: 17, polar: 57, azim: -22 },
  { name: 'Georgia', lon: -84.62, lat: 31.08, dist: 190, polar: 44, azim: 8 },
];

function fail(reason) {
  $('#loader').hidden = true; $('#app').hidden = true;
  $('#fallback-reason').textContent = reason || '';
  $('#fallback').hidden = false;
}

function webgl2() {
  try { return !!document.createElement('canvas').getContext('webgl2'); } catch { return false; }
}

class App {
  constructor(M) {
    this.M = M;
    const tr = M.meta.track;
    this.t0 = tr[0].t_h; this.t1 = tr[tr.length - 1].t_h; this.dt = tr[1].t_h - tr[0].t_h;
    this.landfall = tr.reduce((a, p) => (Math.abs(p.t_h) < Math.abs(a.t_h) ? p : a), tr[0]);
    this.landfallMph = this.landfall.vmax_ms * MS_TO_MPH;
    this.presets = this._presets();
    this.state = { preset: 'actual', sc: { ...NEUTRAL }, codeShare: 0, lgd: { minor: 0.05, severe: 1 }, rate: 1,
      display: { layer: 'model', layers: { labels: true, wind: true, cells: true, buildings: true, lines: true } } };
    this._readLink();
    this.tau = q.has('t') ? Math.min(this.t1, Math.max(this.t0, parseFloat(q.get('t')))) : -12;
    this.playing = q.get('play') !== '0';
    this.j = -1; this.dirty = true;
    this.book = { kind: 'sample', name: 'Sample mortgage book', assets: M.sample };
    this.pins = [];
    this.selected = null;
    this.views = VIEWS;
    this.R = runScenario(M, this.state.sc);
  }

  /** Named cases. Each one only sets the four storm controls; the user can move them afterwards. */
  _presets() {
    const mph = Math.round(this.landfallMph);
    return [
      { id: 'actual', name: 'Hurricane Michael', tag: 'Replay', sc: { ...NEUTRAL },
        note: `10 October 2018. The wind field follows the NOAA best track: landfall near Mexico Beach at 12:30 pm CDT with ${mph} mph sustained wind.` },
      { id: 'west', name: 'Landfall 20 km to the west', tag: 'What if', sc: { ...NEUTRAL, shiftKm: -20 },
        note: 'The same storm with its whole track moved 20 km to the left of its motion, which takes the eye across Panama City.' },
      { id: 'east', name: 'Landfall 20 km to the east', tag: 'What if', sc: { ...NEUTRAL, shiftKm: 20 },
        note: 'The same storm with its whole track moved 20 km to the right of its motion, towards Port St. Joe.' },
      { id: 'large', name: 'A larger storm', tag: 'What if', sc: { ...NEUTRAL, size: 1.5 },
        note: 'The same track and intensity with the radius of maximum wind one and a half times as wide.' },
      { id: 'slow', name: 'A slower storm', tag: 'What if', sc: { ...NEUTRAL, speed: 0.75 },
        note: 'The same track and intensity moving at three quarters of the speed, which strengthens the wind on the left of the track.' },
    ];
  }

  _readLink() {
    const st = this.state, num = (k, lo, hi, d) => (q.has(k) && isFinite(+q.get(k)) ? Math.min(hi, Math.max(lo, +q.get(k))) : d);
    st.sc.shiftKm = num('shift', -40, 40, 0); st.sc.intensity = num('int', 0.95, 1.05, 1); st.sc.size = num('size', 0.6, 2, 1); st.sc.speed = num('speed', 0.5, 2, 1);
    st.codeShare = num('code', 0, 1, 0); st.lgd.minor = num('lgdm', 0.01, 0.25, 0.05); st.lgd.severe = num('lgds', 0.4, 1, 1);
    const p = this.presets.find(x => ['shiftKm', 'intensity', 'size', 'speed'].every(k => Math.abs(x.sc[k] - st.sc[k]) < 1e-6));
    st.preset = p ? p.id : 'custom';
    if (['model', 'observed', 'wind'].includes(q.get('layer'))) st.display.layer = q.get('layer');
  }

  link() {
    const st = this.state, u = new URL(location.href); u.search = '';
    const set = (k, v, d) => { if (Math.abs(v - d) > 1e-9) u.searchParams.set(k, String(+v.toFixed(4))); };
    set('shift', st.sc.shiftKm, 0); set('int', st.sc.intensity, 1); set('size', st.sc.size, 1); set('speed', st.sc.speed, 1);
    set('code', st.codeShare, 0); set('lgdm', st.lgd.minor, 0.05); set('lgds', st.lgd.severe, 1);
    return u.toString();
  }

  // ---------------------------------------------------------------- clock
  /** Wall-clock label for a point on the track: landfall was 17:30 UTC, 12:30 pm Central Daylight Time. */
  clockLabel(tau) {
    const ms = Date.UTC(2018, 9, 10, 17, 30) + (tau / this.state.sc.speed) * 3600e3 - 5 * 3600e3;      // CDT = UTC - 5
    const d = new Date(ms), day = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getUTCDay()];
    return `${day} ${d.getUTCDate()} Oct, ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')} CDT`;
  }
  /** Hours from landfall on the clock of the scenario. */
  relClock(tau) {
    const h = tau / this.state.sc.speed, a = Math.abs(h), hh = Math.floor(a + 1e-9), mm = Math.round((a - hh) * 60);
    return `${h < 0 ? '−' : '+'}${hh}:${String(mm === 60 ? 59 : mm).padStart(2, '0')} h`;
  }
  shortClock(tau) { const h = tau / this.state.sc.speed; return `${h < 0 ? '−' : '+'}${Math.abs(Math.round(h * 10) / 10)} h`; }
  stepAt(tau) { return Math.min(this.R.NS - 1, Math.max(0, Math.floor((tau - this.t0) / this.dt + 1e-9))); }
  get done() { return this.tau >= this.t1 - 1e-6; }

  // ---------------------------------------------------------------- scenario
  /** The storm controls changed: evaluate the wind again. */
  commit() {
    const st = this.state;
    const p = this.presets.find(x => ['shiftKm', 'intensity', 'size', 'speed'].every(k => Math.abs(x.sc[k] - st.sc[k]) < 1e-6));
    st.preset = p ? p.id : 'custom';
    this.R = runScenario(this.M, st.sc);
    this.viewer.setSteps(this.R.steps);
    this.dirty = true; this._windSeries = null;
    this.ui.onScenario();
  }
  applyPreset(id) {
    const p = this.presets.find(x => x.id === id); if (!p) return;
    this.state.sc = { ...p.sc };
    this.commit();
    this.ui.renderLeft();
    if (this.done) this.restart();
  }
  setStock(share) { this.state.codeShare = share; this.dirty = true; }
  setLgd(k, v) { this.state.lgd[k] = v; this.dirty = true; }

  // ---------------------------------------------------------------- replay
  togglePlay() { if (this.done) { this.restart(); return; } this.playing = !this.playing; this.ui.setPlaying(this.playing); }
  restart() { this.tau = -12; this.playing = true; this.ui.setPlaying(true); this.dirty = true; }
  seek(tau) { this.tau = Math.min(this.t1, Math.max(this.t0, tau)); this.dirty = true; }
  toEnd() { this.tau = this.t1; this.playing = false; this.ui.setPlaying(false); this.dirty = true; this.refresh(); }
  setRate(r) { this.state.rate = r; }

  /** Recompute everything that depends on the clock, the stock or the loss assumption. */
  refresh() {
    const st = this.state, j = this.stepAt(this.tau);
    this.j = j;
    this.grp = groupsAt(this.M, this.R, j, st.codeShare, st.lgd, this.grp);
    this.totals = totalsAt(this.R, j, st.codeShare, st.lgd);
    this.final = totalsAt(this.R, this.R.NS - 1, st.codeShare, st.lgd);
    this.bookS = bookStats(this.book.assets, this.grp, st.lgd);
    this.paint();
    this.dirty = false;
    this.ui.onResults();
  }

  byCounty() { return byCounty(this.M, this.grp); }

  /** Sustained wind at a group's reference point through the event, for the place panel. */
  windSeries(g) {
    const G = this.M.G;
    return this.R.steps.map(s => [s.tau, Math.max(0, speedAt(s, G.latRad[g], G.lonRad[g])) * MS_TO_MPH]);
  }

  // ---------------------------------------------------------------- view
  paint() {
    const { G, B } = this.M, grp = this.grp, C = this.ui.colors, layer = this.state.display.layer;
    const mix = (a, b, t, out) => { out[0] = a[0] + (b[0] - a[0]) * t; out[1] = a[1] + (b[1] - a[1]) * t; out[2] = a[2] + (b[2] - a[2]) * t; };
    const ramp = (stops, t, out) => { const k = Math.min(0.9999, Math.max(0, t)) * (stops.length - 1), i = Math.floor(k); mix(stops[i], stops[i + 1], k - i, out); };
    const dens = g => Math.min(1, 0.5 + 0.2 * Math.log10(G.n[g]));
    if (layer === 'observed') {
      this.viewer.paint((g, o) => { const s = G.obsAny[g] / G.n[g]; ramp(C.damage, s / 0.6, o); o[3] = (0.22 + 0.7 * Math.min(1, s / 0.04)) * dens(g); },
        Object.assign((i, o) => { const lv = (B.flags[i] >> 4) & 3, c = lv === 2 ? C.loss : lv === 1 ? C.warn : C.none; o[0] = c[0]; o[1] = c[1]; o[2] = c[2]; }, { perBuilding: true }));
    } else if (layer === 'wind') {
      const f = g => (grp.wind[g] * MS_TO_MPH - 40) / 125;
      this.viewer.paint((g, o) => { ramp(C.wind, f(g), o); o[3] = 0.82 * dens(g); }, (g, o) => ramp(C.windB, f(g), o));
    } else {
      this.viewer.paint((g, o) => { const s = grp.any[g]; ramp(C.damage, s / 0.6, o); o[3] = (0.22 + 0.7 * Math.min(1, s / 0.04)) * dens(g); },
        (g, o) => { const s = grp.any[g]; if (s < 0.02) { o[0] = C.none[0]; o[1] = C.none[1]; o[2] = C.none[2]; } else ramp(C.damageB, s / 0.6, o); });
    }
  }
  setLayer(layer) { this.state.display.layer = layer; this.paint(); this.ui.updateLegend(); }
  setShow(k, on) {
    const L = this.state.display.layers; L[k] = on;
    const v = this.viewer;
    v.showWind = L.wind; v.showCells = L.cells; v.showBuildings = L.buildings;
    v.countyLines.visible = v.stateLines.visible = L.lines;
    $('#labels').hidden = !L.labels;
  }
  selectGroup(g, open = true) {
    this.selected = g != null && g >= 0 ? g : null;
    this.viewer.select(this.selected);
    this.ui.renderPlace();
    if (open && this.selected != null) this.ui.showTab('place');
  }
  flyToGroup(g) {
    const G = this.M.G, v = this.viewer.currentView();
    this.viewer.flyTo({ lon: G.lon[g], lat: G.lat[g], dist: Math.min(v.dist, 60), polar: Math.max(v.polar, 48), azim: v.azim }, 1.6);
  }
  nearestPlace(lon, lat) {
    let best = null, bd = Infinity;
    for (const p of this.M.meta.places) {
      const d = Math.hypot((p.lon - lon) * Math.cos(lat * RAD), p.lat - lat) * 111.2;
      if (d < bd) { bd = d; best = p; }
    }
    return { name: best.name, km: bd };
  }

  // ---------------------------------------------------------------- book
  useOwnBook(assets, info) {
    this.book = { kind: 'own', assets, ...info };
    this.dirty = true; this.refresh(); this.ui.onBook();
    this.ui.showTab('lending');
    this.toast(`${assets.length.toLocaleString('en-US')} rows read in your browser. Nothing was uploaded.`);
  }
  useSampleBook() { this.book = { kind: 'sample', name: 'Sample mortgage book', assets: this.M.sample }; this.dirty = true; this.refresh(); this.ui.onBook(); }

  // ---------------------------------------------------------------- compare
  _pin(R, j, describe, clock, complete) {
    const st = this.state, grp = groupsAt(this.M, R, j, st.codeShare, st.lgd);
    const S = bookStats(this.book.assets, grp, st.lgd);
    return makePin({ describe, clock, complete, totals: totalsAt(R, j, st.codeShare, st.lgd), value: this.M.meta.totals.product.value_usd, n: this.M.meta.totals.product.n,
      S, bookName: this.book.name, synthetic: this.book.kind === 'sample', capped: R.capped, lgd: st.lgd });
  }
  pinRun() {
    if (this.pins.length >= MAX_PINS) { this.toast(`Up to ${MAX_PINS} runs are kept. Remove one to pin another.`); return; }
    this.pins.push(this._pin(this.R, this.j, this.ui.describeRun(), this.done ? 'End of the event' : `At ${this.clockLabel(this.tau)}`, this.done));
    this.ui.onPins();
  }
  /** The actual storm and three what-if cases, each at the end of the event, pinned in that order. */
  compareCases() {
    const st = this.state, keep = { ...st.sc };
    this.pins = [];
    for (const id of ['actual', 'west', 'east', 'large']) {
      const p = this.presets.find(x => x.id === id), R = runScenario(this.M, p.sc);
      st.sc = { ...p.sc };
      this.pins.push(this._pin(R, R.NS - 1, { event: p.name, detail: this.ui.describeSettings(p.sc) }, 'End of the event', true));
    }
    st.sc = keep;
    this.ui.onPins();
  }
  removePin(id) { this.pins = this.pins.filter(p => p.id !== id); this.ui.onPins(); }
  clearPins() { this.pins = []; this.ui.onPins(); }

  stateNow() { return stateAt(this.R.steps, this.tau); }

  /** Checks run in this browser: the wind formula against the product at the parity points, and the totals at the actual track. */
  selfCheck() {
    const meta = this.M.meta, steps = makeSteps(meta, NEUTRAL);
    let windMax = 0;
    for (const p of meta.wind.parity) {
      const s = steps.find(x => Math.abs(x.tau - p.t_h) < 1e-6);
      if (s) windMax = Math.max(windMax, Math.abs(speedAt(s, p.lat * RAD, p.lon * RAD) - p.wind_ms));
    }
    const R = runScenario(this.M, NEUTRAL), t = totalsAt(R, R.NS - 1, 0, this.state.lgd);
    return { points: meta.wind.parity.length, windMax, any: t.any, sev: t.sev, vAny: t.vAny, vSev: t.vSev, product: meta.totals.product, browser: meta.totals.browser };
  }

  // ---------------------------------------------------------------- small things
  toast(text) {
    const t = $('#toast'); t.textContent = text; t.hidden = false;
    clearTimeout(this._toast); this._toast = setTimeout(() => { t.hidden = true; }, 4200);
  }
  screenshot() {
    const a = document.createElement('a'); a.href = this.viewer.image(); a.download = 'stormtwin.png'; a.click();
  }
  async share() {
    const url = this.link();
    try { await navigator.clipboard.writeText(url); this.toast('Link to this scenario copied.'); }
    catch { history.replaceState(null, '', url); this.toast('The address bar now holds a link to this scenario.'); }
  }
}

async function start() {
  if (!webgl2()) { fail('WebGL 2 is not available in this browser.'); return; }
  const bar = $('#loader-bar'), text = $('#loader-text'), pct = $('#loader-pct');
  const progress = (f, t) => { bar.style.width = `${Math.round(f * 100)}%`; pct.textContent = `${Math.round(f * 100)}%`; if (t) text.textContent = t; };
  let M;
  try { M = await loadData('data/', progress); } catch (e) { fail(`The model files could not be loaded: ${e.message}`); return; }
  progress(0.6, 'Evaluating the wind field');
  const app = new App(M);
  if (q.has('clean')) document.body.classList.add('clean');
  let viewer;
  try {
    viewer = app.viewer = new Viewer($('#view'), M);
    progress(0.7, 'Drawing the terrain');
    await viewer.build('data/');
  } catch (e) { fail(`The 3D view could not start: ${e.message}`); return; }
  viewer.setSteps(app.R.steps);
  const ui = app.ui = new UI(app);
  app.setShow('labels', true);
  const startView = VIEWS.find(v => v.name.toLowerCase().replace(/\s/g, '') === (q.get('view') || '').toLowerCase()) || null;
  if (startView || q.has('qa')) viewer.setView(startView || VIEWS[0]);
  else { viewer.setView({ ...VIEWS[0], dist: 540, polar: 30 }); viewer.flyTo(VIEWS[0], 7); }
  app.refresh();
  ui.setPlaying(app.playing);
  progress(1, 'Ready');
  $('#loader').classList.add('done'); setTimeout(() => { $('#loader').hidden = true; }, 500);

  let last = performance.now();
  const frame = (now) => {
    const dt = Math.min(0.1, (now - last) / 1000); last = now;
    if (app.playing) {
      app.tau = Math.min(app.t1, app.tau + dt * app.state.rate);
      if (app.done) { app.playing = false; ui.setPlaying(false); }
    }
    if (app.dirty || app.stepAt(app.tau) !== app.j) app.refresh();
    viewer.frame(stateAt(app.R.steps, app.tau), app.j, dt, app.playing);
    ui.frame(now);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);

  // for tools/qa_stormtwin.mjs and for the curious
  window.stormtwin = { app, model: M, runScenario, totalsAt, groupsAt, groupAt, speedAt, saffir, ready: true };
}

start().catch(e => fail(String(e?.message || e)));
