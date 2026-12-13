"use client";

import { motion, useInView, useReducedMotion } from "framer-motion";
import { useRef, useState, type ReactNode } from "react";
import scale from "@/data/scale.json";
import { int, usd } from "@/lib/format";
import Reveal from "../Reveal";
import DataTable from "../viz/table";
import { Key, useTip } from "../viz/tip";
import Head from "./Head";

/* Every figure in this section is counted by tools/build_scale_data.py from the files the models read,
   or taken from a product's own run logs (marked "from the run log"). */

type Fact = { id: string; value: number; unit: string; label: string; detail: string; kind: string };
const fact = (p: "flood" | "floodtwin" | "hurricane" | "wildfire", id: string): Fact => {
  const f = (scale[p].facts as Fact[]).find((x) => x.id === id);
  if (!f) throw new Error(`scale.json has no ${p}.${id}`);
  return f;
};

/** 1,070,997,410,736 -> "1.07 trillion" */
function big(n: number, digits = 2): string {
  const a = Math.abs(n);
  const cut = (v: number) => (v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v.toFixed(digits));
  if (a >= 1e12) return `${cut(n / 1e12)} trillion`;
  if (a >= 1e9) return `${cut(n / 1e9)} billion`;
  if (a >= 1e6) return `${cut(n / 1e6)} million`;
  return int(n);
}

function Figure({ title, sub, children, wide }: { title: string; sub: string; children: ReactNode; wide?: boolean }) {
  return (
    <div className={`card flex h-full flex-col overflow-hidden ${wide ? "" : ""}`}>
      <div className="border-b border-line px-5 py-3.5 sm:px-7">
        <h3 className="text-[14px] font-semibold tracking-[-0.01em] text-fg">{title}</h3>
        <p className="caption mt-0.5">{sub}</p>
      </div>
      <div className="flex-1 p-5 sm:p-7">{children}</div>
    </div>
  );
}

/* ── 1. The flood model, stage by stage, on a log scale ─────────────────────────────────────────── */

const LADDER = ["hourly_flows_read", "rain_cell_simulations", "elevation_cells", "loss_evaluations", "structures_screened", "buildings", "claims_calibration"];
const LADDER_NAME: Record<string, string> = {
  hourly_flows_read: "Hourly river flows read",
  rain_cell_simulations: "Rainfall-flood cell simulations",
  elevation_cells: "Elevation cells",
  loss_evaluations: "Building-level loss evaluations",
  structures_screened: "Structure records screened",
  buildings: "Buildings with their own loss figure",
  claims_calibration: "Insurance claims for calibration",
};

