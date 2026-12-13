// FireTwin fire-spread model. No DOM: the same file runs in the page's worker and in Node for the checks.
//
// What is solved
//   1. Surface fire: Rothermel (1972) as extended by Albini (1976), with the 40 standard fuel models of Scott
//      and Burgan (2005), fuel moisture, slope from the terrain and midflame wind from the 20-ft wind and the
//      canopy (Albini and Baughman 1979; Finney 1998).
//   2. Crown fire: initiation after Van Wagner (1977), spread after Rothermel (1991), crown fraction burned
//      after Van Wagner (1993), as combined by Scott and Reinhardt (2001).
//   3. Shape: each cell spreads as an ellipse whose length-to-breadth ratio follows the effective wind
//      (Andrews 1986), so the rate depends on the direction of travel.
//   4. Arrival time: the fastest route from the ignition point to every cell (minimum travel time, Finney 2002),
//      found with Dijkstra's algorithm over 16 directions.
//   5. Spotting: a burning cell that torches or crowns, or that holds buildings, may throw one ember downwind. Distance is log-normal with
//      a median that grows with wind speed; the ember lands after its flight and a set-up delay and lights the
//      cell if a fuel is there and the draw for ignition succeeds. Draws are a fixed function of the cell and
//      the seed, so a run repeats exactly.
// Units inside the Rothermel block are the original ones (ft, lb, Btu, min); everything that leaves is metric.

export const FT = 0.3048;

/* Standard fuel models: depth ft, dead moisture of extinction %, heat content kBtu/lb, loads lb/ft2 for 1-h,
   10-h, 100-h, live herbaceous, live woody, then surface-to-volume ratios 1/ft for 1-h, 10-h, 100-h, live
   herbaceous, live woody. Values from Scott and Burgan (2005, RMRS-GTR-153) and Anderson (1982) for model 10. */
