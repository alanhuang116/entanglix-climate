"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { clamp, int, lerp, pct } from "@/lib/format";
import { asset } from "@/lib/site";
import { MetricRow, Skeleton, Tag, useJson, type Metric } from "./parts";

/** public/data/hero/wildfire.json, written by tools/build_hero_wildfire.py from the fitted wildfire model. */
type WildfireData = {
  event: string;
  place: string;
  bbox: [number, number, number, number];
  grid: { cell_m: number; cell_deg_lon?: number; cell_deg_lat?: number };
  cells: { fields: string[]; rows: number[][] };
  totals: { n: number; obs_destroyed: number; exp_base: number; exp_hardened: number };
  hillshade: { file: string; bbox: [number, number, number, number] };
  perimeter?: number[][][];
};

/** Sequential ramp for the share of structures destroyed: standing (slate) to lost (ember). */
const RAMP: [number, number, number][] = [
  [92, 108, 128],
  [140, 86, 58],
  [217, 84, 30],
  [255, 138, 61],
  [255, 221, 150],
];
function fireColor(p: number, alpha: number): string {
  const k = clamp(p, 0, 1) * (RAMP.length - 1);
  const i = Math.min(RAMP.length - 2, Math.floor(k));
  const f = k - i;
  const c = RAMP[i].map((v, j) => Math.round(v + (RAMP[i + 1][j] - v) * f));
  return `rgba(${c[0]},${c[1]},${c[2]},${alpha})`;
}

type Mode = "observed" | "model";

