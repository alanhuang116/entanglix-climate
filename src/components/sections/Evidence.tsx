"use client";

import { useState, type ReactNode } from "react";
import home from "@/data/home.json";
import { pct, usd } from "@/lib/format";
import Reveal from "../Reveal";
import DataTable from "../viz/table";
import { Key, useTip } from "../viz/tip";
import Head from "./Head";

function Card({ kicker, color, title, note, legend, children }: { kicker: string; color: string; title: string; note: string; legend: ReactNode; children: ReactNode }) {
  return (
    <div className="card grid h-full gap-6 p-5 sm:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] sm:gap-7 sm:p-7">
      <div className="flex flex-col">
        <span className="eyebrow flex items-center gap-2">
          <span className="key" style={{ ["--key" as string]: color }} />
          {kicker}
        </span>
        <h3 className="mt-4 text-[clamp(22px,2vw,27px)] font-medium leading-[1.14] tracking-[-0.03em] text-fg">{title}</h3>
        <p className="mt-4 text-[13.5px] leading-relaxed text-fg-2">{note}</p>
      </div>
      <div className="min-w-0">
        <div className="mb-2 flex flex-wrap gap-x-4 gap-y-1">{legend}</div>
        {children}
      </div>
    </div>
  );
}

/** Modelled against observed on log axes, with the one-to-one line and the factor-of-two band. */
function StateScatter() {
  const tip = useTip();
  const [hot, setHot] = useState<string | null>(null);
  const pts = home.flood.nfip.states;
  const W = 340;
  const H = 250;
  const m = { l: 46, r: 12, t: 10, b: 36 };
  const lo = 0.1;
  const hi = 1000;
  const k = (v: number) => (Math.log10(Math.max(lo, v)) - Math.log10(lo)) / (Math.log10(hi) - Math.log10(lo));
  const sx = (v: number) => m.l + k(v) * (W - m.l - m.r);
  const sy = (v: number) => H - m.b - k(v) * (H - m.t - m.b);
  const ticks = [0.1, 1, 10, 100, 1000];
  return (
    <div ref={tip.ref} className="relative">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="chart w-full touch-none"
        role="img"
        aria-label="Modelled structure loss of insured homes against NFIP building claims by state, on log axes"
        onPointerMove={(e) => {
          // the nearest state answers, so the pointer never has to land on a dot
          const r = e.currentTarget.getBoundingClientRect();
          const px = ((e.clientX - r.left) / r.width) * W;
          const py = ((e.clientY - r.top) / r.height) * H;
          let best = pts[0];
          let bd = Infinity;
          for (const p of pts) {
            const d = Math.hypot(sx(p.claims) - px, sy(p.model) - py);
            if (d < bd) {
              bd = d;
              best = p;
            }
          }
          if (bd > 40) {
            setHot(null);
            tip.hide();
            return;
          }
          setHot(best.abbr);
          tip.show(e, {
            value: `${(best.model / best.claims).toFixed(2)}× claims`,
            label: best.abbr,
            rows: [
              { k: "Model", v: `$${best.model.toFixed(1)}M` },
              { k: "NFIP claims", v: `$${best.claims.toFixed(1)}M` },
            ],
          });
        }}
        onPointerLeave={() => {
          setHot(null);
          tip.hide();
        }}
      >
        <polygon
          points={`${sx(lo)},${sy(lo * 2)} ${sx(hi / 2)},${sy(hi)} ${sx(hi)},${sy(hi)} ${sx(hi)},${sy(hi / 2)} ${sx(lo * 2)},${sy(lo)} ${sx(lo)},${sy(lo)}`}
          className="fill-flood"
          opacity="0.09"
        />
        {ticks.map((t) => (
          <g key={t}>
            <line x1={sx(t)} x2={sx(t)} y1={m.t} y2={H - m.b} className="grid" />
            <line x1={m.l} x2={W - m.r} y1={sy(t)} y2={sy(t)} className="grid" />
            <text x={sx(t)} y={H - m.b + 14} textAnchor="middle" fontSize="10.5">
              {t}
            </text>
            <text x={m.l - 7} y={sy(t) + 3.5} textAnchor="end" fontSize="10.5">
              {t}
            </text>
          </g>
        ))}
        <line x1={sx(lo)} y1={sy(lo)} x2={sx(hi)} y2={sy(hi)} className="ref" />
        <text x={(m.l + W - m.r) / 2} y={H - 5} textAnchor="middle" fontSize="10.5">
          NFIP claims, US$ million a year
        </text>
        <text x={11} y={(m.t + H - m.b) / 2} textAnchor="middle" fontSize="10.5" transform={`rotate(-90 11 ${(m.t + H - m.b) / 2})`}>
          Model, US$ million a year
        </text>
        {pts.map((p) => {
          const inside = p.model / p.claims >= 0.5 && p.model / p.claims <= 2;
          const on = hot === p.abbr;
          return inside ? (
            <circle key={p.abbr} cx={sx(p.claims)} cy={sy(p.model)} r={on ? 6 : 4.5} className="fill-flood stroke-panel" strokeWidth="2" />
          ) : (
            <circle key={p.abbr} cx={sx(p.claims)} cy={sy(p.model)} r={on ? 5.5 : 4} className="fill-panel stroke-flood" strokeWidth="2" />
          );
        })}
      </svg>
      {tip.node}
      <DataTable head={["State", "Model $M", "Claims $M", "Ratio"]} rows={pts.map((p) => [p.abbr, p.model.toFixed(1), p.claims.toFixed(1), (p.model / p.claims).toFixed(2)])} />
    </div>
  );
}

