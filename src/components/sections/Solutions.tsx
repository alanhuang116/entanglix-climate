"use client";

import { AnimatePresence, motion } from "framer-motion";
import { useState, type ReactNode } from "react";
import home from "@/data/home.json";
import { int, signedPct } from "@/lib/format";
import Reveal from "../Reveal";

const zips = home.flood.zips;
const states = home.flood.states.slice(0, 8);
const credits = home.wildfire.credits;

/** Sample ZIP codes from the flood product: what a lender receives for each area in a book. */
function ZipTable() {
  return (
    <div className="overflow-x-auto">
      <table className="dtable min-w-[470px]">
        <thead>
          <tr>
            <th>ZIP code</th>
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
                <span className="font-medium text-white">{z.place}</span> <span className="mono text-[11px] text-white/45">{z.zip}</span>
              </td>
              <td>${(z.aal_ratio_bp / 10).toFixed(2)}</td>
              <td>{z.l100_ratio_pct.toFixed(1)}%</td>
              <td className="text-[var(--loss)]">{signedPct(z.chg_2060_585)}</td>
              <td className="text-white/75">{signedPct(z.chg_2060_585_raised)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mono mt-4 text-[10.5px] leading-relaxed tracking-[0.03em] text-white/40">
        AAL: average annual flood loss per $1,000 of value, {int(zips.reduce((s, z) => s + z.n_bldg, 0))} homes in these six ZIP codes.
        1-in-100: loss as a share of value. By 2060: change in annual loss under SSP5-8.5 with defences at today&apos;s
        height, and with defences raised.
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
    <div className="overflow-x-auto">
      <table className="dtable min-w-[500px]">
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
                <span className="font-medium text-white">{c.level}</span>
                <span className="block text-[11px] text-white/45">{c.field}</span>
              </td>
              <td className="!whitespace-normal text-white/60">{c.reference}</td>
              <td>× {c.odds_ratio.toFixed(2)}</td>
              <td>
                <span
                  className="mono inline-block rounded px-1.5 py-0.5 text-[10px] tracking-[0.06em] uppercase"
                  style={
                    c.grade === "supported"
                      ? { background: "rgba(61,220,151,0.14)", color: "var(--gain)" }
                      : { background: "rgba(255,255,255,0.06)", color: "var(--ink-3)" }
                  }
                >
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

/** Flood AAL by state today and at 2060 under the high pathway. */
function StateBars() {
  const max = Math.max(...states.map((s) => s.aal_2060_585_musd));
  return (
    <div className="space-y-2.5">
      {states.map((s) => (
        <div key={s.abbr} className="grid grid-cols-[92px_minmax(0,1fr)_112px] items-center gap-3">
          <span className="truncate text-[13px] text-white/80">{s.name}</span>
          <div className="relative h-[18px]">
            <div className="absolute inset-y-0 left-0 rounded-[4px] bg-[var(--flood)]/30" style={{ width: `${(s.aal_2060_585_musd / max) * 100}%` }} />
            <div className="absolute inset-y-0 left-0 rounded-[4px] bg-[var(--flood)]" style={{ width: `${(s.aal_musd / max) * 100}%` }} />
          </div>
          <span className="num text-right text-[12.5px] text-white">
            ${(s.aal_musd / 1000).toFixed(2)}B <span className="text-[var(--loss)]">{signedPct(s.aal_2060_585_musd / s.aal_musd - 1)}</span>
          </span>
        </div>
      ))}
      <p className="mono pt-2 text-[10.5px] tracking-[0.03em] text-white/40">
        Solid: flood average annual loss today. Faded: 2060 under SSP5-8.5, defences at today&apos;s height.
      </p>
    </div>
  );
}

type Tab = { id: string; label: string; lead: string; questions: string[]; outputs: string[]; previewTitle: string; preview: ReactNode };

const tabs: Tab[] = [
  {
    id: "lenders",
    label: "Lenders and servicers",
    lead: "See which collateral loses its cushion, before the event and decades ahead.",
    questions: [
      "Which loans end above 100% loan-to-value after a 1-in-100 flood?",
      "How does expected loss on this book change by 2030 and 2060?",
      "Where is the risk outside the mapped flood zone, where nobody is required to insure?",
    ],
    outputs: ["Expected annual loss", "1-in-100 and 1-in-1,000 loss", "Loan-to-value after the event", "Climate pathways"],
    previewTitle: "Sample output: flood risk by ZIP code",
    preview: <ZipTable />,
  },
  {
    id: "insurers",
    label: "Insurers and reinsurers",
    lead: "Price what the evidence supports, and know how wide the range is.",
    questions: [
      "What is the damage distribution for this building at this depth, wind or fire?",
      "Which mitigation features have earned a credit in real events, and which have not?",
      "What accumulates in one neighbourhood in one event?",
    ],
    outputs: ["Damage distributions", "Graded mitigation credits", "Event footprints", "Prediction intervals"],
    previewTitle: "Sample output: wildfire mitigation credits",
    preview: <CreditTable />,
  },
  {
    id: "investors",
    label: "Investors and risk teams",
    lead: "Put physical risk on the same footing as the other numbers in a pool.",
    questions: [
      "How exposed is this pool by state and by ZIP code?",
      "What do warming pathways do to tail loss, and how much do raised defences take back?",
      "Which scenario should a stress test or a disclosure use, and what does it cost?",
    ],
    outputs: ["Pool roll-ups", "Scenario comparison", "Defence assumptions", "Audit trail"],
    previewTitle: "Sample output: flood loss by state",
    preview: <StateBars />,
  },
];

export default function Solutions() {
  const [active, setActive] = useState(tabs[0].id);
  const tab = tabs.find((t) => t.id === active) ?? tabs[0];

  return (
    <section id="solutions" className="relative border-t border-white/[0.07] py-24 lg:py-32">
      <div className="wrap">
        <Reveal className="max-w-[46rem]">
          <span className="eyebrow">Who it is for</span>
          <h2 className="display mt-5 text-[clamp(34px,4.6vw,62px)] text-white">Answers in the units you already report</h2>
        </Reveal>

        <Reveal className="mt-10">
          <div role="tablist" aria-label="Audience" className="flex flex-wrap gap-2">
            {tabs.map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={active === t.id}
                onClick={() => setActive(t.id)}
                className={`h-11 rounded-full border px-5 text-[14px] font-medium transition ${
                  active === t.id ? "border-white bg-white text-[#06080c]" : "border-white/15 text-white/70 hover:border-white/40 hover:text-white"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </Reveal>

        <AnimatePresence mode="wait">
          <motion.div
            key={tab.id}
            role="tabpanel"
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.35, ease: [0.2, 0.8, 0.2, 1] }}
            className="mt-8 grid gap-6 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:gap-8"
          >
            <div>
              <p className="display text-[clamp(24px,2.5vw,34px)] leading-[1.15] text-white">{tab.lead}</p>
              <ul className="mt-7 space-y-4">
                {tab.questions.map((q) => (
                  <li key={q} className="flex gap-3.5 border-t border-white/[0.08] pt-4 text-[15px] leading-snug text-white/78">
                    <span className="mono mt-[2px] text-[11px] text-[var(--brand-1)]">Q</span>
                    {q}
                  </li>
                ))}
              </ul>
              <div className="mt-7 flex flex-wrap gap-2">
                {tab.outputs.map((o) => (
                  <span key={o} className="chip">
                    {o}
                  </span>
                ))}
              </div>
            </div>
            <div className="panel p-5 sm:p-6">
              <div className="mb-5 flex items-center justify-between gap-3">
                <h3 className="text-[14px] font-semibold tracking-[-0.01em] text-white">{tab.previewTitle}</h3>
                <span className="mono text-[10px] tracking-[0.1em] text-white/40 uppercase">Model output</span>
              </div>
              {tab.preview}
            </div>
          </motion.div>
        </AnimatePresence>
      </div>
    </section>
  );
}
