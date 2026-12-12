"use client";

import { useState, type ReactNode } from "react";
import home from "@/data/home.json";
import { pct, usd } from "@/lib/format";
import Reveal from "../Reveal";

const INK = "#0b0f16";
const INK_2 = "#4b5463";
const INK_3 = "#8792a2";
const RULE = "rgba(11,15,22,0.1)";

function Card({ kicker, color, title, note, children, readout }: { kicker: string; color: string; title: string; note: string; children: ReactNode; readout: string }) {
  return (
    <div className="paper-card grid h-full gap-5 p-5 sm:grid-cols-[minmax(0,0.78fr)_minmax(0,1.22fr)] sm:gap-7 sm:p-7">
      <div className="flex flex-col">
        <span className="mono flex items-center gap-2 text-[10.5px] tracking-[0.12em] uppercase" style={{ color: INK_2 }}>
          <span className="inline-block h-2 w-2 rounded-full" style={{ background: color }} />
          {kicker}
        </span>
        <h3 className="display mt-4 text-[clamp(26px,2.3vw,32px)] leading-[1.08]" style={{ color: INK }}>
          {title}
        </h3>
        <p className="mt-4 text-[13.5px] leading-relaxed" style={{ color: INK_2 }}>
          {note}
        </p>
        <p className="mono mt-auto min-h-[32px] border-t pt-3 text-[11px] leading-snug" style={{ borderColor: RULE, color: INK }}>
          {readout}
        </p>
      </div>
      <div className="min-w-0 self-center">{children}</div>
    </div>
  );
}

/** Modelled against observed on log axes, with the one-to-one line and the factor-of-two band. */
function StateScatter({ onHover }: { onHover: (s: string) => void }) {
  const pts = home.flood.nfip.states;
  const W = 340;
  const H = 240;
  const m = { l: 44, r: 12, t: 10, b: 34 };
  const lo = 0.1;
  const hi = 1000;
  const sx = (v: number) => m.l + ((Math.log10(v) - Math.log10(lo)) / (Math.log10(hi) - Math.log10(lo))) * (W - m.l - m.r);
  const sy = (v: number) => H - m.b - ((Math.log10(v) - Math.log10(lo)) / (Math.log10(hi) - Math.log10(lo))) * (H - m.t - m.b);
  const ticks = [0.1, 1, 10, 100, 1000];
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Modelled against observed NFIP claims by state, on log axes" onMouseLeave={() => onHover("")}>
      <polygon points={`${sx(lo)},${sy(lo * 2)} ${sx(hi / 2)},${sy(hi)} ${sx(hi)},${sy(hi)} ${sx(hi)},${sy(hi / 2)} ${sx(lo * 2)},${sy(lo)} ${sx(lo)},${sy(lo)}`} fill="rgba(47,150,200,0.1)" />
      <line x1={sx(lo)} y1={sy(lo)} x2={sx(hi)} y2={sy(hi)} stroke={INK_3} strokeDasharray="3 3" />
      {ticks.map((t) => (
        <g key={t}>
          <line x1={sx(t)} x2={sx(t)} y1={m.t} y2={H - m.b} stroke={RULE} />
          <line x1={m.l} x2={W - m.r} y1={sy(t)} y2={sy(t)} stroke={RULE} />
          <text x={sx(t)} y={H - m.b + 13} textAnchor="middle" fontSize="10.5" className="mono" fill={INK_3}>
            {t}
          </text>
          <text x={m.l - 6} y={sy(t) + 3} textAnchor="end" fontSize="10.5" className="mono" fill={INK_3}>
            {t}
          </text>
        </g>
      ))}
      <text x={(m.l + W - m.r) / 2} y={H - 4} textAnchor="middle" fontSize="10.5" className="mono" fill={INK_2}>
        NFIP claims, US$ million a year
      </text>
      <text x={10} y={(m.t + H - m.b) / 2} textAnchor="middle" fontSize="10.5" className="mono" fill={INK_2} transform={`rotate(-90 10 ${(m.t + H - m.b) / 2})`}>
        model
      </text>
      {pts.map((p) => {
        const inside = p.model / p.claims >= 0.5 && p.model / p.claims <= 2;
        return (
          <circle
            key={p.abbr}
            cx={sx(Math.max(lo, p.claims))}
            cy={sy(Math.max(lo, p.model))}
            r="4.2"
            fill={inside ? "#1d8fc0" : "#fff"}
            stroke="#1d8fc0"
            strokeWidth="1.5"
            onMouseEnter={() => onHover(`${p.abbr}: model $${p.model.toFixed(1)}M, claims $${p.claims.toFixed(1)}M`)}
          />
        );
      })}
    </svg>
  );
}