/** One row per item: the predicted 80% range as a bar, the prediction as a tick, the outcome as a dot. */
function Intervals({
  rows,
  color,
  log,
  fmt,
  axis,
  label,
  unit,
}: {
  rows: { name: string; obs: number; pred: number; lo: number; hi: number }[];
  color: string;
  log?: boolean;
  fmt: (n: number) => string;
  axis: number[];
  label: string;
  unit: string;
}) {
  const tip = useTip();
  const [hot, setHot] = useState<string | null>(null);
  const W = 340;
  const rowH = rows.length > 24 ? 7 : 10.6;
  const m = { l: 8, r: 8, t: 6, b: 24 };
  const H = m.t + m.b + rows.length * rowH;
  const lo = axis[0];
  const hi = axis[axis.length - 1];
  const f = (v: number) => (log ? Math.log10(Math.max(v, lo)) : v);
  const x = (v: number) => m.l + ((f(v) - f(lo)) / (f(hi) - f(lo))) * (W - m.l - m.r);
  const sorted = [...rows].sort((a, b) => a.pred - b.pred);
  return (
    <div ref={tip.ref} className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="chart w-full" role="img" aria-label={label}>
        {axis.map((t) => (
          <g key={t}>
            <line x1={x(t)} x2={x(t)} y1={m.t} y2={H - m.b} className="grid" />
            <text x={x(t)} y={H - m.b + 15} textAnchor={t === lo ? "start" : t === hi ? "end" : "middle"} fontSize="10.5">
              {fmt(t)}
            </text>
          </g>
        ))}
        {sorted.map((r, i) => {
          const y = m.t + (i + 0.5) * rowH;
          const inside = r.obs >= r.lo && r.obs <= r.hi;
          const on = hot === r.name;
          return (
            <g
              key={r.name}
              tabIndex={0}
              className="outline-none"
              onPointerMove={(e) => {
                setHot(r.name);
                tip.show(e, {
                  value: `${fmt(r.obs)} observed`,
                  label: r.name,
                  rows: [
                    { k: "Predicted", v: fmt(r.pred) },
                    { k: "80% range", v: `${fmt(r.lo)} to ${fmt(r.hi)}` },
                    { k: "Outcome", v: inside ? "inside" : "outside" },
                  ],
                });
              }}
              onPointerLeave={() => {
                setHot(null);
                tip.hide();
              }}
              onFocus={(e) => tip.show(e, { value: `${fmt(r.obs)} observed`, label: `${r.name}: predicted ${fmt(r.lo)} to ${fmt(r.hi)}` })}
              onBlur={tip.hide}
            >
              <rect x={0} y={y - rowH / 2} width={W} height={rowH} style={{ fill: on ? "var(--panel-2)" : "transparent" }} />
              <line x1={x(r.lo)} x2={x(r.hi)} y1={y} y2={y} style={{ stroke: color }} strokeOpacity={on ? 0.6 : 0.34} strokeWidth={rowH * 0.5} strokeLinecap="round" />
              <line x1={x(r.pred)} x2={x(r.pred)} y1={y - rowH * 0.36} y2={y + rowH * 0.36} style={{ stroke: color }} strokeWidth="2" />
              <circle cx={x(r.obs)} cy={y} r={rowH > 8 ? 3.2 : 2.6} strokeWidth="1.5" style={{ fill: inside ? "var(--fg)" : "var(--panel)", stroke: "var(--fg)" }} />
            </g>
          );
        })}
      </svg>
      {tip.node}
      <DataTable
        head={["Event", `Observed${unit}`, "Predicted", "Low", "High"]}
        rows={sorted.map((r) => [r.name, fmt(r.obs), fmt(r.pred), fmt(r.lo), fmt(r.hi)])}
      />
    </div>
  );
}

