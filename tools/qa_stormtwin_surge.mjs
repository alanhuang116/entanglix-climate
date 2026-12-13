#!/usr/bin/env node
/**
 * Runs the storm-surge module of StormTwin (public/stormtwin/surge) in headless Chrome on the real GPU and
 * reads its results with the model's own synchronous stepping.
 *
 *   1. Hurricane Michael with the sensor record alone (the default replay) and with the wave allowance:
 *      water level at the surveyed high-water marks, flooded buildings, loss, flooded area, the sample book.
 *   2. The three defence cases (no defences, the raised dune, the dune and its gates) on the default replay.
 *
 * With --write <dir> it saves the runs (validation_runs.json and the peak-depth grids) for
 * tools/build_stormtwin_surge.py, which turns them into public/stormtwin/surge/data/validation.json.
 * With --check it compares the run with that file and exits 1 on a difference, so a change to the code or
 * the data that moves the published figures is caught.
 *
 * Usage
 *   node tools/qa_stormtwin_surge.mjs [--write <dir>] [--check] [--modules <dir with node_modules>] [--chrome <path>]
 *
 * Needs the npm package playwright-core somewhere outside the site's package.json
 * (for example: npm install --prefix tools/.capture playwright-core, then --modules tools/.capture).
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const argv = process.argv.slice(2);
const opt = (n, env, def) => { const i = argv.indexOf(`--${n}`); return i >= 0 && argv[i + 1] ? argv[i + 1] : (process.env[env] || def); };
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const PUBLIC = path.join(ROOT, 'public');
const APP = path.join(PUBLIC, 'stormtwin', 'surge');
const WRITE = opt('write', 'STORMTWIN_SURGE_RUNS', null);
const CHECK = argv.includes('--check');
const CHROME = opt('chrome', 'CHROME_PATH', {
  win32: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  darwin: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
}[process.platform] || '/usr/bin/google-chrome');
const T_PIN = 7740 + 3600;                 // sim seconds: 13:39 CDT, an hour after the peak at the shore (where the app pins a run)
const T_END = 5.5 * 3600;                  // sim seconds: 16:00 CDT, when the water has stopped spreading
const CREST = 6.0;                         // m NAVD88, the default crest of the dune

function fail(msg) { console.error(`qa_stormtwin_surge: ${msg}`); process.exit(1); }
function load(name) {
  const dirs = [opt('modules', 'CAPTURE_MODULES', null), HERE, path.join(HERE, '.capture'), ROOT, process.cwd()].filter(Boolean);
  for (const d of dirs) {
    try { return createRequire(pathToFileURL(path.join(path.resolve(d), 'x.js')))(name); } catch { /* next */ }
  }
  fail(`cannot find the npm package "${name}" (use --modules <dir>)`);
}
if (!fs.existsSync(path.join(APP, 'index.html'))) fail('public/stormtwin/surge/index.html not found');
if (!fs.existsSync(CHROME)) fail(`Chrome not found: ${CHROME} (use --chrome)`);
const { chromium } = load('playwright-core');

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.png': 'image/png', '.svg': 'image/svg+xml',
  '.gz': 'application/gzip', '.woff2': 'font/woff2' };
function serve(root) {
  const base = path.resolve(root);
  const server = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p.endsWith('/')) p += 'index.html';
    const f = path.join(base, p);
    if (!f.startsWith(base) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end('not found'); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(f).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    fs.createReadStream(f).pipe(res);
  });
  return new Promise(r => server.listen(0, '127.0.0.1', () => r({ server, port: server.address().port })));
}

