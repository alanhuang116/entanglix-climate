"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { feature, mesh } from "topojson-client";
import type { GeometryCollection, Topology } from "topojson-specification";
import { int, usd } from "@/lib/format";
import { useJson } from "../console/parts";
import { useTheme } from "../Theme";
import { Key, useTip } from "../viz/tip";
import { BasisSwitch, Seg, setBasis, useBasis } from "./basis";
import { classOf, inBasis, METRICS, metricValue, nationRow, PERIL_LABEL, rowOf, SCENARIOS, valueOf, type Areas, type Basis, type Defence, type Metric, type PerilKey, type Row, type Scenario } from "./data";

/* The map is drawn on a canvas from boundaries that are already projected (975 x 610, Albers USA). */
const MAP_W = 975;
const MAP_H = 610;

type Shape = { id: string; path: Path2D; box: [number, number, number, number] };
type View = { k: number; x: number; y: number };

function shapeOf(id: string, geom: GeoJSON.Geometry): Shape {
  const path = new Path2D();
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  const polys = geom.type === "Polygon" ? [geom.coordinates] : geom.type === "MultiPolygon" ? geom.coordinates : [];
  for (const poly of polys) {
    for (const ring of poly) {
      ring.forEach(([x, y], i) => {
        if (i) path.lineTo(x, y);
        else path.moveTo(x, y);
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      });
      path.closePath();
    }
  }
  return { id, path, box: [x0, y0, x1, y1] };
}

function linesOf(geom: GeoJSON.MultiLineString): Path2D {
  const path = new Path2D();
  for (const line of geom.coordinates) line.forEach(([x, y], i) => (i ? path.lineTo(x, y) : path.moveTo(x, y)));
  return path;
}

const PERILS: PerilKey[] = ["combined", "fluvial", "pluvial", "coastal"];

/**
 * The tables behind the map. Losses to the structure alone come in their own files, fetched the first time they
 * are asked for; until both have arrived the map keeps showing structure and contents, labels included.
 */
function useAreas(): { basis: Basis; states: Areas | null | undefined; counties: Areas | null | undefined } {
  const want = useBasis();
  const [asked, setAsked] = useState(false);
  useEffect(() => {
    if (want === "structure") setAsked(true);
  }, [want]);
  const states = useJson<Areas>("data/flood/states.json");
  const counties = useJson<Areas>("data/flood/counties.json");
  const sStates = useJson<Areas>(asked ? "data/flood/states_structure.json" : null);
  const sCounties = useJson<Areas>(asked ? "data/flood/counties_structure.json" : null);
  const failed = sStates === undefined || sCounties === undefined;
  useEffect(() => {
    if (failed && want === "structure") setBasis("total");
  }, [failed, want]);
  return want === "structure" && sStates && sCounties ? { basis: "structure", states: sStates, counties: sCounties } : { basis: "total", states, counties };
}

