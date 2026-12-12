"use client";

import type { ReactNode } from "react";
import home from "@/data/home.json";
import { int, MS_TO_MPH } from "@/lib/format";
import { PERILS, type Peril } from "@/lib/site";
import { useJson } from "../console/parts";
import Reveal from "../Reveal";

type Curves = {
  hurricane: { x_ms: number[]; typical: { label: string; p_any: number[]; p_des: number[] }; code2010: { label: string; p_any: number[]; p_des: number[] } };
  wildfire: { x_pct: number[]; typical: { label: string; p: number[] }; hardened: { label: string; p: number[] } };
};

/** Two response curves on one small panel: the reference building and the mitigated one. */
function MiniCurve({
  xs,
  a,
  b,
  color,
  xTicks,
  labelA,
  labelB,
  caption,
}: {
  xs: number[];
  a: number[];
  b: number[];
  color: string;
  xTicks: { v: number; label: string }[];
  labelA: string;
  labelB: string;
  caption: string;
}) {
  const W = 320;
  const H = 150;
  const m = { l: 30, r: 8, t: 14, b: 22 };
  const x0 = xs[0];
  const x1 = xs[xs.length - 1];
  const x = (v: number) => m.l + ((v - x0) / (x1 - x0)) * (W - m.l - m.r);
  const y = (v: number) => m.t + (1 - v) * (H - m.t - m.b);
  const path = (ys: number[]) => ys.map((v, i) => `${i ? "L" : "M"}${x(xs[i]).toFixed(1)} ${y(v).toFixed(1)}`).join(" ");
  const last = xs.length - 1;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={caption}>
      {[0, 0.5, 1].map((g) => (
        <g key={g}>
          <line x1={m.l} x2={W - m.r} y1={y(g)} y2={y(g)} stroke="rgba(255,255,255,0.07)" />
          <text x={m.l - 6} y={y(g) + 3} textAnchor="end" fontSize="8.5" className="mono" fill="rgba(255,255,255,0.4)">
            {g * 100}%
          </text>
        </g>
      ))}
      {xTicks.map((t) => (
        <text key={t.v} x={x(t.v)} y={H - 7} textAnchor="middle" fontSize="8.5" className="mono" fill="rgba(255,255,255,0.4)">
          {t.label}
        </text>
      ))}
      <path d={`${path(a)} L${x(x1)} ${y(0)} L${x(x0)} ${y(0)} Z`} fill={color} opacity="0.1" />
      <path d={path(b)} fill="none" stroke="rgba(255,255,255,0.55)" strokeWidth="1.5" strokeDasharray="4 4" />
      <path d={path(a)} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" />
      <text x={x(xs[Math.round(last * 0.7)]) - 6} y={Math.max(m.t + 8, y(a[Math.round(last * 0.7)]) - 8)} textAnchor="end" fontSize="8.5" className="mono" fill={color}>
        {labelA}
      </text>
      <text x={x(xs[Math.round(last * 0.82)]) + 6} y={Math.min(H - m.b - 4, y(b[Math.round(last * 0.82)]) + 14)} fontSize="8.5" className="mono" fill="rgba(255,255,255,0.6)">
        {labelB}
      </text>
    </svg>
  );
}

