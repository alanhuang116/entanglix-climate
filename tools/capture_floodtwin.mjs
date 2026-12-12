#!/usr/bin/env node
/**
 * capture_floodtwin.mjs
 *
 * Renders the flood hero assets of the site from the real FloodTwin model (Hoboken, NJ and Manhattan's West
 * Side, Hurricane Sandy replay). Nothing is re-implemented here: the script opens the FloodTwin web app in
 * Chrome, drives its own solver (`sim.runSync`) frame by frame and reads its own results (building losses,
 * the demo mortgage book), so every number in the JSON files is what the app shows for the same moment.
 *
 * Outputs (under the project root):
 *   public/media/hero/flood-sandy.mp4    H.264, 1280x720, 30 fps, no audio, faststart
 *   public/media/hero/flood-sandy.webm   VP9
 *   public/media/hero/flood-sandy.jpg    poster (storm clock about 20:30)
 *   public/data/hero/flood.json          metadata, the demo book and the time series (one row per 0.5 s of video)
 *   public/media/lab/sandy-peak-open.webp        surge peak, no defences
 *   public/media/lab/sandy-peak-wall.webp        surge peak, waterfront wall plus the tie-in wall on the southern edge
 *   public/media/lab/sandy-peak-wall-only.webp   surge peak, waterfront wall alone (water comes round its southern end)
 *   public/data/hero/flood-wall.json             the model's results for the three cases
 *   <work>/contact.jpg                   contact sheet of 8 frames with their storm clock (for review)
 *
 * Prerequisites
 *   - Node 20 or later and Google Chrome (or Edge) on a machine with a real GPU. The capture refuses to run on a
 *     software renderer (SwiftShader, llvmpipe) unless --allow-software is given.
 *   - A checkout of FloodTwin (github.com/alanhuang116/floodtwin); its `web` folder is served locally.
 *   - npm packages `playwright-core` and `ffmpeg-static`, installed anywhere outside the site's package.json, e.g.
 *       npm install --prefix tools/.capture playwright-core ffmpeg-static
 *
 * Usage
 *   node tools/capture_floodtwin.mjs --web ../floodtwin/web --modules tools/.capture [options]
 *
 *   --web <dir>       FloodTwin web folder            (env FLOODTWIN_WEB; default ../floodtwin/web next to the project)
 *   --chrome <file>   Chrome or Edge executable       (env CHROME_PATH; default: the usual install location)
 *   --out <dir>       project root to write into      (env CAPTURE_OUT; default: the parent of this script's folder)
 *   --work <dir>      scratch folder for raw frames   (env CAPTURE_WORK; default: <tmp>/floodtwin-capture)
 *   --modules <dir>   folder whose node_modules holds playwright-core and ffmpeg-static (env CAPTURE_MODULES)
 *   --only <part>     video | wall | all (default all)
 *   --light <name>    day | dusk | night | event (default day; event follows the storm's clock into the night)
 *   --weather <name>  auto | clear | overcast | storm (default auto)
 *   --mode <n>        the app's display mode (default 1, the depth view)
 *   --draft           quick look: every 3rd frame at 1x, no size tuning, nothing written under public/
 *   --keep-frames     reuse frames already in the work folder (re-encode only)
 *   --no-encode       with --keep-frames: keep the existing video files too and only rewrite flood.json
 *   --allow-software  do not abort on a software renderer
 *
 * The camera and the time window are constants below.
 */
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';