/** One row per item: the predicted 80% range as a bar, the prediction as a tick, the outcome as a dot. */
function Intervals({
  rows,
  color,
  log,
  fmt,
  axis,
  onHover,
  label,
}: {
  rows: { name: string; obs: number; pred: number; lo: number; hi: number }[];
  color: string;
  log?: boolean;
  fmt: (n: number) => string;
  axis: number[];
  onHover: (s: string) => void;
  label: string;
}) {
  const W = 340;
  const rowH = rows.length > 24 ? 6.4 : 10.2;
  const m = { l: 8, r: 8, t: 6, b: 24 };
  const H = m.t + m.b + rows.length * rowH;
  const lo = axis[0];
  const hi = axis[axis.length - 1];
  const f = (v: number) => (log ? Math.log10(Math.max(v, lo)) : v);
  const x = (v: number) => m.l + ((f(v) - f(lo)) / (f(hi) - f(lo))) * (W - m.l - m.r);
  const sorted = [...rows].sort((a, b) => a.pred - b.pred);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={label} onMouseLeave={() => onHover("")}>
      {axis.map((t) => (
        <g key={t}>
          <line x1={x(t)} x2={x(t)} y1={m.t} y2={H - m.b} stroke={RULE} />
          <text x={x(t)} y={H - m.b + 14} textAnchor={t === lo ? "start" : t === hi ? "end" : "middle"} fontSize="10.5" className="mono" fill={INK_3}>
            {fmt(t)}
          </text>
        </g>
      ))}
      {sorted.map((r, i) => {
        const y = m.t + (i + 0.5) * rowH;
        const inside = r.obs >= r.lo && r.obs <= r.hi;
        return (
          <g key={r.name} onMouseEnter={() => onHover(`${r.name}: observed ${fmt(r.obs)}, predicted ${fmt(r.lo)} to ${fmt(r.hi)}`)}>
            <rect x={0} y={y - rowH / 2} width={W} height={rowH} fill="transparent" />
            <line x1={x(r.lo)} x2={x(r.hi)} y1={y} y2={y} stroke={color} strokeOpacity="0.32" strokeWidth={rowH * 0.55} strokeLinecap="round" />
            <line x1={x(r.pred)} x2={x(r.pred)} y1={y - rowH * 0.36} y2={y + rowH * 0.36} stroke={color} strokeWidth="1.5" />
            <circle cx={x(r.obs)} cy={y} r={rowH > 8 ? 2.9 : 2.2} fill={inside ? INK : "#fff"} stroke={INK} strokeWidth="1.2" />
          </g>
        );
      })}
    </svg>
  );
}

/** Observed and modelled peak water level at each surveyed mark. */
function Marks({ onHover }: { onHover: (s: string) => void }) {
  const rows = [...home.floodtwin.hwm].sort((a, b) => a.obs - b.obs);
  const W = 340;
  const rowH = 19;
  const m = { l: 8, r: 8, t: 6, b: 24 };
  const H = m.t + m.b + rows.length * rowH;
  const lo = 2.6;
  const hi = 4.0;
  const x = (v: number) => m.l + ((v - lo) / (hi - lo)) * (W - m.l - m.r);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Observed and modelled peak water level at ten high-water marks" onMouseLeave={() => onHover("")}>
      {[2.6, 3.0, 3.4, 3.8].map((t) => (
        <g key={t}>
          <line x1={x(t)} x2={x(t)} y1={m.t} y2={H - m.b} stroke={RULE} />
          <text x={x(t)} y={H - m.b + 14} textAnchor={t === lo ? "start" : "middle"} fontSize="10.5" className="mono" fill={INK_3}>
            {t.toFixed(1)} m
          </text>
        </g>
      ))}
      {rows.map((r, i) => {
        const y = m.t + (i + 0.5) * rowH;
        return (
          <g key={`${r.site}-${i}`} onMouseEnter={() => onHover(`Observed ${r.obs.toFixed(2)} m, model ${r.model.toFixed(2)} m (${r.role || "mark"})`)}>
            <rect x={0} y={y - rowH / 2} width={W} height={rowH} fill="transparent" />
            <line x1={x(r.obs)} x2={x(r.model)} y1={y} y2={y} stroke="#1d8fc0" strokeOpacity="0.45" strokeWidth="2" />
            <circle cx={x(r.model)} cy={y} r="4" fill="#1d8fc0" />
            <circle cx={x(r.obs)} cy={y} r="4" fill="#fff" stroke={INK} strokeWidth="1.5" />
          </g>
        );
      })}
    </svg>
  );
}

function Legend({ items }: { items: { swatch: ReactNode; label: string }[] }) {
  return (
    <div className="mb-2 flex flex-wrap gap-x-4 gap-y-1">
      {items.map((i) => (
        <span key={i.label} className="mono flex items-center gap-1.5 text-[10px]" style={{ color: INK_2 }}>
          {i.swatch}
          {i.label}
        </span>
      ))}
    </div>
  );
}