function Ladder() {
  const tip = useTip();
  const ref = useRef<HTMLDivElement | null>(null);
  const inView = useInView(ref, { once: true, margin: "0px 0px -15% 0px" });
  const reduce = useReducedMotion();
  const rows = LADDER.map((id) => fact("flood", id));
  const LO = 5.6;
  const HI = 12.4;
  const pos = (v: number) => ((Math.log10(v) - LO) / (HI - LO)) * 100;
  const ticks = [
    { v: 1e6, label: "1 million" },
    { v: 1e9, label: "1 billion" },
    { v: 1e12, label: "1 trillion" },
  ];
  return (
    <div ref={tip.ref} className="relative">
      <div ref={ref}>
        {rows.map((r, i) => {
          const out = r.id === "buildings";
          return (
            <div
              key={r.id}
              tabIndex={0}
              className="grid grid-cols-[minmax(0,1fr)_84px] items-center gap-x-4 rounded-md py-[7px] outline-none transition-colors hover:bg-panel-2 focus-visible:bg-panel-2 sm:grid-cols-[232px_minmax(0,1fr)_112px]"
              onPointerMove={(e) => tip.show(e, { value: `${int(r.value)}`, label: r.unit, rows: [{ k: r.kind === "documented" ? "From the run log" : "Counted from the files", v: "" }] })}
              onPointerLeave={tip.hide}
              onFocus={(e) => tip.show(e, { value: int(r.value), label: r.unit })}
              onBlur={tip.hide}
            >
              <span className="col-span-2 flex items-baseline gap-2 pl-1 text-[13.5px] text-fg sm:col-span-1">
                <span className="mono w-4 text-[10px] text-fg-3">{i + 1}</span>
                <span className={out ? "font-semibold" : ""}>{LADDER_NAME[r.id]}</span>
              </span>
              <div className="relative h-4">
                {ticks.map((t) => (
                  <span key={t.v} className="absolute inset-y-[-7px] w-px bg-line" style={{ left: `${pos(t.v)}%` }} />
                ))}
                <motion.span
                  className="absolute left-0 top-1/2 h-px -translate-y-1/2 bg-line-2"
                  initial={reduce ? false : { width: 0 }}
                  animate={inView ? { width: `${pos(r.value)}%` } : undefined}
                  transition={{ duration: 0.9, delay: i * 0.06, ease: [0.2, 0.8, 0.2, 1] }}
                  style={reduce ? { width: `${pos(r.value)}%` } : undefined}
                />
                <motion.span
                  className="absolute top-1/2 h-[11px] w-[11px] -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-panel"
                  style={{ background: out ? "var(--fg)" : "var(--flood)", ...(reduce ? { left: `${pos(r.value)}%` } : {}) }}
                  initial={reduce ? false : { left: "0%" }}
                  animate={inView ? { left: `${pos(r.value)}%` } : undefined}
                  transition={{ duration: 0.9, delay: i * 0.06, ease: [0.2, 0.8, 0.2, 1] }}
                />
              </div>
              <span className="num text-right text-[13px] font-medium text-fg">{big(r.value)}</span>
            </div>
          );
        })}
        <div className="mt-1 hidden grid-cols-[232px_minmax(0,1fr)_112px] gap-x-4 sm:grid">
          <span />
          <div className="relative h-5">
            {ticks.map((t) => (
              <span key={t.v} className="absolute top-1 -translate-x-1/2 whitespace-nowrap text-[10.5px] text-fg-3" style={{ left: `${pos(t.v)}%` }}>
                {t.label}
              </span>
            ))}
          </div>
          <span />
        </div>
      </div>
      {tip.node}
      <p className="caption mt-4 max-w-[70ch]">
        Records at each stage of the national flood model, on a log scale: each gridline is a thousand times the one before. The stages count different
        things, so they are not for adding up. The river-flow count comes from the run log; the others are counted from the files.
      </p>
      <DataTable head={["Stage", "Records", "What is counted"]} rows={rows.map((r) => [LADDER_NAME[r.id], int(r.value), r.unit])} />
    </div>
  );
}

/* ── 2. Coverage: buildings by state on a tile grid ─────────────────────────────────────────────────── */

const TILES: Record<string, [number, number]> = {
  ME: [11, 0],
  WI: [6, 1], VT: [10, 1], NH: [11, 1],
  WA: [1, 2], ID: [2, 2], MT: [3, 2], ND: [4, 2], MN: [5, 2], IL: [6, 2], MI: [7, 2], NY: [9, 2], MA: [10, 2],
  OR: [1, 3], NV: [2, 3], WY: [3, 3], SD: [4, 3], IA: [5, 3], IN: [6, 3], OH: [7, 3], PA: [8, 3], NJ: [9, 3], CT: [10, 3], RI: [11, 3],
  CA: [1, 4], UT: [2, 4], CO: [3, 4], NE: [4, 4], MO: [5, 4], KY: [6, 4], WV: [7, 4], VA: [8, 4], MD: [9, 4], DE: [10, 4],
  AZ: [2, 5], NM: [3, 5], KS: [4, 5], AR: [5, 5], TN: [6, 5], NC: [7, 5], SC: [8, 5], DC: [9, 5],
  OK: [4, 6], LA: [5, 6], MS: [6, 6], AL: [7, 6], GA: [8, 6],
  TX: [4, 7], FL: [9, 7],
};
const BREAKS = [0.5, 1, 2, 3, 5, 8]; // million buildings; seven classes

