// Data and scenario evaluation. The fitted fragility model is not in the browser: data/model.bin.gz holds, for each
// group of buildings (a 0.01-degree cell with at least five buildings, a 0.05-degree block, or a county remainder),
// tables of the expected share damaged against the peak wind at the group's reference point. This module evaluates
// the wind field at those points step by step and interpolates the tables.
import { makeSteps, speedAt } from './wind.js';

const RAD = Math.PI / 180;

async function gunzip(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  if (typeof DecompressionStream === 'undefined') throw new Error('This browser cannot unpack the model files (no DecompressionStream).');
  return new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}
const json = async (url) => { const r = await fetch(url); if (!r.ok) throw new Error(`${url}: ${r.status}`); return r.json(); };

/** Load everything in data/. onProgress(fraction, text). */
export async function loadData(base, onProgress = () => {}) {
  onProgress(0.05, 'Reading the event');
  const meta = await json(`${base}meta.json`);
  onProgress(0.15, 'Reading the damage tables');
  const [mbuf, bbuf, book, lines] = await Promise.all([gunzip(`${base}${meta.model.file}`), gunzip(`${base}${meta.buildings.file}`), json(`${base}book.json`), json(`${base}lines.json`)]);
  onProgress(0.5, 'Placing the buildings');

  // groups: nine float32 columns, then eight int16 tables of (groups x knots)
  const NG = meta.model.groups, NK = meta.model.knots_ms.length;
  const col = {};
  meta.model.columns.forEach((name, k) => { col[name] = new Float32Array(mbuf, k * NG * 4, NG); });
  const tabs = {};
  const t0 = meta.model.columns.length * NG * 4;
  meta.model.tables.forEach((name, k) => { tabs[name] = new Int16Array(mbuf, t0 + k * NG * NK * 2, NG * NK); });
  const G = { count: NG, lon: col.lon, lat: col.lat, n: col.n, value: col.value_usd, obsAny: col.obs_any, obsSev: col.obs_sev,
    county: col.county, kind: col.kind, b0: col.b0, tabs, knots: meta.model.knots_ms, logKnots: meta.model.knots_ms.map(Math.log),
    scale: meta.model.logit_scale, latRad: Float32Array.from(col.lat, v => v * RAD), lonRad: Float32Array.from(col.lon, v => v * RAD) };
  // spatial index: cell key -> group (kind 0), block key -> group (kind 1)
  const cd = meta.model.cell_deg, bd = meta.model.block_deg;
  G.cellOf = new Map(); G.blockOf = new Map();
  for (let g = 0; g < NG; g++) {
    if (G.kind[g] === 0) G.cellOf.set(`${Math.floor(G.lon[g] / cd)},${Math.floor(G.lat[g] / cd)}`, g);
    else if (G.kind[g] === 1) G.blockOf.set(`${Math.floor(G.lon[g] / bd)},${Math.floor(G.lat[g] / bd)}`, g);
  }
  G.cellDeg = cd; G.blockDeg = bd;

  // buildings: x, y as uint16 over their bounding box, one byte of flags; stored in group order
  const NB = meta.buildings.count, bb = meta.buildings.bbox;
  const qx = new Uint16Array(bbuf, 0, NB), qy = new Uint16Array(bbuf, NB * 2, NB), flags = new Uint8Array(bbuf, NB * 4, NB);
  const B = { count: NB, lon: new Float32Array(NB), lat: new Float32Array(NB), flags, group: new Uint16Array(NB) };
  for (let i = 0; i < NB; i++) { B.lon[i] = bb[0] + (qx[i] / 65535) * (bb[2] - bb[0]); B.lat[i] = bb[1] + (qy[i] / 65535) * (bb[3] - bb[1]); }
  for (let g = 0; g < NG; g++) { const a = G.b0[g], e = a + G.n[g]; for (let i = a; i < e; i++) B.group[i] = g; }

  const fields = Object.fromEntries(book.fields.map((f, k) => [f, k]));
  const sample = book.rows.map(r => ({ id: r[fields.id], lon: r[fields.lon], lat: r[fields.lat], value: r[fields.value_usd], loan: r[fields.balance_usd], g: r[fields.group] }));
  return { meta, G, B, lines, sample, bookAbout: book.about };
}

/** The group a location belongs to: its cell, else its block, else the nearest cell within two cells. -1 if none. */
export function groupAt(G, lon, lat) {
  const cx = Math.floor(lon / G.cellDeg), cy = Math.floor(lat / G.cellDeg);
  let g = G.cellOf.get(`${cx},${cy}`);
  if (g != null) return g;
  g = G.blockOf.get(`${Math.floor(lon / G.blockDeg)},${Math.floor(lat / G.blockDeg)}`);
  if (g != null) return g;
  let best = -1, bd = Infinity;
  for (let dx = -2; dx <= 2; dx++) for (let dy = -2; dy <= 2; dy++) {
    const k = G.cellOf.get(`${cx + dx},${cy + dy}`);
    if (k == null) continue;
    const d = (G.lon[k] - lon) ** 2 + (G.lat[k] - lat) ** 2;
    if (d < bd) { bd = d; best = k; }
  }
  return best;
}

/** Share from a table at a wind: logit of the share is linear in log wind between knots. */
function share(tab, g, NK, logKnots, scale, x) {
  let j = 0;
  while (j < NK - 2 && logKnots[j + 1] <= x) j++;
  const f = (x - logKnots[j]) / (logKnots[j + 1] - logKnots[j]);
  const z = (tab[g * NK + j] * (1 - f) + tab[g * NK + j + 1] * f) / scale;
  return 1 / (1 + Math.exp(-z));
}

