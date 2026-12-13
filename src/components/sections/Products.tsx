"use client";

import type { ReactNode } from "react";
import home from "@/data/home.json";
import scale from "@/data/scale.json";
import { int, MS_TO_MPH } from "@/lib/format";
import { PERILS, SITE, type Peril } from "@/lib/site";
import { useJson } from "../console/parts";
import Reveal from "../Reveal";
import { ResponseCurves, ScenarioBars } from "../viz/charts";
import { Key } from "../viz/tip";
import Head from "./Head";

type Curves = {
  hurricane: { x_ms: number[]; typical: { p_any: number[] }; code2010: { p_any: number[] } };
  wildfire: { x_pct: number[]; typical: { p: number[] }; hardened: { p: number[] } };
};

type Analytics = {
  peril: Peril;
  title: string;
  body: string;
  stats: { v: string; k: string }[];
  coverage: string;
  chart: ReactNode;
  chartTitle: string;
  legend?: ReactNode;
  link?: { href: string; label: string };
};

type Twin = { peril: Peril; name: string; event: string; body: string; check: string; url: string };

const twins: Twin[] = [
  {
    peril: "flood",
    name: "FloodTwin",
    event: "Hurricane Sandy, 2012 · Hoboken and Manhattan West Side",
    body: "Street-level flooding on a 4 m grid with a loan book on the map. Raise the sea, add a wall, and read the change in loss and in loans above 100% LTV.",
    check: `${home.floodtwin.stats.corrected_all.mae.toFixed(2)} m mean error at ${home.floodtwin.hwm.length} surveyed high-water marks`,
    url: SITE.floodTwinUrl,
  },
  {
    peril: "hurricane",
    name: "StormTwin",
    event: "Hurricane Michael, 2018 · Florida Panhandle",
    body: "The wind field of the storm over every building in 13 counties, and the storm surge at Mexico Beach street by street. Move the landfall, change the storm's size or speed, raise a dune, and read the change in damage and loss.",
    check: `Reproduces the damage FEMA recorded on ${int(home.hurricane.n_buildings)} buildings (the model was fitted to this storm)`,
    url: SITE.stormTwinUrl,
  },
  {
    peril: "wildfire",
    name: "FireTwin",
    event: "Camp Fire, 2018 · Paradise, California",
    body: "Fire spread over real terrain and fuels, with ember spotting, from the ignition at Pulga into Paradise. Change the wind, the fuel moisture or the share of hardened homes, and read the structures lost.",
    check: "Base run calibrated to the mapped fire perimeters; loss checked against 18,666 CAL FIRE inspections",
    url: SITE.fireTwinUrl,
  },
];

function Status({ live, children }: { live?: boolean; children: ReactNode }) {
  return (
    <span className="chip">
      {live && <span className="dot dot-live" style={{ ["--dot" as string]: "var(--gain)" }} />}
      {children}
    </span>
  );
}

function RowHead({ n, title, body }: { n: string; title: string; body: string }) {
  return (
    <div className="lg:pr-4 lg:pt-6">
      <span className="mono text-[10.5px] tracking-[0.14em] text-accent">{n}</span>
      <h3 className="mt-2 text-[20px] font-semibold leading-tight tracking-[-0.025em] text-fg">{title}</h3>
      <p className="mt-2.5 text-[13.5px] leading-relaxed text-fg-2">{body}</p>
    </div>
  );
}