// ---------------------------------------------------------------- settings
const FPS = 30;
const DURATION = 14;                       // seconds of video
const T0 = 1800, T1 = 21600;               // sim seconds: 17:30 to 23:00 EDT (the replay starts at 17:00)
const T_PEAK = 15840;                      // 21:24 EDT, peak water level at The Battery
const T_POSTER = 12600;                    // 20:30 EDT
const VIDEO = { width: 1280, height: 720 };
const STILL = { width: 1600, height: 900 };
// camera: low oblique from south-west Hoboken towards the Hudson and Manhattan's West Side; slow push-in, 8 degrees of orbit
const CAM0 = { target: [1100, 1000, 0], dist: 1450, polar: 68, azim: 46 };
const CAM1 = { target: [1000, 900, 0], dist: 1150, polar: 67, azim: 54 };
// the wall comparison is seen from higher up so that the whole waterfront is in the frame
const CAM_WALL = { target: [1300, 1450, 0], dist: 2250, polar: 58, azim: 38 };
const WALL_CREST = 3.8;                    // m NAVD88: FloodTwin's default crest for the waterfront wall
// The waterfront wall alone is outflanked through the rail yard south of it (any crest gives the same result),
// so the defended case adds a tie-in wall along the yard, drawn with the app's own barrier tool: local metres.
const TIE_IN = { points: [[0, 400], [1800, 400]], crest: WALL_CREST };
const DEFENCES = {
  open: { waterfront: null, barriers: [] },
  wall: { waterfront: WALL_CREST, barriers: [TIE_IN] },
  'wall-only': { waterfront: WALL_CREST, barriers: [] },
};
const MAX_MP4 = 4.4e6, MAX_WEBM = 3.4e6;   // bytes

// ---------------------------------------------------------------- arguments
const argv = process.argv.slice(2);
const flag = (n) => argv.includes(`--${n}`);
const opt = (n, env, def) => { const i = argv.indexOf(`--${n}`); return i >= 0 && argv[i + 1] ? argv[i + 1] : (process.env[env] || def); };
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(opt('out', 'CAPTURE_OUT', path.join(HERE, '..')));
const WEB = path.resolve(opt('web', 'FLOODTWIN_WEB', path.join(ROOT, '..', 'floodtwin', 'web')));
const WORK = path.resolve(opt('work', 'CAPTURE_WORK', path.join(os.tmpdir(), 'floodtwin-capture')));
const CHROME = opt('chrome', 'CHROME_PATH', {
  win32: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  darwin: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
}[process.platform] || '/usr/bin/google-chrome');
const ONLY = opt('only', 'CAPTURE_ONLY', 'all');
// display: mode 1 is the app's depth view; light is day | dusk | night | event (the storm's own clock);
// weather is auto | clear | overcast | storm
const DISPLAY = { mode: Number(opt('mode', 'CAPTURE_MODE', '1')), light: opt('light', 'CAPTURE_LIGHT', 'day'),
  weather: opt('weather', 'CAPTURE_WEATHER', 'auto') };
const DRAFT = flag('draft');

if (!fs.existsSync(path.join(WEB, 'index.html'))) fail(`FloodTwin web folder not found: ${WEB} (use --web)`);
if (!fs.existsSync(CHROME)) fail(`Chrome not found: ${CHROME} (use --chrome)`);

function fail(msg) { console.error(`capture_floodtwin: ${msg}`); process.exit(1); }

function load(name) {
  const dirs = [opt('modules', 'CAPTURE_MODULES', null), HERE, path.join(HERE, '.capture'), ROOT, process.cwd()].filter(Boolean);
  for (const d of dirs) {
    try { return createRequire(pathToFileURL(path.join(path.resolve(d), 'x.js')))(name); } catch { /* next */ }
  }
  fail(`cannot find the npm package "${name}". Install it, e.g. npm install --prefix tools/.capture ${name}, and pass --modules tools/.capture`);
}
const { chromium } = load('playwright-core');
const FFMPEG = load('ffmpeg-static');

// ---------------------------------------------------------------- helpers
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.png': 'image/png', '.svg': 'image/svg+xml',
  '.gz': 'application/gzip', '.ico': 'image/x-icon' };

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

