// What is at stake: structures reached, expected losses and the book, read off a fire run.
// No DOM, so the same file runs in Node for the checks.
//
// The spread model says where the fire is and when. The loss tables say what share of the structures in
// each unit is destroyed once the fire is there (the product's wildfire model, summed to units of at least
// five structures). A unit's expected loss is counted in as its structures are reached.

/** Units and structures prepared for evaluation. */
export function buildExposure(data) {
  const { cells, structures: S } = data;
  const units = cells.rows.map((r) => ({
    lon: r[0], lat: r[1], n: r[2], obs: r[3], base: r[4], hard: r[5],
    value: r[6] == null ? null : r[6] * 1000, place: r[7], level: r[8], invN: r[9] ?? null,
  }));
  const places = [...new Set(units.map((u) => u.place))];
  const order = ['Paradise', 'Magalia', 'Concow', 'Butte Creek Canyon', 'Yankee Hill', 'Pulga', 'Stirling City', 'Chico', 'Other'];
  places.sort((a, b) => order.indexOf(a) - order.indexOf(b));
  const sevPct = cells.severity_pct;
  const destroyed = new Uint8Array(S.n);
  for (let k = 0; k < S.n; k += 1) destroyed[k] = (S.flags[k] & 7) === 4 ? 1 : 0;
  return { units, places, sevPct, ownIndex: sevPct.length, ownPct: cells.own_effect_pct, S, destroyed };
}

/** Index into a unit's loss ladder: 'own' is the Camp Fire's fitted effect, a number is a severity percentile. */
export const severityIndex = (ex, sev) => (sev === 'own' ? ex.ownIndex : Math.max(0, ex.sevPct.indexOf(+sev)));

/** Expected number destroyed in a unit if all of it is reached. */
export const unitExpected = (u, opts, q) => (1 - opts.hardened) * u.base[q] + opts.hardened * u.hard[q];

/** The part of the evaluation that depends on the fire only: when each structure is reached, in order. */
export function reachOrder(ex, arrival) {
  const { S } = ex;
  const t = new Float32Array(S.n);
  for (let k = 0; k < S.n; k += 1) t[k] = arrival[S.cell[k]];
  const order = Uint32Array.from({ length: S.n }, (_, k) => k).sort((a, b) => t[a] - t[b]);
  const times = new Float32Array(S.n);
  for (let k = 0; k < S.n; k += 1) times[k] = t[order[k]];
  return { t, order, times };
}

/**
 * Running totals along the order in which structures are reached.
 * opts: { hardened: share of homes hardened 0..1, severity: 'own' or a percentile }
 */
export function accumulate(ex, reach, opts) {
  const { S, units, destroyed } = ex;
  const q = severityIndex(ex, opts.severity);
  const share = new Float32Array(units.length), perLoss = new Float32Array(units.length), perValue = new Float32Array(units.length);
  units.forEach((u, k) => {
    share[k] = unitExpected(u, opts, q) / u.n;               // expected share destroyed once reached
    perValue[k] = u.value == null ? 0 : u.value / u.n;       // structure value carried by each inspected structure
    perLoss[k] = share[k] * perValue[k];
  });
  const n = S.n;
  const cExp = new Float64Array(n + 1), cLoss = new Float64Array(n + 1), cObs = new Float64Array(n + 1), cValue = new Float64Array(n + 1);
  for (let k = 0; k < n; k += 1) {
    const s = reach.order[k], u = S.unit[s];
    cExp[k + 1] = cExp[k] + share[u];
    cLoss[k + 1] = cLoss[k] + perLoss[u];
    cValue[k + 1] = cValue[k] + perValue[u];
    cObs[k + 1] = cObs[k] + destroyed[s];
  }
  return { q, share, perLoss, perValue, cExp, cLoss, cObs, cValue };
}

/** Number of structures reached at time t (minutes). */
export function countReached(reach, t) {
  const a = reach.times;
  let lo = 0, hi = a.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (a[m] <= t) lo = m + 1; else hi = m; }
  return lo;
}

/** Totals at time t. */
export function totalsAt(reach, acc, t) {
  const k = countReached(reach, t);
  return { reached: k, expected: acc.cExp[k], loss: acc.cLoss[k], recorded: acc.cObs[k], valueReached: acc.cValue[k] };
}

/** Totals by place at time t, and the reached share of every unit. */
export function byPlace(ex, reach, acc, t) {
  const { S, units, places, destroyed } = ex;
  const reachedU = new Float32Array(units.length);
  const k = countReached(reach, t);
  const rows = new Map(places.map((p) => [p, { place: p, n: 0, reached: 0, expected: 0, loss: 0, recorded: 0 }]));
  for (const u of units) rows.get(u.place).n += u.n;
  for (let j = 0; j < k; j += 1) {
    const s = reach.order[j], u = S.unit[s], r = rows.get(units[u].place);
    reachedU[u] += 1;
    r.reached += 1; r.expected += acc.share[u]; r.loss += acc.perLoss[u]; r.recorded += destroyed[s];
  }
  for (let u = 0; u < units.length; u += 1) reachedU[u] /= units[u].n;
  return { rows: [...rows.values()], reachedU };
}

/** A series for charts: every `step` minutes from 0 to `end`. */
export function series(reach, acc, areaAt, end, step = 20) {
  const out = [];
  for (let t = 0; t <= end + 1e-6; t += step) {
    const s = totalsAt(reach, acc, t);
    out.push({ t, ...s, areaKm2: areaAt(t) });
  }
  return out;
}

