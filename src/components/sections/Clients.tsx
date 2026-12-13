"use client";

import { AnimatePresence, motion } from "framer-motion";
import { useState, type ReactNode } from "react";
import home from "@/data/home.json";
import { int, signedPct } from "@/lib/format";
import { PERILS, SITE, type Peril } from "@/lib/site";
import Reveal from "../Reveal";
import { Key, useTip } from "../viz/tip";
import Head from "./Head";

const zips = home.flood.zips;
const states = home.flood.states.slice(0, 8);
const credits = home.wildfire.credits;

type ClientId = "lenders" | "insurers" | "investors";
type Step = { stage: string; ask: string; get: string; how: string };
type Client = { id: ClientId; label: string; short: string; lead: string; steps: Step[]; previewTitle: string };

const clients: Client[] = [
  {
    id: "lenders",
    label: "Lenders and servicers",
    short: "Lenders",
    lead: "See which collateral loses its cushion, before the event and decades ahead.",
    steps: [
      { stage: "Originate", ask: "Is this property a risk we want?", get: "Expected annual loss for the address, by peril", how: "API" },
      { stage: "Underwrite", ask: "How much cushion does the loan need?", get: "1-in-100 loss and loan-to-value after the event", how: "API" },
      { stage: "Service", ask: "Which loans did the storm reach?", get: "Event replay with the damaged collateral listed", how: "Scenario Lab" },
      { stage: "Manage the book", ask: "Where is risk building up?", get: "Loan-level results and the book roll-up under 2030 and 2060 pathways", how: "Portfolio run" },
      { stage: "Report", ask: "Can we show how the number was made?", get: "Versioned method and the validation record", how: "Documentation" },
    ],
    previewTitle: "Sample output: property-level flood risk, rolled up by area",
  },
  {
    id: "insurers",
    label: "Insurers and reinsurers",
    short: "Insurers",
    lead: "Price what the evidence supports, and know how wide the range is.",
    steps: [
      { stage: "Price", ask: "Is the rate adequate for this location?", get: "Expected annual loss per $1,000 of value", how: "Data licence" },
      { stage: "Underwrite", ask: "What does this building's construction change?", get: "Damage probability by building, with graded mitigation credits", how: "API" },
      { stage: "Accumulate", ask: "What can one event cost us here?", get: "1-in-100 and 1-in-1,000 loss by area, and event footprints", how: "Portfolio run" },
      { stage: "Reinsure", ask: "How wide is the range?", get: "Loss ranges with intervals tested on withheld events", how: "Portfolio run" },
      { stage: "Respond", ask: "Where will the claims come from?", get: "Event replay with expected damage by neighbourhood", how: "Scenario Lab" },
    ],
    previewTitle: "Sample output: wildfire mitigation credits",
  },
  {
    id: "investors",
    label: "Investors and risk teams",
    short: "Investors",
    lead: "Put physical risk on the same footing as the other numbers in a pool.",
    steps: [
      { stage: "Screen", ask: "How exposed is this pool?", get: "Exposure and expected loss for each property, rolled up to the pool", how: "Data licence" },
      { stage: "Value", ask: "What does the risk cost each year?", get: "Expected loss in basis points of value", how: "Portfolio run" },
      { stage: "Stress", ask: "What happens in a bad year, and by 2060?", get: "Tail loss under two warming pathways", how: "Portfolio run" },
      { stage: "Adapt", ask: "How much do defences take back?", get: "The same scenario with defences raised", how: "Scenario Lab" },
      { stage: "Disclose", ask: "Will the method stand up to review?", get: "Audit trail of data sources, versions and validation", how: "Documentation" },
    ],
    previewTitle: "Sample output: flood loss by state",
  },
];

