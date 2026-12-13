"use client";

import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useState } from "react";
import home from "@/data/home.json";
import { int } from "@/lib/format";
import { useOnScreen } from "../console/parts";
import Reveal from "../Reveal";
import Chain from "./Chain";
import Head from "./Head";

type Col = { head: string; color?: string; text: string };
type Stage = { n: string; side: "science" | "finance"; title: string; ask: string; cols: Col[] };

const f = home.flood;
const PERIL = { flood: "var(--flood)", hurricane: "var(--hurricane)", wildfire: "var(--wildfire)" };

const stages: Stage[] = [
  {
    n: "01",
    side: "science",
    title: "Hazard",
    ask: "How deep, how fast, how hot?",
    cols: [
      { head: "Flood", color: PERIL.flood, text: "Water depth at each building for a range of return periods, from river flow, heavy rain and coastal water levels." },
      { head: "Hurricane", color: PERIL.hurricane, text: "Sustained wind at each building, from a wind field run along the official track of the storm." },
      { head: "Wildfire", color: PERIL.wildfire, text: "Whether fire reaches the neighbourhood, and how severe the fire is when it does." },
    ],
  },
  {
    n: "02",
    side: "science",
    title: "Exposure",
    ask: "What stands in the way?",
    cols: [
      { head: "Flood", color: PERIL.flood, text: `${(f.n_bldg / 1e6).toFixed(1)} million homes, each with a location, a value, a building type, a foundation and a first-floor height.` },
      { head: "Hurricane", color: PERIL.hurricane, text: "Buildings by age, construction and the building code that was in force when they went up." },
      { head: "Wildfire", color: PERIL.wildfire, text: "Structures with their roof, siding, vents, eaves, windows, decks and fences, as inspectors recorded them." },
    ],
  },
  {
    n: "03",
    side: "science",
    title: "Damage",
    ask: "How badly does it break?",
    cols: [
      { head: "Flood", color: PERIL.flood, text: "Depth-damage curves for each building type, with the result calibrated against federal flood insurance claims." },
      { head: "Hurricane", color: PERIL.hurricane, text: `Damage probabilities fitted to FEMA assessments of ${int(home.hurricane.n_buildings)} buildings, and repair costs for ${int(home.hurricane.n_households)} homes.` },
      { head: "Wildfire", color: PERIL.wildfire, text: `Destruction probabilities fitted to ${int(home.wildfire.n_structures)} structures inspected after ${home.wildfire.n_fires} fires.` },
    ],
  },
  {
    n: "04",
    side: "finance",
    title: "Financial terms",
    ask: "What does it cost?",
    cols: [
      { head: "Expected annual loss", text: "The average cost per year, in dollars and per $1,000 of value. The base of a rate or a reserve." },
      { head: "Tail loss", text: "The loss in a 1-in-100 or a 1-in-1,000 year, for a property, a portfolio or a whole book." },
      { head: "Loan-to-value after the event", text: "What is left of the collateral once the repair cost is taken out, against the balance still owed." },
    ],
  },
  {
    n: "05",
    side: "finance",
    title: "Decision",
    ask: "What do you do about it?",
    cols: [
      { head: "Lenders and servicers", text: "Size the loan, find the collateral that loses its cushion, and stress the book under warming pathways." },
      { head: "Insurers and reinsurers", text: "Set the rate, cap what accumulates in one event, and grant credit for mitigation that works." },
      { head: "Investors and risk teams", text: "Screen pools, compare scenarios, and disclose physical risk with a method that can be audited." },
    ],
  },
];

