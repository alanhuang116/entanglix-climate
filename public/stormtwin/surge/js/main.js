// StormTwin, storm-surge module: bootstrap, application state and the frame loop.
// It is the FloodTwin engine (data, grid, solver, sim, vuln, scene/, render) run on a dataset of
// Mexico Beach, Florida, as it stood before Hurricane Michael. The changes from FloodTwin are the
// events (scenarios.js), the sea mask and the dune line (grid.js), one Florida damage calibration
// (vuln.js), and the wording of the interface.
import * as THREE from 'three';
import { loadAll, makeGeo } from './data.js';
import { Viewer } from './render.js';
import { Terrain } from './scene/terrain.js';
import { Buildings } from './scene/buildings.js';
import { Water } from './scene/water.js';
import { Vegetation } from './scene/vegetation.js';
import { Tracers } from './scene/tracers.js';
import { Markers } from './scene/markers.js';
import { Simulation } from './sim.js';
import { presetById } from './scenarios.js';
import { Labels } from './labels.js';
import { demoPortfolio } from './portfolio.js';
import { takePin, MAX_PINS } from './compare.js';
import { UI } from './ui.js';

const $ = (s) => document.querySelector(s);

// The first eight keep their order (the ?qa&view=N hook counts on it).
const VIEWS = [
  { name: 'Overview', target: [2900, 2500, 0], dist: 4300, polar: 50, azim: 38 },
  { name: 'Canal mouth', target: [1720, 2980, 2], dist: 620, polar: 60, azim: 28 },
  { name: 'Town centre', target: [3050, 2420, 2], dist: 760, polar: 60, azim: 40 },
  { name: 'Along the beach, looking east', target: [2500, 2650, 3], dist: 900, polar: 68, azim: 115 },
  { name: 'Eastern end and outfall', target: [4280, 1560, 2], dist: 700, polar: 60, azim: 42 },
  { name: 'Western end', target: [1150, 3350, 3], dist: 800, polar: 62, azim: 44 },
  { name: 'From inland, looking to the Gulf', target: [3000, 2550, 2], dist: 1300, polar: 62, azim: 218 },
  { name: 'Street level, by the canal', target: [1850, 3030, 3], dist: 150, polar: 84, azim: 40 },
  { name: 'Mexico Beach and the Gulf', target: [3200, 2300, 0], dist: 1400, polar: 66, azim: -28 },
  { name: 'The town from inland', target: [3000, 2520, 0], dist: 1650, polar: 60, azim: 216 },
];
const HOME = 8;

// The dune line and its gates come from data/meta.json (dune_line): a line parallel to the shore, 55 m behind
// the water's edge. Where it crosses the canal mouth and the eastern outfall the pieces are gates, which
// close the gaps that let water in behind the dune. An illustrative alignment, not a surveyed or designed one.

function gpuCheck() {
  const c = document.createElement('canvas');
  const gl = c.getContext('webgl2');
  if (!gl) return 'This browser or device does not provide WebGL 2.';
  if (!gl.getExtension('EXT_color_buffer_float')) return 'This graphics card cannot render to floating-point textures (EXT_color_buffer_float), which the flood solver needs.';
  const dbg = gl.getExtension('WEBGL_debug_renderer_info');
  const name = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : '';
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return { name };
}

function setLayer(obj, n) { obj.traverse(o => o.layers.set(n)); }

class App {
  constructor() {
    this.views = VIEWS;
    this.tool = 'select';
    this.selected = -1;
    this.draft = [];
    this.rainWet = 0;
    this.pins = [];
    this.batch = null;
    this.book = null;
  }