function StateTiles() {
  const tip = useTip();
  const [hot, setHot] = useState<string | null>(null);
  const rows = scale.flood.series.buildings_by_state.rows;
  const cls = (n: number) => BREAKS.filter((b) => n / 1e6 >= b).length + 1;
  const S = 34;
  const G = 3;
  const W = 12 * (S + G) - G;
  const H = 8 * (S + G) - G;
  return (
    <div ref={tip.ref} className="relative">
      <svg viewBox={`${S + G} 0 ${W - S - G} ${H}`} className="chart w-full" role="img" aria-label="Residential buildings in the flood model by state, on a tile grid of the 48 contiguous states and the District of Columbia">
        {rows.map((r) => {
          const at = TILES[r.abbr];
          if (!at) return null;
          const c = cls(r.buildings);
          const x = at[0] * (S + G);
          const y = at[1] * (S + G);
          return (
            <g
              key={r.abbr}
              tabIndex={0}
              className="cursor-default outline-none"
              onPointerMove={(e) => {
                setHot(r.abbr);
                tip.show(e, { value: `${big(r.buildings)} buildings`, label: r.name, rows: [{ k: "Replacement value", v: usd(r.value_usd) }] });
              }}
              onPointerLeave={() => {
                setHot(null);
                tip.hide();
              }}
              onFocus={(e) => tip.show(e, { value: `${big(r.buildings)} buildings`, label: r.name })}
              onBlur={tip.hide}
            >
              <rect x={x} y={y} width={S} height={S} rx="4" style={{ fill: `var(--flood-${c})`, stroke: hot === r.abbr ? "var(--fg)" : "transparent", strokeWidth: 1.5 }} />
              <text x={x + S / 2} y={y + S / 2 + 3.5} textAnchor="middle" fontSize="9.5" style={{ fill: c >= 5 ? "var(--panel)" : "var(--fg)", fontWeight: 500, pointerEvents: "none" }}>
                {r.abbr}
              </text>
            </g>
          );
        })}
      </svg>
      <div className="mt-4 flex items-center gap-3">
        <span className="caption">Buildings, million</span>
        <div className="flex gap-[2px]">
          {[1, 2, 3, 4, 5, 6, 7].map((c) => (
            <span key={c} className="h-2.5 w-7 first:rounded-l-sm last:rounded-r-sm" style={{ background: `var(--flood-${c})` }} />
          ))}
        </div>
        <span className="caption num">under 0.5 to over 8</span>
      </div>
      {tip.node}
      <DataTable
        head={["State", "Buildings", "Replacement value"]}
        rows={[...rows].sort((a, b) => b.buildings - a.buildings).map((r) => [r.name, int(r.buildings), usd(r.value_usd)])}
      />
    </div>
  );
}

/* ── 3. The claims record behind the calibration ────────────────────────────────────────────────── */

const NAMED: Record<number, string> = { 2005: "Katrina", 2012: "Sandy", 2017: "Harvey" };

