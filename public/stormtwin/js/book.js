// Book analytics for the lending view. Wind damage is a probability, so every figure here is an expectation:
// a loan's home is undamaged, damaged (Affected or Minor) or severely damaged (Major or Destroyed) with the
// shares of its 1 km cell, and each state has a loss given damage that the user sets.
import { groupAt } from './model.js';

export const LTV_BINS = [
  { key: 'u60', label: 'Under 60' }, { key: 'b60', label: '60 to 70' }, { key: 'b70', label: '70 to 80' },
  { key: 'b80', label: '80 to 90' }, { key: 'b90', label: '90 to 100' }, { key: 'o100', label: 'Over 100' },
];
const ltvBin = v => (v > 1 ? 5 : v > 0.9 ? 4 : v > 0.8 ? 3 : v > 0.7 ? 2 : v > 0.6 ? 1 : 0);
export const MAX_ROWS = 20000;

/**
 * Summary of a book against per-group results (model.groupsAt). P: [{ id, lon, lat, value, loan, g }].
 * lgd: { minor, severe } shares of the value lost. All counts "after" are expected counts.
 */
export function bookStats(P, grp, lgd) {
  const out = { n: P.length, withLoan: 0, upb: 0, value: 0, valueLoans: 0, loss: 0, lossLoans: 0, damaged: 0, severe: 0,
    over80Before: 0, over80After: 0, over100Before: 0, over100After: 0,
    bins: LTV_BINS.map(b => ({ ...b, before: 0, after: 0 })), rows: [] };
  for (let k = 0; k < P.length; k++) {
    const a = P[k], pAny = grp.any[a.g], pSev = grp.sev[a.g], pMin = pAny - pSev, wind = grp.wind[a.g];
    const loss = a.value * (lgd.minor * pMin + lgd.severe * pSev);
    out.value += a.value; out.loss += loss; out.damaged += pAny; out.severe += pSev;
    let before = null, after = null;
    if (a.loan) {
      before = a.loan / a.value;
      after = a.loan / Math.max(1, a.value - loss);
      out.withLoan++; out.upb += a.loan; out.valueLoans += a.value; out.lossLoans += loss;
      // the three states of the home, each with its own loan-to-value
      const states = [[1 - pAny, before], [pMin, a.loan / Math.max(1, a.value * (1 - lgd.minor))], [pSev, a.loan / Math.max(1, a.value * (1 - lgd.severe))]];
      out.bins[ltvBin(before)].before++;
      if (before > 0.8) out.over80Before++;
      if (before > 1) out.over100Before++;
      for (const [p, v] of states) {
        out.bins[ltvBin(v)].after += p;
        if (v > 0.8) out.over80After += p;
        if (v > 1) out.over100After += p;
      }
    }
    out.rows.push({ k, id: a.id, wind, pAny, pSev, loss, before, after });
  }
  out.waBefore = out.withLoan ? out.upb / out.valueLoans : null;
  out.waAfter = out.withLoan ? out.upb / Math.max(1, out.valueLoans - out.lossLoans) : null;
  return out;
}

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
 * Read a book from CSV text, in the browser. Columns (any order, names matched loosely): latitude, longitude,
 * value, and optionally balance and id. Rows that do not fall in or beside a model cell are counted as outside.
 */
export function parseBookCSV(text, G) {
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
  if (iLat < 0 || iLon < 0) res.errors.push('Columns latitude and longitude are required.');
  if (iVal < 0) res.errors.push('Column value is required.');
  if (res.errors.length) return res;
  for (let k = 1; k < lines.length; k++) {
    if (res.assets.length >= MAX_ROWS) { res.truncated = true; break; }
    const c = splitCSV(lines[k], sep);
    const lat = number(c[iLat]), lon = number(c[iLon]), value = number(c[iVal]);
    if (!isFinite(lat) || !isFinite(lon) || !(value > 0)) { res.unreadable++; continue; }
    const g = groupAt(G, lon, lat);
    if (g < 0) { res.outside++; continue; }
    const bal = iBal >= 0 ? number(c[iBal]) : NaN;
    if (bal > 0) res.hasBalance = true;
    res.assets.push({ id: iId >= 0 && c[iId] ? c[iId] : `Row ${k}`, lon, lat, value, loan: bal > 0 ? bal : null, g });
  }
  if (!res.assets.length) res.errors.push('No row falls inside the model area: the 13 counties of the Florida Panhandle and south-west Georgia that FEMA assessed after Hurricane Michael.');
  return res;
}

export const TEMPLATE_CSV = 'id,latitude,longitude,value,balance\n'
  + 'A-001,30.1588,-85.6602,285000,212000\n'
  + 'A-002,29.9480,-85.4180,410000,300000\n'
  + 'A-003,30.7744,-85.2269,165000,120000\n';

const cell = v => {
  if (v == null) return '';
  const s = typeof v === 'number' ? (Number.isInteger(v) ? String(v) : String(+v.toFixed(4))) : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export const toCSV = (head, rows) => [head.join(','), ...rows.map(r => r.map(cell).join(','))].join('\n');

/** One row per loan or property, for download. */
export function bookCSV(P, S) {
  return toCSV(['id', 'latitude', 'longitude', 'value_usd', 'balance_usd', 'peak_wind_mph', 'p_any_damage', 'p_severe_damage', 'expected_loss_usd', 'ltv_before', 'ltv_after_expected_loss'],
    S.rows.map(r => { const a = P[r.k]; return [a.id, a.lat, a.lon, Math.round(a.value), a.loan ? Math.round(a.loan) : '', +(r.wind * 2.236936).toFixed(1), r.pAny, r.pSev, Math.round(r.loss), r.before, r.after]; }));
}