  async start() {
    const gpu = gpuCheck();
    if (typeof gpu === 'string') return this.fail(gpu);
    const integrated = /intel|uhd|iris|mali|adreno|powervr|apple gpu|swiftshader|llvmpipe/i.test(gpu.name);
    const t0 = performance.now();
    const data = await loadAll('data', (f, label) => {
      $('#loader-bar').style.width = `${Math.round(f * 92)}%`;
      $('#loader-pct').textContent = `${Math.round(f * 92)}%`;
      $('#loader-text').textContent = label;
    });
    this.validation = await fetch('data/validation.json').then(r => r.json());
    this.data = data;
    this.geo = makeGeo(data.meta);
    const W = data.meta.grid.width_m, H = data.meta.grid.height_m;
    this.W = W; this.H = H;
    $('#loader-text').textContent = 'Building the city';
    await new Promise(r => setTimeout(r, 30));

    const ortho = new THREE.Texture(data.ortho);
    ortho.colorSpace = THREE.SRGBColorSpace; ortho.anisotropy = 8; ortho.needsUpdate = true;
    const ao = new THREE.Texture(data.ao); ao.needsUpdate = true;
    const fema = new THREE.DataTexture(data.fema, data.meta.dem_cols, data.meta.dem_rows, THREE.RedFormat, THREE.UnsignedByteType);
    fema.needsUpdate = true;
    const shared = this.shared = {
      orthoTex: ortho, aoTex: ao,
      uVis: { value: null }, uState: { value: null }, uStats: { value: null },
      uSimTime: { value: 0 }, uMode: { value: 0 }, uFema: { value: fema }, uShowFema: { value: 0 },
      uDomain: { value: new THREE.Vector2(W, H) }, uDryTime: { value: 5400 }, uRainWet: { value: 0 }, uTEnd: { value: 1 },
      uFemaTexel: { value: new THREE.Vector2(1 / data.meta.dem_cols, 1 / data.meta.dem_rows) },
      uNight: { value: 0 }, uDay: { value: 1 }, uTime: { value: 0 }, uRainVis: { value: 0 }, uWind: { value: 0.1 },
      uFogColor: { value: new THREE.Color(0x8a949c) }, uFogDensity: { value: 0.0002 },
    };

    const viewer = this.viewer = new Viewer($('#view'), shared);
    const terrain = this.terrain = new Terrain(data, shared);
    const buildings = this.buildings = new Buildings(data, shared);
    const water = this.water = new Water(data, shared);
    const veg = this.veg = new Vegetation(data, shared);
    const markers = this.markers = new Markers(data, terrain);
    const tracers = this.tracers = new Tracers(viewer.renderer, shared);
    const sc = viewer.scene;
    for (const o of [terrain.mesh, terrain.skirt, terrain.base, buildings.mesh]) { setLayer(o, 0); sc.add(o); }
    for (const o of [water.group, water.curtain, tracers.mesh]) { setLayer(o, 1); sc.add(o); }
    for (const o of [veg.trees, veg.cars]) { setLayer(o, 2); sc.add(o); }
    setLayer(markers.group, 3); sc.add(markers.group);
    viewer.sun.shadow.camera.layers.enableAll();
    viewer.setWater(water);
    viewer.initPicking(buildings.mesh, terrain.mesh, W, H, (x, y) => terrain.heightAt(x, y));

    const sim = this.sim = new Simulation(viewer.renderer, data, this.geo);
    sim.on('grid', g => {
      water.setRiver(g);
      tracers.setRiver(water.riverTex);
      shared.uVis.value = sim.solver.vis.texture;
      shared.uState.value = sim.solver.a.texture;
      $('#grid-badge').textContent = `${g.dx} m grid`;
      markers.setDefences(this.state.defences.barriers, g, this.state.defences.waterfront);
    });
    sim.on('results', R => {
      buildings.setDynamic(sim.bWseMax, sim.bWseNow, sim.bDr);
      markers.setHwmSim(R.hwm.map(v => v ?? -99));
      this.labels.setHwmValues(R.hwm);
      this.ui?.onResults();
    });
    sim.on('reset', () => {
      buildings.setDynamic(sim.bWseMax, sim.bWseNow, sim.bDr);
      markers.setHwmSim(null);
      this.labels?.setHwmValues(null);
      tracers.reset();
      this.ui?.timeline.setScenario(sim.scenario);
      this.ui?.updateLegend();
      this.rainWet = 0;
    });
    sim.on('error', msg => this.toast(msg, 6000));

    this.state = this._initialState(integrated);
    viewer.setQuality(this.state.display.quality);
    this.labels = new Labels($('#labels'), viewer, data, terrain);
    this.labels.setHwmValues(null);

    $('#loader-text').textContent = 'Building the model grid';
    await new Promise(r => setTimeout(r, 30));
    this._configure();
    // the sample mortgage book is on from the start, so the lending view has figures as soon as the water moves
    this.book = { kind: 'sample', name: 'Sample mortgage book' };
    sim.setPortfolio(demoPortfolio(data, this.geo));
    this.ui = new UI(this);
    this.ui.timeline.setScenario(sim.scenario);
    this.applyDisplay();
    viewer.setView(this.state.view || VIEWS[0]);
    this._lightKey = '';
    this._updateLighting(true);

    // first frames compile shaders; keep the loader up until they are done
    $('#loader-text').textContent = 'Compiling shaders';
    await new Promise(r => setTimeout(r, 20));
    this.last = performance.now() / 1000;
    this._frame(this.last);
    viewer.renderer.compile(viewer.scene, viewer.camera);
    this._frame(this.last + 0.016);
    $('#loader-bar').style.width = '100%';
    $('#loader-pct').textContent = '100%';
    $('#loader').classList.add('done');
    setTimeout(() => $('#loader')?.remove(), 700);
    console.info(`StormTwin surge ready in ${Math.round(performance.now() - t0)} ms on ${gpu.name || 'unknown graphics card'}`);

    const qa = new URLSearchParams(location.search);
    if (qa.has('qa')) this._qa(qa);
    else if (this.fromLink) { this.toast('Scenario loaded from the link'); if (this.fromLink.run) sim.play(); }
    else this._intro();
    this.ready = true;
    requestAnimationFrame(t => this._loop(t));
  }