export const FUEL_MODELS = {
  10: [1.0, 25, 8, 0.1380, 0.0920, 0.2300, 0.0920, 0.0000, 2000, 109, 30, 1500, 0],
  101: [0.4, 15, 8, 0.0046, 0.0000, 0.0000, 0.0138, 0.0000, 2200, 109, 30, 2000, 0],
  102: [1.0, 15, 8, 0.0046, 0.0000, 0.0000, 0.0459, 0.0000, 2000, 109, 30, 1800, 0],
  103: [2.0, 30, 8, 0.0046, 0.0184, 0.0000, 0.0689, 0.0000, 1500, 109, 30, 1300, 0],
  104: [2.0, 15, 8, 0.0115, 0.0000, 0.0000, 0.0872, 0.0000, 2000, 109, 30, 1800, 0],
  105: [1.5, 40, 8, 0.0184, 0.0000, 0.0000, 0.1148, 0.0000, 1800, 109, 30, 1600, 0],
  106: [1.5, 40, 9, 0.0046, 0.0000, 0.0000, 0.1561, 0.0000, 2200, 109, 30, 2000, 0],
  107: [3.0, 15, 8, 0.0459, 0.0000, 0.0000, 0.2479, 0.0000, 2000, 109, 30, 1800, 0],
  108: [4.0, 30, 8, 0.0230, 0.0459, 0.0000, 0.3352, 0.0000, 1500, 109, 30, 1300, 0],
  109: [5.0, 40, 8, 0.0459, 0.0459, 0.0000, 0.4132, 0.0000, 1800, 109, 30, 1600, 0],
  121: [0.9, 15, 8, 0.0092, 0.0000, 0.0000, 0.0230, 0.0298, 2000, 109, 30, 1800, 1800],
  122: [1.5, 15, 8, 0.0230, 0.0230, 0.0000, 0.0275, 0.0459, 2000, 109, 30, 1800, 1800],
  123: [1.8, 40, 8, 0.0138, 0.0115, 0.0000, 0.0666, 0.0574, 1800, 109, 30, 1600, 1600],
  124: [2.1, 40, 8, 0.0872, 0.0138, 0.0046, 0.1561, 0.3260, 1800, 109, 30, 1600, 1600],
  141: [1.0, 15, 8, 0.0115, 0.0115, 0.0000, 0.0069, 0.0597, 2000, 109, 30, 1800, 1600],
  142: [1.0, 15, 8, 0.0620, 0.1102, 0.0344, 0.0000, 0.1768, 2000, 109, 30, 0, 1600],
  143: [2.4, 40, 8, 0.0207, 0.1377, 0.0000, 0.0000, 0.2847, 1600, 109, 30, 0, 1400],
  144: [3.0, 30, 8, 0.0390, 0.0528, 0.0092, 0.0000, 0.1171, 2000, 109, 30, 1800, 1600],
  145: [6.0, 15, 8, 0.1653, 0.0964, 0.0000, 0.0000, 0.1331, 750, 109, 30, 0, 1600],
  146: [2.0, 30, 8, 0.1331, 0.0666, 0.0000, 0.0000, 0.0643, 750, 109, 30, 0, 1600],
  147: [6.0, 15, 8, 0.1607, 0.2433, 0.1010, 0.0000, 0.1561, 750, 109, 30, 0, 1600],
  148: [3.0, 40, 8, 0.0941, 0.1561, 0.0390, 0.0000, 0.1997, 750, 109, 30, 0, 1600],
  149: [4.4, 40, 8, 0.2066, 0.1125, 0.0000, 0.0712, 0.3214, 750, 109, 30, 1800, 1500],
  161: [0.6, 20, 8, 0.0092, 0.0413, 0.0689, 0.0092, 0.0413, 2000, 109, 30, 1800, 1600],
  162: [1.0, 30, 8, 0.0436, 0.0826, 0.0574, 0.0000, 0.0092, 2000, 109, 30, 0, 1600],
  163: [1.3, 30, 8, 0.0505, 0.0069, 0.0115, 0.0298, 0.0505, 1800, 109, 30, 1600, 1400],
  164: [0.5, 12, 8, 0.2066, 0.0000, 0.0000, 0.0000, 0.0918, 2300, 109, 30, 0, 2000],
  165: [1.0, 25, 8, 0.1837, 0.1837, 0.1377, 0.0000, 0.1377, 1500, 109, 30, 0, 750],
  181: [0.2, 30, 8, 0.0459, 0.1010, 0.1653, 0.0000, 0.0000, 2000, 109, 30, 0, 0],
  182: [0.2, 25, 8, 0.0643, 0.1056, 0.1010, 0.0000, 0.0000, 2000, 109, 30, 0, 0],
  183: [0.3, 20, 8, 0.0230, 0.1010, 0.1286, 0.0000, 0.0000, 2000, 109, 30, 0, 0],
  184: [0.4, 25, 8, 0.0230, 0.0689, 0.1928, 0.0000, 0.0000, 2000, 109, 30, 0, 0],
  185: [0.6, 25, 8, 0.0528, 0.1148, 0.2020, 0.0000, 0.0000, 2000, 109, 30, 0, 1600],
  186: [0.3, 25, 8, 0.1102, 0.0551, 0.0551, 0.0000, 0.0000, 2000, 109, 30, 0, 0],
  187: [0.4, 25, 8, 0.0138, 0.0643, 0.3719, 0.0000, 0.0000, 2000, 109, 30, 0, 0],
  188: [0.3, 35, 8, 0.2663, 0.0643, 0.0505, 0.0000, 0.0000, 1800, 109, 30, 0, 0],
  189: [0.6, 35, 8, 0.3053, 0.1515, 0.1905, 0.0000, 0.0000, 1800, 109, 30, 0, 1600],
  201: [1.0, 25, 8, 0.0689, 0.1377, 0.5051, 0.0000, 0.0000, 2000, 109, 30, 0, 0],
  202: [1.0, 25, 8, 0.2066, 0.1951, 0.1837, 0.0000, 0.0000, 2000, 109, 30, 0, 0],
  203: [1.2, 25, 8, 0.2525, 0.1263, 0.1377, 0.0000, 0.0000, 2000, 109, 30, 0, 0],
  204: [2.7, 25, 8, 0.2410, 0.1607, 0.2410, 0.0000, 0.0000, 2000, 109, 30, 0, 0],
};