/** National flood AAL today and under the two pathways at 2030 and 2060. */
function FloodBars() {
  const sc = home.flood.scenarios;
  const max = Math.max(...sc.map((s) => s.aal_bn));
  const W = 320;
  const H = 150;
  const bw = 38;
  const gap = (W - 40 - sc.length * bw) / (sc.length - 1);
  const y = (v: number) => 20 + (1 - v / max) * (H - 20 - 34);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="National flood average annual loss today and under two warming pathways at 2030 and 2060">
      {sc.map((s, i) => {
        const x = 20 + i * (bw + gap);
        const present = s.id === "baseline";
        return (
          <g key={s.id}>
            <rect x={x} y={y(s.aal_bn)} width={bw} height={H - 34 - y(s.aal_bn)} rx="4" fill={present ? "rgba(255,255,255,0.3)" : "#2fd4f5"} opacity={present ? 1 : 0.35 + 0.65 * (s.aal_bn / max)} />
            <text x={x + bw / 2} y={y(s.aal_bn) - 6} textAnchor="middle" fontSize="9.5" className="mono" fill="#fff">
              ${s.aal_bn.toFixed(1)}B
            </text>
            <text x={x + bw / 2} y={H - 20} textAnchor="middle" fontSize="8.5" className="mono" fill="rgba(255,255,255,0.6)">
              {present ? "TODAY" : s.year}
            </text>
            <text x={x + bw / 2} y={H - 8} textAnchor="middle" fontSize="7.5" className="mono" fill="rgba(255,255,255,0.38)">
              {present ? "" : s.ssp}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

type Card = {
  peril: Peril;
  title: string;
  body: string;
  stats: { v: string; k: string }[];
  coverage: string;
  twin: string;
  twinLive?: boolean;
  visual: ReactNode;
  visualNote: string;
};

function openInConsole(p: Peril) {
  window.dispatchEvent(new CustomEvent("eci:peril", { detail: p }));
  document.getElementById("top")?.scrollIntoView({ behavior: "smooth" });
}

export default function Perils() {
  const curves = useJson<Curves>("data/hero/curves.json");
  const f = home.flood;
  const s60 = f.scenarios.filter((s) => s.year === 2060);

  const cards: Card[] = [
    {
      peril: "flood",
      title: "Flood loss for every US ZIP code",
      body: `Building-level damage for ${(f.n_bldg / 1e6).toFixed(1)} million homes from river, rainfall and coastal flooding, rolled up to ${int(f.n_zip)} ZIP codes. Present climate and two warming pathways at 2030 and 2060, with flood defences held at today's height or raised.`,
      stats: [
        { v: `$${f.aal_bn.toFixed(1)}B`, k: "average annual loss today" },
        { v: `+${Math.round(Math.min(...s60.map((s) => s.chg)) * 100)}% to +${Math.round(Math.max(...s60.map((s) => s.chg)) * 100)}%`, k: "by 2060, depending on the pathway" },
        { v: `${f.nfip.within2} of ${f.nfip.n}`, k: "states within a factor of two of NFIP claims" },
      ],
      coverage: "United States · residential",
      twin: "FloodTwin · live",
      twinLive: true,
      visual: <FloodBars />,
      visualNote: "National average annual loss, defences at today's height",
    },
    {
      peril: "hurricane",
      title: "How each building answers the wind",
      body: "Two models, each tested on storms and places it never saw. Fragility gives the chance a building is damaged or destroyed at a given wind. Household loss gives the repair cost that FEMA verifies when a home is hit.",
      stats: [
        { v: int(home.hurricane.n_buildings), k: "buildings behind the fragility curves" },
        { v: int(home.hurricane.n_households), k: `inspected homes behind the loss model, ${home.hurricane.n} storms` },
        { v: `${home.hurricane.inside} of ${home.hurricane.n}`, k: "withheld storms inside the predicted 80% range" },
      ],
      coverage: "Gulf and Atlantic landfalls",
      twin: "StormTwin · Hurricane Michael · in build",
      visual: curves ? (
        <MiniCurve
          xs={curves.hurricane.x_ms}
          a={curves.hurricane.typical.p_any}
          b={curves.hurricane.code2010.p_any}
          color="#8e84ff"
          xTicks={[35, 50, 65].map((v) => ({ v, label: `${Math.round(v * MS_TO_MPH)} mph` }))}
          labelA="typical home"
          labelB="built 2010 to 2018"
          caption="Chance of damage against sustained wind for a typical home and for one built to the 2010 Florida Building Code"
        />
      ) : (
        <div className="aspect-[320/150]" />
      ),
      visualNote: "Chance of damage against sustained wind",
    },
    {
      peril: "wildfire",
      title: "Which homes are still standing",
      body: "The chance a structure is destroyed once fire reaches its neighbourhood, for homes and for commercial collateral. Mitigation earns a credit only where post-fire inspections support it.",
      stats: [
        { v: int(home.wildfire.n_structures), k: `inspected structures, ${home.wildfire.n_fires} fires, ${home.wildfire.years[0]} to ${home.wildfire.years[1]}` },
        { v: `${home.wildfire.n_supported} of ${home.wildfire.credits.length}`, k: "mitigation levels that earn a credit" },
        { v: `${home.wildfire.inside} of ${home.wildfire.n}`, k: "withheld fires inside the predicted 80% range" },
      ],
      coverage: "California",
      twin: "FireTwin · Camp Fire · in build",
      visual: curves ? (
        <MiniCurve
          xs={curves.wildfire.x_pct}
          a={curves.wildfire.typical.p}
          b={curves.wildfire.hardened.p}
          color="#ff7a3d"
          xTicks={[10, 50, 90].map((v) => ({ v, label: v === 50 ? "median fire" : v === 10 ? "mild" : "severe" }))}
          labelA="typical home"
          labelB="hardened home"
          caption="Chance a home is destroyed against fire severity, for a typical home and a hardened one"
        />
      ) : (
        <div className="aspect-[320/150]" />
      ),
      visualNote: "Chance of destruction against fire severity",
    },
  ];

  return (
    <section id="perils" className="relative border-t border-white/[0.07] py-24 lg:py-32">
      <div className="wrap">
        <Reveal className="max-w-[46rem]">
          <span className="eyebrow">Three perils</span>
          <h2 className="display mt-5 text-[clamp(34px,4.6vw,62px)] text-white">
            One method for water, wind and fire
          </h2>
          <p className="lede mt-6">
            Each product is fitted to what actually happened to buildings: insurance claims, federal damage inspections
            and post-fire surveys. Each is then tested on events it was not shown.
          </p>
        </Reveal>

        <div className="mt-14 grid gap-5 lg:grid-cols-3">
          {cards.map((c, i) => (
            <Reveal key={c.peril} delay={i * 0.08}>
              <article
                className="panel group relative flex h-full flex-col overflow-hidden"
                style={{ ["--accent" as string]: PERILS[c.peril].color }}
              >
                <div aria-hidden className="aurora -top-24 left-1/2 h-56 w-56 -translate-x-1/2 opacity-25 transition-opacity duration-500 group-hover:opacity-45" style={{ background: PERILS[c.peril].color }} />
                <div className="relative border-b border-white/[0.07] px-5 pb-3 pt-5 sm:px-6">
                  {c.visual}
                  <p className="mono mt-1 text-[10px] tracking-[0.04em] text-white/40">{c.visualNote}</p>
                </div>
                <div className="relative flex flex-1 flex-col p-5 sm:p-6">
                  <span className="eyebrow flex items-center gap-2" style={{ color: PERILS[c.peril].color }}>
                    <span className="dot" /> {PERILS[c.peril].label}
                  </span>
                  <h3 className="display mt-4 text-[30px] leading-[1.08] text-white">{c.title}</h3>
                  <p className="mt-4 text-[14.5px] leading-[1.65] text-white/62">{c.body}</p>
                  <dl className="mt-6 space-y-3.5 border-t border-white/[0.07] pt-5">
                    {c.stats.map((s) => (
                      <div key={s.k} className="flex items-baseline gap-4">
                        <dd className="num w-[104px] shrink-0 text-[19px] font-semibold tracking-[-0.03em] text-white">{s.v}</dd>
                        <dt className="text-[12.5px] leading-snug text-white/52">{s.k}</dt>
                      </div>
                    ))}
                  </dl>
                  <div className="mt-auto flex flex-wrap items-center gap-2 pt-7">
                    <span className="chip">{c.coverage}</span>
                    <span className="chip">
                      {c.twinLive && <span className="dot dot-live" />}
                      {c.twin}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => openInConsole(c.peril)}
                    className="mt-5 inline-flex items-center gap-2 self-start text-[13.5px] font-medium transition hover:gap-3"
                    style={{ color: PERILS[c.peril].color }}
                  >
                    See it in the console
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M12 19V5m-6 6 6-6 6 6" />
                    </svg>
                  </button>
                </div>
              </article>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}