function ffmpeg(args) {
  const r = spawnSync(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', ...args], { encoding: 'utf8' });
  if (r.status !== 0) fail(`ffmpeg failed: ${r.stderr || r.error}`);
}

function probe(file) {
  const r = spawnSync(FFMPEG, ['-hide_banner', '-i', file], { encoding: 'utf8' });
  const s = r.stderr || '';
  const dur = s.match(/Duration: (\d+):(\d+):([\d.]+)/);
  const vid = s.match(/Video: ([^\n]+)/);
  return { bytes: fs.statSync(file).size, duration: dur ? +dur[1] * 3600 + +dur[2] * 60 + +dur[3] : null, video: vid ? vid[1].trim() : '' };
}

const save = (dataUrl, file) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64')); };
const lerp = (a, b, k) => a + (b - a) * k;
const camAt = (k) => ({ target: CAM0.target.map((v, i) => lerp(v, CAM1.target[i], k)), dist: lerp(CAM0.dist, CAM1.dist, k),
  polar: lerp(CAM0.polar, CAM1.polar, k), azim: lerp(CAM0.azim, CAM1.azim, k) });
const mb = (n) => `${(n / 1e6).toFixed(2)} MB`;

/** Lowest CRF in `crfs` (ascending) whose encode fits in `maxBytes`: binary search, the file is left at that CRF. */
function fitCrf(crfs, file, maxBytes, encode) {
  let lo = 0, hi = crfs.length - 1, best = hi, last = null;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    encode(crfs[mid]); last = mid;
    if (fs.statSync(file).size <= maxBytes) { best = mid; hi = mid - 1; } else lo = mid + 1;
  }
  if (last !== best) encode(crfs[best]);
  return crfs[best];
}

/** Open FloodTwin in QA mode, stop its frame loop and load the demo mortgage book. */
async function openApp(browser, port, size, dsf, defences = DEFENCES.open) {
  const ctx = await browser.newContext({ viewport: size, deviceScaleFactor: dsf });
  const page = await ctx.newPage();
  page.on('pageerror', e => console.error('[page error]', e.message));
  await page.goto(`http://127.0.0.1:${port}/index.html?qa&preset=sandy&clean&quality=high&frames=1`, { waitUntil: 'load', timeout: 120000 });
  await page.waitForFunction(() => { const o = document.querySelector('#out'); return o && o.textContent.startsWith('{'); }, null, { timeout: 180000 });
  const info = await page.evaluate(async ({ display, defences }) => {
    const app = window.floodtwin;
    app._loop = () => {};                                  // frames are driven by the capture from here on
    if (defences.waterfront != null || defences.barriers.length) {
      app.state.defences.waterfront = { on: defences.waterfront != null, crest: defences.waterfront ?? 3.8 };
      app.state.defences.barriers = defences.barriers;
      app._configure();                                    // rebuilds the model grid with the walls
    }
    const gl = document.createElement('canvas').getContext('webgl2');
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const renderer = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : 'unknown';
    app.setLighting(display.light); app.setWeather(display.weather); app.setMode(display.mode);
    app.setLayer('hwm', false);                            // no survey pins in the picture
    const { demoPortfolio } = await import('./js/portfolio.js');
    const book = demoPortfolio(app.data, app.geo);         // the app's own demo mortgage book
    app.setPortfolio(book, 'Demo mortgage book');
    app.sim.reset();
    window.__ft = 1000;                                    // animation clock (waves, tracers): advances 1/fps per frame
    const upb = book.reduce((s, a) => s + a.loan, 0), value = book.reduce((s, a) => s + a.value, 0);
    const c = document.querySelector('#view');
    return { renderer, canvas: [c.width, c.height], grid: { dx: app.sim.grid.dx, nx: app.sim.grid.nx, ny: app.sim.grid.ny },
      offset: app.state.ev.offset, peakStage: app.sim.scenario.peakStage,
      book: { n: book.length, upb_usd: upb, value_usd: value, ltv_mean: book.reduce((s, a) => s + a.loan / a.value, 0) / book.length, ltv_weighted: upb / value } };
  }, { display: DISPLAY, defences });
  return { ctx, page, info };
}