function ClaimsByYear() {
  const tip = useTip();
  const [hot, setHot] = useState<number | null>(null);
  const rows = scale.flood.series.claims_by_year.rows;
  const W = 520;
  const H = 230;
  const m = { l: 38, r: 8, t: 22, b: 24 };
  const max = 300000;
  const slot = (W - m.l - m.r) / rows.length;
  const bw = Math.min(8, slot - 2);
  const y = (v: number) => m.t + (1 - v / max) * (H - m.t - m.b);
  const base = H - m.b;
  return (
    <div ref={tip.ref} className="relative">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="chart w-full touch-none"
        role="img"
        aria-label="Federal flood insurance claims used for calibration, by year of loss, 1980 to 2024"
        onPointerMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          const i = Math.min(rows.length - 1, Math.max(0, Math.floor((((e.clientX - r.left) / r.width) * W - m.l) / slot)));
          const d = rows[i];
          setHot(d.year);
          tip.show(e, { value: `${int(d.claims)} claims`, label: `${d.year}${NAMED[d.year] ? `, the year of ${NAMED[d.year]}` : ""}`, rows: [{ k: "Damage, 2025 dollars", v: usd(d.damage_usd_2025) }] });
        }}
        onPointerLeave={() => {
          setHot(null);
          tip.hide();
        }}
      >
        {[0, 100000, 200000, 300000].map((g) => (
          <g key={g}>
            <line x1={m.l} x2={W - m.r} y1={y(g)} y2={y(g)} className={g === 0 ? "axis" : "grid"} />
            <text x={m.l - 7} y={y(g) + 3.5} textAnchor="end" fontSize="10.5">
              {g === 0 ? "0" : `${g / 1000}K`}
            </text>
          </g>
        ))}
        {rows.map((d, i) => {
          const cx = m.l + slot * (i + 0.5);
          const top = y(d.claims);
          return (
            <g key={d.year}>
              <path
                d={`M${cx - bw / 2} ${base} V${top + 2} q0 -2 2 -2 h${bw - 4} q2 0 2 2 V${base} Z`}
                style={{ fill: "var(--flood)", opacity: hot != null && hot !== d.year ? 0.4 : 1, transition: "opacity .12s" }}
              />
              {d.year % 10 === 0 && (
                <text x={cx} y={base + 15} textAnchor="middle" fontSize="10.5">
                  {d.year}
                </text>
              )}
              {NAMED[d.year] && (
                <text x={cx} y={top - 7} textAnchor="middle" fontSize="10.5" style={{ fill: "var(--fg)", fontWeight: 500 }}>
                  {NAMED[d.year]}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      {tip.node}
      <DataTable head={["Year", "Claims", "Damage, 2025 dollars"]} rows={rows.map((d) => [d.year, int(d.claims), usd(d.damage_usd_2025)])} />
    </div>
  );
}

/* ── 4 and 5. Ranked bars: inspected homes by storm, inspected structures by fire ─────────────────── */

type BarRow = { name: string; total: number; part?: number; tip: { k: string; v: string }[] };

function RankedBars({ rows, color, partLabel, restLabel, unit, label }: { rows: BarRow[]; color: string; partLabel?: string; restLabel?: string; unit: string; label: string }) {
  const tip = useTip();
  const max = Math.max(...rows.map((r) => r.total));
  return (
    <div ref={tip.ref} className="relative" role="img" aria-label={label}>
      {partLabel && (
        <div className="mb-3 flex gap-5">
          <Key color={color}>{partLabel}</Key>
          <Key color="var(--line-2)">{restLabel}</Key>
        </div>
      )}
      <div>
        {rows.map((r) => (
          <div
            key={r.name}
            tabIndex={0}
            className="grid grid-cols-[132px_minmax(0,1fr)_58px] items-center gap-3 rounded-md px-1 py-[5px] outline-none transition-colors hover:bg-panel-2 focus-visible:bg-panel-2"
            onPointerMove={(e) => tip.show(e, { value: `${int(r.total)} ${unit}`, label: r.name, rows: r.tip })}
            onPointerLeave={tip.hide}
            onFocus={(e) => tip.show(e, { value: `${int(r.total)} ${unit}`, label: r.name })}
            onBlur={tip.hide}
          >
            <span className="truncate text-[12.5px] text-fg">{r.name}</span>
            <div className="flex h-[10px] gap-[2px]">
              {r.part != null ? (
                <>
                  <span className="h-full" style={{ width: `${(r.part / max) * 100}%`, background: color }} />
                  <span className="h-full rounded-r-[3px] bg-line-2" style={{ width: `${((r.total - r.part) / max) * 100}%` }} />
                </>
              ) : (
                <span className="h-full rounded-r-[3px]" style={{ width: `${(r.total / max) * 100}%`, background: color }} />
              )}
            </div>
            <span className="num text-right text-[12px] text-fg-2">{int(r.total)}</span>
          </div>
        ))}
      </div>
      {tip.node}
    </div>
  );
}

function StormBars() {
  const rows = scale.hurricane.series.homes_by_storm.rows;
  return (
    <>
      <RankedBars
        color="var(--hurricane)"
        unit="homes"
        label="Inspected homes in the hurricane loss model by storm, 2016 to 2024"
        rows={rows.map((r) => ({
          name: `${r.storm} ${r.year}`,
          total: r.homes,
          tip: [
            { k: "FEMA-verified loss", v: usd(r.verified_loss_usd) },
            { k: "States", v: String(r.states) },
          ],
        }))}
      />
      <DataTable head={["Storm", "Homes inspected", "Verified loss"]} rows={rows.map((r) => [`${r.storm} ${r.year}`, int(r.homes), usd(r.verified_loss_usd)])} />
    </>
  );
}

function FireBars() {
  type FireRow = { fire: string; year: number | null; structures: number; destroyed: number };
  const all: FireRow[] = scale.wildfire.series.structures_by_fire.rows;
  const top = all.filter((r) => r.year != null).slice(0, 12);
  const rest = all.filter((r) => !top.includes(r));
  const other = { n: fact("wildfire", "fires").value - top.length, structures: rest.reduce((s, r) => s + r.structures, 0), destroyed: rest.reduce((s, r) => s + r.destroyed, 0) };
  const rows: BarRow[] = [
    ...top.map((r) => ({
      name: `${r.fire.replace("Lightning Cmplx", "Complex")} ${r.year}`,
      total: r.structures,
      part: r.destroyed,
      tip: [
        { k: "Destroyed", v: int(r.destroyed) },
        { k: "Share destroyed", v: `${Math.round((r.destroyed / r.structures) * 100)}%` },
      ],
    })),
    {
      name: `${other.n} other fires`,
      total: other.structures,
      part: other.destroyed,
      tip: [
        { k: "Destroyed", v: int(other.destroyed) },
        { k: "Share destroyed", v: `${Math.round((other.destroyed / other.structures) * 100)}%` },
      ],
    },
  ];
  return (
    <>
      <RankedBars color="var(--wildfire)" partLabel="Destroyed" restLabel="Not destroyed" unit="structures" label="Inspected structures in the wildfire model by fire, with the share destroyed" rows={rows} />
      <DataTable head={["Fire", "Structures", "Destroyed"]} rows={rows.map((r) => [r.name, int(r.total), int(r.part ?? 0)])} />
    </>
  );
}

export default function Scale() {
  const f = (id: string) => fact("flood", id);
  // share of the residential buildings in the national inventory that the model covers (Alaska and Hawaii are not modelled)
  const funnel = scale.flood.series.exposure_funnel.rows;
  const allHomes = funnel.find((r) => r.stage.startsWith("Residential buildings"))?.buildings ?? 0;
  const coverage = allHomes ? `${((f("buildings").value / allHomes) * 100).toFixed(1)}%` : "nearly all";
  const tiles = [
    { v: `${(f("buildings").value / 1e6).toFixed(1)}M`, k: "residential buildings, modelled building by building", d: `${coverage} of US residential buildings, in ${int(f("counties").value)} counties` },
    { v: `$${(f("replacement_value_usd").value / 1e12).toFixed(1)}T`, k: "replacement value covered", d: `${big(f("housing_units").value, 0)} housing units` },
    { v: big(f("reaches_flood_frequency").value), k: "river reaches with a flood-frequency curve", d: `${f("flow_record_years").value} years of hourly flow` },
    { v: int(f("rain_simulations").value), k: "rainfall-flood simulations on a GPU", d: `${int(f("watersheds").value)} watersheds, each under 11 design storms` },
  ];
  const h = (id: string) => fact("hurricane", id);
  const w = (id: string) => fact("wildfire", id);

  return (
    <section id="scale" className="band-alt relative py-24 lg:py-32">
      <div className="wrap">
        <Head
          index="04"
          kicker="The data behind it"
          title="From a trillion river readings to a loss figure for every building"
          lede={`Every result starts at a single property: ${(f("buildings").value / 1e6).toFixed(1)} million residential buildings are modelled building by building, ${coverage} of the national inventory. A figure for a loan book, a neighbourhood or a state is the sum of its buildings. Every number here is counted from the files the models read, and each chart opens as a table.`}
        />

        <div className="mt-12 grid gap-5 lg:grid-cols-12">
          <Reveal className="lg:col-span-8">
            <Figure title="The flood model, stage by stage" sub="How many records pass through each step, from raw observations to a loss figure for each building">
              <Ladder />
            </Figure>
          </Reveal>
          <Reveal delay={0.06} className="lg:col-span-4">
            <dl className="card grid h-full grid-cols-2 lg:grid-cols-1">
              {tiles.map((t, i) => (
                <div key={t.k} className={`px-5 py-5 sm:px-7 ${i > 0 ? "lg:border-t" : ""} ${i % 2 === 1 ? "border-l lg:border-l-0" : ""} ${i > 1 ? "border-t" : ""} border-line`}>
                  <dd className="text-[clamp(26px,2.6vw,36px)] font-medium leading-none tracking-[-0.04em] text-fg">{t.v}</dd>
                  <dt className="mt-2 text-[13px] font-medium leading-snug text-fg">{t.k}</dt>
                  <dd className="caption mt-0.5">{t.d}</dd>
                </div>
              ))}
            </dl>
          </Reveal>

          <Reveal className="lg:col-span-5">
            <Figure title="Every state in the contiguous US" sub={`${int(f("buildings").value)} residential buildings, shaded by the number in each state`}>
              <StateTiles />
            </Figure>
          </Reveal>
          <Reveal delay={0.06} className="lg:col-span-7">
            <Figure
              title={`${big(f("claims_calibration").value)} insurance claims keep it honest`}
              sub={`Federal flood insurance claims used for calibration, by year of loss, 1980 to 2024: ${usd(f("claims_damage_usd_2025").value)} of damage in 2025 dollars`}
            >
              <ClaimsByYear />
            </Figure>
          </Reveal>

          <Reveal className="lg:col-span-6">
            <Figure
              title={`Hurricane: ${int(h("homes_inspected").value)} inspected homes in ${h("storms").value} storms`}
              sub={`FEMA inspections behind the household-loss model, with ${usd(h("verified_loss_usd").value)} of verified loss, and ${int(h("buildings_observed").value)} buildings with an observed outcome behind the fragility curves`}
            >
              <StormBars />
            </Figure>
          </Reveal>
          <Reveal delay={0.06} className="lg:col-span-6">
            <Figure
              title={`Wildfire: ${int(w("structures").value)} inspected structures in ${w("fires").value} fires`}
              sub={`CAL FIRE damage inspections, 2018 to 2025, with ${w("fields_per_record").value} fields recorded for each structure; ${int(w("structures_destroyed").value)} were destroyed`}
            >
              <FireBars />
            </Figure>
          </Reveal>
        </div>
      </div>
    </section>
  );
}