export default function WildfireView({ active }: { active: boolean }) {
  const data = useJson<WildfireData>("data/hero/wildfire.json");
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const img = useRef<HTMLImageElement | null>(null);
  const [mode, setMode] = useState<Mode>("model");
  const [share, setShare] = useState(0);
  const [touched, setTouched] = useState(false);
  const [imgReady, setImgReady] = useState(false);

  // terrain backdrop
  useEffect(() => {
    if (!data) return;
    const im = new Image();
    im.onload = () => {
      img.current = im;
      setImgReady(true);
    };
    im.src = asset(data.hillshade.file);
  }, [data]);

  // until the visitor takes the slider, sweep it slowly so the map shows what hardening changes
  useEffect(() => {
    if (!active || touched || !data || mode !== "model") return;
    let raf = 0;
    const t0 = performance.now();
    const tick = (now: number) => {
      const ph = ((now - t0) / 1000 / 11) % 1;
      setShare(0.5 - 0.5 * Math.cos(ph * Math.PI * 2));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [active, touched, data, mode]);

  useEffect(() => {
    const cv = canvas.current;
    if (!cv || !data) return;
    const ctx = cv.getContext("2d");
    if (!ctx) return;
    const draw = () => {
      const r = cv.getBoundingClientRect();
      const W = r.width;
      const H = r.height;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      if (cv.width !== Math.round(W * dpr)) {
        cv.width = Math.round(W * dpr);
        cv.height = Math.round(H * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const [w, s, e, n] = data.bbox;
      const kx = Math.cos((((s + n) / 2) * Math.PI) / 180);
      const scale = Math.max(W / ((e - w) * kx), H / (n - s));
      const ox = (W - (e - w) * kx * scale) / 2;
      const oy = (H - (n - s) * scale) / 2;
      const X = (lon: number) => ox + (lon - w) * kx * scale;
      const Y = (lat: number) => oy + (n - lat) * scale;

      ctx.fillStyle = "#0a0d13";
      ctx.fillRect(0, 0, W, H);
      if (img.current) {
        const [hw, hs, he, hn] = data.hillshade.bbox;
        ctx.globalAlpha = 0.95;
        ctx.drawImage(img.current, X(hw), Y(hn), X(he) - X(hw), Y(hs) - Y(hn));
        ctx.globalAlpha = 1;
      }
      if (data.perimeter) {
        ctx.strokeStyle = "rgba(255,180,120,0.5)";
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 4]);
        for (const ring of data.perimeter) {
          ctx.beginPath();
          ring.forEach(([lo, la], i) => (i ? ctx.lineTo(X(lo), Y(la)) : ctx.moveTo(X(lo), Y(la))));
          ctx.stroke();
        }
        ctx.setLineDash([]);
      }

      const f = data.cells.fields;
      const iLon = f.indexOf("lon");
      const iLat = f.indexOf("lat");
      const iN = f.indexOf("n");
      const iObs = f.indexOf("obs_destroyed");
      const iBase = f.indexOf("exp_base");
      const iHard = f.indexOf("exp_hardened");
      // cells are rectangles in longitude / latitude (the grid of the published product)
      const midLat = (s + n) / 2;
      const ch = (data.grid.cell_deg_lat ?? data.grid.cell_m / 111320) * scale;
      const cw = (data.grid.cell_deg_lon ?? data.grid.cell_m / (111320 * Math.cos((midLat * Math.PI) / 180))) * kx * scale;
      const gap = Math.min(1, cw * 0.12);
      for (const c of data.cells.rows) {
        const p = mode === "observed" ? c[iObs] / c[iN] : lerp(c[iBase], c[iHard], share) / c[iN];
        ctx.fillStyle = fireColor(p, 0.9);
        ctx.fillRect(X(c[iLon]) - cw / 2 + gap / 2, Y(c[iLat]) - ch / 2 + gap / 2, cw - gap, ch - gap);
      }
    };
    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(cv);
    return () => ro.disconnect();
  }, [data, mode, share, imgReady]);

  const metrics: Metric[] = useMemo(() => {
    const t = data?.totals;
    if (!t) return ["Inspected", "Observed destroyed", "Modelled destroyed", "Avoided"].map((label) => ({ label, value: "–" }));
    const exp = lerp(t.exp_base, t.exp_hardened, mode === "model" ? share : 0);
    const avoided = t.exp_base - exp;
    return [
      { label: "Inspected", value: int(t.n), sub: "structures, CAL FIRE inspections" },
      { label: "Observed destroyed", value: int(t.obs_destroyed), sub: `${pct(t.obs_destroyed / t.n)} of inspected` },
      {
        label: "Modelled destroyed",
        value: int(exp),
        sub: mode === "model" && share > 0.005 ? `with ${pct(share)} of homes hardened` : "homes as built",
        tone: "loss",
      },
      { label: "Avoided", value: int(avoided), sub: `${pct(avoided / t.exp_base)} fewer structures lost`, tone: "gain" },
    ];
  }, [data, mode, share]);

  const fill = `${(share * 100).toFixed(1)}%`;
  return (
    <>
      <div className="relative aspect-[16/9] w-full overflow-hidden bg-[#070a10]">
        <canvas ref={canvas} className="absolute inset-0 h-full w-full" aria-label="Camp Fire: share of structures destroyed by 250 metre cell, Paradise, California" />
        {!data && <Skeleton label={data === undefined ? "Map unavailable" : "Loading map"} />}
        <div className="absolute left-3 top-3 flex flex-wrap gap-1.5">
          <Tag>
            <span className="dot" /> Camp Fire · 8 Nov 2018
          </Tag>
          <Tag className="hidden sm:inline-flex">Paradise, California</Tag>
        </div>
        <div className="absolute right-3 top-3 flex rounded-lg border border-white/12 bg-black/55 p-0.5 backdrop-blur-md">
          {(["observed", "model"] as Mode[]).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => {
                setMode(m);
                if (m === "observed") setTouched(true);
              }}
              aria-pressed={mode === m}
              className={`mono rounded-md px-2.5 py-1 text-[10.5px] tracking-[0.04em] transition ${
                mode === m ? "bg-white/15 text-white" : "text-white/55 hover:text-white"
              }`}
            >
              {m === "observed" ? "Observed" : "Model"}
            </button>
          ))}
        </div>
        <div className="absolute bottom-3 left-3">
          <Tag>
            <span className="inline-block h-2 w-10 rounded-sm" style={{ background: "linear-gradient(90deg,#5c6c80,#d9541e,#ffdd96)" }} />
            share of structures destroyed · 250 m cells
          </Tag>
        </div>
      </div>
      <MetricRow metrics={metrics} />
      <div className="flex items-center gap-3.5 border-t border-white/[0.08] px-4 py-2.5 sm:px-[18px]">
        <div className="mono w-[124px] shrink-0 text-[11.5px] text-white/85">
          Homes hardened <span className="num text-white">{pct(mode === "model" ? share : 0)}</span>
        </div>
        <input
          type="range"
          className="range"
          min={0}
          max={1}
          step={0.01}
          value={mode === "model" ? share : 0}
          onChange={(e) => {
            setTouched(true);
            setMode("model");
            setShare(+e.target.value);
          }}
          style={{ ["--fill" as string]: mode === "model" ? fill : "0%" }}
          aria-label="Share of homes hardened"
        />
        <div className="mono hidden shrink-0 text-[11px] text-white/45 sm:block">supported credits only</div>
      </div>
    </>
  );
}
