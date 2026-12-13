// Event definitions: boundary water level (m NAVD88) and rainfall (mm/h) as
// functions of simulation time t (s since the scenario start).

const HOUR = 3600;
const TIDE_PERIOD = 24.84 * HOUR;    // the tide on this coast is diurnal: one high and one low a lunar day
const TIDE_AMP = 0.2;                // m, half the great diurnal range at NOAA 8729108 Panama City (0.41 m)
const MSL = 0.03;                    // m NAVD88, mean sea level at Panama City
/** Difference between the mean of seven USGS marks surveyed in the town and the sensor's wave-filtered peak
 *  (see validation.json). The replay runs without it: the filtered record is the still water this model solves. */
export const WAVE_ALLOWANCE = 0.72;

export const PRESETS = [
  { id: 'michael', name: 'Hurricane Michael', tag: 'Replay',
    note: '10 October 2018. Sea boundary from the USGS storm-tide sensor on the Mexico Beach pier (FLBAY03283): the wave-filtered record, which peaked at 4.74 m NAVD88 at 12:39 CDT. Still water only.',
    p: { mode: 'replay', slr: 0, offset: 0, rain: 0, rainDur: 1, rainStart: 0, drainage: 10, infiltration: 10 } },
  { id: 'michaelwaves', name: 'Michael With Wave Allowance', tag: 'Replay',
    note: 'The same record raised by 0.72 m at the peak, to the mean of seven high-water marks surveyed in the town, which include the waves riding on the surge.',
    p: { mode: 'replay', slr: 0, offset: WAVE_ALLOWANCE, rain: 0, rainDur: 1, rainStart: 0, drainage: 10, infiltration: 10 } },
  { id: 'michaelslr', name: 'Michael With Sea Level Rise', tag: 'Climate',
    note: 'The same storm with 0.30 m of sea level rise added to the boundary: the NOAA 2022 intermediate projection for 2050 at Apalachicola.',
    p: { mode: 'replay', slr: 0.3, offset: 0, rain: 0, rainDur: 1, rainStart: 0, drainage: 10, infiltration: 10 } },
  { id: 'coastal100', name: '1-in-100-Year Coastal Flood', tag: 'Design',
    note: 'Peak still-water level 3.23 m NAVD88, the highest FEMA base flood elevation mapped for an AE zone in the model area (10.6 ft), on a high tide.',
    p: { mode: 'surge', peak: 3.23, duration: 6, timing: 'high', slr: 0, rain: 0, rainDur: 1, rainStart: 0, drainage: 10, infiltration: 10 } },
  { id: 'cloudburst', name: '1-in-100-Year Cloudburst', tag: 'Design',
    note: '122 mm of rain in one hour, the NOAA Atlas 14 1% annual chance depth at Mexico Beach, with drainage at 25 mm/h.',
    p: { mode: 'tide', slr: 0, rain: 122, rainDur: 1, rainStart: 0.25, drainage: 25, infiltration: 12 } },
  { id: 'compound', name: 'Compound Surge and Rain', tag: 'Design',
    note: 'An illustrative 2.3 m NAVD88 surge on a high tide with the 1-in-10-year six-hour rainfall (147 mm, NOAA Atlas 14).',
    p: { mode: 'surge', peak: 2.3, duration: 6, timing: 'high', slr: 0, rain: 24.5, rainDur: 6, rainStart: 1.5, drainage: 15, infiltration: 10 } },
];

export function presetById(id) { return PRESETS.find(p => p.id === id) || PRESETS[0]; }

function tide(t, tHigh) { return MSL + TIDE_AMP * Math.cos((2 * Math.PI * (t - tHigh)) / TIDE_PERIOD); }