  /** The model cannot start here: show the still and say why. */
  fail(msg) {
    $('#fallback-reason').textContent = msg || '';
    $('#fallback').hidden = false;
    $('#loader')?.remove();
    $('#app')?.setAttribute('aria-hidden', 'true');
  }

  _initialState(integrated) {
    const p = presetById('michael');
    const st = {
      preset: 'michael',
      ev: { ...p.p },
      model: { dx: 4, drainage: p.p.drainage, infiltration: p.p.infiltration, nPaved: 0.016, nGreen: 0.05, porous: false, theta: 0.8, frMax: 1.0, alpha: 0.7 },
      defences: { waterfront: { on: false, crest: 6.0 }, barriers: [], pumps: [] },
      display: { mode: 1, lighting: 'day', weather: 'auto', quality: integrated || innerWidth < 900 ? 'balanced' : 'high',
        layers: { hwm: false, fema: false, labels: true, tracers: true, trees: true, cars: false, buildings: true } },
      speed: 600,
    };
    const m = location.hash.match(/s=([A-Za-z0-9_-]+)/);
    if (m) {
      try {
        const json = JSON.parse(decodeURIComponent(escape(atob(m[1].replace(/-/g, '+').replace(/_/g, '/')))));
        for (const k of ['preset', 'ev', 'model', 'defences', 'speed', 'view']) if (json[k] != null) st[k] = json[k];
        if (json.display) Object.assign(st.display, json.display, { layers: { ...st.display.layers, ...(json.display.layers || {}) } });
        if (st.speed == null || !(st.speed > 0)) st.speed = 600;
        this.fromLink = { run: !!json.run };
      } catch (e) { console.warn('Could not read the link', e); }
    }
    return st;
  }

  _configure() {
    const st = this.state;
    const model = { ...st.model, barriers: st.defences.barriers, waterfront: st.defences.waterfront, pumps: st.defences.pumps };
    this.sim.speed = st.speed;
    this.sim.configure(model, { ...st.ev, drainage: st.model.drainage, infiltration: st.model.infiltration });
    this.shared.uTEnd.value = this.sim.scenario.duration;
    this.markers.setPumps(st.defences.pumps);
  }

  /** Apply the settings in the rail (rebuilds the grid if needed) and restart the event. */
  applyChanges(run) {
    clearTimeout(this._commitT);
    const busy = $('#busy');
    $('#busy-text').textContent = 'Building the model grid';
    busy.hidden = false;
    return new Promise(resolve => setTimeout(() => {
      try { this._configure(); } catch (e) { console.error(e); this.toast(`Could not build the model: ${e.message}`, 6000); }
      busy.hidden = true;
      this.ui.renderLeft();
      this.ui.updateLegend();
      this.ui.onScenario();
      this._lightKey = '';
      if (run) this.sim.play();
      resolve();
    }, 40));
  }

  /** A slider was released: apply shortly, so that a second adjustment does not restart twice. */
  commit() {
    this.cancelBatch();
    clearTimeout(this._commitT);
    this._commitT = setTimeout(() => this.applyChanges(true), 220);
  }

  applyPreset(id) {
    this.cancelBatch();
    const p = presetById(id), st = this.state;
    st.preset = id;
    st.ev = { ...p.p };
    st.model.drainage = p.p.drainage; st.model.infiltration = p.p.infiltration;
    return this.applyChanges(true);
  }

  togglePlay() {
    this.cancelBatch();
    const s = this.sim;
    if (s.status === 'running' || (s.status === 'seeking' && s.resumeAfterSeek)) s.pause(); else s.play();
  }

  restart() { this.cancelBatch(); this.sim.reset(); this.sim.play(); }