/** Annual loss today, in 2030 and in 2060 under the two pathways. */
function Pathways({ row, peril, defence, scenario }: { row: Row; peril: PerilKey; defence: Defence; scenario: Scenario }) {
  const W = 300;
  const H = 132;
  const m = { l: 8, r: 8, t: 18, b: 22 };
  const pts = (ids: Scenario[]) => ids.map((id) => ({ id, year: SCENARIOS.find((s) => s.id === id)!.year, v: row.get("aal", id === "baseline" ? "fixed" : defence, id, peril) }));
  const hi = pts(["baseline", "ssp585_2030", "ssp585_2060"]);
  const lo = pts(["baseline", "ssp245_2030", "ssp245_2060"]);
  const all = [...hi, ...lo].map((p) => p.v);
  const max = Math.max(...all, 1);
  // lines need no zero baseline: the axis starts a little under the lowest value so the slope can be read
  const min = Math.min(...all) * 0.86;
  const x = (year: number) => m.l + ((year - 2020) / 40) * (W - m.l - m.r);
  const y = (v: number) => m.t + (1 - (v - min) / (max * 1.04 - min || 1)) * (H - m.t - m.b);
  const d = (ps: typeof hi) => ps.map((p, i) => `${i ? "L" : "M"}${x(p.year).toFixed(1)} ${y(p.v).toFixed(1)}`).join(" ");
  return (
    <div>
      <div className="mb-1 flex gap-4">
        <Key color="var(--flood)" line>
          SSP5-8.5
        </Key>
        <Key color="var(--fg-3)" line>
          SSP2-4.5
        </Key>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="chart w-full" role="img" aria-label="Average annual loss today, in 2030 and in 2060 under two warming pathways">
        <line x1={m.l} x2={W - m.r} y1={H - m.b} y2={H - m.b} className="grid" />
        {[2020, 2030, 2060].map((yr) => (
          <text key={yr} x={x(yr)} y={H - 6} textAnchor={yr === 2020 ? "start" : yr === 2060 ? "end" : "middle"} fontSize="10.5">
            {yr === 2020 ? "Today" : yr}
          </text>
        ))}
        <path d={d(lo)} fill="none" strokeWidth="2" strokeLinejoin="round" style={{ stroke: "var(--fg-3)" }} />
        <path d={d(hi)} fill="none" strokeWidth="2" strokeLinejoin="round" style={{ stroke: "var(--flood)" }} />
        {[...lo.slice(1), ...hi].map((p) => {
          const on = p.id === scenario;
          const blue = p.id.startsWith("ssp585") || p.id === "baseline";
          return (
            <g key={p.id}>
              <circle cx={x(p.year)} cy={y(p.v)} r={on ? 5.5 : 4} strokeWidth="2" style={{ fill: blue ? "var(--flood)" : "var(--fg-3)", stroke: "var(--panel)" }} />
              {(on || p.id === "ssp585_2060") && (
                <text x={x(p.year)} y={y(p.v) - 9} textAnchor={p.year === 2020 ? "start" : p.year === 2060 ? "end" : "middle"} fontSize="11" style={{ fill: "var(--fg)", fontWeight: 500 }}>
                  {usd(p.v)}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

/** The three flood sources as parts of one bar. They overlap, so the bar is scaled to their sum. */
function PerilBar({ row, defence, scenario }: { row: Row; defence: Defence; scenario: Scenario }) {
  const parts = (["pluvial", "fluvial", "coastal"] as PerilKey[]).map((p, i) => ({ p, v: row.get("aal", defence, scenario, p), tone: ["var(--flood-6)", "var(--flood-4)", "var(--flood-2)"][i] }));
  const sum = parts.reduce((s, q) => s + q.v, 0) || 1;
  return (
    <div>
      <div className="flex h-[10px] gap-[2px] overflow-hidden rounded-full" role="img" aria-label={parts.map((q) => `${PERIL_LABEL[q.p]} ${usd(q.v)}`).join(", ")}>
        {parts.map((q) => (q.v > 0 ? <span key={q.p} style={{ width: `${(q.v / sum) * 100}%`, background: q.tone }} /> : null))}
      </div>
      <div className="mt-2.5 grid grid-cols-3 gap-2">
        {parts.map((q) => (
          <div key={q.p}>
            <Key color={q.tone}>{PERIL_LABEL[q.p]}</Key>
            <div className="num mt-0.5 text-[13px] font-medium text-fg">{usd(q.v)}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

function Stat({ k, v, sub }: { k: string; v: string; sub?: string }) {
  return (
    <div>
      <dt className="metric-label">{k}</dt>
      <dd className="mt-1 text-[21px] font-medium leading-none tracking-[-0.035em] text-fg">{v}</dd>
      {sub && <dd className="metric-sub mt-1">{sub}</dd>}
    </div>
  );
}

export default function Explorer() {
  const { basis, states, counties } = useAreas();
  const topo = useJson<Topology>("data/flood/us-albers-10m.json");
  const theme = useTheme();
  const tip = useTip();

  const [metric, setMetric] = useState<Metric>("rate");
  const [peril, setPeril] = useState<PerilKey>("combined");
  const [scenario, setScenario] = useState<Scenario>("baseline");
  const [defence, setDefence] = useState<Defence>("fixed");
  const [level, setLevel] = useState<"state" | "county">("state");
  const [focus, setFocus] = useState<string | null>(null); // state FIPS the map is zoomed on
  const [picked, setPicked] = useState<string | null>(null); // area pinned by a click
  const [hover, setHover] = useState<string | null>(null);

  const box = useRef<HTMLDivElement | null>(null);
  const base = useRef<HTMLCanvasElement | null>(null);
  const over = useRef<HTMLCanvasElement | null>(null);
  const view = useRef<View>({ k: 1, x: 0, y: 0 });
  const [size, setSize] = useState({ w: 0, h: 0 });

  // "Change from today" needs a future scenario; raised defences only exist for the future and not for rainfall
  const sc: Scenario = metric === "chg" && scenario === "baseline" ? "ssp585_2060" : scenario;
  const canRaise = sc !== "baseline" && peril !== "pluvial";
  const def: Defence = canRaise ? defence : "fixed";

  const geo = useMemo(() => {
    if (!topo) return null;
    const o = topo.objects as Record<string, GeometryCollection>;
    const mk = (obj: GeometryCollection) => feature(topo, obj).features.map((f) => shapeOf(String(f.id), f.geometry));
    return { states: mk(o.states), counties: mk(o.counties), borders: linesOf(mesh(topo, o.states, (a, b) => a !== b)) };
  }, [topo]);

  const idx = useMemo(() => {
    const s = new Map<string, number>();
    const c = new Map<string, number>();
    states?.fips.forEach((f, i) => s.set(f, i));
    counties?.fips.forEach((f, i) => c.set(f, i));
    return { s, c };
  }, [states, counties]);

  const row = useCallback(
    (key: string | null): Row | null => {
      if (!key || !states) return null;
      if (key.length === 2) {
        const i = idx.s.get(key);
        return i == null ? null : rowOf(states, i, "state");
      }
      if (!counties) return null;
      const i = idx.c.get(key);
      if (i == null) return null;
      const si = idx.s.get(key.slice(0, 2));
      return rowOf(counties, i, "county", si == null ? undefined : states.abbr?.[si]);
    },
    [states, counties, idx],
  );

  const showCounties = level === "county" && !!counties;
  const spec = METRICS.find((m) => m.id === metric)!;
  const breaks = spec.breaks[showCounties ? "county" : "state"];

  // class of every area on screen for the chosen metric
  const classes = useMemo(() => {
    const out = new Map<string, number>();
    if (!states) return out;
    const t = showCounties ? counties! : states;
    for (let i = 0; i < t.fips.length; i += 1) {
      const r = rowOf(t, i, showCounties ? "county" : "state");
      out.set(t.fips[i], classOf(metricValue(r, metric, def, sc, peril), breaks));
    }
    return out;
  }, [states, counties, showCounties, metric, def, sc, peril, breaks]);

  // size the canvases to the box
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const fit = () => setSize({ w: el.clientWidth, h: Math.round((el.clientWidth * MAP_H) / MAP_W) });
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const target = useCallback((): View => {
    const k0 = size.w / MAP_W;
    if (!focus || !geo) return { k: k0, x: 0, y: 0 };
    const s = geo.states.find((g) => g.id === focus);
    if (!s) return { k: k0, x: 0, y: 0 };
    const [x0, y0, x1, y1] = s.box;
    const pad = 28;
    const k = Math.min((size.w - 2 * pad) / (x1 - x0), (size.h - 2 * pad) / (y1 - y0), k0 * 9);
    return { k, x: size.w / 2 - k * ((x0 + x1) / 2), y: size.h / 2 - k * ((y0 + y1) / 2) };
  }, [focus, geo, size]);

  const paint = useCallback(() => {
    const cv = base.current;
    if (!cv || !geo || !size.w) return;
    const ctx = cv.getContext("2d");
    if (!ctx) return;
    const css = getComputedStyle(cv);
    const tone = (name: string) => css.getPropertyValue(name).trim();
    const ramp = [tone("--line"), ...[1, 2, 3, 4, 5, 6, 7].map((i) => tone(`--flood-${i}`))];
    const dpr = 2; // the canvases are always backed at twice their CSS size
    const { k, x, y } = view.current;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size.w, size.h);
    ctx.setTransform(dpr * k, 0, 0, dpr * k, dpr * x, dpr * y);
    const gap = tone("--panel");

    if (showCounties) {
      for (const g of geo.counties) {
        const inFocus = !focus || g.id.startsWith(focus);
        ctx.fillStyle = inFocus ? ramp[classes.get(g.id) ?? 0] : tone("--bg-2");
        ctx.fill(g.path);
      }
      ctx.lineWidth = 0.35 / Math.max(1, k / (size.w / MAP_W) / 2.2);
      ctx.strokeStyle = gap;
      for (const g of geo.counties) if (!focus || g.id.startsWith(focus)) ctx.stroke(g.path);
    } else {
      for (const g of geo.states) {
        ctx.fillStyle = ramp[classes.get(g.id) ?? 0];
        ctx.fill(g.path);
      }
    }
    ctx.lineWidth = 1.1 / k;
    ctx.strokeStyle = gap;
    ctx.stroke(geo.borders);
  }, [geo, size, classes, showCounties, focus]);

  const paintOver = useCallback(() => {
    const cv = over.current;
    if (!cv || !geo || !size.w) return;
    const ctx = cv.getContext("2d");
    if (!ctx) return;
    const dpr = 2; // the canvases are always backed at twice their CSS size
    const { k, x, y } = view.current;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size.w, size.h);
    ctx.setTransform(dpr * k, 0, 0, dpr * k, dpr * x, dpr * y);
    const ink = getComputedStyle(cv).getPropertyValue("--fg").trim();
    const draw = (key: string | null, w: number) => {
      if (!key) return;
      const g = (key.length === 2 ? geo.states : geo.counties).find((s) => s.id === key);
      if (!g) return;
      ctx.lineWidth = w / k;
      ctx.strokeStyle = ink;
      ctx.lineJoin = "round";
      ctx.stroke(g.path);
    };
    draw(picked, 2);
    if (hover !== picked) draw(hover, 1.25);
  }, [geo, size, hover, picked]);

  // move the view to its target with a short ease, repainting on the way
  useEffect(() => {
    if (!size.w) return;
    const from = view.current.k === 1 && view.current.x === 0 && view.current.y === 0 ? target() : { ...view.current };
    const to = target();
    const same = Math.abs(from.k - to.k) < 1e-6 && Math.abs(from.x - to.x) < 0.5 && Math.abs(from.y - to.y) < 0.5;
    let raf = 0;
    const t0 = performance.now();
    const step = (now: number) => {
      const u = same ? 1 : Math.min(1, (now - t0) / 520);
      const e = 1 - Math.pow(1 - u, 3);
      view.current = { k: from.k + (to.k - from.k) * e, x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e };
      paint();
      paintOver();
      if (u < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, paint, paintOver, size, theme]);

  const hit = useCallback(
    (e: { clientX: number; clientY: number }): string | null => {
      const cv = over.current;
      if (!cv || !geo) return null;
      const ctx = cv.getContext("2d");
      if (!ctx) return null;
      const r = cv.getBoundingClientRect();
      const { k, x, y } = view.current;
      const mx = (e.clientX - r.left - x) / k;
      const my = (e.clientY - r.top - y) / k;
      const pool = showCounties ? geo.counties : geo.states;
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      let found: string | null = null;
      for (const g of pool) {
        if (mx < g.box[0] || mx > g.box[2] || my < g.box[1] || my > g.box[3]) continue;
        if (focus && showCounties && !g.id.startsWith(focus)) continue;
        if (ctx.isPointInPath(g.path, mx, my)) {
          found = g.id;
          break;
        }
      }
      ctx.restore();
      return found;
    },
    [geo, showCounties, focus],
  );

  const shown = row(picked) ?? row(hover) ?? row(focus) ?? (states ? nationRow(states) : null);

  // the areas on screen ranked by the chosen metric
  const ranking = useMemo(() => {
    if (!states) return [];
    const t = showCounties ? counties! : states;
    const out: { key: string; name: string; v: number }[] = [];
    for (let i = 0; i < t.fips.length; i += 1) {
      if (showCounties && focus && !t.fips[i].startsWith(focus)) continue;
      const si = idx.s.get(t.fips[i].slice(0, 2));
      const r = rowOf(t, i, showCounties ? "county" : "state", !focus && si != null ? states.abbr?.[si] : undefined);
      const v = metricValue(r, metric, def, sc, peril);
      // a rate on a handful of buildings says little: rank areas with at least 2,000
      if (v != null && (metric === "aal" || r.n >= 2000)) out.push({ key: r.key, name: r.name, v });
    }
    return out.sort((a, b) => b.v - a.v).slice(0, 8);
  }, [states, counties, showCounties, focus, idx, metric, def, sc, peril]);

  const focusName = focus && states ? states.name[idx.s.get(focus) ?? -1] : null;
  const loading = !states || !topo;
  const failed = states === undefined || topo === undefined;
  const legend = ["under", ...breaks.map((b) => spec.fmt(b))];

  return (
    <div className="card-raised overflow-hidden">
      {/* one row of filters above everything they scope */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3 border-b border-line px-5 py-4 sm:px-7">
        <Seg label="Measure" value={metric} onChange={setMetric} options={METRICS.map((m) => ({ id: m.id, label: m.label }))} />
        <Seg label="Flood type" value={peril} onChange={setPeril} options={PERILS.map((p) => ({ id: p, label: p === "combined" ? "All" : PERIL_LABEL[p] }))} />
        <BasisSwitch />
        <label className="flex items-center gap-2 text-[12.5px] text-fg-3">
          Climate
          <select value={sc} onChange={(e) => setScenario(e.target.value as Scenario)} className="field !h-[38px] !w-auto !rounded-full !px-3.5 !text-[13px]">
            {SCENARIOS.map((s) => (
              <option key={s.id} value={s.id} disabled={metric === "chg" && s.id === "baseline"}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
        <Seg
          label="Flood defences"
          value={def}
          onChange={setDefence}
          options={[
            { id: "fixed", label: "Defences as today" },
            { id: "raised", label: "Raised", disabled: !canRaise },
          ]}
        />
        <Seg
          label="Map detail"
          value={level}
          onChange={(v) => {
            setLevel(v);
            setPicked(null);
            if (v === "state") setFocus(null);
          }}
          options={[
            { id: "state", label: "States" },
            { id: "county", label: "Counties" },
          ]}
        />
      </div>

      <div className="grid lg:grid-cols-[minmax(0,1fr)_372px]">
        <div ref={tip.ref} className="relative border-b border-line p-4 sm:p-6 lg:border-b-0 lg:border-r">
          <div className="mb-3 flex min-h-[28px] flex-wrap items-center justify-between gap-3">
            <nav className="flex items-center gap-2 text-[13px]" aria-label="Map position">
              <button type="button" className={focus ? "text-fg-3 underline decoration-line-2 underline-offset-4 hover:text-fg" : "font-medium text-fg"} onClick={() => { setFocus(null); setPicked(null); }}>
                United States
              </button>
              {focusName && (
                <>
                  <span className="text-fg-3">/</span>
                  <span className="font-medium text-fg">{focusName}</span>
                </>
              )}
            </nav>
            <span className="caption">{focus ? "Click a county to pin it" : showCounties ? "Click a county to zoom to its state" : "Click a state to open its counties"}</span>
          </div>

          <div ref={box} className="relative w-full" style={{ height: size.h || undefined, aspectRatio: size.h ? undefined : `${MAP_W} / ${MAP_H}` }}>
            <canvas ref={base} width={Math.round(size.w * 2)} height={Math.round(size.h * 2)} className="absolute inset-0 h-full w-full" style={{ width: size.w, height: size.h }} />
            <canvas
              ref={over}
              width={Math.round(size.w * 2)}
              height={Math.round(size.h * 2)}
              className="absolute inset-0 h-full w-full cursor-pointer"
              style={{ width: size.w, height: size.h }}
              role="img"
              aria-label={`Map of the contiguous United States shaded by ${inBasis(spec.unit, basis).toLowerCase()}. The table below the map lists the highest areas.`}
              onPointerMove={(e) => {
                const key = hit(e);
                setHover(key);
                const r = row(key);
                if (!r) return tip.hide();
                const v = metricValue(r, metric, def, sc, peril);
                tip.show(e, { value: v == null ? "No figure" : spec.fmt(v), label: r.name, rows: [{ k: "Buildings", v: int(r.n) }, { k: "Annual loss", v: usd(r.get("aal", def, sc, peril)) }] });
              }}
              onPointerLeave={() => {
                setHover(null);
                tip.hide();
              }}
              onClick={(e) => {
                const key = hit(e);
                if (!key) {
                  setPicked(null);
                  return;
                }
                if (key.length === 2) {
                  setFocus(key);
                  setLevel("county");
                  setPicked(null);
                } else if (!focus) {
                  setFocus(key.slice(0, 2));
                  setPicked(key);
                } else {
                  setPicked(picked === key ? null : key);
                }
              }}
            />
            {(loading || failed) && (
              <div className="absolute inset-0 grid place-items-center">
                <span className="eyebrow">{failed ? "Map data unavailable" : "Loading the map"}</span>
              </div>
            )}
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
            <div>
              <div className="caption mb-1.5">{inBasis(spec.unit, basis)}{sc !== "baseline" ? `, ${SCENARIOS.find((s) => s.id === sc)!.label}` : ""}</div>
              <div className="flex">
                {legend.map((l, i) => (
                  <div key={i} className="w-[46px]">
                    <span className="block h-2.5" style={{ background: `var(--flood-${i + 1})`, borderRadius: i === 0 ? "2px 0 0 2px" : i === 6 ? "0 2px 2px 0" : 0, marginRight: 2 }} />
                    <span className="num mt-1 block text-[10px] text-fg-3">{i === 0 ? "" : l}</span>
                  </div>
                ))}
              </div>
            </div>
            <span className="caption flex items-center gap-2">
              <span className="key" style={{ ["--key" as string]: "var(--line)" }} /> Alaska and Hawaii are not modelled
            </span>
          </div>
          {tip.node}
        </div>

        {/* profile of the area under the pointer, the pinned area, the open state, or the nation */}
        <aside className="flex flex-col bg-panel">
          {shown ? (
            <>
              <div className="border-b border-line px-5 py-4 sm:px-6">
                <span className="eyebrow">{shown.kind === "nation" ? "Nation" : shown.kind === "state" ? "State" : "County"}{picked === shown.key ? " · pinned" : ""}</span>
                <h3 className="mt-1.5 text-[22px] font-medium leading-tight tracking-[-0.03em] text-fg">{shown.name}</h3>
              </div>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-5 border-b border-line px-5 py-5 sm:px-6">
                <Stat k="Annual loss" v={usd(shown.get("aal", def, sc, peril))} sub={`${PERIL_LABEL[peril].toLowerCase()}, ${sc === "baseline" ? "today" : SCENARIOS.find((s) => s.id === sc)!.short}`} />
                <Stat k={basis === "structure" ? "Per $1,000" : "Per $1,000 of value"} v={`$${((shown.get("aal", def, sc, peril) / shown.value) * 1000).toFixed(2)}`} sub={basis === "structure" ? "of structure value, a year" : "a year"} />
                <Stat k="1-in-100 loss" v={usd(shown.get("l100", def, sc, peril))} sub={`${((shown.get("l100", def, sc, peril) / shown.value) * 100).toFixed(2)}% of ${valueOf(basis)}`} />
                <Stat k="Wet at 1-in-100" v={int(shown.get("nfl100", def, sc, peril))} sub={`${((shown.get("nfl100", def, sc, peril) / shown.n) * 100).toFixed(1)}% of ${int(shown.n)}`} />
              </dl>
              <div className="border-b border-line px-5 py-5 sm:px-6">
                <div className="metric-label mb-2.5">Annual loss by flood type</div>
                <PerilBar row={shown} defence={def} scenario={sc} />
              </div>
              <div className="px-5 py-5 sm:px-6">
                <div className="metric-label mb-2">Annual loss by pathway{def === "raised" ? ", defences raised" : ""}</div>
                <Pathways row={shown} peril={peril} defence={def} scenario={sc} />
              </div>
            </>
          ) : (
            <div className="grid flex-1 place-items-center p-10">
              <span className="eyebrow">{failed ? "Data unavailable" : "Loading"}</span>
            </div>
          )}
        </aside>
      </div>

      {/* the same view as a ranked table */}
      <div className="border-t border-line px-5 py-5 sm:px-7">
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-3">
          <h3 className="text-[14px] font-semibold tracking-[-0.01em] text-fg">
            Highest {showCounties ? "counties" : "states"}
            {focusName ? ` in ${focusName}` : ""} by {spec.label.toLowerCase()}
          </h3>
          <span className="caption">{metric === "aal" ? "" : "Areas with at least 2,000 buildings"}</span>
        </div>
        <div className="grid gap-x-10 sm:grid-cols-2">
          {ranking.map((r, i) => (
            <button
              key={r.key}
              type="button"
              className={`grid grid-cols-[20px_minmax(0,1fr)_auto] items-baseline gap-3 border-b border-line py-2 text-left transition-colors hover:bg-panel-2 ${picked === r.key ? "bg-panel-2" : ""}`}
              onPointerEnter={() => setHover(r.key)}
              onPointerLeave={() => setHover(null)}
              onClick={() => {
                if (r.key.length === 2) {
                  setFocus(r.key);
                  setLevel("county");
                  setPicked(null);
                } else {
                  setFocus(r.key.slice(0, 2));
                  setPicked(r.key);
                }
              }}
            >
              <span className="mono text-[10.5px] text-fg-3">{i + 1}</span>
              <span className="truncate text-[13.5px] text-fg">{r.name}</span>
              <span className="num text-[13.5px] font-medium text-fg">{spec.fmt(r.v)}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
