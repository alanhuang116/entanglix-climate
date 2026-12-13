// Parametric hurricane wind field along the NOAA best track: the formula of the hurricane product
// (hurricanevuln/windfield.py). A Holland (1980) radial profile is scaled so that its peak equals the
// best-track intensity, plus half the forward speed on the right of the motion:
//
//   V(r, phi) = (Vsym + 0.5 Vt cos(phi - heading - 90 deg)) * S(r)
//   S(r)      = sqrt((Rm / r)^B * exp(1 - (Rm / r)^B))
//   Vsym      = max(Vmax - 0.5 Vt, 0),   B = clip(1.881 - 0.00557 Rm - 0.01097 |lat|, 0.8, 2.2)
//
// The result is the 1-minute sustained wind at 10 m in open terrain, in m/s. The product models speed only.
// The direction returned by windAt (cyclonic flow turned 20 degrees towards the centre) is used to draw the
// flow and is not a product output.

const RAD = Math.PI / 180;
export const MS_TO_MPH = 2.236936;
export const KT = 0.514444;

/** Saffir-Simpson category from 1-minute sustained wind in m/s (0 = below hurricane force). */
export function saffir(ms) {
  const kt = ms / KT;
  return kt >= 137 ? 5 : kt >= 113 ? 4 : kt >= 96 ? 3 : kt >= 83 ? 2 : kt >= 64 ? 1 : 0;
}

/**
 * The steps of the track for a scenario. base: meta.track (15-minute steps with the product's own per-step
 * quantities). sc: { shiftKm, intensity, size, speed }.
 *   shiftKm    the whole track moved sideways, at right angles to its heading at landfall (positive = to the right
 *              of the motion, which is east along this coast)
 *   intensity  factor on the maximum wind at every step
 *   size       factor on the radius of maximum wind; B is recomputed from it with the product's formula
 *   speed      factor on the forward speed; the storm follows the same path and passes each point sooner
 * With all four at their neutral values the steps are the product's, unchanged.
 */
export function makeSteps(meta, sc) {
  const W = meta.wind, R = W.R_km, bv = W.b_vickery;
  const land = meta.track.reduce((a, p) => (Math.abs(p.t_h) < Math.abs(a.t_h) ? p : a), meta.track[0]);
  const bearing = (land.heading_deg + 90) * RAD;
  const dy = sc.shiftKm * Math.cos(bearing), dx = sc.shiftKm * Math.sin(bearing);
  const neutralSize = Math.abs(sc.size - 1) < 1e-9;
  return meta.track.map(p => {
    const lat = p.lat + (dy / R) / RAD;
    const lon = p.lon + (dx / (R * Math.cos(p.lat * RAD))) / RAD;
    const vmax = p.vmax_ms * sc.intensity, vt = p.vt_ms * sc.speed, rm = p.rmw_km * sc.size;
    const b = neutralSize && sc.shiftKm === 0 ? p.b : Math.min(bv[4], Math.max(bv[3], bv[0] - bv[1] * rm - bv[2] * Math.abs(lat)));
    return { tau: p.t_h, clock: p.t_h / sc.speed, lat, lon, vmax, vt, rm, b, heading: p.heading_deg * RAD,
      clat: lat * RAD, clon: lon * RAD, cosl: Math.cos(lat * RAD), vsym: Math.max(vmax - W.asym * vt, 0), R, rmin: W.r_min_km, asym: W.asym };
  });
}

/** Sustained wind in m/s at a site for one step: the product's formula. */
export function speedAt(s, latRad, lonRad) {
  const dy = (latRad - s.clat) * s.R;
  const dx = (lonRad - s.clon) * s.R * s.cosl;
  const r = Math.max(Math.hypot(dx, dy), s.rmin);
  const phi = Math.atan2(dx, dy);
  const x = Math.pow(s.rm / r, s.b);
  return (s.vsym + s.asym * s.vt * Math.cos(phi - s.heading - Math.PI / 2)) * Math.sqrt(x * Math.exp(1 - x));
}

/** The storm between two steps, for drawing: centre, size and motion interpolated linearly. */
export function stateAt(steps, tau) {
  const n = steps.length;
  if (tau <= steps[0].tau) return steps[0];
  if (tau >= steps[n - 1].tau) return steps[n - 1];
  let i = Math.min(n - 2, Math.max(0, Math.floor((tau - steps[0].tau) / (steps[1].tau - steps[0].tau))));
  while (i < n - 2 && steps[i + 1].tau <= tau) i++;
  while (i > 0 && steps[i].tau > tau) i--;
  const a = steps[i], b = steps[i + 1], f = (tau - a.tau) / (b.tau - a.tau || 1), L = (k) => a[k] + (b[k] - a[k]) * f;
  let dh = b.heading - a.heading;
  if (dh > Math.PI) dh -= 2 * Math.PI; else if (dh < -Math.PI) dh += 2 * Math.PI;
  const lat = L('lat'), lon = L('lon'), vmax = L('vmax'), vt = L('vt');
  return { tau, clock: L('clock'), lat, lon, vmax, vt, rm: L('rm'), b: L('b'), heading: a.heading + dh * f,
    clat: lat * RAD, clon: lon * RAD, cosl: Math.cos(lat * RAD), vsym: Math.max(vmax - a.asym * vt, 0), R: a.R, rmin: a.rmin, asym: a.asym };
}

const INFLOW_COS = Math.cos(20 * RAD), INFLOW_SIN = Math.sin(20 * RAD);

/** Speed in m/s and the eastward / northward unit components of the flow (display convention) at a site. */
export function windAt(s, lat, lon, out) {
  const dy = (lat * RAD - s.clat) * s.R;
  const dx = (lon * RAD - s.clon) * s.R * s.cosl;
  const r = Math.max(Math.hypot(dx, dy), s.rmin);
  const phi = Math.atan2(dx, dy);
  const x = Math.pow(s.rm / r, s.b);
  out.speed = Math.max(0, (s.vsym + s.asym * s.vt * Math.cos(phi - s.heading - Math.PI / 2)) * Math.sqrt(x * Math.exp(1 - x)));
  const rx = dx / r, ry = dy / r;
  out.u = -ry * INFLOW_COS - rx * INFLOW_SIN;
  out.v = rx * INFLOW_COS - ry * INFLOW_SIN;
  return out;
}