  seek(t) { this.cancelBatch(); this.sim.seek(t); }

  setSpeed(v) { this.state.speed = v; this.sim.speed = v; }

  setMode(m) {
    this.state.display.mode = m;
    this.shared.uMode.value = m;
    this.ui.modesEl.set(m);
    this.ui.updateLegend();
  }

  setLighting(l) { this.state.display.lighting = l; this._lightKey = ''; }
  setWeather(w) { this.state.display.weather = w; this._lightKey = ''; }

  setLayer(k, on) {
    this.state.display.layers[k] = on;
    this.applyDisplay();
    if (k === 'fema' || k === 'tracers') this.ui.updateLegend();
  }

  setQuality(q) { this.state.display.quality = q; this.viewer.setQuality(q); }

  applyDisplay() {
    const L = this.state.display.layers;
    this.shared.uShowFema.value = L.fema ? 1 : 0;
    this.shared.uMode.value = this.state.display.mode;
    this.markers.showHwm(L.hwm);
    this.labels.showHwm = L.hwm; this.labels.showPois = L.labels;
    this.veg.trees.visible = L.trees; this.veg.cars.visible = L.cars;
    this.buildings.mesh.visible = L.buildings;
    this.tracers.mesh.visible = L.tracers;
  }

  _hour() {
    const l = this.state.display.lighting, sc = this.sim.scenario;
    if (l === 'day') return 14.5;
    if (l === 'dusk') return 17.35;
    if (l === 'night') return 22;
    if (sc.clock === 'absolute') { const d = new Date(sc.start + this.sim.t * 1000 - 4 * 3600 * 1000); return d.getUTCHours() + d.getUTCMinutes() / 60; }
    return (8 + this.sim.t / 3600) % 24;
  }

  _weather() {
    const w = this.state.display.weather;
    if (w !== 'auto') return w;
    const sc = this.sim.scenario;
    return sc.rain(this.sim.t) > 0 ? 'rain' : 'overcast';
  }

  _updateLighting(force) {
    const hour = this._hour(), weather = this._weather();
    const key = `${Math.round(hour * 6)}|${weather}`;
    if (!force && key === this._lightKey) return;
    this._lightKey = key;
    this.viewer.setLighting(hour, weather);
    const wind = { clear: 0.03, overcast: 0.07, rain: 0.14, storm: 0.26 }[weather];
    this.shared.uWind.value = wind;
    // sea state follows the event: storm surges bring wind waves whatever the sky looks like
    const ev = this.state.ev;
    const surge = ev.mode === 'replay' ? 1 : ev.mode === 'surge' ? Math.min(1, Math.max(0.35, (ev.peak - 1.5) / 1.6)) : 0;
    this.water.uniforms.uStorm.value = Math.max(surge * 0.9, { clear: 0.12, overcast: 0.25, rain: 0.4, storm: 0.9 }[weather]);
    this.shared.uWind.value = Math.max(wind, surge * 0.2);
  }

  // ---------- defences ----------
  /** 'none', 'wall' (the raised dune) or 'tie' (the dune and the gates at the canal mouth and the outfall). */
  get defenceCase() {
    const d = this.state.defences;
    return !d.waterfront.on ? 'none' : d.barriers.some(b => b.tie) ? 'tie' : 'wall';
  }

  _setCase(c) {
    const d = this.state.defences;
    d.barriers = d.barriers.filter(b => !b.tie);
    d.waterfront.on = c !== 'none';
    if (c === 'tie') for (const g of this.data.meta.dune_line.gates) d.barriers.unshift({ points: g.map(p => p.slice()), crest: d.waterfront.crest, tie: true });
  }

  setDefenceCase(c) {
    this.cancelBatch();
    this._setCase(c);
    return this.applyChanges(true);
  }

  /** One crest for the dune and its gates. Takes effect when the run restarts. */
  setCrest(v) {
    const d = this.state.defences;
    d.waterfront.crest = v;
    for (const b of d.barriers) if (b.tie) b.crest = v;
  }

  refreshDefences() {
    this.markers.setDefences(this.state.defences.barriers, this.sim.grid, this.state.defences.waterfront);
    this.markers.setPumps(this.state.defences.pumps);
  }

  // ---------- selection and map tools ----------
  selectBuilding(b, showTab = true) {
    this.selected = b;
    this.buildings.select(b >= 0 ? b : -1);
    if (showTab && b >= 0) this.ui.showTab('property');
    else if (this.ui.tab === 'property') this.ui.renderProperty();
  }

