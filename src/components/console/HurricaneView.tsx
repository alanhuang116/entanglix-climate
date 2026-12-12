"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { clamp, int, interp, MS_TO_MPH, saffir, usd } from "@/lib/format";
import { stormAt, windAt, type TrackPoint } from "@/lib/holland";
import { MetricRow, Skeleton, Tag, Transport, useJson, type Metric } from "./parts";

/** public/data/hero/hurricane.json, written by tools/build_hero_hurricane.py from the fitted fragility model. */
type HurricaneData = {
  event: string;
  bbox: [number, number, number, number];
  track: TrackPoint[];
  cells: { deg: number; fields: string[]; rows: number[][] };
  series: { t_h: number[]; vmax_ms: number[]; n_hurr: number[]; exp_damaged: number[]; exp_destroyed: number[]; value_hurr_musd?: number[] };
  coast: { land: number[][][]; borders: number[][][]; water?: number[][][] };
  places?: { name: string; lat: number; lon: number }[];
  totals: { n: number; value_musd?: number };
};

const T0 = -12;
const T1 = 10;
const HOURS_PER_SECOND = 1.15;
const N_PARTICLES = 1100;
const SEA = "#060a13";
const LAND = "#161f2e";

/** Sequential ramp in the hurricane hue for the expected share of buildings damaged. */
function damageColor(p: number, alpha: number): string {
  const t = clamp(p / 0.6, 0, 1);
  const stops = [
    [58, 52, 122],
    [142, 132, 255],
    [243, 233, 255],
  ];
  const k = t * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(k));
  const f = k - i;
  const c = stops[i].map((v, j) => Math.round(v + (stops[i + 1][j] - v) * f));
  return `rgba(${c[0]},${c[1]},${c[2]},${alpha.toFixed(3)})`;
}

function clockLabel(t: number): string {
  const a = Math.abs(t);
  const h = Math.floor(a);
  const m = Math.round((a - h) * 60);
  return `T${t < 0 ? "−" : "+"}${String(h).padStart(2, "0")}:${String(m === 60 ? 59 : m).padStart(2, "0")}`;
}