const site = await serve(PUBLIC);
const browser = await chromium.launch({ executablePath: CHROME, headless: true,
  args: ['--enable-gpu', ...(process.platform === 'win32' ? ['--use-angle=d3d11'] : []), '--ignore-gpu-blocklist', '--no-first-run',
    '--disable-extensions', '--hide-scrollbars', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'] });
let bad = 0;
try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${site.port}/stormtwin/surge/index.html?qa&preset=michael&clean&quality=high&frames=1`, { waitUntil: 'load', timeout: 120000 });
  await page.waitForFunction(() => { const o = document.querySelector('#out'); return o && o.textContent.startsWith('{'); }, null, { timeout: 180000 });
  const first = JSON.parse(await page.evaluate(() => document.querySelector('#out').textContent));
  if (!first.ok) fail(`the app did not start: ${first.fatal}`);

  const res = await page.evaluate(async ({ tPin, tEnd, crest, grids }) => {
    const app = window.floodtwin, sim = app.sim;
    app._loop = () => {};                                   // no frames between the runs
    const { demoPortfolio } = await import('./js/portfolio.js');
    const { WAVE_ALLOWANCE } = await import('./js/scenarios.js');
    const gl = document.createElement('canvas').getContext('webgl2');
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const marks = app.data.events.hwm;
    const out = { renderer: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : 'unknown', allowance: WAVE_ALLOWANCE,
      grid: { nx: sim.grid.nx, ny: sim.grid.ny, dx: sim.grid.dx }, runs: {} };
    const cases = [
      ['sensor', { offset: 0, dune: false, gates: false }],
      ['allowance', { offset: WAVE_ALLOWANCE, dune: false, gates: false }],
      ['dune', { offset: 0, dune: true, gates: false }],
      ['dune_gates', { offset: 0, dune: true, gates: true }],
    ];
    for (const [name, c] of cases) {
      app.state.ev.offset = c.offset;
      app.state.defences.waterfront = { on: c.dune, crest };
      app.state.defences.barriers = c.gates ? app.data.meta.dune_line.gates.map(g => ({ points: g, crest, tie: true })) : [];
      app._configure();                                     // rebuilds the grid with the defences, resets the run
      app.setPortfolio(demoPortfolio(app.data, app.geo), 'Demo mortgage book');
      sim.reset();
      const read = () => {
        const R = sim.results, P = R.portfolio;
        const belt = s => ({ exposed_usd: Math.round(R.region[s].exposed), bldg_wet: R.region[s].wet, bldg_aboveff: R.region[s].aboveFF, loss_usd: Math.round(R.region[s].loss) });
        return { loss_usd: Math.round(R.struct + R.contents), loss_low_usd: Math.round(R.low), loss_high_usd: Math.round(R.high),
          bldg_wet: R.wet, bldg_aboveff: R.aboveFF, residents: R.residents,
          book_n: P.n, book_flooded: P.flooded, book_loss_usd: Math.round(P.loss), book_ltv80: P.ltv80, book_ltv100: P.ltv100,
          front: belt('front'), inland: belt('inland') };
      };
      const series = [];
      const sample = t => series.push([t, +sim.scenario.stage(t).toFixed(3), Math.round(sim.solver.wetArea), Math.round(sim.solver.volume), sim.results.wet, Math.round(sim.results.struct + sim.results.contents)]);
      let steps = sim.runSync(tPin);                         // one call from the reset: the figures the in-app comparison pins
      sample(tPin);
      const pin = read();
      for (let t = Math.ceil((tPin + 1) / 600) * 600; t <= tEnd; t += 600) { steps += sim.runSync(t); sample(t); }
      const R = sim.results;
      const run = { ...c, steps, peak_stage_m: +sim.scenario.peakStage.toFixed(3), pin, end: read(),
        flooded_km2_peak: +(Math.max(...series.map(s => s[2])) / 1e6).toFixed(3),
        hwm: R.hwm.map((v, k) => ({ id: marks[k].id, sim: v == null ? null : +v.toFixed(3) })), series };
      if (grids && (name === 'sensor' || name === 'allowance')) {
        const st = sim.solver.readStats(), g = sim.grid, d = new Float32Array(g.N);
        for (let k = 0; k < g.N; k++) d[k] = g.kind[k] === 1 ? -1 : st[4 * k];
        const u8 = new Uint8Array(d.buffer); let bin = '';
        for (let i = 0; i < u8.length; i += 0x8000) bin += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
        run.depthB64 = btoa(bin);
      }
      out.runs[name] = run;
    }
    return out;
  }, { tPin: T_PIN, tEnd: T_END, crest: CREST, grids: !!WRITE });

  console.log(`renderer: ${res.renderer}`);
  if (errors.length) { console.log(`page errors: ${errors.join(' | ')}`); bad++; }
  const line = (c) => `buildings ${c.bldg_wet}  above first floor ${c.bldg_aboveff}  loss $${(c.loss_usd / 1e6).toFixed(1)}M  book: flooded ${c.book_flooded}, loss $${(c.book_loss_usd / 1e6).toFixed(2)}M, pushed over 100% ${c.book_ltv100}`;
  for (const [name, c] of Object.entries(res.runs)) {
    console.log(`${name.padEnd(10)} peak ${c.peak_stage_m} m, flooded ${c.flooded_km2_peak} km2, marks ${c.hwm.map(h => `${h.id}:${h.sim ?? 'dry'}`).join(' ')}  (${c.steps} steps)`);
    console.log(`   13:39 CDT  ${line(c.pin)}`);
    console.log(`   16:00 CDT  ${line(c.end)}`);
  }
  if (WRITE) {
    fs.mkdirSync(WRITE, { recursive: true });
    for (const [name, c] of Object.entries(res.runs)) {
      if (c.depthB64) { fs.writeFileSync(path.join(WRITE, `depth_${name}.f32`), Buffer.from(c.depthB64, 'base64')); delete c.depthB64; }
    }
    fs.writeFileSync(path.join(WRITE, 'validation_runs.json'), JSON.stringify({ ...res, t_pin_s: T_PIN, t_end_s: T_END, crest_m: CREST, run: new Date().toISOString() }, null, 1));
    console.log(`runs written to ${WRITE}`);
  }
  if (CHECK) {
    const V = JSON.parse(fs.readFileSync(path.join(APP, 'data', 'validation.json'), 'utf8'));
    const cmp = (label, got, want) => { if (String(got) !== String(want)) { console.log(`  ${label}: ${got} here, ${want} in validation.json`); bad++; } };
    for (const h of V.hwm) {
      cmp(`mark ${h.id}, sensor record`, res.runs.sensor.hwm.find(q => q.id === h.id)?.sim ?? null, h.raw ?? null);
      cmp(`mark ${h.id}, with allowance`, res.runs.allowance.hwm.find(q => q.id === h.id)?.sim ?? null, h.corrected ?? null);
    }
    for (const [name, c] of Object.entries(V.cases || {})) for (const k of ['loss_usd', 'bldg_wet', 'bldg_aboveff', 'book_ltv100']) cmp(`${name}.${k}`, res.runs[name]?.pin?.[k], c[k]);
    for (const [name, c] of Object.entries(V.end || {})) for (const k of ['loss_usd', 'bldg_wet', 'bldg_aboveff']) cmp(`${name} at the end, ${k}`, res.runs[name]?.end?.[k], c[k]);
    console.log(bad ? `${bad} difference(s) from validation.json` : 'all figures match validation.json');
  }
} finally {
  await browser.close();
  site.server.close();
}
process.exit(bad ? 1 : 0);