  flyToBuilding(b) {
    const B = this.data.buildings, c = this.sim.col, r = B.rows[b];
    const v = this.viewer.currentView();
    this.viewer.flyTo({ target: [r[c.cx], r[c.cy], r[c.g] + Math.min(r[c.h], 60) * 0.4], dist: Math.max(220, Math.min(r[c.h] * 4, 900)), polar: 58, azim: v.azim });
  }

  flyToPoint(x, y, dist = 380) {
    const v = this.viewer.currentView();
    this.viewer.flyTo({ target: [x, y, this.terrain.heightAt(x, y)], dist, polar: 58, azim: v.azim });
  }

  setTool(t) {
    if (this.tool === 'draw' && t !== 'draw') { this.draft = []; this.markers.setDraft([]); }
    const changed = this.tool !== t;
    this.tool = t;
    this.ui.setToolBanner(t, this.draft.length);
    if (changed) this.ui.renderLeft();
  }

  addDraftPoint(x, y) {
    this.draft.push([x, y]);
    this.markers.setDraft(this.draft, 3.8);
    this.ui.setToolBanner('draw', this.draft.length);
  }

  finishDraft() {
    const ok = this.draft.length >= 2;
    if (ok) this.state.defences.barriers.push({ points: this.draft.slice(), crest: 3.8 });
    this.draft = [];
    this.markers.setDraft([]);
    this.refreshDefences();
    this.ui.open.add('custom');
    this.setTool('select');
    if (ok) { this.cancelBatch(); this.applyChanges(true); this.toast('Barrier added. The event restarts with it in place.'); }
  }

  addPump(x, y) {
    this.cancelBatch();
    this.state.defences.pumps.push({ x, y, rate: 2.2 });
    this.refreshDefences();
    this.ui.open.add('custom');
    this.setTool('select');
    this.applyChanges(true);
    this.toast('Pump placed at 2.2 m³/s (50 million gallons a day). The event restarts with it in place.');
  }

  riverMidX(y) {
    const g = this.sim.grid, j = Math.min(g.ny - 1, Math.max(0, Math.floor(y / g.dx)));
    return (g.riverMid[j] + 0.5) * g.dx;
  }

  // ---------- the book ----------
  useSampleBook() {
    this.book = { kind: 'sample', name: 'Sample mortgage book' };
    this.sim.setPortfolio(demoPortfolio(this.data, this.geo));
    this.ui.onBook();
  }

  /** A book read from the visitor's own file, in this page. It is held in memory only. */
  useOwnBook(assets, info) {
    this.book = { kind: 'own', name: info.name, n: assets.length, total: info.total, outside: info.outside, unreadable: info.unreadable };
    this.sim.setPortfolio(assets);
    this.ui.onBook();
    this.ui.showTab('lending');
    const skipped = info.outside + info.unreadable;
    this.toast(`${assets.length.toLocaleString('en-US')} ${assets.length === 1 ? 'property' : 'properties'} loaded${skipped ? `, ${skipped.toLocaleString('en-US')} rows skipped` : ''}${info.truncated ? '; the file was cut at the row limit' : ''}.`, 5000);
  }

  /** Kept for scripts that drive the app (the capture tool calls it with FloodTwin's demo book). */
  setPortfolio(assets, name) {
    this.book = { kind: /demo|sample/i.test(name || '') ? 'sample' : 'own', name: name || 'Book', n: assets.length, total: assets.length, outside: 0, unreadable: 0 };
    this.sim.setPortfolio(assets);
    this.ui.onBook();
  }

  // ---------- pinned runs ----------
  _pin() {
    const p = takePin(this, this.ui.describeRun());
    if (!p) return null;
    if (this.pins.length >= MAX_PINS) this.pins.shift();
    this.pins.push(p);
    this.ui.onPins();
    return p;
  }

  pinRun() {
    const p = this._pin();
    if (!p) { this.toast('Nothing to pin yet. Run the scenario first.'); return; }
    this.toast(this.pins.length === 1 ? 'Pinned as run A. Change the scenario and pin again to compare.' : `Pinned as run ${String.fromCharCode(64 + this.pins.length)}.`);
  }

  removePin(id) { this.pins = this.pins.filter(p => p.id !== id); this.ui.onPins(); }
  clearPins() { this.pins = []; this.ui.onPins(); }

