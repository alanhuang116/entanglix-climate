/**
 * Parametric hurricane wind field along a best track: the same formula as the hurricane product
 * (hurricanevuln/windfield.py). A Holland (1980) radial profile is scaled so that its peak equals the
 * best-track intensity, plus half the forward speed on the right of the motion:
 *
 *   V(r, phi) = (Vsym + 0.5 Vt cos(phi - heading - 90 deg)) * S(r)
 *   S(r)      = sqrt((Rm / r)^B * exp(1 - (Rm / r)^B))
 *   Vsym      = max(Vmax - 0.5 Vt, 0),   B = clip(1.881 - 0.00557 Rm - 0.01097 |lat|, 0.8, 2.2)
 *
 * The result is the 1-minute sustained wind at 10 m in open terrain (m/s).
 * The product models wind speed only; the direction returned here (cyclonic flow with a 20 degree inflow)
 * is used to draw the flow and is not a product output.
 */

export type TrackPoint = { t_h: number; lat: number; lon: number; vmax_ms: number; rmw_km: number };

export type StormState = {
  lat: number;
  lon: number;
  vmax: number; // m/s
  rm: number; // km
  b: number;
  vt: number; // forward speed, m/s
  heading: number; // radians from north, clockwise
};

const R_EARTH = 6371.0;
const RAD = Math.PI / 180;
const INFLOW = 20 * RAD;

function lerpTrack(track: readonly TrackPoint[], t: number): TrackPoint {
  const n = track.length;
  if (t <= track[0].t_h) return track[0];
  if (t >= track[n - 1].t_h) return track[n - 1];
  let i = 0;
  while (i < n - 2 && track[i + 1].t_h <= t) i += 1;
  const a = track[i];
  const b = track[i + 1];
  const f = (t - a.t_h) / (b.t_h - a.t_h || 1);
  return {
    t_h: t,
    lat: a.lat + (b.lat - a.lat) * f,
    lon: a.lon + (b.lon - a.lon) * f,
    vmax_ms: a.vmax_ms + (b.vmax_ms - a.vmax_ms) * f,
    rmw_km: a.rmw_km + (b.rmw_km - a.rmw_km) * f,
  };
}

/** Storm centre, intensity, size and motion at time t (hours on the track's own clock). */
export function stormAt(track: readonly TrackPoint[], t: number): StormState {
  const c = lerpTrack(track, t);
  const h = 0.25; // hours: same 15-minute step as the product's interpolated track
  const p0 = lerpTrack(track, t - h);
  const p1 = lerpTrack(track, t + h);
  const dtS = (p1.t_h - p0.t_h) * 3600 || 1;
  const dy = (p1.lat - p0.lat) * RAD * R_EARTH;
  const dx = (p1.lon - p0.lon) * RAD * R_EARTH * Math.cos(c.lat * RAD);
  const rm = c.rmw_km;
  return {
    lat: c.lat,
    lon: c.lon,
    vmax: c.vmax_ms,
    rm,
    b: Math.min(2.2, Math.max(0.8, 1.881 - 0.00557 * rm - 0.01097 * Math.abs(c.lat))),
    vt: (Math.hypot(dx, dy) * 1000) / dtS,
    heading: Math.atan2(dx, dy),
  };
}

/** Wind at a site for a storm state: speed in m/s and eastward / northward unit components of the flow. */
export function windAt(s: StormState, lat: number, lon: number, out: { speed: number; u: number; v: number }) {
  const dy = (lat - s.lat) * RAD * R_EARTH;
  const dx = (lon - s.lon) * RAD * R_EARTH * Math.cos(s.lat * RAD);
  const r = Math.max(Math.hypot(dx, dy), 0.5);
  const phi = Math.atan2(dx, dy);
  const x = Math.pow(s.rm / r, s.b);
  const shape = Math.sqrt(x * Math.exp(1 - x));
  const vsym = Math.max(s.vmax - 0.5 * s.vt, 0);
  const speed = Math.max(0, (vsym + 0.5 * s.vt * Math.cos(phi - s.heading - Math.PI / 2)) * shape);
  // counter-clockwise tangent, turned toward the centre by the inflow angle
  const rx = dx / r;
  const ry = dy / r;
  out.speed = speed;
  out.u = -ry * Math.cos(INFLOW) - rx * Math.sin(INFLOW);
  out.v = rx * Math.cos(INFLOW) - ry * Math.sin(INFLOW);
  return out;
}
