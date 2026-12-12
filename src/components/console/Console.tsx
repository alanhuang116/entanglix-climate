"use client";

import { useEffect, useState } from "react";
import { PERILS, type Peril } from "@/lib/site";
import FloodView from "./FloodView";
import HurricaneView from "./HurricaneView";
import WildfireView from "./WildfireView";
import { useOnScreen } from "./parts";

const ORDER: Peril[] = ["flood", "hurricane", "wildfire"];

/**
 * The scenario console in the hero: one frame, three perils. Each view shows a real event from the
 * models and reads its figures off the same run, so the picture and the numbers always agree.
 */
export default function Console() {
  const [tab, setTab] = useState<Peril>("flood");
  const [seen, setSeen] = useState<Record<Peril, boolean>>({ flood: true, hurricane: false, wildfire: false });
  const [ref, visible] = useOnScreen<HTMLDivElement>("120px");

  const select = (p: Peril) => {
    setTab(p);
    setSeen((s) => ({ ...s, [p]: true }));
  };

  // other sections can ask the console to show a peril ("See it in the console")
  useEffect(() => {
    const on = (e: Event) => {
      const p = (e as CustomEvent<Peril>).detail;
      if (ORDER.includes(p)) select(p);
    };
    window.addEventListener("eci:peril", on);
    return () => window.removeEventListener("eci:peril", on);
  }, []);

  return (
    <div ref={ref} className="console" style={{ ["--accent" as string]: PERILS[tab].color }}>
      <div className="flex items-center justify-between gap-3 border-b border-white/[0.08] px-3 py-2 sm:px-4">
        <span className="eyebrow hidden md:block">Scenario console</span>
        <div role="tablist" aria-label="Peril" className="flex items-center gap-1">
          {ORDER.map((p) => (
            <button
              key={p}
              type="button"
              role="tab"
              aria-selected={tab === p}
              onClick={() => select(p)}
              className="console-tab"
              style={{ ["--accent" as string]: PERILS[p].color }}
            >
              {PERILS[p].label}
            </button>
          ))}
        </div>
        <span className="mono flex items-center gap-2 text-[10.5px] tracking-[0.1em] text-white/55 uppercase">
          <span className="dot dot-live" />
          <span className="hidden sm:inline">Model output</span>
        </span>
      </div>

      {ORDER.map((p) =>
        seen[p] ? (
          <div key={p} role="tabpanel" hidden={tab !== p} className={tab === p ? "animate-[fadein_.45s_ease]" : ""}>
            {p === "flood" && <FloodView active={tab === p && visible} />}
            {p === "hurricane" && <HurricaneView active={tab === p && visible} />}
            {p === "wildfire" && <WildfireView active={tab === p && visible} />}
          </div>
        ) : null,
      )}
    </div>
  );
}