  /** The moment a batch run is pinned: the peak of the boundary water level, or the end of a rain-only event. */
  _pinTime(sc) {
    const m = sc.params.mode;
    if (m !== 'replay' && m !== 'surge') return sc.duration;
    let best = -Infinity, at = 0;
    for (let t = 0; t <= sc.duration; t += 60) { const z = sc.stage(t); if (z > best + 1e-9) { best = z; at = t; } }
    // here the water keeps spreading behind the town after the peak at the shore, so a run is pinned an hour later
    return Math.min(sc.duration, at + 3600);
  }

  /**
   * The model's own fixed stepping (the loop of sim.runSync), cut into slices so that the page keeps drawing.
   * The step counter carries across the slices, so the sequence of time steps is the one a single runSync call
   * takes: the comparison gives the same figures every time, whatever the frame rate. Live playback instead
   * adapts its steps to the frame budget and can differ by a fraction of a percent.
   */
  async _runExact(tt, batch) {
    const sim = this.sim, s = sim.solver, sc = sim.scenario;
    const frame = () => new Promise(r => requestAnimationFrame(r));
    // readbacks still in flight from the previous run would change the step size when they land: let them finish
    for (let k = 0; k < 180 && (s._reducing || s._bReading); k++) await frame();
    tt = Math.min(tt, sc.duration);
    sim.epoch++;
    let n = 0;
    while (sim.t < tt - 1e-6) {
      const t0 = performance.now();
      do {
        s.stage = sc.stage(sim.t); s.rain = sc.rain(sim.t) / 3.6e6;
        if (n % 20 === 0) s.reduceSync();
        let dt = Math.min(s.stableDt(), tt - sim.t);
        if (sim.nextSnap > sim.t) dt = Math.min(dt, sim.nextSnap - sim.t);
        dt = Math.max(dt, 1e-4);
        s.step(dt); sim.t += dt; n++;
        if (sim.t - sim.lastStats >= 10) { s.updateStats(); sim.lastStats = sim.t; }
        if (sim.t >= sim.nextSnap - 1e-6) sim._snap();
        if (sim.t >= sim.nextLog - 1e-6) { s.reduceSync(); sim._process(s.sampleBuildingsSync(), sim.t); sim._log(); }
      } while (sim.t < tt - 1e-6 && (n % 8 !== 0 || performance.now() - t0 < 26));
      if (sim.t < tt - 1e-6) { await frame(); if (batch.stop) return false; }
    }
    s.updateStats(); s.updateVis(); s.reduceSync();
    sim._process(s.sampleBuildingsSync(), sim.t);
    sim.status = sim.t >= sc.duration - 1e-6 ? 'done' : 'paused';
    return !batch.stop;
  }

  /** Run the event on screen three times (no defences, the dune, the dune and its gates) to the same moment and pin each. */
  async compareDefences() {
    if (this.batch) return;
    const order = ['none', 'wall', 'tie'];
    const names = { none: 'no defences', wall: 'the raised dune', tie: 'the dune and its gates' };
    const batch = this.batch = { i: 0, n: order.length, label: '', target: 1, stop: false };
    this.pins = [];
    this.ui.showTab('compare');
    try {
      for (const c of order) {
        batch.i++; batch.label = names[c];
        this.ui.onBatch();
        this._setCase(c);
        await this.applyChanges(false);
        if (batch.stop) break;
        batch.target = this._pinTime(this.sim.scenario);
        if (!(await this._runExact(batch.target, batch))) break;
        this._pin();
      }
    } finally {
      this.batch = null;
      this.ui.onBatch();
    }
    if (!batch.stop) this.toast('Three defence cases pinned at the same moment of the event.', 4500);
  }

  batchProgress() {
    const b = this.batch;
    return b ? Math.min(1, ((b.i - 1) + Math.min(1, this.sim.t / Math.max(1, b.target))) / b.n) : 0;
  }

  cancelBatch() { if (this.batch) this.batch.stop = true; }

  /** Return period of a rainfall depth over a duration, from NOAA Atlas 14. */
  returnPeriod(totalMm, hours) {
    const a = this.data.events.atlas14;
    const hrs = a.durations.map(d => d.endsWith('-min') ? parseInt(d) / 60 : d.endsWith('-hr') ? parseInt(d) : parseInt(d) * 24);
    let k = hrs.findIndex(x => x >= hours);
    if (k < 0) k = hrs.length - 1;
    const k0 = Math.max(0, k - 1), w = k === k0 ? 0 : (Math.log(hours) - Math.log(hrs[k0])) / (Math.log(hrs[k]) - Math.log(hrs[k0]));
    const depth = a.return_periods_yr.map((_, r) => a.depth[k0][r] * (1 - Math.min(1, Math.max(0, w))) + a.depth[k][r] * Math.min(1, Math.max(0, w)));
    const R = a.return_periods_yr;
    if (totalMm < depth[0]) return { under: true };
    if (totalMm > depth.at(-1)) return { over: true, rp: R.at(-1) };
    for (let r = 1; r < R.length; r++) {
      if (totalMm <= depth[r]) {
        const f = (Math.log(totalMm) - Math.log(depth[r - 1])) / (Math.log(depth[r]) - Math.log(depth[r - 1]));
        const rp = Math.exp(Math.log(R[r - 1]) + f * (Math.log(R[r]) - Math.log(R[r - 1])));
        return { rp: rp < 10 ? Math.round(rp) : rp < 100 ? Math.round(rp / 5) * 5 : Math.round(rp / 10) * 10 };
      }
    }
    return null;
  }