export default function HurricaneView({ active }: { active: boolean }) {
  const data = useJson<HurricaneData>("data/hero/hurricane.json");
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const tRef = useRef(T0);
  const playRef = useRef(true);
  const [t, setT] = useState(T0);
  const [playing, setPlaying] = useState(true);

  useEffect(() => {
    playRef.current = playing;
  }, [playing]);

  useEffect(() => {
    const cv = canvas.current;
    if (!data || !cv || !active) return;
    const ctx = cv.getContext("2d");
    if (!ctx) return;

    const [w, s, e, n] = data.bbox;
    const kx = Math.cos((((s + n) / 2) * Math.PI) / 180);
    const f = data.cells.fields;
    const iLon = f.indexOf("lon");
    const iLat = f.indexOf("lat");
    const iN = f.indexOf("n");
    const iAny = f.indexOf("exp_any");
    const iTp = f.indexOf("t_peak_h");
    const cells = data.cells.rows;
    const mono = getComputedStyle(document.documentElement).getPropertyValue("--font-geist-mono") || "monospace";

    let W = 0;
    let H = 0;
    let dpr = 1;
    let scale = 1;
    let ox = 0;
    let oy = 0;
    const base = document.createElement("canvas");
    const trail = document.createElement("canvas");
    const X = (lon: number) => ox + (lon - w) * kx * scale;
    const Y = (lat: number) => oy + (n - lat) * scale;

    const drawBase = () => {
      const b = base.getContext("2d")!;
      b.setTransform(dpr, 0, 0, dpr, 0, 0);
      b.fillStyle = SEA;
      b.fillRect(0, 0, W, H);
      const trace = (ring: number[][]) => {
        b.beginPath();
        ring.forEach(([lo, la], i) => (i ? b.lineTo(X(lo), Y(la)) : b.moveTo(X(lo), Y(la))));
        b.closePath();
      };
      b.lineWidth = 1;
      b.strokeStyle = "rgba(196,210,238,0.42)";
      b.fillStyle = LAND;
      for (const ring of data.coast.land) {
        trace(ring);
        b.fill();
        b.stroke();
      }
      // bays and lakes are cut back out of the land
      b.fillStyle = SEA;
      for (const ring of data.coast.water ?? []) {
        trace(ring);
        b.fill();
        b.stroke();
      }
      b.strokeStyle = "rgba(255,255,255,0.16)";
      b.setLineDash([3, 4]);
      for (const line of data.coast.borders) {
        b.beginPath();
        line.forEach(([lo, la], i) => (i ? b.lineTo(X(lo), Y(la)) : b.moveTo(X(lo), Y(la))));
        b.stroke();
      }
      b.setLineDash([]);
    };

    const resize = () => {
      const r = cv.getBoundingClientRect();
      W = r.width;
      H = r.height;
      dpr = Math.min(2, window.devicePixelRatio || 1);
      for (const c of [cv, base, trail]) {
        c.width = Math.round(W * dpr);
        c.height = Math.round(H * dpr);
      }
      // "cover" fit: fill the canvas, crop the longer side of the bbox
      scale = Math.max(W / ((e - w) * kx), H / (n - s));
      ox = (W - (e - w) * kx * scale) / 2;
      oy = (H - (n - s) * scale) / 2;
      drawBase();
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(cv);

    // particles live in lon / lat and are advected by the model wind
    const px = new Float32Array(N_PARTICLES);
    const py = new Float32Array(N_PARTICLES);
    const age = new Float32Array(N_PARTICLES);
    const wv = { speed: 0, u: 0, v: 0 };
    const spawn = (i: number, st: ReturnType<typeof stormAt>) => {
      for (let k = 0; k < 6; k += 1) {
        const lo = w + Math.random() * (e - w);
        const la = s + Math.random() * (n - s);
        windAt(st, la, lo, wv);
        if (wv.speed > 6 + Math.random() * 30 || k === 5) {
          px[i] = lo;
          py[i] = la;
          break;
        }
      }
      age[i] = 30 + Math.random() * 90;
    };
    const st0 = stormAt(data.track, tRef.current);
    for (let i = 0; i < N_PARTICLES; i += 1) spawn(i, st0);

    let raf = 0;
    let last = performance.now();
    let hold = 0;
    let uiTick = 0;
    const cellW = data.cells.deg;

    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (playRef.current) {
        if (tRef.current >= T1) {
          hold += dt;
          if (hold > 1.6) {
            hold = 0;
            tRef.current = T0;
            trail.getContext("2d")!.clearRect(0, 0, trail.width, trail.height);
          }
        } else {
          tRef.current = Math.min(T1, tRef.current + dt * HOURS_PER_SECOND);
        }
      }
      const tt = tRef.current;
      const st = stormAt(data.track, tt);

      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(base, 0, 0);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // exposure and expected damage: a cell resolves as the peak wind passes over it
      const cw = Math.max(1.5, cellW * kx * scale);
      const ch = Math.max(1.5, cellW * scale);
      for (let i = 0; i < cells.length; i += 1) {
        const c = cells[i];
        const x = X(c[iLon]) - cw / 2;
        const y = Y(c[iLat]) - ch / 2;
        if (x < -cw || y < -ch || x > W || y > H) continue;
        const k = clamp((tt - (c[iTp] - 1.5)) / 1.5, 0, 1);
        if (k <= 0) {
          ctx.fillStyle = "rgba(170,186,218,0.2)";
        } else {
          const dens = clamp(0.45 + 0.18 * Math.log10(c[iN]), 0.45, 1);
          ctx.fillStyle = damageColor(c[iAny] / c[iN], (0.2 + 0.75 * k) * dens);
        }
        ctx.fillRect(x, y, cw, ch);
      }

      // wind: fade the trails, then extend each streak along the flow
      const tc = trail.getContext("2d")!;
      tc.setTransform(dpr, 0, 0, dpr, 0, 0);
      tc.globalCompositeOperation = "destination-out";
      tc.fillStyle = "rgba(0,0,0,0.13)";
      tc.fillRect(0, 0, W, H);
      tc.globalCompositeOperation = "lighter";
      tc.lineWidth = 1;
      const step = 0.00042 * (dt / 0.0167);
      for (let i = 0; i < N_PARTICLES; i += 1) {
        windAt(st, py[i], px[i], wv);
        const x0 = X(px[i]);
        const y0 = Y(py[i]);
        px[i] += (wv.u * wv.speed * step) / kx;
        py[i] += wv.v * wv.speed * step;
        age[i] -= 1;
        const a = clamp((wv.speed - 14) / 42, 0, 1);
        if (a > 0.02) {
          tc.strokeStyle = `rgba(214,208,255,${(0.05 + 0.5 * a * a).toFixed(3)})`;
          tc.beginPath();
          tc.moveTo(x0, y0);
          tc.lineTo(X(px[i]), Y(py[i]));
          tc.stroke();
        }
        if (age[i] <= 0 || wv.speed < 4 || px[i] < w || px[i] > e || py[i] < s || py[i] > n) spawn(i, st);
      }
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(trail, 0, 0);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // track: travelled part solid, the rest dotted
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = "rgba(255,255,255,0.8)";
      ctx.beginPath();
      let started = false;
      for (const p of data.track) {
        if (p.t_h > tt) break;
        if (started) ctx.lineTo(X(p.lon), Y(p.lat));
        else ctx.moveTo(X(p.lon), Y(p.lat));
        started = true;
      }
      if (started) ctx.lineTo(X(st.lon), Y(st.lat));
      ctx.stroke();
      ctx.strokeStyle = "rgba(255,255,255,0.3)";
      ctx.setLineDash([2, 5]);
      ctx.beginPath();
      ctx.moveTo(X(st.lon), Y(st.lat));
      for (const p of data.track) if (p.t_h > tt) ctx.lineTo(X(p.lon), Y(p.lat));
      ctx.stroke();
      ctx.setLineDash([]);

      // eye: radius of maximum wind
      const ex = X(st.lon);
      const ey = Y(st.lat);
      const rr = Math.max(5, (st.rm / 111.32) * scale);
      ctx.strokeStyle = "rgba(255,255,255,0.95)";
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.arc(ex, ey, rr, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = "#fff";
      ctx.beginPath();
      ctx.arc(ex, ey, 2, 0, Math.PI * 2);
      ctx.fill();

      // place names
      ctx.font = `500 10px ${mono}`;
      ctx.textBaseline = "middle";
      for (const { name, lon: lo, lat: la } of data.places ?? []) {
        const x = X(lo);
        const y = Y(la);
        if (x < 8 || y < 34 || x > W - 86 || y > H - 34) continue;
        ctx.fillStyle = "rgba(255,255,255,0.85)";
        ctx.beginPath();
        ctx.arc(x, y, 1.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "rgba(255,255,255,0.62)";
        ctx.fillText(name.toUpperCase(), x + 6, y);
      }

      uiTick += 1;
      if (uiTick % 3 === 0) setT(tt);
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [data, active]);

  const metrics: Metric[] = useMemo(() => {
    const sr = data?.series;
    if (!sr) {
      return ["Max wind", "Exposure", "Expected damaged", "Severe damage"].map((label) => ({ label, value: "–" }));
    }
    const v = interp(sr.t_h, sr.vmax_ms, t);
    const cat = saffir(v);
    return [
      { label: "Max wind", value: `${Math.round(v * MS_TO_MPH)} mph`, sub: cat ? `Category ${cat}, 1-minute sustained` : "below hurricane force" },
      data.totals.value_musd
        ? { label: "Exposure", value: usd(data.totals.value_musd * 1e6), sub: `structure value, ${int(data.totals.n)} buildings` }
        : { label: "Exposure", value: int(data.totals.n), sub: "buildings in the assessed footprint" },
      { label: "Expected damaged", value: int(interp(sr.t_h, sr.exp_damaged, t)), sub: "buildings, any FEMA damage level", tone: "accent" },
      { label: "Severe damage", value: int(interp(sr.t_h, sr.exp_destroyed, t)), sub: "major or destroyed, expected", tone: "loss" },
    ];
  }, [data, t]);

  return (
    <>
      <div className="relative aspect-[16/9] w-full overflow-hidden bg-[#070a10]">
        <canvas ref={canvas} className="absolute inset-0 h-full w-full" aria-label="Hurricane Michael wind field replay over the Florida Panhandle" />
        {!data && <Skeleton label={data === undefined ? "Replay unavailable" : "Loading replay"} />}
        <div className="absolute left-3 top-3 flex flex-wrap gap-1.5">
          <Tag>
            <span className="dot dot-live" /> Hurricane Michael · replay
          </Tag>
          <Tag className="hidden sm:inline-flex">Florida Panhandle · 10 Oct 2018</Tag>
        </div>
        <div className="absolute bottom-3 left-3 flex items-center gap-2">
          <Tag>
            <span className="inline-block h-2 w-10 rounded-sm" style={{ background: "linear-gradient(90deg,#3a347a,#8e84ff,#f3e9ff)" }} />
            share of buildings damaged
          </Tag>
        </div>
        <div className="absolute bottom-3 right-3">
          <Tag>Wind field on the NOAA best track</Tag>
        </div>
      </div>
      <MetricRow metrics={metrics} />
      <Transport
        playing={playing}
        onToggle={() => setPlaying((p) => !p)}
        value={t - T0}
        max={T1 - T0}
        onSeek={(v) => {
          tRef.current = T0 + v;
          setT(T0 + v);
        }}
        left={clockLabel(t)}
        right="hours from landfall"
      />
    </>
  );
}