/** Advance the model to sim time t, draw one frame from `view`, return the picture and the model's results. */
function frame(page, t, view, mime, quality, warm = 1) {
  return page.evaluate(({ t, view, mime, quality, warm, fps }) => {
    const app = window.floodtwin, sim = app.sim;
    sim.runSync(t);
    app.viewer.setView(view);
    for (let k = 0; k < warm; k++) { window.__ft += 1 / fps; app._lightKey = ''; app._frame(window.__ft); }
    const R = sim.results, P = R.portfolio, sc = sim.scenario;
    const d = new Date(sc.start + sim.t * 1000 - 4 * 3600 * 1000), pad = v => String(v).padStart(2, '0');
    return { url: document.querySelector('#view').toDataURL(mime, quality),
      m: { t: sim.t, clock: `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`, level_m: sc.stage(sim.t), flooded_km2: sim.solver.wetArea / 1e6,
        bldg_wet: R.wet, bldg_aboveff: R.aboveFF, loss_usd: R.struct + R.contents, loss_p10_usd: R.low, loss_p90_usd: R.high,
        book_flooded: P.flooded, book_loss_usd: P.loss, book_ltv80: P.ltv80, book_ltv100: P.ltv100,
        side: Object.fromEntries(['NJ', 'NY'].map(s => [s, { bldg_wet: R.region[s].wet, bldg_aboveff: R.region[s].aboveFF, loss_usd: Math.round(R.region[s].loss) }])) } };
  }, { t, view, mime, quality, warm, fps: FPS });
}

const r3 = (v) => Math.round(v * 1000) / 1000;