/**
 * Evaluate a scenario. sc: { shiftKm, intensity, size, speed }.
 * Returns the steps, the running peak wind of every group at every step, and eight series of totals
 * (as built and to the 2010 code; buildings and structure value; any damage and severe).
 * The wind used for damage is capped at the strongest wind in the fitting data, so the fitted model is never
 * extrapolated upwards; `capped` counts the buildings the cap applies to.
 */
export function runScenario(M, sc) {
  const { G, meta } = M;
  const steps = makeSteps(meta, sc), NS = steps.length, NG = G.count, NK = G.knots.length;
  const cap = meta.wind.fitted_range_ms[1], floor = meta.wind.fitted_range_ms[0];
  const lo = G.knots[0];
  const run = new Float32Array(NS * NG);                  // peak wind so far, uncapped
  const cur = new Float32Array(NG);
  const names = ['built_n_any', 'built_n_sev', 'built_v_any', 'built_v_sev', 'code_n_any', 'code_n_sev', 'code_v_any', 'code_v_sev'];
  const series = Object.fromEntries(names.map(k => [k, new Float64Array(NS)]));
  // A group's contribution to the eight totals changes only at the steps where its peak wind rises, so the totals
  // are kept as running sums and only those groups are looked up again.
  const tabs = names.map(k => G.tabs[k]), LK = G.logKnots, scale = G.scale;
  const contrib = new Float64Array(8 * NG), sums = new Float64Array(8);
  for (let j = 0; j < NS; j++) {
    const s = steps[j], off = j * NG;
    for (let g = 0; g < NG; g++) {
      const v = speedAt(s, G.latRad[g], G.lonRad[g]);
      const rose = v > cur[g];
      if (rose) cur[g] = v;
      run[off + g] = cur[g];
      if (!rose && j > 0) continue;
      const x = Math.log(Math.min(cap, Math.max(lo, cur[g])));
      let k = 0;
      while (k < NK - 2 && LK[k + 1] <= x) k++;
      const f = (x - LK[k]) / (LK[k + 1] - LK[k]), at = g * NK + k, n = G.n[g], val = G.value[g];
      for (let t = 0; t < 8; t++) {
        const z = (tabs[t][at] * (1 - f) + tabs[t][at + 1] * f) / scale;
        const c = ((t & 2) ? val : n) / (1 + Math.exp(-z));
        sums[t] += c - contrib[t * NG + g];
        contrib[t * NG + g] = c;
      }
    }
    for (let t = 0; t < 8; t++) series[names[t]][j] = sums[t];
  }
  let capped = 0, below = 0, total = 0, vmaxPeak = 0;
  for (let g = 0; g < NG; g++) {
    const v = cur[g]; total += G.n[g];
    if (v > cap + 1e-6) capped += G.n[g];
    if (v < floor - 1e-6) below += G.n[g];
  }
  for (const s of steps) vmaxPeak = Math.max(vmaxPeak, s.vmax);
  return { sc: { ...sc }, steps, run, series, NS, NG, cap, floor, capped, below, total, vmaxPeak };
}

/** Totals at a step for a share of the stock built to the 2010 code. lgd: { minor, severe } shares of structure value. */
export function totalsAt(R, j, codeShare, lgd) {
  const S = R.series, m = (a, b) => S[a][j] * (1 - codeShare) + S[b][j] * codeShare;
  const any = m('built_n_any', 'code_n_any'), sev = m('built_n_sev', 'code_n_sev');
  const vAny = m('built_v_any', 'code_v_any'), vSev = m('built_v_sev', 'code_v_sev');
  return { any, sev, minor: any - sev, vAny, vSev, loss: lgd.minor * (vAny - vSev) + lgd.severe * vSev };
}

/** Per-group results at a step: wind used for damage, shares and expected counts. Arrays are reused between calls. */
export function groupsAt(M, R, j, codeShare, lgd, out) {
  const { G } = M, NG = G.count, NK = G.knots.length, off = j * NG, lo = G.knots[0];
  out ??= { wind: new Float32Array(NG), any: new Float32Array(NG), sev: new Float32Array(NG), loss: new Float32Array(NG) };
  for (let g = 0; g < NG; g++) {
    const v = R.run[off + g]; out.wind[g] = v;
    const x = Math.log(Math.min(R.cap, Math.max(lo, v)));
    const sh = (b, c) => share(G.tabs[b], g, NK, G.logKnots, G.scale, x) * (1 - codeShare) + (codeShare > 0 ? share(G.tabs[c], g, NK, G.logKnots, G.scale, x) * codeShare : 0);
    const a = sh('built_n_any', 'code_n_any'), s = sh('built_n_sev', 'code_n_sev');
    const va = sh('built_v_any', 'code_v_any'), vs = sh('built_v_sev', 'code_v_sev');
    out.any[g] = a; out.sev[g] = s;
    out.loss[g] = G.value[g] * (lgd.minor * (va - vs) + lgd.severe * vs);
  }
  return out;
}

/** Totals by county from per-group results. */
export function byCounty(M, grp) {
  const { G, meta } = M;
  const rows = meta.counties.map((c, k) => ({ k, fips: c.fips, name: c.name, n: 0, value: 0, any: 0, sev: 0, loss: 0, obsAny: 0, obsSev: 0 }));
  for (let g = 0; g < G.count; g++) {
    const r = rows[G.county[g]];
    r.n += G.n[g]; r.value += G.value[g]; r.any += G.n[g] * grp.any[g]; r.sev += G.n[g] * grp.sev[g]; r.loss += grp.loss[g];
    r.obsAny += G.obsAny[g]; r.obsSev += G.obsSev[g];
  }
  return rows;
}