  share() {
    const st = this.state;
    const payload = { preset: st.preset, ev: st.ev, model: st.model, defences: st.defences, speed: isFinite(st.speed) ? st.speed : 1200,
      display: { mode: st.display.mode, lighting: st.display.lighting, weather: st.display.weather, layers: st.display.layers }, view: this.viewer.currentView(), run: true };
    const enc = btoa(unescape(encodeURIComponent(JSON.stringify(payload)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const url = `${location.origin}${location.pathname}#s=${enc}`;
    history.replaceState(null, '', url);
    const done = () => this.toast('Link copied. It opens this scenario, its settings and this view.');
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(url).then(done, () => this.toast('The link is in the address bar.'));
    else this.toast('The link is in the address bar.');
  }

  screenshot() {
    const url = this.viewer.capture(performance.now() / 1000);
    const a = document.createElement('a'); a.href = url; a.download = `stormtwin_surge_${this.state.preset}_${Math.round(this.sim.t / 60)}min.png`; a.click();
  }

  toast(msg, ms = 3400) {
    const t = $('#toast');
    t.textContent = msg; t.hidden = false;
    clearTimeout(this._toastT);
    this._toastT = setTimeout(() => { t.hidden = true; }, ms);
  }

  /** First visit: the Michael replay starts by itself, with a slow move in from the overview. */
  _intro() {
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (calm) this.viewer.setView(VIEWS[HOME]);
    else { this.viewer.setView(VIEWS[0]); this.viewer.flyTo(VIEWS[HOME], 6); }
    this.sim.play();
    this.toast('Replaying Hurricane Michael. Drag to orbit, scroll to zoom, select a building for its loss.', 7000);
  }

  /** Screenshot and test hook: ?qa&preset=michael&t=7740&mode=1&view=2&light=day&tab=insurance&sel=123&case=tie&barrier=3.8 */
  _qa(q) {
    const st = this.state;
    if (q.has('preset')) { const p = presetById(q.get('preset')); st.preset = p.id; st.ev = { ...p.p }; st.model.drainage = p.p.drainage; st.model.infiltration = p.p.infiltration; }
    if (q.has('dx')) st.model.dx = +q.get('dx');
    if (q.has('slr')) st.ev.slr = +q.get('slr');
    if (q.has('barrier')) st.defences.waterfront = { on: true, crest: +q.get('barrier') };
    if (q.has('case')) this._setCase(q.get('case'));
    if (q.has('quality')) this.setQuality(q.get('quality'));
    this._configure();
    this.ui.renderLeft();
    this.ui.onScenario();
    this.ui.timeline.setScenario(this.sim.scenario);
    if (q.has('light')) this.setLighting(q.get('light'));
    if (q.has('weather')) this.setWeather(q.get('weather'));
    if (q.has('mode')) this.setMode(+q.get('mode'));
    if (q.has('fema')) this.setLayer('fema', true);
    if (q.has('hwm')) this.setLayer('hwm', true);
    this.viewer.setView(VIEWS[q.has('view') ? +q.get('view') : HOME] || VIEWS[0]);
    const t = +(q.get('t') || 0);
    const t0 = performance.now();
    const n = t > 0 ? this.sim.runSync(t) : 0;
    console.info(`qa: ${n} steps to t=${t} in ${Math.round(performance.now() - t0)} ms`);
    if (q.has('pin')) this._pin();
    if (q.has('sel')) this.selectBuilding(+q.get('sel'));
    if (q.has('tab')) this.ui.showTab(q.get('tab'));
    for (const k of (q.get('hide') || '').split(',').filter(Boolean)) {
      const o = { water: this.water.group, terrain: this.terrain.mesh, buildings: this.buildings.mesh, trees: this.veg.trees, cars: this.veg.cars, tracers: this.tracers.mesh }[k];
      if (o) o.visible = false;
    }
    if (q.has('seek')) this.sim.seek(+q.get('seek'));
    if (q.has('clean')) document.body.classList.add('clean');
    if (q.has('cam')) { const [x, y, z, d, p, a] = q.get('cam').split(',').map(Number); this.viewer.setView({ target: [x, y, z], dist: d, polar: p, azim: a }); }
    if (q.has('run')) this.sim.play();
    this._lightKey = '';
    let frames = 0;
    const need = +(q.get('frames') || 4);
    const report = (now) => {
      if (now !== true && ++frames < need) { requestAnimationFrame(report); return; }
      const R = this.sim.results, s = this.sim.solver, P = R?.portfolio;
      window.__qaReport?.({ ok: true, t: this.sim.t, status: this.sim.status, snaps: this.sim.snaps.map(x => x.time), series: this.sim.series.length, maxSteps: Math.round(this.sim.maxSteps), frames, steps: n, ms: Math.round(performance.now() - t0), wetKm2: +(s.wetArea / 1e6).toFixed(3),
        loss: R ? Math.round(R.struct + R.contents) : null, wet: R?.wet, aboveFF: R?.aboveFF, hwm: R?.hwm, cars30: R?.cars30,
        book: P ? { n: P.n, flooded: P.flooded, loss: Math.round(P.loss), ltv80: P.ltv80, ltv100: P.ltv100 } : null,
        info: this.viewer.renderer.info.render, programs: this.viewer.renderer.info.programs?.length, reversed: this.viewer.reversed });
    };
    report(true);
    requestAnimationFrame(report);
  }

  // ---------- frame loop ----------
  _loop(tms) {
    const t = tms / 1000;
    this._frame(t);
    requestAnimationFrame(x => this._loop(x));
  }

  _frame(t) {
    const dt = Math.min(0.25, Math.max(0, t - (this.last ?? t)));
    this.last = t;
    const sim = this.sim, sh = this.shared, sc = sim.scenario;
    const t0 = sim.t;
    sim.update(dt, t);
    const adv = sim.t - t0;
    sh.uTime.value = t;
    sh.uSimTime.value = sim.t;
    sh.uStats.value = sim.solver.statsA.texture;
    const rain = sc.rain(sim.t);
    sh.uRainVis.value = Math.min(1, rain / 45);
    this.viewer.rain = Math.min(1, rain / 40);
    const target = rain > 0 ? Math.min(1, rain / 15) : 0;
    this.rainWet = target > this.rainWet ? Math.min(target, this.rainWet + adv / 300 + dt * 0.5) : Math.max(target, this.rainWet - Math.max(0, adv) / 3600);
    sh.uRainWet.value = this.rainWet;
    const stage = sc.stage(sim.t);
    this.viewer.waterLevel = Math.max(-1.5, Math.min(6, stage));
    this.water.setRiverCurrent((sc.stage(sim.t + 120) - sc.stage(sim.t - 120)) / 240);
    if (this.state.display.layers.tracers) this.tracers.update(dt);
    if (this.state.display.lighting === 'event' || this.state.display.weather === 'auto') this._updateLighting();
    this.markers.update(this.viewer.camera);
    this.viewer.render(t);
    this.labels.update(this.markers);
    this.ui?.frame(t);
  }
}

// QA runs collect errors into <pre id="out"> so a headless DOM dump can read them
if (new URLSearchParams(location.search).has('qa')) {
  const out = document.createElement('pre'); out.id = 'out'; out.hidden = true; out.textContent = 'running'; document.body.appendChild(out);
  const errors = [];
  window.__qaErrors = errors;
  const ce = console.error.bind(console);
  console.error = (...a) => { errors.push(a.map(x => String(x?.stack || x)).join(' ').slice(0, 4000)); ce(...a); };
  window.addEventListener('error', e => errors.push(`error: ${e.message} at ${e.filename}:${e.lineno}`));
  window.addEventListener('unhandledrejection', e => errors.push(`rejection: ${e.reason?.stack || e.reason}`));
  window.__qaReport = (info) => { out.textContent = JSON.stringify({ errors, ...info }); };
}

const app = new App();
window.floodtwin = app;      // the name scripts and the QA tool use, shared with FloodTwin
window.stormtwin = app;
app.start().catch(e => {
  console.error(e);
  app.fail(`Something went wrong while starting: ${e.message}`);
  window.__qaReport?.({ ok: false, fatal: String(e?.stack || e) });
});