/** Product lines against the clients they serve: what each client takes from each product. */
const matrix: { line: string; name: string; peril: Peril; status?: string; cells: Record<ClientId, string> }[] = [
  {
    line: "Risk analytics",
    name: "Flood",
    peril: "flood",
    cells: {
      lenders: "Expected loss and loan-to-value after a flood for each property, including risk outside mapped flood zones",
      insurers: "Rate adequacy against federal claims experience for each property, and accumulation over any area",
      investors: "Pool roll-ups for today and under warming pathways to 2060",
    },
  },
  {
    line: "Risk analytics",
    name: "Hurricane",
    peril: "hurricane",
    cells: {
      lenders: "Collateral damage after landfall, for servicing triage and loss reserves",
      insurers: "Damage probability by building and code era, and the repair cost per damaged home",
      investors: "Event loss ranges for Gulf and Atlantic exposure",
    },
  },
  {
    line: "Risk analytics",
    name: "Wildfire",
    peril: "wildfire",
    cells: {
      lenders: "The chance that collateral is a total loss once fire reaches the neighbourhood",
      insurers: "Mitigation credits, each graded by what post-fire inspections support",
      investors: "Concentration of value in fire-exposed communities",
    },
  },
  {
    line: "Scenario simulation",
    name: "FloodTwin",
    peril: "flood",
    status: "Live",
    cells: {
      lenders: "A loan book under a named storm: which loans end above 100% loan-to-value",
      insurers: "The event footprint street by street, and what a defence changes",
      investors: "Scenario and adaptation analysis that can be shown, not only tabulated",
    },
  },
  {
    line: "Scenario simulation",
    name: "StormTwin",
    peril: "hurricane",
    status: SITE.stormTwinUrl ? "Live" : "In build",
    cells: {
      lenders: "A loan book under a named hurricane: expected damage and the loans it puts above 100% loan-to-value",
      insurers: "What-if cases: a shifted landfall, a stronger storm, a newer building code",
      investors: "Named-event stress tests for Gulf and Atlantic exposure",
    },
  },
  {
    line: "Scenario simulation",
    name: "FireTwin",
    peril: "wildfire",
    status: SITE.fireTwinUrl ? "Live" : "In build",
    cells: {
      lenders: "Collateral in the path of a fire, and the balance behind the homes expected lost",
      insurers: "What hardening and a fuel break change, community by community",
      investors: "Named-event stress tests for wildfire-exposed pools",
    },
  },
];