function Arrow() {
  return (
    <svg width="22" height="12" viewBox="0 0 22 12" fill="none" stroke="currentColor" strokeWidth="1.25" className="hidden shrink-0 text-fg-3 lg:block" aria-hidden>
      <path d="M0 6h20m-5-5 5 5-5 5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** The slogan as a diagram: three steps of climate science, two of financial intelligence, and where they meet. */
function Flow() {
  const [active, setActive] = useState(0);
  const [touched, setTouched] = useState(false);
  const [ref, visible] = useOnScreen<HTMLDivElement>("-10% 0px");

  // walk through the steps until the visitor picks one
  useEffect(() => {
    if (touched || !visible) return;
    const id = setInterval(() => setActive((a) => (a + 1) % stages.length), 4200);
    return () => clearInterval(id);
  }, [touched, visible]);

  const stage = stages[active];
  const pick = (i: number) => {
    setTouched(true);
    setActive(i);
  };

  return (
    <div ref={ref} className="card-raised mt-12 overflow-hidden lg:mt-16">
      <div className="flex items-center justify-between gap-4 border-b border-line px-5 py-3.5 sm:px-7">
        <h3 className="text-[14px] font-semibold tracking-[-0.01em] text-fg">From climate science to financial intelligence</h3>
        <span className="eyebrow hidden sm:block">Select a step</span>
      </div>

      <div className="px-5 pb-6 pt-7 sm:px-7">
        {/* brackets that name the two halves of the chain */}
        <div className="hidden grid-cols-[3fr_2fr] gap-[22px] lg:grid" aria-hidden>
          {(["Climate science", "Financial intelligence"] as const).map((label, i) => (
            <div key={label} className="relative h-7">
              <div className={`absolute inset-x-0 top-3 h-2.5 rounded-t-[5px] border-x border-t ${i === 0 ? "border-line-2" : "border-accent"}`} />
              <span className={`eyebrow absolute left-1/2 top-0 -translate-x-1/2 bg-panel px-3 ${i === 1 ? "!text-accent" : ""}`}>{label}</span>
            </div>
          ))}
        </div>

        <div role="tablist" aria-label="Steps from hazard to decision" className="mt-1 flex flex-col gap-2 lg:flex-row lg:items-center lg:gap-0">
          {stages.map((s, i) => (
            <div key={s.n} className="flex min-w-0 flex-1 items-center">
              <button
                type="button"
                role="tab"
                aria-selected={active === i}
                onClick={() => pick(i)}
                className={`group relative w-full rounded-[10px] border px-4 py-3.5 text-left transition-colors ${
                  active === i ? "border-fg bg-panel-2" : "border-line hover:border-line-2"
                }`}
              >
                <span className={`mono text-[10.5px] tracking-[0.12em] ${s.side === "finance" ? "text-accent" : "text-fg-3"}`}>{s.n}</span>
                <span className="mt-1.5 block text-[16px] font-semibold tracking-[-0.02em] text-fg">{s.title}</span>
                <span className="mt-0.5 block text-[12.5px] leading-snug text-fg-3">{s.ask}</span>
              </button>
              {i < stages.length - 1 && <Arrow />}
            </div>
          ))}
        </div>

        <AnimatePresence mode="wait">
          <motion.div
            key={stage.n}
            role="tabpanel"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.28 }}
            className="well mt-5 grid gap-px overflow-hidden !bg-line md:grid-cols-3"
          >
            {stage.cols.map((c) => (
              <div key={c.head} className="bg-bg-2 p-5">
                <div className="flex items-center gap-2 text-[13px] font-semibold text-fg">
                  {c.color && <span className="key" style={{ ["--key" as string]: c.color }} />}
                  {c.head}
                </div>
                <p className="mt-2 text-[13.5px] leading-relaxed text-fg-2">{c.text}</p>
              </div>
            ))}
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  );
}

export default function Overview() {
  return (
    <section id="overview" className="relative py-24 lg:py-32">
      <div className="wrap">
        <Head
          index="01"
          kicker="What climate intelligence is"
          title={
            <>
              <span className="quiet">Hazard models tell you where the water goes.</span>{" "}
              We reveal what&rsquo;s at stake.
            </>
          }
          lede="A flood depth, a wind speed or a fire perimeter is not a risk measure. Climate intelligence carries each hazard through to the building and on to the balance sheet: how badly the structure is damaged, what it costs to repair, and what that does to the loan or the policy written on it."
        />
        <Reveal>
          <Flow />
        </Reveal>
        <Chain />
      </div>
    </section>
  );
}
