// Book analytics for the lending and insurance views. Everything here reads
// what the simulation already produces (sim.results, per-building peak water
// and loss); nothing changes the model.

/** Loan-to-value bands, each open below and closed above: (lo, hi]. */
export const LTV_BINS = [
  { key: 'u60', label: 'Under 60', lo: -Infinity, hi: 0.6 },
  { key: 'b60', label: '60 to 70', lo: 0.6, hi: 0.7 },
  { key: 'b70', label: '70 to 80', lo: 0.7, hi: 0.8 },
  { key: 'b80', label: '80 to 90', lo: 0.8, hi: 0.9 },
  { key: 'b90', label: '90 to 100', lo: 0.9, hi: 1.0 },
  { key: 'o100', label: 'Over 100', lo: 1.0, hi: Infinity },
];
const ltvBin = v => (v > 1 ? 5 : v > 0.9 ? 4 : v > 0.8 ? 3 : v > 0.7 ? 2 : v > 0.6 ? 1 : 0);

/**
 * Summary of a book against the running scenario.
 * P: the assets given to sim.setPortfolio; Rp: sim.results.portfolio (or null before the first sample).
 * LTV after the event is balance over (value less expected loss), the definition the model uses.
 */
export function bookStats(P, Rp) {
  const out = { n: P.length, withLoan: 0, upb: 0, value: 0, valueLoans: 0, loss: 0, lossLoans: 0, flooded: 0, withLoss: 0,
    over80Before: 0, over80After: 0, over100Before: 0, over100After: 0, pushed80: 0, pushed100: 0,
    bins: LTV_BINS.map(b => ({ ...b, before: 0, after: 0 })), rows: [] };
  for (let k = 0; k < P.length; k++) {
    const a = P[k], r = Rp?.rows[k];
    const loss = r ? r.loss : 0, depth = r ? r.depth : 0;
    out.value += a.value; out.loss += loss;
    if (depth > 0.02) out.flooded++;
    if (loss > 0) out.withLoss++;
    let before = null, after = null;
    if (a.loan) {
      before = a.loan / a.value;
      after = a.loan / Math.max(1, a.value - loss);
      out.withLoan++; out.upb += a.loan; out.valueLoans += a.value; out.lossLoans += loss;
      out.bins[ltvBin(before)].before++; out.bins[ltvBin(after)].after++;
      if (before > 0.8) out.over80Before++;
      if (after > 0.8) out.over80After++;
      if (before > 1) out.over100Before++;
      if (after > 1) out.over100After++;
      if (before <= 0.8 && after > 0.8) out.pushed80++;
      if (before <= 1 && after > 1) out.pushed100++;
    }
    out.rows.push({ k, id: a.id, depth, dr: r ? r.dr : 0, loss, before, after });
  }
  out.waBefore = out.withLoan ? out.upb / out.valueLoans : null;
  out.waAfter = out.withLoan ? out.upb / Math.max(1, out.valueLoans - out.lossLoans) : null;
  return out;
}

/** Peak water depth at the building, in the bands used by the insurance view. */
export const DEPTH_BANDS = [
  { label: '0.15 to 0.5 m', lo: 0.15, hi: 0.5 },
  { label: '0.5 to 1 m', lo: 0.5, hi: 1 },
  { label: '1 to 2 m', lo: 1, hi: 2 },
  { label: '2 to 3 m', lo: 2, hi: 3 },
  { label: 'Over 3 m', lo: 3, hi: Infinity },
];

/** Buildings flooded and their expected loss by depth band. A building counts once water has entered (sim.bDr >= 0). */
export function depthBands(sim) {
  const out = DEPTH_BANDS.map(b => ({ ...b, n: 0, loss: 0 }));
  if (!sim.bGround) return out;
  for (let b = 0; b < sim.nb; b++) {
    if (!(sim.bDr[b] >= 0)) continue;
    const d = sim.bWseMax[b] - sim.bGround[b];
    const k = d > 3 ? 4 : d > 2 ? 3 : d > 1 ? 2 : d > 0.5 ? 1 : 0;
    out[k].n++; out[k].loss += sim.bLoss[b];
  }
  return out;
}

// ---------------------------------------------------------------- your own book

const TYPES = {
  sf: 'RES.SF.2.SLAB', sf1: 'RES.SF.1.SLAB', sf2: 'RES.SF.2.SLAB', basement: 'RES.SF.2.BASEMENT', crawl: 'RES.SF.1.CRAWL',
  elevated: 'RES.SF.1.ELEV_ENCL', mf: 'RES.MF2_4.2.UNK', condo: 'RES.MF2_4.2.UNK', com: 'COM.MIXED.1.UNK', commercial: 'COM.MIXED.1.UNK',
};
export const MAX_ROWS = 20000;

