#!/usr/bin/env node
/**
 * Checks that the finance edition of FloodTwin (public/floodtwin) still computes what FloodTwin computes.
 *
 * It opens the app in headless Chrome on the real GPU, runs the Hurricane Sandy replay to the peak of the surge
 * (21:24 EDT) with the model's own synchronous stepping, once for each defence case, and compares the results with
 *   1. the figures published on the site, public/data/hero/flood-wall.json, and
 *   2. optionally another copy of FloodTwin (--ref <its web folder>), run the same way in the same browser.
 *
 * Usage
 *   node tools/qa_floodtwin.mjs [--ref <floodtwin web folder>] [--modules <dir with node_modules>] [--chrome <path>]
 *
 * Needs the npm package playwright-core somewhere outside the site's package.json
 * (for example: npm install --prefix tools/.capture playwright-core, then --modules tools/.capture).
 * Exit code 0 when every figure matches, 1 otherwise.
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
const REF = opt('ref', 'FLOODTWIN_WEB', null);
const CHROME = opt('chrome', 'CHROME_PATH', {
  win32: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  darwin: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
}[process.platform] || '/usr/bin/google-chrome');
const T_PEAK = 15840;                      // sim seconds: 21:24 EDT, the peak at The Battery
const CREST = 3.8;                         // m NAVD88
const TIE_IN = [[0, 400], [1800, 400]];    // the rail-yard tie-in, local metres (same line as the site's figures)
const CASES = {
  open: { waterfront: null, barriers: [] },
  wall_only: { waterfront: CREST, barriers: [] },
  wall: { waterfront: CREST, barriers: [{ points: TIE_IN, crest: CREST }] },
};

function fail(msg) { console.error(`qa_floodtwin: ${msg}`); process.exit(1); }
function load(name) {
  const dirs = [opt('modules', 'CAPTURE_MODULES', null), HERE, path.join(HERE, '.capture'), ROOT, process.cwd()].filter(Boolean);
  for (const d of dirs) {
    try { return createRequire(pathToFileURL(path.join(path.resolve(d), 'x.js')))(name); } catch { /* next */ }
  }
  fail(`cannot find the npm package "${name}" (use --modules <dir>)`);
}
if (!fs.existsSync(path.join(PUBLIC, 'floodtwin', 'index.html'))) fail('public/floodtwin/index.html not found');
if (!fs.existsSync(CHROME)) fail(`Chrome not found: ${CHROME} (use --chrome)`);
if (REF && !fs.existsSync(path.join(REF, 'index.html'))) fail(`reference FloodTwin not found: ${REF}`);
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

/** Run the three cases in one copy of the app. */
async function runCases(browser, url) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(url, { waitUntil: 'load', timeout: 120000 });
  await page.waitForFunction(() => { const o = document.querySelector('#out'); return o && o.textContent.startsWith('{'); }, null, { timeout: 180000 });
  const first = JSON.parse(await page.evaluate(() => document.querySelector('#out').textContent));
  if (!first.ok) fail(`the app did not start: ${first.fatal}`);
  const renderer = await page.evaluate(async () => {
    const app = window.floodtwin;
    app._loop = () => {};                                   // no frames between the runs
    const { demoPortfolio } = await import('./js/portfolio.js');
    window.__book = () => demoPortfolio(app.data, app.geo); // FloodTwin's own demo mortgage book
    const gl = document.createElement('canvas').getContext('webgl2');
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    return dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : 'unknown';
  });
  const out = {};
  for (const [name, d] of Object.entries(CASES)) {
    out[name] = await page.evaluate(({ d, t }) => {
      const app = window.floodtwin, sim = app.sim;
      app.state.defences.waterfront = { on: d.waterfront != null, crest: d.waterfront ?? 3.8 };
      app.state.defences.barriers = d.barriers;
      app._configure();                                     // rebuilds the grid with the walls, resets the run
      app.setPortfolio(window.__book(), 'Demo mortgage book');
      sim.reset();
      const steps = sim.runSync(t);
      const R = sim.results, P = R.portfolio, sc = sim.scenario;
      const d2 = new Date(sc.start + sim.t * 1000 - 4 * 3600 * 1000), pad = v => String(v).padStart(2, '0');
      const side = s => ({ bldg_wet: R.region[s].wet, bldg_aboveff: R.region[s].aboveFF, loss_usd: Math.round(R.region[s].loss) });
      return { steps, clock: `${pad(d2.getUTCHours())}:${pad(d2.getUTCMinutes())}`, level_m: +sc.stage(sim.t).toFixed(3),
        loss_usd: Math.round(R.struct + R.contents), bldg_wet: R.wet, bldg_aboveff: R.aboveFF, flooded_km2: +(sim.solver.wetArea / 1e6).toFixed(3),
        book_flooded: P.flooded, book_loss_usd: Math.round(P.loss), book_ltv80: P.ltv80, book_ltv100: P.ltv100,
        hoboken: side('NJ'), manhattan: side('NY'), hwm: R.hwm.map(v => (v == null ? null : +v.toFixed(3))) };
    }, { d, t: T_PEAK });
  }
  await ctx.close();
  return { renderer, cases: out, errors };
}