/** Observed and modelled peak water level at each surveyed mark. */
function Marks() {
  const tip = useTip();
  const [hot, setHot] = useState<number | null>(null);
  const rows = [...home.floodtwin.hwm].sort((a, b) => a.obs - b.obs);
  const W = 340;
  const rowH = 20;
  const m = { l: 8, r: 8, t: 6, b: 24 };
  const H = m.t + m.b + rows.length * rowH;
  const lo = 2.6;
  const hi = 4.0;
  const x = (v: number) => m.l + ((v - lo) / (hi - lo)) * (W - m.l - m.r);
  return (
    <div ref={tip.ref} className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="chart w-full" role="img" aria-label="Observed and modelled peak water level at ten high-water marks">
        {[2.6, 3.0, 3.4, 3.8].map((t) => (
          <g key={t}>
            <line x1={x(t)} x2={x(t)} y1={m.t} y2={H - m.b} className="grid" />
            <text x={x(t)} y={H - m.b + 15} textAnchor={t === lo ? "start" : "middle"} fontSize="10.5">
              {t.toFixed(1)} m
            </text>
          </g>
        ))}
        {rows.map((r, i) => {
          const y = m.t + (i + 0.5) * rowH;
          return (
            <g
              key={`${r.site}-${i}`}
              tabIndex={0}
              className="outline-none"
              onPointerMove={(e) => {
                setHot(i);
                tip.show(e, {
                  value: `${Math.abs(r.model - r.obs).toFixed(2)} m apart`,
                  label: r.role === "calibration" ? "Calibration mark" : "Held-out mark",
                  rows: [
                    { k: "Surveyed", v: `${r.obs.toFixed(2)} m` },
                    { k: "Model", v: `${r.model.toFixed(2)} m`, color: "var(--flood)" },
                  ],
                });
              }}
              onPointerLeave={() => {
                setHot(null);
                tip.hide();
              }}
              onFocus={(e) => tip.show(e, { value: `${Math.abs(r.model - r.obs).toFixed(2)} m apart`, label: `Surveyed ${r.obs.toFixed(2)} m, model ${r.model.toFixed(2)} m` })}
              onBlur={tip.hide}
            >
              <rect x={0} y={y - rowH / 2} width={W} height={rowH} style={{ fill: hot === i ? "var(--panel-2)" : "transparent" }} />
              <line x1={x(r.obs)} x2={x(r.model)} y1={y} y2={y} className="stroke-flood" strokeOpacity="0.5" strokeWidth="2" />
              <circle cx={x(r.model)} cy={y} r="4.5" className="fill-flood stroke-panel" strokeWidth="2" />
              <circle cx={x(r.obs)} cy={y} r="4" className="fill-panel stroke-fg" strokeWidth="2" />
            </g>
          );
        })}
      </svg>
      {tip.node}
      <DataTable head={["Mark", "Surveyed m", "Model m", "Role"]} rows={rows.map((r, i) => [i + 1, r.obs.toFixed(2), r.model.toFixed(2), r.role || "held out"])} />
    </div>
  );
}

