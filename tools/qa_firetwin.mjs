// Checks for FireTwin (public/firetwin). The model and the loss arithmetic are plain ES modules, so most checks
// run in Node without a browser.
//
//   node tools/qa_firetwin.mjs                       model, loss tables and data files
//   node tools/qa_firetwin.mjs --browser <dir>       also loads the app in headless Chrome; <dir> holds
//                                                    node_modules/playwright-core, and the site must be served
//                                                    (node tools/serve.mjs 8802 public) or pass --url
//
// What is verified
//   1. Data: every published unit has at least 5 structures; structures.bin holds position, unit, size class
//      and the recorded outcome only (7 bytes each).
//   2. Loss tables: with every structure reached, the totals reproduce the product for the Camp Fire
//      (18,666 inspected, 14,518 recorded destroyed, 14,516.9 expected as built, 11,062.2 with hardening).
//   3. Spread model: the base run repeats exactly; its fit to the mapped perimeters and the documented
//      arrival times is printed and held to stated bands.
//   4. Direction of the what-if runs: less wind, damper fuel and a fuel break do not enlarge the fire in the
//      first twelve hours; hardening lowers the expected loss and never raises it.
//   5. Browser (optional): the app starts in both versions without errors, runs the model in a worker and
//      reports the same fit as Node.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const app = path.join(here, '..', 'public', 'firetwin');
const D = path.join(app, 'data');
const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
const F = await import(pathToFileURL(path.join(app, 'js', 'fire.js')).href);
const Mo = await import(pathToFileURL(path.join(app, 'js', 'model.js')).href);

