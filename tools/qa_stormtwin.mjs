#!/usr/bin/env node
/**
 * Checks that StormTwin (public/stormtwin) computes what the hurricane product computes, and that its data files
 * hold only what they should.
 *
 * It opens the app in headless Chrome and compares, in the browser:
 *   1. the wind formula with the product's, at the parity points written by tools/build_stormtwin_data.py;
 *   2. the totals at the actual track with the product's building-by-building totals (130,744 buildings) and with
 *      the same computation done in Python when the data were built, at the end of the event and every two hours;
 *   3. the "built to the 2010 code" totals with the build;
 *   4. that damage never falls through an event, and that a track moved west gives more damage than the actual
 *      one and a track moved east gives less (most buildings stand west of the track).
 * It also reads the data files: every group has at least five buildings, and nothing that looks like a model
 * coefficient is in them.
 *
 * Usage
 *   node tools/qa_stormtwin.mjs [--stills] [--modules <dir with node_modules>] [--chrome <path>]
 *
 * --stills also writes the three frames used on the home page to public/media/lab/stormtwin-*.webp.
 * Needs the npm package playwright-core somewhere outside the site's package.json
 * (for example: npm install --prefix tools/.capture playwright-core, then --modules tools/.capture).
 * Exit code 0 when every check passes, 1 otherwise.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const argv = process.argv.slice(2);
const opt = (n, env, def) => { const i = argv.indexOf(`--${n}`); return i >= 0 && argv[i + 1] ? argv[i + 1] : (process.env[env] || def); };
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const PUBLIC = path.join(ROOT, 'public');
const APP = path.join(PUBLIC, 'stormtwin');
const STILLS = argv.includes('--stills');
const CASES = argv.includes('--cases'); // also write public/data/hero/storm-cases.json for the home page
const CHROME = opt('chrome', 'CHROME_PATH', {
  win32: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  darwin: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
}[process.platform] || '/usr/bin/google-chrome');

function fail(msg) { console.error(`qa_stormtwin: ${msg}`); process.exit(1); }
function load(name) {
  const dirs = [opt('modules', 'CAPTURE_MODULES', null), HERE, path.join(HERE, '.capture'), ROOT, process.cwd()].filter(Boolean);
  for (const d of dirs) {
    try { return createRequire(pathToFileURL(path.join(path.resolve(d), 'x.js')))(name); } catch { /* next */ }
  }
  fail(`cannot find the npm package "${name}" (use --modules <dir>)`);
}
if (!fs.existsSync(path.join(APP, 'index.html'))) fail('public/stormtwin/index.html not found');
if (!fs.existsSync(CHROME)) fail(`Chrome not found: ${CHROME} (use --chrome)`);
const { chromium } = load('playwright-core');

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.png': 'image/png', '.svg': 'image/svg+xml',
  '.gz': 'application/gzip', '.woff2': 'font/woff2' };
