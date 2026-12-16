"use client";

import { useState } from "react";
import { clamp, int, usd } from "@/lib/format";
import { useJson } from "../console/parts";
import DataTable from "../viz/table";
import { Key, useTip } from "../viz/tip";
import { BasisSwitch, useBasis } from "./basis";
import { PERIL_LABEL, SCENARIOS, valueOf, type Basis, type PerilKey, type Scenario } from "./data";

/** public/data/flood/samples.json: the full product record for six ZIP codes. */
type M = { aal_usd: number; aal_ratio: number; l100_usd: number; l100_ratio: number; l1000_usd: number; l1000_ratio: number; n_bldg_flooded_100yr: number; pct_bldg_flooded_100yr: number };
type Crest = "fixed-crest" | "raised-crest";
type Losses = Record<Crest, Record<Scenario, Record<PerilKey, M>>>;
type Curves = Record<Crest, Record<Scenario, Record<PerilKey, number[]>>>;
type Zip = {
  zip5: string;
  place: string;
  state: string;
  n_res_buildings: number;
  n_housing_units: number;
  value_total_usd: number;
  value_struct_usd: number;
  pop_night: number;
  n_bldg_defended: number;
  n_bldg_postfirm: number;
  price_level: string;
  model_version: string;
  metrics: Losses;
  metrics_structure?: Losses;
  loss_by_return_period_usd: Curves;
  loss_by_return_period_usd_structure?: Curves;
};
type Samples = { meta: { return_periods: number[] }; zips: Zip[] };

const signed = (x: number) => `${x >= 0 ? "+" : "−"}${Math.abs(x * 100).toFixed(0)}%`;

/** Loss when every building sees its own flood of a given return period, today and in 2060. */
function LossCurve({ z, rps, basis }: { z: Zip; rps: number[]; basis: Basis }) {
  const tip = useTip();
  const [hot, setHot] = useState<number | null>(null);
  const curves = (basis === "structure" && z.loss_by_return_period_usd_structure) || z.loss_by_return_period_usd;
  const now = curves["fixed-crest"].baseline.combined;
  const fut = curves["fixed-crest"].ssp585_2060.combined;
  const W = 340;
  const H = 236;
  const m = { l: 44, r: 12, t: 12, b: 36 };
  const max = Math.max(...now, ...fut, 1);
  const step = (() => {
    const raw = max / 4;
    const p = Math.pow(10, Math.floor(Math.log10(raw)));
    return [1, 2, 2.5, 5, 10].map((k) => k * p).find((s) => s >= raw) ?? raw;
  })();
  const top = step * Math.ceil(max / step);
  const x = (rp: number) => m.l + (Math.log(rp / rps[0]) / Math.log(rps[rps.length - 1] / rps[0])) * (W - m.l - m.r);
  const y = (v: number) => m.t + (1 - v / top) * (H - m.t - m.b);
  const d = (ys: number[]) => ys.map((v, i) => `${i ? "L" : "M"}${x(rps[i]).toFixed(1)} ${y(v).toFixed(1)}`).join(" ");
  const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step);
  return (
    <div ref={tip.ref} className="relative">
      <div className="mb-2 flex gap-5">
        <Key color="var(--fg-3)" line>
          Today
        </Key>
        <Key color="var(--flood)" line>
          2060, SSP5-8.5
        </Key>
      </div>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="chart w-full touch-none"
        role="img"
        aria-label={`Loss in ${z.place} by return period, today and in 2060 under SSP5-8.5`}
        onPointerMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          const px = ((e.clientX - r.left) / r.width) * W;
          let best = 0;
          rps.forEach((rp, i) => {
            if (Math.abs(x(rp) - px) < Math.abs(x(rps[best]) - px)) best = i;
          });
          setHot(best);
          tip.show(e, {
            value: `1-in-${int(rps[best])}-year flood`,
            rows: [
              { k: "Today", v: usd(now[best]), color: "var(--fg-3)" },
              { k: "2060, SSP5-8.5", v: usd(fut[best]), color: "var(--flood)" },
            ],
          });
        }}
        onPointerLeave={() => {
          setHot(null);
          tip.hide();
        }}
      >
        {ticks.map((t) => (
          <g key={t}>
            <line x1={m.l} x2={W - m.r} y1={y(t)} y2={y(t)} className={t === 0 ? "axis" : "grid"} />
            <text x={m.l - 8} y={y(t) + 3.5} textAnchor="end" fontSize="10.5">
              {t === 0 ? "0" : usd(t, t < 1e7 && t >= 1e6 ? 1 : 0)}
            </text>
          </g>
        ))}
        {rps.map((rp, i) =>
          rp === 500 ? null : (
          <text key={rp} x={x(rp)} y={H - m.b + 15} textAnchor={i === rps.length - 1 ? "end" : "middle"} fontSize="10.5">
            {int(rp)}
          </text>
          ),
        )}
        <text x={(m.l + W - m.r) / 2} y={H - 4} textAnchor="middle" fontSize="10.5">
          Return period, years
        </text>
        <path d={`${d(fut)} L${x(rps[rps.length - 1])} ${y(0)} L${x(rps[0])} ${y(0)} Z`} className="fill-flood" opacity="0.08" />
        <path d={d(now)} fill="none" strokeWidth="2" strokeLinejoin="round" style={{ stroke: "var(--fg-3)" }} />
        <path d={d(fut)} fill="none" strokeWidth="2" strokeLinejoin="round" className="stroke-flood" />
        {hot != null && (
          <g>
            <line x1={x(rps[hot])} x2={x(rps[hot])} y1={m.t} y2={H - m.b} style={{ stroke: "var(--fg-2)" }} strokeWidth="1" />
            <circle cx={x(rps[hot])} cy={y(now[hot])} r="4" strokeWidth="2" style={{ fill: "var(--fg-3)", stroke: "var(--panel)" }} />
            <circle cx={x(rps[hot])} cy={y(fut[hot])} r="4" strokeWidth="2" className="fill-flood" style={{ stroke: "var(--panel)" }} />
          </g>
        )}
      </svg>
      {tip.node}
      <DataTable head={["Return period", "Today", "2060, SSP5-8.5"]} rows={rps.map((rp, i) => [`1 in ${int(rp)}`, usd(now[i]), usd(fut[i])])} />
    </div>
  );
}