export const FUEL_NAMES = {
  91: 'Developed', 92: 'Snow or ice', 93: 'Farmland', 98: 'Water', 99: 'Bare ground',
  GR: 'Grass', GS: 'Grass and shrub', SH: 'Shrub', TU: 'Timber with understory', TL: 'Timber litter', SB: 'Slash',
};
export function fuelGroup(code) {
  if (code >= 101 && code <= 109) return 'GR';
  if (code >= 121 && code <= 124) return 'GS';
  if (code >= 141 && code <= 149) return 'SH';
  if (code >= 161 && code <= 165) return 'TU';
  if (code >= 181 && code <= 189) return 'TL';
  if (code >= 201 && code <= 204) return 'SB';
  return code;
}

const RHO_P = 32, S_T = 0.0555, ETA_S = 0.174 * Math.pow(0.01, -0.19);
const sizeBin = (s) => (s >= 1200 ? 0 : s >= 192 ? 1 : s >= 96 ? 2 : s >= 48 ? 3 : s >= 16 ? 4 : 5);

/**
 * Rothermel fuel-bed constants for one fuel model at one set of moistures (fractions of dry weight).
 * Returns null for a model with no fuel. r0 is the no-wind, no-slope rate in ft/min.
 */
export function fuelBed(code, M) {
  const f = FUEL_MODELS[code];
  if (!f) return null;
  const [depth, mxPct, hk, w1, w10, w100, wHerb, wWoody, s1, s10, s100, sHerb, sWoody] = f;
  const mxDead = mxPct / 100, heat = hk * 1000;
  // dynamic models: live herbaceous load cures into the dead class as it dries (Scott and Burgan 2005)
  const dynamic = code > 100 && wHerb > 0;
  const cured = dynamic ? Math.min(1, Math.max(0, (1.2 - M.herb) / 0.9)) : 0;
  const dead = [[w1, s1, M.d1], [w10, s10, M.d10], [w100, s100, M.d100], [wHerb * cured, sHerb, M.d1]].filter((c) => c[0] > 0 && c[1] > 0);
  const live = [[wHerb * (1 - cured), sHerb, code === 10 ? M.woody : M.herb], [wWoody, sWoody, M.woody]].filter((c) => c[0] > 0 && c[1] > 0);
  if (!dead.length) return null;
  const cat = (cls) => {
    const A = cls.map((c) => (c[1] * c[0]) / RHO_P);
    const At = A.reduce((a, b) => a + b, 0);
    const fr = A.map((a) => a / At);
    const bins = cls.map((c) => sizeBin(c[1]));
    const g = cls.map((_, j) => fr.reduce((s, v, k) => s + (bins[k] === bins[j] ? v : 0), 0));
    return {
      At,
      wn: cls.reduce((s, c, j) => s + g[j] * c[0] * (1 - S_T), 0),
      sigma: cls.reduce((s, c, j) => s + fr[j] * c[1], 0),
      moist: cls.reduce((s, c, j) => s + fr[j] * c[2], 0),
      sink: cls.reduce((s, c, j) => s + fr[j] * Math.exp(-138 / c[1]) * (250 + 1116 * c[2]), 0),
    };
  };
  const D = cat(dead), L = live.length ? cat(live) : null;
  const At = D.At + (L ? L.At : 0);
  const fD = D.At / At, fL = L ? L.At / At : 0;
  const sigma = fD * D.sigma + fL * (L ? L.sigma : 0);
  // live moisture of extinction (Albini 1976)
  let mxLive = mxDead;
  if (L) {
    const num = dead.reduce((s, c) => s + c[0] * Math.exp(-138 / c[1]), 0);
    const den = live.reduce((s, c) => s + c[0] * Math.exp(-500 / c[1]), 0);
    const fineDead = dead.reduce((s, c) => s + c[0] * c[2] * Math.exp(-138 / c[1]), 0) / num;
    mxLive = Math.max(mxDead, 2.9 * (num / den) * (1 - fineDead / mxDead) - 0.226);
  }
  const damp = (m, mx) => { const r = Math.min(1, m / mx); return 1 - 2.59 * r + 5.11 * r * r - 3.52 * r * r * r; };
  const load = dead.reduce((s, c) => s + c[0], 0) + live.reduce((s, c) => s + c[0], 0);
  const rhoB = load / depth, beta = rhoB / RHO_P, betaOp = 3.348 * Math.pow(sigma, -0.8189), ratio = beta / betaOp;
  const s15 = Math.pow(sigma, 1.5), gMax = s15 / (495 + 0.0594 * s15), A = 133 * Math.pow(sigma, -0.7913);
  const gamma = gMax * Math.pow(ratio, A) * Math.exp(A * (1 - ratio));
  const ir = gamma * heat * ETA_S * (D.wn * damp(D.moist, mxDead) + (L ? L.wn * damp(L.moist, mxLive) : 0));
  const xi = Math.exp((0.792 + 0.681 * Math.sqrt(sigma)) * (beta + 0.1)) / (192 + 0.2595 * sigma);
  const sink = rhoB * (fD * D.sink + fL * (L ? L.sink : 0));
  const C = 7.47 * Math.exp(-0.133 * Math.pow(sigma, 0.55)), B = 0.02526 * Math.pow(sigma, 0.54), E = 0.715 * Math.exp(-3.59e-4 * sigma);
  return {
    r0: (ir * xi) / sink,          // ft/min
    ir,                            // reaction intensity, Btu/ft2/min
    sigma, depth,
    windK: C * Math.pow(ratio, -E), windB: B,   // phi_w = windK * U^windB, U in ft/min at midflame
    slopeK: 5.275 * Math.pow(beta, -0.3),       // phi_s = slopeK * tan(slope)^2
    tr: 384 / sigma,               // residence time, min
  };
}