let failed = 0;
const check = (ok, label, detail = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'}  ${label}${detail ? `  (${detail})` : ''}`); if (!ok) failed += 1; };
const near = (a, b, tol) => Math.abs(a - b) <= tol;

// ---------------------------------------------------------------- data, as the page loads it
const meta = JSON.parse(fs.readFileSync(path.join(D, 'meta.json'), 'utf8'));
const cells = JSON.parse(fs.readFileSync(path.join(D, 'cells.json'), 'utf8'));
const { cols, rows, cell_m: cell, west, south, m_per_deg_lon: kx, m_per_deg_lat: ky } = meta.grid;
const n = cols * rows;
const gun = (f) => zlib.gunzipSync(fs.readFileSync(path.join(D, f)));
const terrain = gun('terrain.bin.gz'), fuel = gun('fuel.bin.gz'), observed = new Uint8Array(gun('observed.bin.gz'));
const layer = (k) => new Uint8Array(fuel.buffer, fuel.byteOffset + k * n, n);
const grid = { cols, rows, cell, elev: new Int16Array(terrain.buffer.slice(terrain.byteOffset, terrain.byteOffset + n * 2)), fuel: layer(0), cover: layer(1), height: layer(2), base: layer(3), bulk: layer(4), wui: new Uint8Array(n) };
const sb = fs.readFileSync(path.join(D, 'structures.bin'));
const ns = sb.length / 7;
const S = { n: ns, x: new Uint16Array(ns), y: new Uint16Array(ns), unit: new Uint16Array(ns), flags: new Uint8Array(ns), cell: new Int32Array(ns) };
for (let k = 0; k < ns; k += 1) {
  S.x[k] = sb.readUInt16LE(k * 7); S.y[k] = sb.readUInt16LE(k * 7 + 2); S.unit[k] = sb.readUInt16LE(k * 7 + 4); S.flags[k] = sb[k * 7 + 6];
  S.cell[k] = Math.min(rows - 1, Math.floor(S.y[k] / cell)) * cols + Math.min(cols - 1, Math.floor(S.x[k] / cell));
  grid.wui[S.cell[k]] = 1;
}
const data = { meta, cells, grid, observed, structures: S };
const ex = Mo.buildExposure(data);
const T = meta.product.totals;

console.log('1. data');
check(Number.isInteger(ns) && ns === T.n, 'structures.bin holds 7 bytes for each inspected structure', `${ns} structures`);
check(ex.units.every((u) => u.n >= cells.min_structures), 'every unit has at least 5 structures', `${ex.units.length} units, smallest ${Math.min(...ex.units.map((u) => u.n))}`);
check(ex.units.reduce((s, u) => s + u.n, 0) === ns && new Set(S.unit).size === ex.units.length, 'every structure belongs to one unit');
check(ex.units.every((u) => u.value == null || u.invN >= 5), 'a unit carries a value only with 5 or more inventory records');

console.log('2. loss tables against the product');
const all = new Float32Array(n);                         // everything reached at once
const reachAll = Mo.reachOrder(ex, all);
const built = Mo.totalsAt(reachAll, Mo.accumulate(ex, reachAll, { hardened: 0, severity: 'own' }), 0);
const hard = Mo.totalsAt(reachAll, Mo.accumulate(ex, reachAll, { hardened: 1, severity: 'own' }), 0);
check(built.reached === 18666 && built.recorded === 14518, 'inspected and recorded destroyed', `${built.reached} and ${built.recorded}`);
check(near(built.expected, 14516.9, 1.0), 'expected destroyed as built is 14,516.9', built.expected.toFixed(1));
check(near(hard.expected, 11062.2, 1.0), 'expected destroyed with hardening is 11,062.2', hard.expected.toFixed(1));
const ladder = ex.sevPct.map((p) => Mo.totalsAt(reachAll, Mo.accumulate(ex, reachAll, { hardened: 0, severity: p }), 0).expected);
check(ladder.every((v, k) => k === 0 || v > ladder[k - 1]), 'expected loss rises with the severity percentile', ex.sevPct.map((p, k) => `${p}: ${Math.round(ladder[k])}`).join(', '));
check(near(built.valueReached, T.value_usd, T.value_usd * 1e-4), 'value reached equals the inventory value in the units', `$${(built.valueReached / 1e9).toFixed(3)}B`);

console.log('3. spread model, base run');
const terr = F.prepareTerrain(grid);
const ij = (lon, lat) => ({ i: Math.floor(((lon - west) * kx) / cell), j: Math.floor(((lat - south) * ky) / cell) });
const ign = ij(meta.ignition.lon, meta.ignition.lat);
const t0 = performance.now();
const base = F.simulate(grid, terr, {}, ign);
const ms = performance.now() - t0;
const again = F.simulate(grid, terr, {}, ign);
let same = base.burned === again.burned;
for (let k = 0; k < n && same; k += 4099) same = base.arrival[k] === again.arrival[k];
check(same, 'the run repeats exactly', `${base.burned} cells burned, ${Math.round(ms)} ms`);
const stages = [{ stage: 1, minutes: 694, label: meta.stages[0].label }, { stage: 2, minutes: 1060, label: meta.stages[1].label }, { stage: 3, minutes: 2202, label: meta.stages[2].label }];
const pe = ij(-121.58, 39.765);
const fit = F.fit(base, grid, observed, stages, [{ name: 'eastern Paradise', i: pe.i, j: pe.j, radiusM: 1200 }]);
const reach = Mo.reachOrder(ex, base.arrival);
fit.stages.forEach((s, k) => {
  const reached = Mo.countReached(reach, s.minutes);
  console.log(`      ${s.label}: model ${Math.round(s.modelKm2 * 247.105).toLocaleString('en-US')} acres, mapped ${Math.round(s.observedKm2 * 247.105).toLocaleString('en-US')}; overlap ${s.sorensen.toFixed(3)}; structures ${reached.toLocaleString('en-US')} against ${meta.stages[k].structures.toLocaleString('en-US')} inside the mapped perimeter`);
  check(s.sorensen >= 0.75, `overlap with the perimeter of ${s.label} is at least 0.75`, s.sorensen.toFixed(3));
  check(s.modelKm2 / s.observedKm2 > 0.75 && s.modelKm2 / s.observedKm2 < 1.3, `burned area within 25% below and 30% above the mapped area at ${s.label}`, (s.modelKm2 / s.observedKm2).toFixed(2));
});
const first = fit.probes[0].first;
check(first > 60 && first < 110, 'first fire in eastern Paradise between 07:20 and 08:10 (the record has spot fires from 07:44)', `${Math.round(first)} min after 06:20`);
const acc = Mo.accumulate(ex, reach, { hardened: 0, severity: 'own' });
const end = Mo.totalsAt(reach, acc, F.DEFAULTS.durationMin);
console.log(`      end of the run: ${end.reached.toLocaleString('en-US')} structures reached, ${Math.round(end.expected).toLocaleString('en-US')} expected destroyed, ${end.recorded.toLocaleString('en-US')} recorded among them, $${(end.loss / 1e9).toFixed(2)}B`);
check(end.reached > 0.8 * ns, 'the base run reaches more than 80% of the inspected structures');

console.log('4. direction of the what-if runs');
const at12h = (r) => { const rr = Mo.reachOrder(ex, r.arrival); return { cells: r.arrival.reduce((s, v) => s + (v <= 720 ? 1 : 0), 0), reached: Mo.countReached(rr, 720) }; };
const b12 = at12h(base);
const light = at12h(F.simulate(grid, terr, { windMph: 18 }, ign));
const damp = at12h(F.simulate(grid, terr, { d1: 0.12, d10: 0.13, d100: 0.15 }, ign));
check(light.cells < b12.cells && light.reached <= b12.reached, 'half the wind: smaller fire and no more structures reached at 12 hours', `${light.reached} against ${b12.reached}`);
check(damp.cells < b12.cells && damp.reached <= b12.reached, 'damper fuel: smaller fire and no more structures reached at 12 hours', `${damp.reached} against ${b12.reached}`);
// a fuel break across the canyon west of Concow, 120 m wide
grid.block = new Uint8Array(n);
const a = ij(-121.555, 39.70), b2 = ij(-121.555, 39.84);
for (let j = a.j; j <= b2.j; j += 1) for (let di = -1; di <= 1; di += 1) grid.block[j * cols + a.i + di] = 1;
const brk = at12h(F.simulate(grid, terr, {}, ign));
grid.block = null;
check(brk.cells <= b12.cells, 'a fuel break does not enlarge the fire at 12 hours', `${brk.cells} against ${b12.cells} cells; ${brk.reached} structures against ${b12.reached}`);
const half = Mo.totalsAt(reach, Mo.accumulate(ex, reach, { hardened: 0.5, severity: 'own' }), F.DEFAULTS.durationMin);
const full = Mo.totalsAt(reach, Mo.accumulate(ex, reach, { hardened: 1, severity: 'own' }), F.DEFAULTS.durationMin);
check(full.expected < half.expected && half.expected < end.expected && full.loss < end.loss, 'hardening lowers the expected loss', `${Math.round(end.expected)} as built, ${Math.round(half.expected)} at half, ${Math.round(full.expected)} at all`);
const book = Mo.sampleBook(ex);
const bk = Mo.bookAt(book, ex, acc, base.arrival, F.DEFAULTS.durationMin);
check(book.rows.length === 600 && bk.lost > 0 && bk.atRisk < bk.upb, 'the sample book has 600 loans and a loss below its balance', `${bk.lost.toFixed(1)} homes expected lost, $${(bk.atRisk / 1e6).toFixed(1)}M of $${(bk.upb / 1e6).toFixed(1)}M`);

// ---------------------------------------------------------------- cases for the home page
// --cases writes public/data/hero/fire-cases.json: the base run and three what-if runs, at the end of the run.
if (process.argv.includes('--cases')) {
  const own = { hardened: 0, severity: 'own' };
  const endOf = (r, opt) => { const rr = Mo.reachOrder(ex, r.arrival); const t = Mo.totalsAt(rr, Mo.accumulate(ex, rr, opt), F.DEFAULTS.durationMin); return { reached: t.reached, destroyed: Math.round(t.expected) }; };
  const out = {
    source: 'tools/qa_firetwin.mjs --cases: the FireTwin model run in Node, end of the run, severity as the Camp Fire',
    n_structures: ns,
    recorded: { destroyed: built.recorded },
    overlap: fit.stages.map((s) => +s.sorensen.toFixed(3)),
    cases: [
      { name: 'As it happened', ...endOf(base, own) },
      { name: 'Half the wind', ...endOf(F.simulate(grid, terr, { windMph: 18 }, ign), own) },
      { name: 'After autumn rain', ...endOf(F.simulate(grid, terr, { d1: 0.12, d10: 0.13, d100: 0.15 }, ign), own) },
      { name: 'Every home hardened', ...endOf(base, { hardened: 1, severity: 'own' }) },
    ],
  };
  fs.writeFileSync(path.join(here, '..', 'public', 'data', 'hero', 'fire-cases.json'), JSON.stringify(out, null, 1));
  console.log(`cases written: ${out.cases.map((c) => `${c.name} ${c.reached} / ${c.destroyed}`).join('; ')}`);
}

// ---------------------------------------------------------------- browser
const mods = arg('--browser');
// --stills (with --browser) also writes the pair of frames the home page compares: the base run and the run with
// half the wind, at the same clock and from the same camera.
if (mods && process.argv.includes('--stills')) {
  const { chromium } = createRequire(path.join(path.resolve(mods), 'x.js'))('playwright-core');
  const url = arg('--url') || 'http://localhost:8802/firetwin/';
  const browser = await chromium.launch({ channel: 'chrome', args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11'] });
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  for (const [preset, name] of [['camp', 'firetwin-base.webp'], ['light', 'firetwin-light-wind.webp']]) {
    await page.goto(`${url}?qa&clean&labels&theme=dark&p=${preset}&t=744`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.firetwin && window.firetwin.ready, null, { timeout: 60000 });
    await page.waitForTimeout(2500);
    const png = await page.screenshot({ type: 'png' });
    const data = await page.evaluate(async (b64) => {
      const img = new Image();
      img.src = `data:image/png;base64,${b64}`;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.width; c.height = img.height;
      c.getContext('2d').drawImage(img, 0, 0);
      return c.toDataURL('image/webp', 0.9);
    }, png.toString('base64'));
    const file = path.join(here, '..', 'public', 'media', 'lab', name);
    fs.writeFileSync(file, Buffer.from(data.split(',')[1], 'base64'));
    console.log(`still ${name}: ${(fs.statSync(file).size / 1024).toFixed(0)} KB`);
  }
  await browser.close();
}
if (mods) {
  console.log('5. the app in headless Chrome');
  const { chromium } = createRequire(path.join(path.resolve(mods), 'x.js'))('playwright-core');
  const url = arg('--url') || 'http://localhost:8802/firetwin/';
  for (const theme of ['light', 'dark']) {
    const browser = await chromium.launch({ channel: 'chrome', args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11'] });
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error' && !/favicon|icon\.png|Failed to load resource/.test(m.text())) errors.push(m.text()); });
    await page.goto(`${url}?qa&theme=${theme}&t=300`, { waitUntil: 'domcontentloaded' });
    let info = null;
    try {
      await page.waitForFunction(() => window.firetwin && window.firetwin.ready, null, { timeout: 60000 });
      info = await page.evaluate(() => { const A = window.firetwin; return { worker: !!A.engine.worker, s: A.baseFit.stages.map((x) => x.sorensen), reached: A.baseFit.reached, theme: document.documentElement.dataset.theme, bg: getComputedStyle(document.documentElement).getPropertyValue('--bg').trim(), expected: A.totals(A.end).expected }; });
    } catch (e) { errors.push(`did not start: ${e.message}`); }
    await browser.close();
    check(!!info && errors.length === 0, `${theme} version starts without errors`, errors.join(' | ').slice(0, 200));
    if (info) {
      check(info.theme === theme, `${theme} version is on`, `page background ${info.bg}`);
      check(info.s.every((v, k) => near(v, fit.stages[k].sorensen, 1e-6)) && near(info.expected, end.expected, 0.01), 'the browser reports the same fit and loss as Node', `worker ${info.worker ? 'on' : 'off'}`);
    }
  }
}

console.log(failed ? `\n${failed} check${failed > 1 ? 's' : ''} failed` : '\nall checks passed');
process.exit(failed ? 1 : 0);