/** Build a runnable scenario from a parameter set. events = events.json */
export function makeScenario(p, events) {
  const s = { params: { ...p } };
  if (p.mode === 'replay') {
    const b = events.gauge;
    const t0 = Date.parse(b.t0);
    s.start = Date.UTC(2018, 9, 10, 15, 30);
    s.duration = 6.5 * HOUR;
    const obs = b.observed, pred = b.predicted;
    const offMin = (s.start - t0) / 60000;
    const interp = (ser, tmin) => {
      const T = ser.t_min, Z = ser.z;
      if (tmin <= T[0]) return Z[0];
      if (tmin >= T[T.length - 1]) return Z[Z.length - 1];
      let lo = 0, hi = T.length - 1;
      while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (T[mid] <= tmin) lo = mid; else hi = mid; }
      const w = (tmin - T[lo]) / (T[hi] - T[lo]);
      return Z[lo] + w * (Z[hi] - Z[lo]);
    };
    // offset: the wave allowance. The sensor's record is low-pass filtered, so it leaves out the waves
    // riding on the surge; the marks surveyed near the shore include them. Zero (the default) gives the
    // sensor record alone.
    // It is added in proportion to the surge, so the water level before and after the storm is unchanged.
    const base = obs.z[0], top = b.peak.z;
    const lift = z => (p.offset || 0) * Math.min(1, Math.max(0, (z - base) / (top - base)));
    s.stage = t => { const z = interp(obs, offMin + t / 60); return z + lift(z) + (p.slr || 0); };
    s.tideOnly = t => interp(pred, offMin + t / 60) + (p.slr || 0);
    s.observed = obs.t_min.map((tm, k) => [(tm - offMin) * 60, obs.z[k]]).filter(([t]) => t >= -HOUR && t <= s.duration + HOUR);
    s.clock = 'absolute';
  } else {
    const timing = { high: 0, mid: TIDE_PERIOD / 4, low: TIDE_PERIOD / 2 }[p.timing || 'high'];
    const tPeak = p.mode === 'surge' ? 4 * HOUR : 2 * HOUR;
    const tHigh = tPeak - timing;
    s.start = Date.UTC(2030, 0, 1, 0, 0);
    s.duration = p.mode === 'surge' ? 8 * HOUR : Math.max(4 * HOUR, (p.rainStart + p.rainDur + 2.5) * HOUR);
    if (p.mode === 'surge') {
      const sigma = (p.duration * HOUR) / 4;
      const S = Math.max(0, p.peak - tide(tPeak, tHigh));
      s.stage = t => tide(t, tHigh) + S * Math.exp(-(((t - tPeak) / sigma) ** 2)) + (p.slr || 0);
    } else {
      // rainfall events start near low tide so the sea stays off the beach
      const tLow = 0.6 * HOUR;
      s.stage = t => tide(t, tLow + TIDE_PERIOD / 2) + (p.slr || 0);
    }
    s.tideOnly = t => tide(t, tHigh) + (p.slr || 0);
    s.observed = null;
    s.clock = 'relative';
  }
  const r0 = (p.rainStart || 0) * HOUR, r1 = r0 + (p.rainDur || 0) * HOUR;
  s.rain = t => (p.rain > 0 && t >= r0 && t < r1 ? p.rain : 0);        // mm/h
  s.rainWindow = [r0, r1];
  s.peakStage = (() => { let m = -9; for (let t = 0; t <= s.duration; t += 60) m = Math.max(m, s.stage(t)); return m; })();
  return s;
}

const pad = v => String(v).padStart(2, '0');
/** Clock label for simulation time t (s). Michael is shown in local time (CDT, UTC-5). */
export function clockLabel(s, t) {
  if (s.clock === 'absolute') {
    const d = new Date(s.start + t * 1000 - 5 * HOUR * 1000);
    const day = d.toLocaleDateString('en-US', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
    return `${day}, ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} CDT`;
  }
  const sign = t < 0 ? '-' : '';
  const a = Math.abs(t);
  return `Hour ${sign}${Math.floor(a / HOUR)}:${pad(Math.floor((a % HOUR) / 60))}`;
}

export function shortClock(s, t) {
  if (s.clock === 'absolute') {
    const d = new Date(s.start + t * 1000 - 5 * HOUR * 1000);
    return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
  }
  return `${Math.floor(t / HOUR)}:${pad(Math.floor((t % HOUR) / 60))}`;
}