/** Wind adjustment factor from the 20-ft wind to midflame height. */
export function windAdjustment(depthFt, coverPct, heightM, baseM) {
  if (coverPct > 0 && heightM > 0) {
    const hFt = heightM / FT;
    const crownRatio = Math.min(1, Math.max(0.1, (heightM - baseM) / heightM));
    const fill = (crownRatio * coverPct) / 100 / 3;
    if (fill > 0.05) return 0.555 / (Math.sqrt(fill * hFt) * Math.log((20 + 1.18 * hFt) / (0.43 * hFt)));
  }
  const d = Math.max(0.1, depthFt);
  return 1.83 / Math.log((20 + 0.36 * d) / (0.13 * d));
}

/** Defaults of a scenario. Calibrated values are marked; the rest are documented conditions or plain choices. */
export const DEFAULTS = {
  windMph: 37,            // calibrated inside the record: 20-ft wind in the morning (32 to 35 mph sustained, gusts 40 to 52)
  windFrom: 65,           // calibrated: degrees clockwise from north that the wind blows from (the record says north-east)
  easeAtMin: 400,         // 13:00, when the wind is documented to slacken (minutes after 06:20)
  easeFactor: 0.2,        // calibrated: wind after that time as a share of the morning wind
  valleyFactor: 0.15,     // calibrated: wind on the valley floor as a share of the wind on the ridges
  valleyLowM: 150,        // at and below this elevation the wind is at the valley share
  valleyHighM: 600,       // at and above this elevation the wind is at full strength
  d1: 0.04, d10: 0.05, d100: 0.07, herb: 0.30, woody: 0.70,   // fuel moistures; dead fuel was at record lows in November 2018
  foliar: 0.9,            // foliar moisture for crown fire initiation
  rosScale: 1.0,          // multiplier on every spread rate (left at 1)
  spotMedianM: 2220,      // calibrated: median ember distance at the reference wind
  spotRefMph: 37,
  spotSigma: 0.5,         // spread of the log of the distance
  spotLateralDeg: 12,     // calibrated: sideways scatter of embers
  spotProb: 0.14,         // calibrated: chance that a torching, crowning or built-up cell throws an ember
  spotDelayMin: 3,        // calibrated: minutes from landing to a spreading fire
  durationMin: 2220,      // 37 hours, to 19:20 on 9 November
  seed: 2018,
};