export default function Evidence() {
  const cal = home.flood.calibration;
  const ft = home.floodtwin.stats.corrected_all;

  return (
    <section id="evidence" className="band-alt relative py-24 lg:py-32">
      <div className="wrap">
        <Head
          index="06"
          kicker="Evidence"
          title="Tested on what the models had not seen"
          lede="A risk number is only as good as its record. Each model is scored on events, places or years that were held back from fitting, and the misses are shown along with the hits."
        />

        <div className="mt-12 grid gap-5 lg:grid-cols-2">
          <Reveal>
            <Card
              kicker="Flood · United States"
              color="var(--flood)"
              title={`${home.flood.nfip.within2} of ${home.flood.nfip.n} states within a factor of two of claims`}
              note={`Modelled structure loss of insured homes against the building damage in NFIP claims. County rank correlation ${cal.spearman.toFixed(2)} across ${cal.n_counties.toLocaleString("en-US")} counties; in held-out states the model totals ${cal.ratio_heldout.toFixed(2)} of claims.`}
              legend={
                <>
                  <Key color="var(--flood)" round>
                    Within 2×
                  </Key>
                  <Key color="var(--flood)" hollow>
                    Outside
                  </Key>
                </>
              }
            >
              <StateScatter />
            </Card>
          </Reveal>
          <Reveal delay={0.06}>
            <Card
              kicker="FloodTwin · Hurricane Sandy"
              color="var(--flood)"
              title={`${ft.mae.toFixed(2)} m mean error at surveyed high-water marks`}
              note={`Peak water level from the simulation against ${ft.n} marks surveyed by the USGS after the storm in Hoboken and Manhattan.`}
              legend={
                <>
                  <Key color="var(--fg)" hollow>
                    Surveyed
                  </Key>
                  <Key color="var(--flood)" round>
                    Model
                  </Key>
                </>
              }
            >
              <Marks />
            </Card>
          </Reveal>
          <Reveal delay={0.12}>
            <Card
              kicker={`Hurricane · ${home.hurricane.n} storms`}
              color="var(--hurricane)"
              title={`${home.hurricane.inside} of ${home.hurricane.n} storms inside the predicted range`}
              note="Average FEMA-verified loss per inspected home. Each storm was predicted with that storm left out of the fit; the bar is the 80% range the model gave."
              legend={
                <>
                  <Key color="var(--hurricane)" line>
                    Predicted 80% range
                  </Key>
                  <Key color="var(--fg)" round>
                    Observed, inside
                  </Key>
                  <Key color="var(--fg)" hollow>
                    Outside
                  </Key>
                </>
              }
            >
              <Intervals
                rows={home.hurricane.storms.map((s) => ({ name: s.storm, obs: s.obs, pred: s.pred, lo: s.lo, hi: s.hi }))}
                color="var(--hurricane)"
                log
                fmt={(n) => usd(n, 0)}
                axis={[500, 2000, 8000, 32000]}
                unit=""
                label="Observed average loss per storm against the predicted 80% range"
              />
            </Card>
          </Reveal>
          <Reveal delay={0.18}>
            <Card
              kicker={`Wildfire · ${home.wildfire.n} fires`}
              color="var(--wildfire)"
              title={`${home.wildfire.inside} of ${home.wildfire.n} fires inside the predicted range`}
              note="Share of inspected structures destroyed. Each fire was predicted with that fire left out of the fit; the bar is the 80% range the model gave."
              legend={
                <>
                  <Key color="var(--wildfire)" line>
                    Predicted 80% range
                  </Key>
                  <Key color="var(--fg)" round>
                    Observed, inside
                  </Key>
                  <Key color="var(--fg)" hollow>
                    Outside
                  </Key>
                </>
              }
            >
              <Intervals
                rows={home.wildfire.fires.map((s) => ({ name: s.event, obs: s.obs, pred: s.pred, lo: s.lo, hi: s.hi }))}
                color="var(--wildfire)"
                fmt={(n) => pct(n)}
                axis={[0, 0.25, 0.5, 0.75, 1]}
                unit=""
                label="Observed share destroyed per fire against the predicted 80% range"
              />
            </Card>
          </Reveal>
        </div>
      </div>
    </section>
  );
}
