// Pinned runs: a snapshot of the headline results of the scenario on screen,
// kept for side-by-side comparison and export. Snapshots hold totals only.
import { bookStats } from './book.js';
import { shortClock, clockLabel } from './scenarios.js';

export const MAX_PINS = 4;

/** Snapshot the current run. describe: { event, detail } labels from the interface. */
export function takePin(app, describe) {
  const sim = app.sim, R = sim.results, sc = sim.scenario;
  if (!R) return null;
  const B = sim.portfolio.length ? bookStats(sim.portfolio, R.portfolio) : null;
  const complete = sim.status === 'done' || sim.t >= sc.duration - 1;
  return {
    id: `${Date.now().toString(36)}${Math.round(Math.random() * 1e4).toString(36)}`,
    event: describe.event, detail: describe.detail,
    t: sim.t, clock: shortClock(sc, sim.t), clockLong: clockLabel(sc, sim.t), complete,
    level: sc.stage(sim.t), peakLevel: sc.peakStage,
    floodedKm2: Math.max(sim.maxArea, sim.solver.wetArea / 1e6),
    wet: R.wet, aboveFF: R.aboveFF, residents: R.residents, cars30: R.cars30,
    loss: R.struct + R.contents, struct: R.struct, contents: R.contents, low: R.low, high: R.high,
    book: B && {
      name: app.book.name, synthetic: app.book.kind === 'sample', n: B.n, upb: B.upb, value: B.value, flooded: B.flooded,
      loss: B.loss, over80: B.over80After, over100: B.over100After, pushed80: B.pushed80, pushed100: B.pushed100,
      waBefore: B.waBefore, waAfter: B.waAfter, withLoan: B.withLoan,
    },
  };
}

const cell = v => {
  if (v == null) return '';
  const s = typeof v === 'number' ? (Number.isInteger(v) ? String(v) : String(+v.toFixed(4))) : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** One row per pinned run. */
export function pinsCSV(pins) {
  const head = ['run', 'event', 'settings', 'clock', 'event_complete', 'boundary_m_navd88', 'peak_flooded_land_km2',
    'buildings_flooded', 'buildings_above_first_floor', 'residents_affected', 'vehicles_in_30cm',
    'expected_loss_usd', 'loss_structure_usd', 'loss_contents_usd', 'loss_p10_usd', 'loss_p90_usd',
    'book', 'book_is_synthetic', 'book_loans', 'book_balance_usd', 'book_value_usd', 'book_properties_flooded', 'book_expected_loss_usd',
    'book_loans_over_80_ltv', 'book_loans_over_100_ltv', 'book_loans_pushed_over_80_ltv', 'book_loans_pushed_over_100_ltv',
    'book_ltv_weighted_before', 'book_ltv_weighted_after'];
  const rows = pins.map((p, k) => [String.fromCharCode(65 + k), p.event, p.detail, p.clockLong, p.complete ? 'yes' : 'no', p.level, p.floodedKm2,
    p.wet, p.aboveFF, p.residents, p.cars30, Math.round(p.loss), Math.round(p.struct), Math.round(p.contents), Math.round(p.low), Math.round(p.high),
    p.book?.name, p.book ? (p.book.synthetic ? 'yes' : 'no') : '', p.book?.n, p.book ? Math.round(p.book.upb) : '', p.book ? Math.round(p.book.value) : '',
    p.book?.flooded, p.book ? Math.round(p.book.loss) : '', p.book?.over80, p.book?.over100, p.book?.pushed80, p.book?.pushed100,
    p.book?.waBefore, p.book?.waAfter]);
  return [head.join(','), ...rows.map(r => r.map(cell).join(','))].join('\n');
}