const flat = (o, pre = '') => Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' && !Array.isArray(v) ? flat(v, `${pre}${k}.`) : [[`${pre}${k}`, Array.isArray(v) ? JSON.stringify(v) : v]]));
function compare(label, got, want, keys) {
  let bad = 0;
  for (const [name, w] of Object.entries(want)) {
    const g = got[name];
    if (!g) { console.log(`  ${name}: missing`); bad++; continue; }
    const gf = Object.fromEntries(flat(g)), wf = Object.fromEntries(flat(w));
    for (const k of keys || Object.keys(wf)) {
      if (!(k in wf) || !(k in gf)) continue;
      if (String(gf[k]) !== String(wf[k])) { console.log(`  ${name}.${k}: ${gf[k]} here, ${wf[k]} in ${label}`); bad++; }
    }
  }
  console.log(bad ? `${label}: ${bad} difference(s)` : `${label}: all figures match`);
  return bad;
}

const site = await serve(PUBLIC);
const ref = REF ? await serve(REF) : null;
const browser = await chromium.launch({ executablePath: CHROME, headless: true,
  args: ['--enable-gpu', ...(process.platform === 'win32' ? ['--use-angle=d3d11'] : []), '--ignore-gpu-blocklist', '--no-first-run',
    '--disable-extensions', '--hide-scrollbars', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'] });
let bad = 0;
try {
  const here = await runCases(browser, `http://127.0.0.1:${site.port}/floodtwin/index.html?qa&preset=sandy&clean&quality=high&frames=1`);
  console.log(`renderer: ${here.renderer}`);
  if (here.errors.length) { console.log(`page errors: ${here.errors.join(' | ')}`); bad++; }
  for (const [name, c] of Object.entries(here.cases)) {
    console.log(`${name.padEnd(10)} ${c.clock}  level ${c.level_m} m  buildings ${c.bldg_wet}  above first floor ${c.bldg_aboveff}  loss $${(c.loss_usd / 1e6).toFixed(1)}M  ` +
      `book: flooded ${c.book_flooded}, loss $${(c.book_loss_usd / 1e6).toFixed(2)}M, pushed over 80% ${c.book_ltv80}, over 100% ${c.book_ltv100}  (${c.steps} steps)`);
  }
  const pub = JSON.parse(fs.readFileSync(path.join(PUBLIC, 'data', 'hero', 'flood-wall.json'), 'utf8'));
  bad += compare('the site figures (flood-wall.json)', here.cases, { open: pub.open, wall_only: pub.wall_only, wall: pub.wall });
  if (ref) {
    const there = await runCases(browser, `http://127.0.0.1:${ref.port}/index.html?qa&preset=sandy&clean&quality=high&frames=1`);
    bad += compare('the reference FloodTwin', here.cases, there.cases);
  }
} finally {
  await browser.close();
  site.server.close(); ref?.server.close();
}
process.exit(bad ? 1 : 0);