// ---------------------------------------------------------------- video
async function captureVideo(browser, port) {
  const N = FPS * DURATION, step = DRAFT ? 3 : 1;
  const dir = path.join(WORK, DRAFT ? 'frames-draft' : 'frames');
  const metricsFile = path.join(dir, 'metrics.json');
  let rows, info;
  if (flag('keep-frames') && fs.existsSync(metricsFile)) {
    ({ rows, info } = JSON.parse(fs.readFileSync(metricsFile, 'utf8')));
    console.log(`reusing ${rows.length} frames in ${dir}`);
  } else {
    fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
    const app = await openApp(browser, port, VIDEO, DRAFT ? 1 : 2);
    info = app.info;
    console.log(`renderer: ${info.renderer}`);
    console.log(`canvas ${info.canvas.join('x')}, grid ${info.grid.dx} m (${info.grid.nx} x ${info.grid.ny}), demo book ${info.book.n} loans`);
    if (/swiftshader|llvmpipe|basic render|software/i.test(info.renderer) && !flag('allow-software')) fail('software renderer: the capture needs the real GPU (or pass --allow-software)');
    rows = [];
    const t0 = Date.now();
    for (let i = 0, n = 0; i < N; i += step, n++) {
      const k = i / (N - 1);
      const r = await frame(app.page, lerp(T0, T1, k), camAt(k), 'image/jpeg', 0.95, i === 0 ? 8 : 1);
      save(r.url, path.join(dir, `f_${String(n).padStart(4, '0')}.jpg`));
      rows.push({ i, vt: i / FPS, ...r.m });
      if (n % 60 === 0) console.log(`  frame ${i}/${N}  ${r.m.clock}  level ${r.m.level_m.toFixed(2)} m  wet ${r.m.bldg_wet}  loss $${(r.m.loss_usd / 1e9).toFixed(2)}B  book LTV>100%: ${r.m.book_ltv100}`);
    }
    console.log(`captured ${rows.length} frames in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
    fs.writeFileSync(metricsFile, JSON.stringify({ rows, info }));
    await app.ctx.close();
  }

  const fps = FPS / step, input = ['-framerate', String(fps), '-start_number', '0', '-i', path.join(dir, 'f_%04d.jpg')];
  const vf = `scale=${VIDEO.width}:${VIDEO.height}:flags=lanczos:in_range=pc:out_range=tv:in_color_matrix=bt601:out_color_matrix=bt709,format=yuv420p`;
  const tags = ['-color_range', 'tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709'];
  const outDir = DRAFT ? path.join(WORK, 'draft') : path.join(ROOT, 'public', 'media', 'hero');
  fs.mkdirSync(outDir, { recursive: true });
  const mp4 = path.join(outDir, 'flood-sandy.mp4'), webm = path.join(outDir, 'flood-sandy.webm'), jpg = path.join(outDir, 'flood-sandy.jpg');

  const x264 = (crf) => ffmpeg([...input, '-vf', vf, '-c:v', 'libx264', '-preset', DRAFT ? 'fast' : 'veryslow', '-crf', String(crf),
    '-profile:v', 'high', '-level', '4.0', ...tags, '-movflags', '+faststart', '-an', mp4]);
  const vp9 = (crf) => ffmpeg([...input, '-vf', vf, '-c:v', 'libvpx-vp9', '-b:v', '0', '-crf', String(crf), '-row-mt', '1',
    '-deadline', 'good', '-cpu-used', '2', ...tags, '-an', webm]);
  let crfMp4 = 26, crfWebm = null;
  const reuse = flag('no-encode') && fs.existsSync(mp4);
  if (reuse) { crfMp4 = 'kept'; crfWebm = fs.existsSync(webm) ? 'kept' : null; }
  else if (DRAFT) x264(crfMp4);
  else {
    crfMp4 = fitCrf([18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32], mp4, MAX_MP4, x264);
    crfWebm = fitCrf([28, 30, 32, 34, 36, 38, 40, 42, 44, 46], webm, MAX_WEBM, vp9);
  }
  // poster: the frame nearest 20:30
  const poster = rows.reduce((a, b) => Math.abs(b.t - T_POSTER) < Math.abs(a.t - T_POSTER) ? b : a);
  const posterIdx = rows.indexOf(poster);
  if (!reuse) ffmpeg(['-i', path.join(dir, `f_${String(posterIdx).padStart(4, '0')}.jpg`), '-vf', `scale=${VIDEO.width}:${VIDEO.height}:flags=lanczos`, '-q:v', '4', jpg]);

  const pm = probe(mp4);
  console.log(`mp4  crf ${crfMp4}: ${mb(pm.bytes)}, ${pm.duration} s, ${pm.video}`);
  if (crfWebm != null) { const pw = probe(webm); console.log(`webm crf ${crfWebm}: ${mb(pw.bytes)}, ${pw.duration} s, ${pw.video}`); }
  console.log(`poster ${poster.clock}: ${mb(fs.statSync(jpg).size)}`);

  await contactSheet(browser, dir, rows, path.join(WORK, DRAFT ? 'contact-draft.jpg' : 'contact.jpg'));
  if (DRAFT) return;

  // series: one row per 0.5 s of video, plus the last frame
  const pick = rows.filter(r => r.i % (FPS / 2) === 0);
  if (pick.at(-1).i !== rows.at(-1).i) pick.push(rows.at(-1));
  const col = (f) => pick.map(f);
  // the frame nearest the peak of the surge, for a marker on the timeline
  const pk = rows.reduce((a, b) => Math.abs(b.t - T_PEAK) < Math.abs(a.t - T_PEAK) ? b : a);
  const vtPeak = ((T_PEAK - T0) / (T1 - T0)) * (N - 1) / FPS;
  const json = {
    event: 'Hurricane Sandy', date: '2012-10-29', place: "Hoboken, NJ and Manhattan's West Side",
    model: `FloodTwin, ${info.grid.dx} m shallow-water model`,
    video: { mp4: 'media/hero/flood-sandy.mp4', ...(crfWebm != null ? { webm: 'media/hero/flood-sandy.webm' } : {}), poster: 'media/hero/flood-sandy.jpg',
      width: VIDEO.width, height: VIDEO.height, fps: FPS, duration: r3(pm.duration ?? DURATION), clock_start: rows[0].clock, clock_end: rows.at(-1).clock,
      clock_peak: '21:24', vt_peak: r3(vtPeak) },
    book: { n: info.book.n, upb_usd: Math.round(info.book.upb_usd), value_usd: Math.round(info.book.value_usd), ltv_mean: r3(info.book.ltv_mean), ltv_weighted: r3(info.book.ltv_weighted) },
    series: {
      vt: col(r => r3(r.vt)), clock: col(r => r.clock), t: col(r => Math.round(r.t)),
      level_m: col(r => r3(r.level_m)), flooded_km2: col(r => r3(r.flooded_km2)),
      bldg_wet: col(r => r.bldg_wet), bldg_aboveff: col(r => r.bldg_aboveff),
      loss_usd: col(r => Math.round(r.loss_usd)), loss_p10_usd: col(r => Math.round(r.loss_p10_usd)), loss_p90_usd: col(r => Math.round(r.loss_p90_usd)),
      book_flooded: col(r => r.book_flooded), book_loss_usd: col(r => Math.round(r.book_loss_usd)),
      book_ltv80: col(r => r.book_ltv80), book_ltv100: col(r => r.book_ltv100),
    },
    peak: { vt: r3(pk.vt), clock: '21:24', t: Math.round(pk.t), level_m: r3(pk.level_m), flooded_km2: r3(pk.flooded_km2), bldg_wet: pk.bldg_wet,
      bldg_aboveff: pk.bldg_aboveff, loss_usd: Math.round(pk.loss_usd), loss_p10_usd: Math.round(pk.loss_p10_usd), loss_p90_usd: Math.round(pk.loss_p90_usd),
      book_flooded: pk.book_flooded, book_loss_usd: Math.round(pk.book_loss_usd), book_ltv80: pk.book_ltv80, book_ltv100: pk.book_ltv100 },
    notes: `Frames and numbers come from one FloodTwin run of Hurricane Sandy (29 October 2012, clock in EDT): a ${info.grid.dx} m shallow-water model driven by the ` +
      `observed water level at The Battery (NOAA 8518750) with the model's ${info.offset} m local correction, shown in its depth view under the storm's own light. ` +
      'level_m is that boundary level in m NAVD88; flooded_km2 is land under more than 10 cm of water at that moment; building counts and losses use the peak water so far. ' +
      'Losses are expected structure and contents damage from FloodVuln curves on National Structure Inventory values (loss_p10/p90: 10th to 90th percentile). ' +
      `The book is FloodTwin's demo mortgage book: ${info.book.n} small residential properties from the inventory with synthetic loans at 55 to 90% loan-to-value; ` +
      'book_ltv80 and book_ltv100 count loans pushed above 80% and 100% loan-to-value by the damage.',
  };
  const out = path.join(ROOT, 'public', 'data', 'hero', 'flood.json');
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, JSON.stringify(json));
  console.log(`wrote ${path.relative(ROOT, out)} (${pick.length} rows)`);
}

