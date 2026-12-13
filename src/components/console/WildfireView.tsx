"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { clamp, int, lerp, pct } from "@/lib/format";
import { asset, SITE } from "@/lib/site";
import { Panel, Skeleton, Tag, useJson, useOnScreen, type Metric } from "./parts";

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

/** Ramp for the share of structures destroyed: standing (neutral grey) through the wildfire hue to pale ember. */
const RAMP: [number, number, number][] = [
  [118, 117, 112],
  [146, 84, 48],
  [200, 114, 67],
  [223, 130, 62],
  [254, 208, 176],
];
function fireColor(p: number, alpha: number): string {
  const k = clamp(p, 0, 1) * (RAMP.length - 1);
  const i = Math.min(RAMP.length - 2, Math.floor(k));
  const f = k - i;
  const c = RAMP[i].map((v, j) => Math.round(v + (RAMP[i + 1][j] - v) * f));
  return `rgba(${c[0]},${c[1]},${c[2]},${alpha})`;
}

type Mode = "observed" | "model";

export default function WildfireView() {
  const data = useJson<WildfireData>("data/hero/wildfire.json");
  const [ref, active] = useOnScreen<HTMLElement>("120px");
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
    let n = 0;
    const t0 = performance.now();
    const tick = (now: number) => {
      n += 1;
      if (n % 2 === 0) {
        const ph = ((now - t0) / 1000 / 11) % 1;
        setShare(0.5 - 0.5 * Math.cos(ph * Math.PI * 2));
      }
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

      ctx.fillStyle = "#0b0b0b";
      ctx.fillRect(0, 0, W, H);
      if (img.current) {
        const [hw, hs, he, hn] = data.hillshade.bbox;
        // the hillshade is drawn in grey only, so the picture carries one hue: the fire
        ctx.filter = "grayscale(1)";
        ctx.globalAlpha = 0.9;
        ctx.drawImage(img.current, X(hw), Y(hn), X(he) - X(hw), Y(hs) - Y(hn));
        ctx.globalAlpha = 1;
        ctx.filter = "none";
      }
      if (data.perimeter) {
        ctx.strokeStyle = "rgba(245,244,240,0.5)";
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
        ctx.fillStyle = fireColor(p, 0.92);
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
      { label: "Inspected", value: int(t.n), sub: "structures, CAL FIRE" },
      { label: "Observed destroyed", value: int(t.obs_destroyed), sub: `${pct(t.obs_destroyed / t.n)} of inspected` },
      {
        label: "Modelled destroyed",
        value: int(exp),
        sub: mode === "model" && share > 0.005 ? `${pct(share)} of homes hardened` : "homes as built",
        tone: "loss",
      },
      { label: "Avoided", value: int(avoided), sub: `${pct(avoided / t.exp_base)} fewer lost`, tone: "gain" },
    ];
  }, [data, mode, share]);

  const fill = `${(share * 100).toFixed(1)}%`;
  return (
    <Panel
      innerRef={ref}
      peril="Wildfire"
      color="var(--wildfire)"
      event="Camp Fire · 8 Nov 2018"
      twin={{ name: "FireTwin", href: SITE.fireTwinUrl }}
      metrics={metrics}
      controls={
        <>
          <div className="mono w-[120px] shrink-0 whitespace-nowrap text-[11px] text-fg-2">
            Hardened <span className="num text-fg">{pct(mode === "model" ? share : 0)}</span>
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
        </>
      }
    >
      <canvas ref={canvas} className="absolute inset-0 h-full w-full" aria-label="Camp Fire: share of structures destroyed by 250 metre cell, Paradise, California" />
      {!data && <Skeleton label={data === undefined ? "Map unavailable" : "Loading map"} />}
      <div className="absolute left-2.5 top-2.5">
        <Tag>Paradise, California</Tag>
      </div>
      <div className="absolute right-2.5 top-2.5 flex rounded-md border border-white/15 bg-[rgba(10,10,10,0.72)] p-0.5">
        {(["observed", "model"] as Mode[]).map((m) => (
          <button
            key={m}
            type="button"
            onClick={() => {
              setMode(m);
              if (m === "observed") setTouched(true);
            }}
            aria-pressed={mode === m}
            className={`mono rounded px-2 py-0.5 text-[10px] tracking-[0.04em] transition ${mode === m ? "bg-white/20 text-white" : "text-white/60 hover:text-white"}`}
          >
            {m === "observed" ? "Observed" : "Model"}
          </button>
        ))}
      </div>
      <div className="absolute bottom-2.5 left-2.5">
        <Tag>
          <span className="inline-block h-1.5 w-9 rounded-sm" style={{ background: "linear-gradient(90deg,#767570,#c87243,#fed0b0)" }} />
          share destroyed · 250 m cells
        </Tag>
      </div>
    </Panel>
  );
}
