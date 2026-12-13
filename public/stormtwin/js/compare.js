// Pinned runs: a snapshot of the headline results of the scenario on screen, kept for side-by-side comparison
// and export. Snapshots hold totals only.
import { toCSV } from './book.js';

export const MAX_PINS = 4;

/** Snapshot of a run. totals: model.totalsAt; S: book.bookStats or null; describe: { event, detail }. */
export function makePin({ describe, clock, complete, totals, value, n, S, bookName, synthetic, capped, lgd }) {
  return {
    id: `${Date.now().toString(36)}${Math.round(Math.random() * 1e4).toString(36)}`,
    event: describe.event, detail: describe.detail, clock, complete,
    any: totals.any, sev: totals.sev, loss: totals.loss, value, n, capped, lgdMinor: lgd.minor, lgdSevere: lgd.severe,
    book: S && { name: bookName, synthetic, n: S.n, upb: S.upb, value: S.value, loss: S.loss, damaged: S.damaged, severe: S.severe,
      over80: S.over80After, over100: S.over100After, waBefore: S.waBefore, waAfter: S.waAfter, withLoan: S.withLoan },
  };
}

/** One row per pinned run. */
export function pinsCSV(pins) {
  const head = ['run', 'event', 'settings', 'clock', 'event_complete', 'buildings', 'structure_value_usd', 'expected_buildings_damaged', 'expected_buildings_severe',
    'expected_loss_usd', 'loss_given_minor_damage', 'loss_given_severe_damage', 'buildings_above_fitted_wind', 'book', 'book_is_synthetic', 'book_loans', 'book_balance_usd',
    'book_value_usd', 'book_expected_loss_usd', 'book_expected_homes_damaged', 'book_expected_homes_severe', 'book_expected_loans_over_80_ltv', 'book_expected_loans_over_100_ltv',
    'book_ltv_weighted_before', 'book_ltv_weighted_after'];
  const r1 = v => +v.toFixed(1);
  return toCSV(head, pins.map((p, k) => [String.fromCharCode(65 + k), p.event, p.detail, p.clock, p.complete ? 'yes' : 'no', p.n, Math.round(p.value), r1(p.any), r1(p.sev),
    Math.round(p.loss), p.lgdMinor, p.lgdSevere, Math.round(p.capped), p.book?.name, p.book ? (p.book.synthetic ? 'yes' : 'no') : '', p.book?.n,
    p.book ? Math.round(p.book.upb) : '', p.book ? Math.round(p.book.value) : '', p.book ? Math.round(p.book.loss) : '', p.book ? r1(p.book.damaged) : '', p.book ? r1(p.book.severe) : '',
    p.book ? r1(p.book.over80) : '', p.book ? r1(p.book.over100) : '', p.book?.waBefore, p.book?.waAfter]));
}