function Report({ z, rps, basis }: { z: Zip; rps: number[]; basis: Basis }) {
  const losses = (basis === "structure" && z.metrics_structure) || z.metrics;
  const fx = losses["fixed-crest"];
  const rz = losses["raised-crest"];
  const b = fx.baseline.combined;
  const perils = (["pluvial", "fluvial", "coastal"] as PerilKey[]).map((p, i) => ({ p, v: fx.baseline[p].aal_usd, tone: ["var(--flood-6)", "var(--flood-4)", "var(--flood-2)"][i] }));
  const sum = perils.reduce((s, q) => s + q.v, 0) || 1;
  const facts: [string, string][] = [
    ["Residential buildings", int(z.n_res_buildings)],
    ["Housing units", int(z.n_housing_units)],
    ["Residents", int(z.pop_night)],
    basis === "structure" ? ["Structure replacement value", usd(z.value_struct_usd)] : ["Replacement value, with contents", usd(z.value_total_usd)],
    ["Behind a flood defence", int(z.n_bldg_defended)],
    ["Built to flood-map rules", int(z.n_bldg_postfirm)],
  ];
  return (
    <div className="grid lg:grid-cols-12">
      <div className="border-b border-line p-5 sm:p-7 lg:col-span-4 lg:border-b-0 lg:border-r">
        <span className="eyebrow">Sample area · ZIP code {z.zip5}</span>
        <h3 className="mt-2 text-[26px] font-medium leading-tight tracking-[-0.03em] text-fg">{z.place}</h3>
        <dl className="mt-6 grid grid-cols-2 gap-x-4 gap-y-5">
          <div>
            <dt className="metric-label">Annual loss</dt>
            <dd className="mt-1 text-[24px] font-medium leading-none tracking-[-0.035em] text-fg">{usd(b.aal_usd)}</dd>
            <dd className="metric-sub mt-1">${(b.aal_ratio * 1000).toFixed(2)} per $1,000 of {valueOf(basis)}</dd>
          </div>
          <div>
            <dt className="metric-label">1-in-100 loss</dt>
            <dd className="mt-1 text-[24px] font-medium leading-none tracking-[-0.035em] text-fg">{usd(b.l100_usd)}</dd>
            <dd className="metric-sub mt-1">{(b.l100_ratio * 100).toFixed(1)}% of {valueOf(basis)}</dd>
          </div>
          <div>
            <dt className="metric-label">1-in-1,000 loss</dt>
            <dd className="mt-1 text-[24px] font-medium leading-none tracking-[-0.035em] text-fg">{usd(b.l1000_usd)}</dd>
            <dd className="metric-sub mt-1">{(b.l1000_ratio * 100).toFixed(1)}% of {valueOf(basis)}</dd>
          </div>
          <div>
            <dt className="metric-label">Wet at 1-in-100</dt>
            <dd className="mt-1 text-[24px] font-medium leading-none tracking-[-0.035em] text-fg">{int(b.n_bldg_flooded_100yr)}</dd>
            <dd className="metric-sub mt-1">{(b.pct_bldg_flooded_100yr * 100).toFixed(1)}% of buildings</dd>
          </div>
        </dl>
        <div className="mt-7">
          <div className="metric-label mb-2.5">Annual loss by flood type</div>
          <div className="flex h-[10px] gap-[2px] overflow-hidden rounded-full">
            {perils.map((q) => (q.v > 0 ? <span key={q.p} style={{ width: `${clamp(q.v / sum, 0, 1) * 100}%`, background: q.tone }} /> : null))}
          </div>
          <div className="mt-2.5 grid grid-cols-3 gap-2">
            {perils.map((q) => (
              <div key={q.p}>
                <Key color={q.tone}>{PERIL_LABEL[q.p]}</Key>
                <div className="num mt-0.5 text-[13px] font-medium text-fg">{usd(q.v)}</div>
              </div>
            ))}
          </div>
        </div>
        <dl className="mt-7 space-y-2 border-t border-line pt-4 text-[13px]">
          {facts.map(([k, v]) => (
            <div key={k} className="flex justify-between">
              <dt className="text-fg-3">{k}</dt>
              <dd className="num text-fg">{v}</dd>
            </div>
          ))}
        </dl>
      </div>

      <div className="border-b border-line p-5 sm:p-7 lg:col-span-4 lg:border-b-0 lg:border-r">
        <h4 className="text-[14px] font-semibold tracking-[-0.01em] text-fg">Loss by return period</h4>
        <p className="caption mb-4 mt-0.5">The loss when every building sees its own flood of that rarity</p>
        <LossCurve z={z} rps={rps} basis={basis} />
      </div>

      <div className="p-5 sm:p-7 lg:col-span-4">
        <h4 className="text-[14px] font-semibold tracking-[-0.01em] text-fg">Climate pathways</h4>
        <p className="caption mb-4 mt-0.5">Average annual loss, all flood types</p>
        <table className="dtable">
          <thead>
            <tr>
              <th>Scenario</th>
              <th>Defences as today</th>
              <th>Raised</th>
            </tr>
          </thead>
          <tbody>
            {SCENARIOS.map((s) => {
              const a = fx[s.id].combined.aal_usd;
              const r = rz[s.id].combined.aal_usd;
              return (
                <tr key={s.id}>
                  <td>{s.short}</td>
                  <td>
                    {usd(a)}
                    {s.id !== "baseline" && <span className="ml-2 text-fg-3">{signed(a / b.aal_usd - 1)}</span>}
                  </td>
                  <td className="!text-fg-2">{s.id === "baseline" ? "–" : Math.abs(r - a) < 0.5 ? "same" : usd(r)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <p className="caption mt-4">
          Raised: defences are raised with the hazard and keep their design standard. Where an area has no river or coastal defence, the two columns
          are the same.
        </p>
        <p className="caption mt-3">
          Model {z.model_version} · {z.price_level}
        </p>
      </div>
    </div>
  );
}

export default function SampleReports() {
  const data = useJson<Samples>("data/flood/samples.json");
  const want = useBasis();
  const [zip, setZip] = useState<string | null>(null);
  if (!data) {
    return (
      <div className="card grid h-[320px] place-items-center">
        <span className="eyebrow">{data === undefined ? "Sample reports unavailable" : "Loading sample reports"}</span>
      </div>
    );
  }
  const z = data.zips.find((q) => q.zip5 === zip) ?? data.zips[0];
  // a copy of the data cached before structure losses were added does not have them
  const basis: Basis = want === "structure" && z.metrics_structure ? "structure" : "total";
  return (
    <div className="card-raised overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-b border-line px-5 py-4 sm:px-7">
        <div role="tablist" aria-label="Sample area" className="flex flex-wrap gap-2">
        {data.zips.map((q) => (
          <button
            key={q.zip5}
            type="button"
            role="tab"
            aria-selected={q.zip5 === z.zip5}
            onClick={() => setZip(q.zip5)}
            className={`h-9 rounded-full border px-4 text-[13px] transition-colors ${q.zip5 === z.zip5 ? "border-ink bg-ink text-ink-fg" : "border-line-2 text-fg-2 hover:border-fg hover:text-fg"}`}
          >
            {q.place} <span className="mono ml-1 text-[11px] opacity-70">{q.zip5}</span>
          </button>
        ))}
        </div>
        <BasisSwitch />
      </div>
      <Report z={z} rps={data.meta.return_periods} basis={basis} />
    </div>
  );
}