const hash = (i, seed) => {
  let t = (Math.imul(i ^ 0x9e3779b9, 0x85ebca6b) + Math.imul(seed + 1, 0xc2b2ae35)) | 0;
  return () => {
    t = (t + 0x6d2b79f5) | 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
};

/** Static terrain terms of the grid: slope tangent, upslope unit vector, wind adjustment factor. */
export function prepareTerrain(g) {
  const { cols, rows, cell, elev, fuel, cover, height, base } = g;
  const n = cols * rows;
  const tanS = new Float32Array(n), ux = new Float32Array(n), uy = new Float32Array(n), waf = new Float32Array(n);
  for (let j = 0; j < rows; j += 1) {
    for (let i = 0; i < cols; i += 1) {
      const k = j * cols + i;
      const xl = elev[j * cols + Math.max(0, i - 1)], xr = elev[j * cols + Math.min(cols - 1, i + 1)];
      const yd = elev[Math.max(0, j - 1) * cols + i], yu = elev[Math.min(rows - 1, j + 1) * cols + i];
      const gx = (xr - xl) / (2 * cell), gy = (yu - yd) / (2 * cell);     // row 0 is south: +y is north
      const t = Math.hypot(gx, gy);
      tanS[k] = t;
      ux[k] = t > 1e-6 ? gx / t : 0;
      uy[k] = t > 1e-6 ? gy / t : 0;
      const fm = FUEL_MODELS[fuel[k]];
      waf[k] = fm ? windAdjustment(fm[0], cover[k], height[k], base[k] / 10) : 0;
    }
  }
  return { tanS, ux, uy, waf };
}

/**
 * Head-fire rate, shape and direction for every cell under one wind (mph at 20 ft, direction it blows from).
 * Returns rates in m/min, plus the kind of fire (1 surface, 2 torching, 3 active crown) and whether the cell
 * can throw embers.
 */
export function spreadField(g, terr, sc, windMph) {
  const { cols, rows, fuel, cover, base, bulk } = g;
  const n = cols * rows;
  const M = { d1: sc.d1, d10: sc.d10, d100: sc.d100, herb: sc.herb, woody: sc.woody };
  const beds = new Map();
  for (const code of new Set(fuel)) { const b = fuelBed(code, M); if (b) beds.set(code, b); }
  const bed10 = fuelBed(10, M);
  const u20 = windMph * 88;                                   // ft/min
  const dir = ((sc.windFrom + 180) * Math.PI) / 180;          // direction the wind blows towards
  const wx = Math.sin(dir), wy = Math.cos(dir);
  const head = new Float32Array(n), ecc = new Float32Array(n), hx = new Float32Array(n), hy = new Float32Array(n);
  const kind = new Uint8Array(n), fli = new Float32Array(n);
  const critK = Math.pow(0.010 * (460 + 25.9 * sc.foliar * 100), 1.5);     // times CBH^1.5 gives kW/m
  for (let k = 0; k < n; k += 1) {
    const b = beds.get(fuel[k]);
    if (!b || (g.block && g.block[k])) continue;
    const zf = Math.min(1, Math.max(0, (g.elev[k] - sc.valleyLowM) / (sc.valleyHighM - sc.valleyLowM)));
    const u20k = u20 * (sc.valleyFactor + (1 - sc.valleyFactor) * zf);     // the gap wind eases towards the valley floor
    const um = terr.waf[k] * u20k;
    const pw = um > 0 ? b.windK * Math.pow(um, b.windB) : 0;
    const ps = b.slopeK * terr.tanS[k] * terr.tanS[k];
    let vx = pw * wx + ps * terr.ux[k], vy = pw * wy + ps * terr.uy[k];
    let pe = Math.hypot(vx, vy);
    let rs = b.r0 * (1 + pe);                                 // surface head rate, ft/min
    let ue = pe > 0 ? Math.pow(pe / b.windK, 1 / b.windB) : 0; // effective midflame wind, ft/min
    const ib = (b.ir * rs * b.tr) / 60 * 3.4613;              // surface fireline intensity, kW/m
    let k1 = 1, rate = rs * FT;                               // m/min
    fli[k] = ib;
    if (cover[k] > 0 && base[k] > 0) {
      const icrit = critK * Math.pow(base[k] / 10, 1.5);
      if (ib > icrit) {
        // crown spread: 3.34 times the surface rate of fuel model 10 with 40% of the 20-ft wind (Rothermel 1991)
        const pw10 = bed10.windK * Math.pow(0.4 * u20k, bed10.windB), ps10 = bed10.slopeK * terr.tanS[k] * terr.tanS[k];
        const cx = pw10 * wx + ps10 * terr.ux[k], cy = pw10 * wy + ps10 * terr.uy[k];
        const rAct = 3.34 * bed10.r0 * (1 + Math.hypot(cx, cy)) * FT;        // m/min
        const cbd = bulk[k] / 100;
        k1 = 2;
        if (cbd > 0 && rAct >= 3.0 / cbd && rAct > rate) {
          const rIni = rate * (icrit / ib);
          const cfb = 1 - Math.exp(-0.23 * (rate - rIni));
          rate += cfb * (rAct - rate);
          if (cfb > 0.5) { k1 = 3; vx = cx; vy = cy; pe = Math.hypot(cx, cy); ue = 0.4 * u20k; }
          fli[k] = ib * (rate / (rs * FT)) * 1.6;             // crown fuel adds to the intensity; a round factor
        }
      }
    }
    // burning structures throw embers too: a cell that holds buildings counts as an ember source
    if (g.wui && g.wui[k] && k1 < 2) k1 = 2;
    head[k] = rate * sc.rosScale;
    const lb = Math.min(8, 1 + 0.25 * (ue / 88));
    ecc[k] = Math.sqrt(lb * lb - 1) / lb;
    if (pe > 1e-9) { hx[k] = vx / pe; hy[k] = vy / pe; } else { hx[k] = wx; hy[k] = wy; }
    kind[k] = k1;
  }
  return { head, ecc, hx, hy, kind, fli };
}

class Heap {
  constructor(cap) { this.t = new Float32Array(cap); this.i = new Int32Array(cap); this.n = 0; }
  push(t, i) {
    if (this.n === this.t.length) {
      const t2 = new Float32Array(this.n * 2), i2 = new Int32Array(this.n * 2);
      t2.set(this.t); i2.set(this.i); this.t = t2; this.i = i2;
    }
    let k = this.n++;
    const T = this.t, I = this.i;
    while (k > 0) {
      const p = (k - 1) >> 1;
      if (T[p] <= t) break;
      T[k] = T[p]; I[k] = I[p]; k = p;
    }
    T[k] = t; I[k] = i;
  }
  pop() {
    const T = this.t, I = this.i;
    const top = I[0], n = --this.n;
    this.topT = T[0];
    if (n > 0) {
      const t = T[n], i = I[n];
      let k = 0;
      for (;;) {
        let c = 2 * k + 1;
        if (c >= n) break;
        if (c + 1 < n && T[c + 1] < T[c]) c += 1;
        if (T[c] >= t) break;
        T[k] = T[c]; I[k] = I[c]; k = c;
      }
      T[k] = t; I[k] = i;
    }
    return top;
  }
}

// 16 directions: the 8 neighbours and the 8 knight moves; for a knight move, the two cells it passes between
const STEPS = [
  [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1],
  [2, 1, 1, 0, 1, 1], [2, -1, 1, 0, 1, -1], [-2, 1, -1, 0, -1, 1], [-2, -1, -1, 0, -1, -1],
  [1, 2, 0, 1, 1, 1], [-1, 2, 0, 1, -1, 1], [1, -2, 0, -1, 1, -1], [-1, -2, 0, -1, -1, -1],
].map((s) => { const d = Math.hypot(s[0], s[1]); return { dx: s[0], dy: s[1], d, nx: s[0] / d, ny: s[1] / d, a: s.length > 2 ? [s[2], s[3]] : null, b: s.length > 2 ? [s[4], s[5]] : null }; });

/**
 * One run. g: grid layers (cols, rows, cell, elev, fuel, cover, height, base, bulk, optional block mask),
 * terr: prepareTerrain(g), sc: scenario (DEFAULTS merged with changes), ign: { i, j }.
 * Returns arrival time in minutes after ignition for every cell (Infinity where the fire does not arrive in
 * the run), the kind of fire there, how the cell was lit (0 by spread, 1 by an ember) and the ember flights
 * that started a fire.
 */
export function simulate(g, terr, scenario, ign) {
  const sc = { ...DEFAULTS, ...scenario };
  const { cols, rows, cell } = g;
  const n = cols * rows;
  const phases = [spreadField(g, terr, sc, sc.windMph), spreadField(g, terr, sc, sc.windMph * sc.easeFactor)];
  const arrival = new Float32Array(n).fill(Infinity);
  const lit = new Uint8Array(n), kind = new Uint8Array(n), done = new Uint8Array(n);
  const from = new Int32Array(n).fill(-1);
  const heap = new Heap(1 << 16);
  const start = ign.j * cols + ign.i;
  // light the nearest burnable cell to the documented origin
  let s0 = start;
  if (!(phases[0].head[s0] > 0)) {
    let best = Infinity;
    for (let dj = -6; dj <= 6; dj += 1) for (let di = -6; di <= 6; di += 1) {
      const i = ign.i + di, j = ign.j + dj;
      if (i < 0 || j < 0 || i >= cols || j >= rows) continue;
      const k = j * cols + i, d = di * di + dj * dj;
      if (phases[0].head[k] > 0 && d < best) { best = d; s0 = k; }
    }
  }
  arrival[s0] = 0;
  heap.push(0, s0);
  const dirTo = ((sc.windFrom + 180) * Math.PI) / 180;
  const pIgn = Math.pow(Math.max(0, 1 - sc.d1 / 0.25), 1.5);   // chance that an ember landing on fuel starts a fire
  const spots = [];
  let burned = 0;
  const rateAt = (P, k, nx, ny) => { const c = nx * P.hx[k] + ny * P.hy[k], e = P.ecc[k]; return (P.head[k] * (1 - e)) / (1 - e * c); };

  while (heap.n > 0) {
    const k = heap.pop(), t = heap.topT;
    if (done[k] || t > arrival[k]) continue;
    if (t > sc.durationMin) break;
    done[k] = 1; burned += 1;
    const ph = t < sc.easeAtMin ? 0 : 1, P = phases[ph];
    kind[k] = P.kind[k];
    const i = k % cols, j = (k - i) / cols;

    for (let s = 0; s < 16; s += 1) {
      const st = STEPS[s], i2 = i + st.dx, j2 = j + st.dy;
      if (i2 < 0 || j2 < 0 || i2 >= cols || j2 >= rows) continue;
      const k2 = j2 * cols + i2;
      if (done[k2] || !(P.head[k2] > 0)) continue;
      if (st.a && !(P.head[(j + st.a[1]) * cols + i + st.a[0]] > 0) && !(P.head[(j + st.b[1]) * cols + i + st.b[0]] > 0)) continue;
      const r = 0.5 * (rateAt(P, k, st.nx, st.ny) + rateAt(P, k2, st.nx, st.ny));
      const t2 = t + (st.d * cell) / r;
      if (t2 < arrival[k2]) { arrival[k2] = t2; lit[k2] = 0; from[k2] = k; heap.push(t2, k2); }
    }

    // spotting: a torching or crowning cell may throw one ember
    if (P.kind[k] >= 2 && sc.spotProb > 0) {
      const rnd = hash(k, sc.seed);
      if (rnd() < sc.spotProb * pIgn) {
        const zf = Math.min(1, Math.max(0, (g.elev[k] - sc.valleyLowM) / (sc.valleyHighM - sc.valleyLowM)));
        const wind = (ph === 0 ? sc.windMph : sc.windMph * sc.easeFactor) * (sc.valleyFactor + (1 - sc.valleyFactor) * zf);
        const med = sc.spotMedianM * (wind / sc.spotRefMph);
        const z = Math.sqrt(-2 * Math.log(Math.max(1e-12, rnd()))) * Math.cos(2 * Math.PI * rnd());
        const z2 = Math.sqrt(-2 * Math.log(Math.max(1e-12, rnd()))) * Math.cos(2 * Math.PI * rnd());
        const dist = med * Math.exp(sc.spotSigma * z);
        const a = dirTo + (z2 * sc.spotLateralDeg * Math.PI) / 180;
        const i2 = Math.round(i + (dist * Math.sin(a)) / cell), j2 = Math.round(j + (dist * Math.cos(a)) / cell);
        if (i2 >= 0 && j2 >= 0 && i2 < cols && j2 < rows) {
          const k2 = j2 * cols + i2;
          if (!done[k2] && P.head[k2] > 0) {
            const t2 = t + dist / (0.7 * wind * 26.8224) + sc.spotDelayMin;     // flight at 70% of the wind, then set-up
            if (t2 < arrival[k2]) { arrival[k2] = t2; lit[k2] = 1; from[k2] = k; heap.push(t2, k2); }
          }
        }
      }
    }
  }
  // cells still queued when the run ended did not burn
  for (let k = 0; k < n; k += 1) if (!done[k]) { arrival[k] = Infinity; lit[k] = 0; }
  for (let k = 0; k < n; k += 1) {
    if (lit[k] === 1 && from[k] >= 0) {
      const a = from[k];
      spots.push(a % cols, Math.floor(a / cols), k % cols, Math.floor(k / cols), arrival[a], arrival[k]);
    }
  }
  return { arrival, kind, lit, spots: new Float32Array(spots), burned, start: s0, phases };
}

/** Burned area in km2 at each of the given times (minutes). */
export function areaSeries(arrival, cellM, times) {
  const sorted = Float32Array.from(arrival).filter((v) => Number.isFinite(v)).sort();
  const a = (cellM * cellM) / 1e6;
  let p = 0;
  return times.map((t) => { while (p < sorted.length && sorted[p] <= t) p += 1; return p * a; });
}

/**
 * Fit of a run to the record: burned area and overlap against each dated perimeter, and arrival times at the
 * documented places. observed: uint8 stage per cell; stages: [{ stage, minutes, acres }].
 */
export function fit(run, g, observed, stages, probes) {
  const { arrival } = run;
  const n = g.cols * g.rows, km2 = (g.cell * g.cell) / 1e6;
  const out = { stages: [], probes: [] };
  for (const s of stages) {
    let inter = 0, model = 0, obs = 0;
    for (let k = 0; k < n; k += 1) {
      const m = arrival[k] <= s.minutes, o = observed[k] > 0 && observed[k] <= s.stage;
      if (m) model += 1;
      if (o) obs += 1;
      if (m && o) inter += 1;
    }
    out.stages.push({ label: s.label, minutes: s.minutes, observedKm2: obs * km2, modelKm2: model * km2,
      sorensen: (2 * inter) / Math.max(1, model + obs), inside: inter / Math.max(1, model), reached: inter / Math.max(1, obs) });
  }
  for (const p of probes) {
    const ts = [];
    const r = Math.round(p.radiusM / g.cell);
    for (let dj = -r; dj <= r; dj += 1) for (let di = -r; di <= r; di += 1) {
      if (di * di + dj * dj > r * r) continue;
      const i = p.i + di, j = p.j + dj;
      if (i < 0 || j < 0 || i >= g.cols || j >= g.rows) continue;
      const k = j * g.cols + i;
      if (g.fuel[k] > 100) ts.push(arrival[k]);
    }
    ts.sort((a, b) => a - b);
    out.probes.push({ name: p.name, first: ts[0], tenth: ts[Math.floor(ts.length * 0.1)], median: ts[Math.floor(ts.length * 0.5)] });
  }
  return out;
}