export default function Products() {
  const curves = useJson<Curves>("data/hero/curves.json");
  const f = home.flood;
  const s60 = f.scenarios.filter((s) => s.year === 2060);
  const allHomes = scale.flood.series.exposure_funnel.rows.find((r) => r.stage.startsWith("Residential buildings"))?.buildings ?? 0;
  const coverage = allHomes ? `${((f.n_bldg / allHomes) * 100).toFixed(1)}%` : "nearly all";

  const analytics: Analytics[] = [
    {
      peril: "flood",
      title: "Flood loss for nearly every US home",
      body: `Damage is modelled home by home for ${(f.n_bldg / 1e6).toFixed(1)} million residential buildings, ${coverage} of the national inventory, from river, rainfall and coastal flooding. Results roll up to any level: a loan book, a neighbourhood, a county.`,
      stats: [
        { v: `$${f.aal_bn.toFixed(1)}B`, k: "average annual loss today" },
        { v: `+${Math.round(Math.min(...s60.map((s) => s.chg)) * 100)} to +${Math.round(Math.max(...s60.map((s) => s.chg)) * 100)}%`, k: "by 2060, by pathway" },
        { v: `${f.nfip.within2} of ${f.nfip.n}`, k: "states within 2× of NFIP claims" },
      ],
      coverage: "United States · residential",
      chart: <ScenarioBars scenarios={f.scenarios} />,
      chartTitle: "National average annual loss, defences at today's height",
      link: SITE.floodPageUrl ? { href: SITE.floodPageUrl, label: "Open the flood product" } : undefined,
    },
    {
      peril: "hurricane",
      title: "How each building answers the wind",
      body: "Fragility gives the chance a building is damaged or destroyed at a given wind. Household loss gives the repair cost FEMA verifies when a home is hit. Both are tested on storms they never saw.",
      stats: [
        { v: int(home.hurricane.n_buildings), k: "buildings behind the fragility curves" },
        { v: int(home.hurricane.n_households), k: `inspected homes, ${home.hurricane.n} storms` },
        { v: `${home.hurricane.inside} of ${home.hurricane.n}`, k: "withheld storms inside the 80% range" },
      ],
      coverage: "Gulf and Atlantic landfalls",
      chart: curves ? (
        <ResponseCurves
          xs={curves.hurricane.x_ms}
          a={curves.hurricane.typical.p_any}
          b={curves.hurricane.code2010.p_any}
          color="var(--hurricane)"
          xTicks={[35, 50, 65].map((v) => ({ v, label: `${Math.round(v * MS_TO_MPH)} mph` }))}
          labelA="Typical home"
          labelB="Built 2010 to 2018"
          xLabel={(v) => `${Math.round(v * MS_TO_MPH)} mph sustained wind`}
          caption="Chance of damage against sustained wind for a typical home and for one built to the 2010 Florida Building Code"
        />
      ) : (
        <div className="aspect-[320/168]" />
      ),
      chartTitle: "Chance of damage against sustained wind",
      legend: (
        <>
          <Key color="var(--hurricane)" line>
            Typical home
          </Key>
          <Key color="var(--fg-3)" line>
            Built 2010 to 2018
          </Key>
        </>
      ),
    },
    {
      peril: "wildfire",
      title: "Which homes are still standing",
      body: "The chance a structure is destroyed once fire reaches its neighbourhood, for homes and for commercial collateral. Mitigation earns a credit only where post-fire inspections support it.",
      stats: [
        { v: int(home.wildfire.n_structures), k: `inspected structures, ${home.wildfire.n_fires} fires` },
        { v: `${home.wildfire.n_supported} of ${home.wildfire.credits.length}`, k: "mitigation levels that earn a credit" },
        { v: `${home.wildfire.inside} of ${home.wildfire.n}`, k: "withheld fires inside the 80% range" },
      ],
      coverage: "California",
      chart: curves ? (
        <ResponseCurves
          xs={curves.wildfire.x_pct}
          a={curves.wildfire.typical.p}
          b={curves.wildfire.hardened.p}
          color="var(--wildfire)"
          xTicks={[10, 50, 90].map((v) => ({ v, label: v === 50 ? "Median fire" : v === 10 ? "Mild" : "Severe" }))}
          labelA="Typical home"
          labelB="Hardened home"
          xLabel={(v) => `Fire more severe than ${Math.round(v)}% of fires`}
          caption="Chance a home is destroyed against fire severity, for a typical home and a hardened one"
        />
      ) : (
        <div className="aspect-[320/168]" />
      ),
      chartTitle: "Chance of destruction against fire severity",
      legend: (
        <>
          <Key color="var(--wildfire)" line>
            Typical home
          </Key>
          <Key color="var(--fg-3)" line>
            Hardened home
          </Key>
        </>
      ),
    },
  ];

  return (
    <section id="products" className="band-alt relative py-24 lg:py-32">
      <div className="wrap">
        <Head
          index="02"
          kicker="Product lines"
          title="Two product lines across three perils"
          lede="Risk analytics puts a loss figure on every property. Scenario simulation replays a named event on real streets and lets you change it. Both run on the same models, so the numbers agree."
        />

        {/* column heads: the three perils */}
        <div className="mt-12 hidden gap-5 lg:grid lg:grid-cols-[200px_repeat(3,minmax(0,1fr))]">
          <span />
          {(["flood", "hurricane", "wildfire"] as Peril[]).map((p) => (
            <div key={p} className="flex items-center gap-2.5 border-b border-line-2 pb-3">
              <span className="key" style={{ ["--key" as string]: PERILS[p].color }} />
              <span className="text-[15px] font-semibold tracking-[-0.01em] text-fg">{PERILS[p].label}</span>
            </div>
          ))}
        </div>

        <div className="mt-10 grid gap-5 lg:mt-5 lg:grid-cols-[200px_repeat(3,minmax(0,1fr))]">
          <RowHead n="LINE A" title="Risk analytics" body="Loss metrics for every property, delivered as tables, as a portfolio run or through an API." />
          {analytics.map((c, i) => (
            <Reveal key={c.peril} delay={i * 0.06}>
              <article className="card flex h-full flex-col overflow-hidden">
                <div className="border-b border-line px-5 pb-3 pt-4">
                  <div className="mb-2 flex items-center justify-between gap-3">
                    <span className="flex items-center gap-2 text-[12.5px] font-semibold text-fg lg:hidden">
                      <span className="key" style={{ ["--key" as string]: PERILS[c.peril].color }} />
                      {PERILS[c.peril].label}
                    </span>
                    <span className="caption">{c.chartTitle}</span>
                  </div>
                  {c.legend && <div className="mb-1 flex gap-4">{c.legend}</div>}
                  {c.chart}
                </div>
                <div className="flex flex-1 flex-col p-5">
                  <h4 className="h3 text-fg">{c.title}</h4>
                  <p className="mt-3 text-[13.5px] leading-relaxed text-fg-2">{c.body}</p>
                  <dl className="mt-5 space-y-2.5 border-t border-line pt-4">
                    {c.stats.map((s) => (
                      <div key={s.k} className="flex items-baseline gap-3">
                        <dd className="w-[98px] shrink-0 text-[16px] font-medium tracking-[-0.03em] text-fg">{s.v}</dd>
                        <dt className="text-[12.5px] leading-snug text-fg-3">{s.k}</dt>
                      </div>
                    ))}
                  </dl>
                  <div className="mt-auto flex flex-wrap items-center justify-between gap-3 pt-6">
                    <Status>{c.coverage}</Status>
                    {c.link ? (
                      <a href={c.link.href} className="link">
                        {c.link.label}
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
                          <path strokeLinecap="round" strokeLinejoin="round" d="M5 12h14m-6-6 6 6-6 6" />
                        </svg>
                      </a>
                    ) : (
                      <a href="#contact" className="link">
                        Request a sample
                      </a>
                    )}
                  </div>
                </div>
              </article>
            </Reveal>
          ))}

          <RowHead n="LINE B" title="Scenario simulation" body="Physical simulations of named events that run in a browser, with your portfolio on the map." />
          {twins.map((t, i) => (
            <Reveal key={t.name} delay={i * 0.06}>
              <article className="card flex h-full flex-col p-5">
                <div className="flex items-center justify-between gap-3">
                  <h4 className="h3 flex items-center gap-2.5 text-fg">
                    <span className="key lg:hidden" style={{ ["--key" as string]: PERILS[t.peril].color }} />
                    {t.name}
                  </h4>
                  <Status live={!!t.url}>{t.url ? "Live" : "In build"}</Status>
                </div>
                <p className="mono mt-2 text-[10.5px] leading-relaxed tracking-[0.03em] text-fg-3">{t.event}</p>
                <p className="mt-3 text-[13.5px] leading-relaxed text-fg-2">{t.body}</p>
                <p className="caption mt-4 border-t border-line pt-3.5">{t.check}</p>
                {t.url && (
                  <a href={t.url} className="link mt-4 self-start">
                    Launch {t.name}
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M7 17 17 7M8 7h9v9" />
                    </svg>
                  </a>
                )}
              </article>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}