/** Sample ZIP codes from the flood product: what a lender receives for each area in a book. */
function ZipTable() {
  return (
    <div className="flex flex-1 flex-col overflow-x-auto">
      <table className="dtable min-w-[400px] flex-1">
        <thead>
          <tr>
            <th>Area</th>
            <th>AAL per $1,000</th>
            <th>1-in-100</th>
            <th>By 2060</th>
            <th>Raised</th>
          </tr>
        </thead>
        <tbody>
          {zips.map((z) => (
            <tr key={z.zip}>
              <td>
                <span className="font-medium text-fg">{z.place}</span> <span className="mono text-[11px] text-fg-3">{z.zip}</span>
              </td>
              <td>${(z.aal_ratio_bp / 10).toFixed(2)}</td>
              <td>{z.l100_ratio_pct.toFixed(1)}%</td>
              <td>{signedPct(z.chg_2060_585)}</td>
              <td className="!text-fg-2">{signedPct(z.chg_2060_585_raised)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="caption mt-4">
        Each row is the sum of the buildings in one sample area (a ZIP code), {int(zips.reduce((s, z) => s + z.n_bldg, 0))} buildings in all. AAL: average annual flood loss per $1,000 of value. 1-in-100: loss as a
        share of value. By 2060: change in annual loss under SSP5-8.5 with defences at today&apos;s height, and with defences raised.
      </p>
    </div>
  );
}

/** Wildfire mitigation levels and whether the post-fire record supports a credit. */
function CreditTable() {
  // a fixed selection: four levels the inspection record supports and three it does not
  const pick: [string, string][] = [
    ["Year built", "2008"], ["Eaves", "Enclosed"], ["Vent screening", "Mesh"], ["Roof covering", "Wood"],
    ["Window glazing", "Multi"], ["Roof covering", "Tile"], ["Attached fence", "Non"],
  ];
  const rows = pick.map(([f, l]) => credits.find((c) => c.field === f && c.level.startsWith(l))).filter((c) => c != null);
  return (
    <div className="flex flex-1 flex-col overflow-x-auto">
      <table className="dtable min-w-[470px] flex-1">
        <thead>
          <tr>
            <th>Feature</th>
            <th>Against</th>
            <th>Odds of destruction</th>
            <th>Evidence</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((c) => (
            <tr key={`${c.field}-${c.level}`}>
              <td className="!whitespace-normal">
                <span className="font-medium text-fg">{c.level}</span>
                <span className="block text-[11px] text-fg-3">{c.field}</span>
              </td>
              <td className="!whitespace-normal !text-fg-2">{c.reference}</td>
              <td>× {c.odds_ratio.toFixed(2)}</td>
              <td>
                <span className="inline-flex items-center gap-1.5 text-[12px] text-fg-2">
                  {c.grade === "supported" ? (
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="var(--gain)" strokeWidth="3" aria-hidden>
                      <path strokeLinecap="round" strokeLinejoin="round" d="m5 13 4 4L19 7" />
                    </svg>
                  ) : (
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="var(--fg-3)" strokeWidth="3" aria-hidden>
                      <path strokeLinecap="round" d="M6 12h12" />
                    </svg>
                  )}
                  {c.grade === "supported" ? "Supported" : c.grade === "contested" ? "Contested" : "Not identifiable"}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Flood average annual loss by state: today as a bar, 2060 under the high pathway as a marker on the same scale. */
function StateBars() {
  const tip = useTip();
  const max = Math.max(...states.map((s) => s.aal_2060_585_musd));
  return (
    <div ref={tip.ref} className="relative flex flex-1 flex-col">
      <div className="mb-4 flex gap-5">
        <Key color="var(--flood)">Today</Key>
        <Key color="var(--fg)" hollow>
          2060, SSP5-8.5
        </Key>
      </div>
      <div className="flex flex-1 flex-col justify-between gap-1">
        {states.map((s) => {
          const chg = s.aal_2060_585_musd / s.aal_musd - 1;
          return (
            <div
              key={s.abbr}
              tabIndex={0}
              className="grid grid-cols-[88px_minmax(0,1fr)_56px] items-center gap-3 rounded-md px-1 py-1.5 outline-none transition-colors hover:bg-panel-2 focus-visible:bg-panel-2"
              onPointerMove={(e) =>
                tip.show(e, {
                  value: `$${(s.aal_musd / 1000).toFixed(2)}B a year`,
                  label: `${s.name}, today`,
                  rows: [
                    { k: "2060, SSP2-4.5", v: `$${(s.aal_2060_245_musd / 1000).toFixed(2)}B` },
                    { k: "2060, SSP5-8.5", v: `$${(s.aal_2060_585_musd / 1000).toFixed(2)}B` },
                    { k: "Per $1,000 of value", v: `$${(s.aal_ratio_bp / 10).toFixed(2)}` },
                  ],
                })
              }
              onPointerLeave={tip.hide}
              onFocus={(e) => tip.show(e, { value: `$${(s.aal_musd / 1000).toFixed(2)}B a year`, label: `${s.name}, today` })}
              onBlur={tip.hide}
            >
              <span className="truncate text-[13px] text-fg">{s.name}</span>
              <div className="relative h-3">
                <div className="absolute left-0 top-1/2 h-px -translate-y-1/2 bg-line-2" style={{ width: `${(s.aal_2060_585_musd / max) * 100}%` }} />
                <div className="absolute inset-y-0 left-0 rounded-r-[4px] bg-flood" style={{ width: `${(s.aal_musd / max) * 100}%` }} />
                <div
                  className="absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-fg bg-panel"
                  style={{ left: `${(s.aal_2060_585_musd / max) * 100}%` }}
                />
              </div>
              <span className="num text-right text-[12.5px] text-fg">{signedPct(chg)}</span>
            </div>
          );
        })}
      </div>
      <p className="caption mt-4">Flood average annual loss by state, defences at today&apos;s height. The figure on the right is the change by 2060.</p>
      {tip.node}
    </div>
  );
}

const previews: Record<ClientId, ReactNode> = { lenders: <ZipTable />, insurers: <CreditTable />, investors: <StateBars /> };

export default function Clients() {
  const [active, setActive] = useState<ClientId>("lenders");
  const client = clients.find((c) => c.id === active) ?? clients[0];

  return (
    <section id="clients" className="relative py-24 lg:py-32">
      <div className="wrap">
        <Head
          index="03"
          kicker="Who it serves"
          title="Built for the decisions finance and insurance make"
          lede="The same model chain answers different questions at each desk. Pick a client to see where climate intelligence enters its workflow and what it receives."
          aside={
            <div role="tablist" aria-label="Client" className="seg">
              {clients.map((c) => (
                <button key={c.id} type="button" role="tab" aria-selected={active === c.id} onClick={() => setActive(c.id)}>
                  <span className="sm:hidden">{c.short}</span>
                  <span className="hidden sm:inline">{c.label}</span>
                </button>
              ))}
            </div>
          }
        />

        <AnimatePresence mode="wait">
          <motion.div
            key={client.id}
            role="tabpanel"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.3, ease: [0.2, 0.8, 0.2, 1] }}
            className="mt-12 grid gap-5 lg:grid-cols-12"
          >
            {/* workflow: where each output enters the client's process */}
            <div className="card-raised overflow-hidden lg:col-span-6">
              <div className="border-b border-line px-5 py-3.5 sm:px-7">
                <h3 className="text-[14px] font-semibold tracking-[-0.01em] text-fg">Where it enters the workflow</h3>
              </div>
              <div className="px-5 py-6 sm:px-7">
                <p className="h3 max-w-[34ch] !font-medium text-fg">{client.lead}</p>
                <ol className="mt-7">
                  {client.steps.map((s, i) => (
                    <li key={s.stage} className="relative grid grid-cols-[28px_minmax(0,1fr)] gap-x-4 pb-5 last:pb-0 sm:grid-cols-[28px_116px_minmax(0,1fr)]">
                      {i < client.steps.length - 1 && <span aria-hidden className="absolute bottom-0 left-[13.5px] top-7 w-px bg-line-2" />}
                      <span className="mono relative grid h-7 w-7 place-items-center rounded-full border border-line-2 bg-panel text-[10.5px] text-fg-2">{i + 1}</span>
                      <span className="pt-[3px] text-[14.5px] font-semibold tracking-[-0.01em] text-fg">{s.stage}</span>
                      <div className="col-start-2 mt-1 sm:col-start-3 sm:mt-0 sm:pt-[3px]">
                        <p className="text-[13.5px] leading-snug text-fg-3">{s.ask}</p>
                        <p className="mt-1.5 flex flex-wrap items-baseline gap-x-2.5 gap-y-1 text-[13.5px] leading-snug text-fg">
                          <svg width="12" height="10" viewBox="0 0 14 10" fill="none" stroke="var(--accent)" strokeWidth="1.5" className="translate-y-[1px]" aria-hidden>
                            <path d="M0 5h12M8 1l4 4-4 4" strokeLinecap="round" strokeLinejoin="round" />
                          </svg>
                          <span className="min-w-0 flex-1">{s.get}</span>
                          <span className="mono rounded border border-line px-1.5 py-px text-[9.5px] tracking-[0.06em] text-fg-3 uppercase">{s.how}</span>
                        </p>
                      </div>
                    </li>
                  ))}
                </ol>
              </div>
            </div>

            <div className="card-raised flex flex-col overflow-hidden lg:col-span-6">
              <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3.5 sm:px-6">
                <h3 className="text-[14px] font-semibold tracking-[-0.01em] text-fg">{client.previewTitle}</h3>
              </div>
              <div className="flex flex-1 flex-col p-5 sm:p-6">{previews[client.id]}</div>
            </div>
          </motion.div>
        </AnimatePresence>

        {/* overview figure: product lines against clients */}
        <Reveal className="mt-5">
          <div className="card overflow-hidden">
            <div className="border-b border-line px-5 py-3.5 sm:px-7">
              <h3 className="text-[14px] font-semibold tracking-[-0.01em] text-fg">Product lines and the clients they serve</h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px] border-collapse text-left">
                <thead>
                  <tr>
                    <th className="w-[210px] px-5 py-3 sm:px-7" />
                    {clients.map((c) => (
                      <th key={c.id} className={`px-4 py-3 align-bottom transition-colors ${active === c.id ? "bg-panel-2" : ""}`}>
                        <button type="button" onClick={() => setActive(c.id)} className={`text-left text-[13px] font-semibold tracking-[-0.01em] ${active === c.id ? "text-fg" : "text-fg-3 hover:text-fg"}`}>
                          {c.label}
                        </button>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {matrix.map((r, i) => (
                    <tr key={r.name} className="border-t border-line">
                      <th scope="row" className="px-5 py-4 align-top font-normal sm:px-7">
                        {(i === 0 || matrix[i - 1].line !== r.line) && <span className="eyebrow mb-2 block">{r.line}</span>}
                        <span className="flex items-center gap-2 text-[14px] font-semibold text-fg">
                          <span className="key" style={{ ["--key" as string]: PERILS[r.peril].color }} />
                          {r.name}
                        </span>
                        {r.status && <span className="caption mt-1 block pl-[18px]">{r.status}</span>}
                      </th>
                      {clients.map((c) => (
                        <td key={c.id} className={`px-4 py-4 align-top text-[13px] leading-relaxed transition-colors ${active === c.id ? "bg-panel-2 text-fg" : "text-fg-2"}`}>
                          {r.cells[c.id]}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