function splitCSV(line, sep) {
  const out = []; let cur = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) { if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
    else if (ch === '"') q = true; else if (ch === sep) { out.push(cur); cur = ''; } else cur += ch;
  }
  out.push(cur);
  return out.map(s => s.trim());
}
const number = s => parseFloat(String(s ?? '').replace(/[$,\s]/g, ''));

/**
 * Read a book from CSV text, in the browser. Columns (any order, names are matched loosely):
 * latitude, longitude, value, and optionally balance, id, type, first_floor_m.
 * Returns { assets, total, outside, unreadable, truncated, hasBalance, errors }.
 */
export function parseBookCSV(text, data, geo, heightAt, riverMidX) {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/).filter(l => l.trim());
  const res = { assets: [], total: Math.max(0, lines.length - 1), outside: 0, unreadable: 0, truncated: false, hasBalance: false, errors: [] };
  if (lines.length < 2) { res.errors.push('The file has no data rows.'); return res; }
  const sep = (lines[0].match(/;/g) || []).length > (lines[0].match(/,/g) || []).length ? ';' : lines[0].includes('\t') && !lines[0].includes(',') ? '\t' : ',';
  const head = splitCSV(lines[0], sep).map(s => s.toLowerCase().replace(/[^a-z0-9]/g, ''));
  const col = (...names) => head.findIndex(s => names.includes(s));
  const iId = col('id', 'loanid', 'loannumber', 'propertyid', 'policyid', 'name');
  const iLat = col('latitude', 'lat', 'y'), iLon = col('longitude', 'lon', 'lng', 'long', 'x');
  const iVal = col('value', 'propertyvalue', 'collateralvalue', 'appraisedvalue', 'tiv', 'insuredvalue', 'buildingvalue', 'replacementvalue');
  const iBal = col('balance', 'unpaidbalance', 'upb', 'currentbalance', 'loan', 'loanamount', 'outstanding');
  const iType = col('type', 'archetype', 'construction', 'occupancy'), iFf = col('firstfloorm', 'ffh', 'firstfloor', 'firstfloorheight');
  if (iLat < 0 || iLon < 0) res.errors.push('Columns latitude and longitude are required.');
  if (iVal < 0) res.errors.push('Column value is required.');
  if (res.errors.length) return res;
  const W = data.meta.grid.width_m, H = data.meta.grid.height_m, known = data.events.vulnerability.archetypes;
  for (let k = 1; k < lines.length; k++) {
    if (res.assets.length >= MAX_ROWS) { res.truncated = true; break; }
    const c = splitCSV(lines[k], sep);
    const lat = number(c[iLat]), lon = number(c[iLon]), value = number(c[iVal]);
    if (!isFinite(lat) || !isFinite(lon) || !(value > 0)) { res.unreadable++; continue; }
    const [x, y] = geo.toLocal(lon, lat);
    if (!(x >= 0 && y >= 0 && x <= W && y <= H)) { res.outside++; continue; }
    const raw = iType >= 0 ? String(c[iType] || '') : '';
    const arch = known[raw] ? raw : (TYPES[raw.toLowerCase().replace(/[^a-z0-9]/g, '')] || 'RES.SF.2.SLAB');
    const bal = iBal >= 0 ? number(c[iBal]) : NaN, ffh = iFf >= 0 ? number(c[iFf]) : NaN;
    if (bal > 0) res.hasBalance = true;
    res.assets.push({ id: iId >= 0 && c[iId] ? c[iId] : `Row ${k}`, x, y, lon, lat, ground: heightAt(x, y), value, loan: bal > 0 ? bal : null,
      arch, side: x > riverMidX(y) ? 'NY' : 'NJ', ffh: isFinite(ffh) ? ffh : 0.3, share: 1 });
  }
  if (!res.assets.length) res.errors.push('No row falls inside the model area, which covers Hoboken and Manhattan\'s West Side.');
  return res;
}

export const TEMPLATE_CSV = 'id,latitude,longitude,value,balance,type,first_floor_m\n'
  + 'A-001,40.7395,-74.0330,650000,480000,sf2,0.6\n'
  + 'A-002,40.7468,-74.0290,820000,600000,basement,0.9\n'
  + 'A-003,40.7505,-74.0025,2400000,1500000,com,0.2\n';