/** Burned area over time from the arrival field: a function of minutes. */
export function areaFunction(arrival, cellM, end) {
  const bins = new Uint32Array(Math.ceil(end) + 2);
  for (let k = 0; k < arrival.length; k += 1) { const a = arrival[k]; if (a <= end) bins[Math.max(0, Math.ceil(a))] += 1; }
  for (let k = 1; k < bins.length; k += 1) bins[k] += bins[k - 1];
  const km2 = (cellM * cellM) / 1e6;
  return (t) => bins[Math.min(bins.length - 1, Math.max(0, Math.floor(t)))] * km2;
}

// ------------------------------------------------------------------ the book

function mulberry(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/**
 * A synthetic mortgage book: homes drawn from the inspected residential structures (fixed seed), each valued
 * at the average structure value of its unit in the public inventory, with a loan at 55 to 90% of that value.
 */
export function sampleBook(ex, n = 600, seed = 20181108) {
  const { S, units } = ex;
  const rnd = mulberry(seed);
  const pool = [];
  for (let k = 0; k < S.n; k += 1) { const u = units[S.unit[k]]; if ((S.flags[k] & 8) && u.value != null && u.invN) pool.push(k); }
  for (let k = pool.length - 1; k > 0; k -= 1) { const j = Math.floor(rnd() * (k + 1)); [pool[k], pool[j]] = [pool[j], pool[k]]; }
  const rows = pool.slice(0, n).map((s, k) => {
    const u = units[S.unit[s]];
    const value = Math.round(u.value / u.invN / 1000) * 1000;
    const ltv = 0.55 + 0.35 * rnd();
    return { id: `S-${String(k + 1).padStart(4, '0')}`, unit: S.unit[s], cell: S.cell[s], x: S.x[s], y: S.y[s], value, balance: Math.round((value * ltv) / 100) * 100 };
  });
  return { name: 'Sample mortgage book', synthetic: true, rows, skipped: 0, outside: 0 };
}

/**
 * Book figures at time t. A home is lost or it is not, so the book is read in expectation: the number of homes
 * expected lost, the structure value in them and the balance that stands behind them.
 */
export function bookAt(book, ex, acc, arrival, t) {
  let reached = 0, lost = 0, loss = 0, atRisk = 0, upb = 0, value = 0, reachedBalance = 0;
  const top = [];
  for (const r of book.rows) {
    upb += r.balance; value += r.value;
    if (!(arrival[r.cell] <= t)) continue;
    const p = acc.share[r.unit];
    reached += 1; reachedBalance += r.balance;
    lost += p; loss += p * r.value; atRisk += p * r.balance;
    top.push({ id: r.id, p, loss: p * r.value, balance: r.balance, value: r.value, place: ex.units[r.unit].place, x: r.x, y: r.y });
  }
  top.sort((a, b) => b.loss - a.loss);
  return { loans: book.rows.length, upb, value, reached, reachedBalance, lost, loss, atRisk, top: top.slice(0, 10) };
}

/** Read a book from CSV text: latitude, longitude, value and optionally balance and id. Nothing leaves the page. */
export function parseBook(text, ex, proj, grid, maxRows = 20000) {
  const lines = text.replace(/\r/g, '').split('\n').filter((l) => l.trim());
  if (lines.length < 2) throw new Error('The file has no rows.');
  const split = (l) => l.split(/[,;\t]/).map((c) => c.trim().replace(/^"|"$/g, ''));
  const head = split(lines[0]).map((h) => h.toLowerCase());
  const col = (...names) => head.findIndex((h) => names.includes(h));
  const iLat = col('latitude', 'lat', 'y'), iLon = col('longitude', 'lon', 'lng', 'long', 'x'), iVal = col('value', 'structure_value', 'collateral_value', 'property_value');
  const iBal = col('balance', 'upb', 'loan_balance', 'unpaid_balance'), iId = col('id', 'loan_id', 'loan', 'property_id');
  if (iLat < 0 || iLon < 0 || iVal < 0) throw new Error('The file needs latitude, longitude and value columns.');
  // units by position: the product's 250 m cells first, then the nearest unit within 400 m
  const { units } = ex;
  const rows = [];
  let skipped = 0, outside = 0;
  for (const line of lines.slice(1, maxRows + 1)) {
    const c = split(line);
    const lat = +c[iLat], lon = +c[iLon], value = +String(c[iVal]).replace(/[$,]/g, '');
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || !(value > 0)) { skipped += 1; continue; }
    const [x, y] = proj.toXY(lon, lat);
    if (x < 0 || y < 0 || x >= proj.widthM || y >= proj.heightM) { outside += 1; continue; }
    let best = -1, bd = 400;
    for (let u = 0; u < units.length; u += 1) {
      const [ux, uy] = proj.toXY(units[u].lon, units[u].lat);
      const d = units[u].level === 0 ? Math.max(Math.abs(ux - x), Math.abs(uy - y)) * 2.2 : Math.hypot(ux - x, uy - y);
      if (d < bd) { bd = d; best = u; }
    }
    if (best < 0) { outside += 1; continue; }
    const balance = iBal >= 0 ? +String(c[iBal]).replace(/[$,]/g, '') : 0;
    rows.push({ id: iId >= 0 && c[iId] ? c[iId] : `row ${rows.length + 1}`, unit: best, cell: Math.floor(y / grid.cell) * grid.cols + Math.floor(x / grid.cell), x, y, value, balance: Number.isFinite(balance) ? balance : 0 });
  }
  if (!rows.length) throw new Error('No row falls in the area where inspected structures give a loss table.');
  return { name: 'Your book', synthetic: false, rows, skipped, outside, hasBalance: iBal >= 0 };
}

export const BOOK_TEMPLATE = 'id,latitude,longitude,value,balance\nA-001,39.7596,-121.6219,310000,232000\nA-002,39.7612,-121.6052,275000,198000\nA-003,39.8121,-121.5823,240000,150000\n';