async function contactSheet(browser, dir, rows, out) {
  const idx = Array.from({ length: 8 }, (_, k) => Math.round(k * (rows.length - 1) / 7));
  const cells = idx.map(n => {
    const b64 = fs.readFileSync(path.join(dir, `f_${String(n).padStart(4, '0')}.jpg`)).toString('base64');
    const r = rows[n];
    return `<figure><img src="data:image/jpeg;base64,${b64}"><figcaption>${r.clock} EDT · ${r.level_m.toFixed(2)} m · ${r.bldg_wet} buildings · $${(r.loss_usd / 1e9).toFixed(2)}B</figcaption></figure>`;
  }).join('');
  const html = `<!doctype html><meta charset="utf-8"><style>body{margin:0;background:#0b0e12;font:15px/1.2 system-ui,sans-serif;color:#e8ecf2}
    main{display:grid;grid-template-columns:repeat(4,480px);gap:8px;padding:8px}figure{margin:0}img{width:480px;height:270px;display:block}
    figcaption{padding:5px 2px 3px;font-variant-numeric:tabular-nums}</style><main>${cells}</main>`;
  const ctx = await browser.newContext({ viewport: { width: 4 * 480 + 5 * 8, height: 2 * 300 + 3 * 8 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  await page.setContent(html, { waitUntil: 'load' });
  await page.screenshot({ path: out, type: 'jpeg', quality: 88, fullPage: true });
  await ctx.close();
  console.log(`contact sheet: ${out}`);
}

// ---------------------------------------------------------------- wall comparison at the surge peak
async function captureWall(browser, port) {
  const tmp = path.join(WORK, 'wall'); fs.mkdirSync(tmp, { recursive: true });
  const outDir = DRAFT ? path.join(WORK, 'draft') : path.join(ROOT, 'public', 'media', 'lab');
  fs.mkdirSync(outDir, { recursive: true });
  const result = {};
  for (const [name, defences] of Object.entries(DEFENCES)) {
    const app = await openApp(browser, port, STILL, DRAFT ? 1 : 2, defences);   // each case runs from the start of the replay
    const r = await frame(app.page, T_PEAK, CAM_WALL, 'image/png', undefined, 8);
    const png = path.join(tmp, `${name}.png`), webp = path.join(outDir, `sandy-peak-${name}.webp`);
    save(r.url, png);
    ffmpeg(['-i', png, '-vf', `scale=${STILL.width}:${STILL.height}:flags=lanczos`, '-c:v', 'libwebp', '-quality', '82', '-compression_level', '6', webp]);
    const m = r.m;
    result[name] = { loss_usd: Math.round(m.loss_usd), bldg_wet: m.bldg_wet, bldg_aboveff: m.bldg_aboveff, flooded_km2: r3(m.flooded_km2),
      book_flooded: m.book_flooded, book_loss_usd: Math.round(m.book_loss_usd), book_ltv80: m.book_ltv80, book_ltv100: m.book_ltv100,
      hoboken: m.side.NJ, manhattan: m.side.NY };
    result.clock = m.clock; result.level_m = r3(m.level_m);
    console.log(`${name}: ${m.clock}  wet ${m.bldg_wet} (NJ ${m.side.NJ.bldg_wet}, NY ${m.side.NY.bldg_wet})  above first floor ${m.bldg_aboveff}  loss $${(m.loss_usd / 1e6).toFixed(0)}M  book flooded ${m.book_flooded}  book LTV>100%: ${m.book_ltv100}  (${mb(fs.statSync(webp).size)})`);
    await app.ctx.close();
  }
  if (DRAFT) return;
  const json = { crest_m: WALL_CREST, clock: result.clock, level_m: result.level_m,
    defence: `FloodTwin's waterfront wall along Hoboken plus a tie-in wall along the rail yard on the town's southern edge, both with a crest of ${WALL_CREST} m NAVD88`,
    images: { open: 'media/lab/sandy-peak-open.webp', wall: 'media/lab/sandy-peak-wall.webp', wall_only: 'media/lab/sandy-peak-wall-only.webp', width: STILL.width, height: STILL.height },
    open: result.open, wall: result.wall, wall_only: result['wall-only'],
    notes: 'Hurricane Sandy replay in FloodTwin at the peak of the surge (clock in EDT). Each case was run from the start of the replay to the same moment; ' +
      'counts and losses use the peak water so far and cover both banks of the Hudson (hoboken: the New Jersey bank, manhattan: the West Side, which the wall does not protect). ' +
      'wall_only is the waterfront wall without the tie-in: water comes round its southern end through the rail yard, at any crest.' };
  const out = path.join(ROOT, 'public', 'data', 'hero', 'flood-wall.json');
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, JSON.stringify(json));
  console.log(`wrote ${path.relative(ROOT, out)}`);
}

// ---------------------------------------------------------------- main
const started = Date.now();
fs.mkdirSync(WORK, { recursive: true });
const { server, port } = await serve(WEB);
const browser = await chromium.launch({ executablePath: CHROME, headless: true,
  args: ['--enable-gpu', ...(process.platform === 'win32' ? ['--use-angle=d3d11'] : []), '--ignore-gpu-blocklist', '--no-first-run',
    '--disable-extensions', '--hide-scrollbars', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'] });
try {
  if (ONLY === 'all' || ONLY === 'video') await captureVideo(browser, port);
  if (ONLY === 'all' || ONLY === 'wall') await captureWall(browser, port);
} finally {
  await browser.close();
  server.close();
}
console.log(`done in ${((Date.now() - started) / 1000).toFixed(0)} s`);