const dot = (fill: string, stroke = INK) => <span className="inline-block h-2 w-2 rounded-full" style={{ background: fill, border: `1.5px solid ${stroke}` }} />;
const bar = (c: string) => <span className="inline-block h-1.5 w-5 rounded-full" style={{ background: c, opacity: 0.4 }} />;

export default function Evidence() {
  const [hover, setHover] = useState<Record<string, string>>({});
  const set = (k: string) => (s: string) => setHover((h) => ({ ...h, [k]: s }));
  const cal = home.flood.calibration;
  const ft = home.floodtwin.stats.corrected_all;

  return (
    <section id="evidence" className="paper relative py-24 lg:py-32">
      <div className="wrap">
        <Reveal className="max-w-[46rem]">
          <span className="eyebrow">Evidence</span>
          <h2 className="display mt-5 text-[clamp(34px,4.6vw,62px)]" style={{ color: INK }}>
            Tested on what the models had not seen
          </h2>
          <p className="lede mt-6">
            A risk number is only as good as its record. Each model is scored on events, places or years that were held
            back from fitting, and the misses are shown along with the hits.
          </p>
        </Reveal>

        <div className="mt-12 grid gap-5 lg:grid-cols-2">
          <Reveal>
            <Card
              kicker="Flood · United States"
              color="#1d8fc0"
              title={`${home.flood.nfip.within2} of ${home.flood.nfip.n} states within a factor of two of claims`}
              readout={hover.flood || `Held-out states: model to claims ratio ${cal.ratio_heldout.toFixed(2)}`}
              note={`Modelled insured loss against NFIP claims. County rank correlation ${cal.spearman.toFixed(2)} across ${cal.n_counties.toLocaleString("en-US")} counties.`}
            >
              <Legend items={[{ swatch: dot("#1d8fc0", "#1d8fc0"), label: "within 2×" }, { swatch: dot("#fff", "#1d8fc0"), label: "outside" }]} />
              <StateScatter onHover={set("flood")} />
            </Card>
          </Reveal>
          <Reveal delay={0.06}>
            <Card
              kicker="FloodTwin · Hurricane Sandy"
              color="#1d8fc0"
              title={`${ft.mae.toFixed(2)} m mean error at surveyed high-water marks`}
              readout={hover.twin || `${ft.n} USGS high-water marks, Hoboken and Manhattan`}
              note="Peak water level from the simulation against marks surveyed by the USGS after the storm."
            >
              <Legend items={[{ swatch: dot("#fff"), label: "surveyed" }, { swatch: dot("#1d8fc0", "#1d8fc0"), label: "model" }]} />
              <Marks onHover={set("twin")} />
            </Card>
          </Reveal>
          <Reveal delay={0.12}>
            <Card
              kicker="Hurricane · 19 storms"
              color="#6b5df0"
              title={`${home.hurricane.inside} of ${home.hurricane.n} storms inside the predicted range`}
              readout={hover.hurricane || "Each storm was predicted with that storm left out of the fit"}
              note="Average FEMA-verified loss per inspected home. The bar is the 80% range the model gave before seeing the storm."
            >
              <Legend items={[{ swatch: bar("#6b5df0"), label: "predicted 80% range" }, { swatch: dot(INK), label: "observed" }]} />
              <Intervals
                rows={home.hurricane.storms.map((s) => ({ name: s.storm, obs: s.obs, pred: s.pred, lo: s.lo, hi: s.hi }))}
                color="#6b5df0"
                log
                fmt={(n) => usd(n, 0)}
                axis={[500, 2000, 8000, 32000]}
                onHover={set("hurricane")}
                label="Observed average loss per storm against the predicted 80% range"
              />
            </Card>
          </Reveal>
          <Reveal delay={0.18}>
            <Card
              kicker="Wildfire · 31 fires"
              color="#e2591c"
              title={`${home.wildfire.inside} of ${home.wildfire.n} fires inside the predicted range`}
              readout={hover.wildfire || "Each fire was predicted with that fire left out of the fit"}
              note="Share of inspected structures destroyed. The bar is the 80% range the model gave before seeing the fire."
            >
              <Legend items={[{ swatch: bar("#e2591c"), label: "predicted 80% range" }, { swatch: dot(INK), label: "observed" }]} />
              <Intervals
                rows={home.wildfire.fires.map((s) => ({ name: s.event, obs: s.obs, pred: s.pred, lo: s.lo, hi: s.hi }))}
                color="#e2591c"
                fmt={(n) => pct(n)}
                axis={[0, 0.25, 0.5, 0.75, 1]}
                onHover={set("wildfire")}
                label="Observed share destroyed per fire against the predicted 80% range"
              />
            </Card>
          </Reveal>
        </div>
      </div>
    </section>
  );
}