function serve(root) {
  const base = path.resolve(root);
  const server = http.createServer((req, res) => {
    let rel = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (rel.endsWith('/')) rel += 'index.html';
    const file = path.join(base, rel);
    if (!file.startsWith(base) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404).end('not found'); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise(ok => server.listen(0, '127.0.0.1', () => ok({ server, url: `http://127.0.0.1:${server.address().port}` })));
}

const results = [];
const check = (name, pass, detail) => { results.push({ name, pass, detail }); console.log(`${pass ? 'pass' : 'FAIL'}  ${name}: ${detail}`); };
const rel = (a, b) => Math.abs(a - b) / Math.max(1e-9, Math.abs(b));

// ---------------------------------------------------------------- the data files
const meta = JSON.parse(fs.readFileSync(path.join(APP, 'data', 'meta.json'), 'utf8'));
{
  const NG = meta.model.groups, buf = zlib.gunzipSync(fs.readFileSync(path.join(APP, 'data', meta.model.file)));
  const col = k => new Float32Array(buf.buffer, buf.byteOffset + k * NG * 4, NG);
  const n = col(meta.model.columns.indexOf('n'));
  let min = Infinity, sum = 0;
  for (const v of n) { min = Math.min(min, v); sum += v; }
  check('smallest group', min >= 5 && meta.model.min_buildings >= 5, `${min} buildings (rule: at least 5), ${NG} groups`);
  check('groups cover every building', sum === meta.totals.product.n, `${sum} of ${meta.totals.product.n}`);
  const expect = meta.model.columns.length * NG * 4 + meta.model.tables.length * NG * meta.model.knots_ms.length * 2;
  check('model file layout', buf.length === expect, `${buf.length} bytes, expected ${expect}`);
  const bb = zlib.gunzipSync(fs.readFileSync(path.join(APP, 'data', meta.buildings.file)));
  check('building file layout', bb.length === meta.buildings.count * 5, `${bb.length} bytes for ${meta.buildings.count} buildings: position and one byte of flags each`);
  const text = ['meta.json', 'book.json', 'lines.json', 'terrain.json'].map(f => fs.readFileSync(path.join(APP, 'data', f), 'utf8')).join('\n');
  const hits = ['"beta"', '"mu"', '"tau2"', '"coef', '"groups":{', 'parcel', 'owner', 'address'].filter(k => text.includes(k));
  check('no coefficients or personal fields in the JSON files', hits.length === 0, hits.length ? `found ${hits.join(', ')}` : 'none of beta, mu, tau2, coef, parcel, owner, address');
}

// ---------------------------------------------------------------- the app
const { server, url } = await serve(PUBLIC);
const browser = await chromium.launch({ executablePath: CHROME, args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11'] });
const errors = [];
try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(`${url}/stormtwin/?qa&clean&play=0&t=14`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.stormtwin?.ready || !document.querySelector('#fallback').hidden, null, { timeout: 90000 });
  const fallback = await page.evaluate(() => (document.querySelector('#fallback').hidden ? null : document.querySelector('#fallback-reason').textContent));
  if (fallback != null) fail(`the app fell back: ${fallback}`);

  const r = await page.evaluate(() => {
    const s = window.stormtwin, app = s.app, M = s.model, N = { shiftKm: 0, intensity: 1, size: 1, speed: 1 }, lgd = { minor: 0.05, severe: 1 };
    const R = s.runScenario(M, N), last = R.NS - 1;
    const end = s.totalsAt(R, last, 0, lgd), code = s.totalsAt(R, last, 1, lgd);
    const series = M.meta.totals.browser.series.t_h.map(t => { const j = R.steps.findIndex(x => Math.abs(x.tau - t) < 1e-6); const q = s.totalsAt(R, j, 0, lgd); return [q.any, q.sev]; });
    let monotone = true;
    for (let j = 1; j < R.NS; j++) if (R.series.built_n_any[j] < R.series.built_n_any[j - 1] - 1e-6 || R.series.built_n_sev[j] < R.series.built_n_sev[j - 1] - 1e-6) monotone = false;
    const fin = sc => { const X = s.runScenario(M, sc); return s.totalsAt(X, X.NS - 1, 0, lgd).any; };
    // the three track cases the home page quotes: expected buildings damaged and severely damaged at the end of the event
    const kase = (name, sc) => { const X = s.runScenario(M, sc), q = s.totalsAt(X, X.NS - 1, 0, lgd); return { name, damaged: Math.round(q.any), severe: Math.round(q.sev) }; };
    const cases = [kase('As it happened', N), kase('Landfall 20 km west', { ...N, shiftKm: -20 }), kase('Landfall 20 km east', { ...N, shiftKm: 20 })];
    const gl = document.createElement('canvas').getContext('webgl2'), dbg = gl && gl.getExtension('WEBGL_debug_renderer_info');
    return { self: app.selfCheck(), end, code, series, monotone, cases, west: fin({ ...N, shiftKm: -20 }), east: fin({ ...N, shiftKm: 20 }),
      renderer: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : 'unknown' };
  });
  const P = meta.totals.product, B = meta.totals.browser;
  console.log(`renderer: ${r.renderer}`);
  check('wind formula against the product', r.self.windMax < 0.005, `${r.self.points} points, largest difference ${r.self.windMax.toFixed(4)} m/s`);
  check('damaged, actual track, against the product', rel(r.end.any, P.exp_any) < 0.005, `${r.end.any.toFixed(1)} here, ${P.exp_any} building by building (recorded ${P.obs_any})`);
  check('severe, actual track, against the product', rel(r.end.sev, P.exp_sev) < 0.005, `${r.end.sev.toFixed(1)} here, ${P.exp_sev} building by building (recorded ${P.obs_sev})`);
  check('value at risk, actual track, against the product', rel(r.end.vAny, P.val_any_usd) < 0.005 && rel(r.end.vSev, P.val_sev_usd) < 0.005,
    `damaged $${(r.end.vAny / 1e9).toFixed(3)}B against $${(P.val_any_usd / 1e9).toFixed(3)}B; severe $${(r.end.vSev / 1e6).toFixed(1)}M against $${(P.val_sev_usd / 1e6).toFixed(1)}M`);
  check('same computation in Python at build time', rel(r.end.any, B.exp_any) < 5e-4 && rel(r.end.sev, B.exp_sev) < 5e-4, `${r.end.any.toFixed(1)} and ${r.end.sev.toFixed(1)} here, ${B.exp_any} and ${B.exp_sev} at build`);
  // the build rounds its checkpoints to one decimal
  const off = (x, y) => Math.abs(x - y) - (0.06 + 2e-4 * Math.abs(y));
  const worst = Math.max(...r.series.map(([a, s], k) => Math.max(off(a, B.series.exp_any[k]), off(s, B.series.exp_sev[k]))));
  check('running totals every two hours', worst <= 0, `${r.series.length} checkpoints from ${B.series.t_h[0]} h to +${B.series.t_h.at(-1)} h, all within rounding of the build`);
  check('built to the 2010 code', rel(r.code.any, B.code_exp_any) < 5e-4 && rel(r.code.sev, B.code_exp_sev) < 5e-4, `${r.code.any.toFixed(1)} and ${r.code.sev.toFixed(1)} here, ${B.code_exp_any} and ${B.code_exp_sev} at build`);
  check('damage never falls through the event', r.monotone, r.monotone ? 'both series are non-decreasing' : 'a series decreases');
  check('track moved west and east', r.west > r.end.any && r.east < r.end.any, `20 km west ${Math.round(r.west)}, actual ${Math.round(r.end.any)}, 20 km east ${Math.round(r.east)}`);
  check('no page errors', errors.length === 0, errors.length ? errors.slice(0, 3).join(' | ') : 'none');

  if (CASES) {
    const file = path.join(PUBLIC, 'data', 'hero', 'storm-cases.json');
    fs.writeFileSync(file, JSON.stringify({
      source: 'tools/qa_stormtwin.mjs --cases: StormTwin run in Chrome, end of event, stock as built',
      n_buildings: P.n, recorded: { damaged: P.obs_any, severe: P.obs_sev },
      cases: r.cases,
    }, null, 1));
    console.log(`cases written: ${r.cases.map(c => `${c.name} ${c.damaged} / ${c.severe}`).join('; ')}`);
  }

  if (STILLS) {
    const out = path.join(PUBLIC, 'media', 'lab');
    fs.mkdirSync(out, { recursive: true });
    const frame = async (name, setup, waitMs) => {
      await page.evaluate(setup);
      await page.waitForTimeout(waitMs);
      const data = await page.evaluate(() => window.stormtwin.app.viewer.canvas.toDataURL('image/webp', 0.9));
      const file = path.join(out, name);
      fs.writeFileSync(file, Buffer.from(data.split(',')[1], 'base64'));
      console.log(`still ${name}: ${(fs.statSync(file).size / 1024).toFixed(0)} KB`);
    };
    // the storm at the coast, half an hour after landfall
    await frame('stormtwin-landfall.webp', `(() => { const a = window.stormtwin.app; a.applyPreset('actual'); a.playing = false; a.seek(0.5); a.viewer.setView({ lon: -85.32, lat: 30.2, dist: 330, polar: 43, azim: -6 }); })()`, 5000);
    // one camera at the end of the event: as it happened, and with the track 20 km to the west
    const cam = JSON.stringify({ lon: -85.45, lat: 30.3, dist: 210, polar: 40, azim: 0 });
    await frame('stormtwin-actual.webp', `(() => { const a = window.stormtwin.app; a.applyPreset('actual'); a.toEnd(); a.viewer.setView(${cam}); })()`, 1500);
    await frame('stormtwin-west.webp', `(() => { const a = window.stormtwin.app; a.applyPreset('west'); a.toEnd(); a.viewer.setView(${cam}); })()`, 1500);
  }
} finally {
  await browser.close();
  server.close();
}
const bad = results.filter(x => !x.pass);
console.log(bad.length ? `\n${bad.length} of ${results.length} checks failed` : `\nall ${results.length} checks passed`);
process.exit(bad.length ? 1 : 0);
