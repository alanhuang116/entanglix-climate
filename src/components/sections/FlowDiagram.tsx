"use client";

import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useEffect, useRef, useState, type ReactNode } from "react";
import home from "@/data/home.json";
import { int } from "@/lib/format";
import { useOnScreen } from "../console/parts";

/**
 * The slogan as a diagram. One line runs through five steps: on the climate-science side it moves like water,
 * and where it meets the financial side it settles into a ruled, measured line. A marker rides it from step to
 * step. The icons are drawn for this site: one stroke weight, drawn on when their step is reached.
 */

const f = home.flood;

function Icon({ children, box = 32, fade }: { children: ReactNode; box?: number; fade?: boolean }) {
  return (
    <svg
      viewBox={`0 0 ${box} ${box}`}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.35}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className={`block h-full w-full overflow-hidden ${fade ? "[mask-image:linear-gradient(90deg,transparent,#000_22%,#000_78%,transparent)]" : ""}`}
    >
      {children}
    </svg>
  );
}
/** A stroke that can be drawn on (see .redraw .draw in globals.css). */
function S({ d, color, width, butt }: { d: string; color?: string; width?: number; butt?: boolean }) {
  return <path d={d} pathLength={1} className="draw" stroke={color} strokeWidth={width} strokeLinecap={butt ? "butt" : undefined} />;
}

/* ── the five steps ─────────────────────────────────────────────────────────────────────────────── */
const stepIcons: ReactNode[] = [
  // hazard: a storm over water
  <Icon key="hazard">
    <circle cx="16" cy="10.5" r="3" pathLength={1} className="draw" />
    <S d="M13 10.5C13 9.75 12.99 8.91 13.39 8.06C13.79 7.21 14.55 6.37 15.68 5.88C16.8 5.4 18.29 5.29 19.77 5.85C21.25 6.4 22.69 7.64 23.53 9.44" />
    <S d="M19 10.5C19 11.25 19.01 12.09 18.61 12.94C18.21 13.79 17.45 14.63 16.32 15.12C15.2 15.6 13.71 15.71 12.23 15.15C10.75 14.6 9.31 13.36 8.47 11.56" />
    <S d="M3 23q3.25-3.4 6.5 0t6.5 0 6.5 0 6.5 0" />
    <S d="M3 28.5q3.25-3.4 6.5 0t6.5 0 6.5 0 6.5 0" />
  </Icon>,
  // exposure: what stands on the ground
  <Icon key="exposure">
    <S d="M2.5 27.5h27" />
    <S d="M5 27.5V17l6-5.5 6 5.5v10.5" />
    <S d="M9.5 27.5V22h3v5.5" />
    <S d="M20.5 27.5V7H28v20.5" />
    <S d="M23.25 11.5h2M23.25 16h2M23.25 20.5h2" />
  </Icon>,
  // damage: a building that has cracked
  <Icon key="damage">
    <S d="M5.5 27.5V15L16 6l10.5 9v12.5z" />
    <S d="M17.5 7.5l-3.2 6.2 4.7 3.3-4.2 5 1.9 5.5" />
  </Icon>,
  // financial terms: the loss as money
  <Icon key="money">
    <circle cx="16" cy="16" r="11.5" pathLength={1} className="draw" />
    <S d="M19.6 12.4c-.8-1.2-2-1.8-3.6-1.8-2.1 0-3.6 1.1-3.6 2.7 0 3.6 7.3 1.8 7.3 5.4 0 1.6-1.5 2.7-3.7 2.7-1.6 0-2.9-.7-3.7-1.9" />
    <S d="M16 7.8v16.4" />
  </Icon>,
  // decision: one path becomes two
  <Icon key="decision">
    <S d="M3.5 16H10" />
    <S d="M10 16c5 0 4.5-8 9.5-8h8" />
    <S d="M24.5 5l3 3-3 3" />
    <S d="M10 16c5 0 4.5 8 9.5 8h8" />
    <S d="M24.5 21l3 3-3 3" />
  </Icon>,
];

/* ── small marks for the three perils, the three measures and the three clients ─────────────────── */
const WAVE = "q3-3.6 6 0t6 0".repeat(6);
const glyph = {
  flood: (
    <Icon box={36} fade>
      <g className="wave-run" stroke="var(--flood)">
        <path d={`M-12 12${WAVE}`} />
        <path d={`M-18 19.5${WAVE}`} />
        <path d={`M-12 27${WAVE}`} />
      </g>
    </Icon>
  ),
  hurricane: (
    <Icon box={36}>
      <g className="turn-slow" stroke="var(--hurricane)">
        <circle cx="18" cy="18" r="4.2" />
        <path d="M13.8 18C13.8 16.95 13.7 15.75 14.23 14.49C14.76 13.22 15.85 11.92 17.52 11.13C19.19 10.34 21.46 10.1 23.75 10.9C26.04 11.7 28.33 13.57 29.69 16.36" />
        <path d="M22.2 18C22.2 19.05 22.3 20.25 21.77 21.51C21.24 22.78 20.15 24.08 18.48 24.87C16.81 25.66 14.54 25.9 12.25 25.1C9.96 24.3 7.67 22.43 6.31 19.64" />
      </g>
    </Icon>
  ),
  wildfire: (
    <Icon box={36}>
      <g className="flicker" stroke="var(--wildfire)">
        <path d="M19 4c.6 5.6 7.5 8.8 7.5 16.2a8.5 8.5 0 0 1-17 0c0-3.6 1.7-6 3.6-7.7.1 2.6 1 4.2 2.5 4.2 1.8-3.5-.4-7.7 3.4-12.7z" />
        <path d="M18 20.5c1.8 1.3 2.8 2.7 2.8 4.2a2.8 2.8 0 0 1-5.6 0c0-1.5 1-2.9 2.8-4.2z" />
      </g>
    </Icon>
  ),
  average: (
    <Icon box={36}>
      <S d="M7 31v-7M12.5 31V16M18 31v-4.5M23.5 31V9M29 31V21" color="var(--fg-3)" width={3} butt />
      <path d="M3 19h30" stroke="var(--accent)" strokeDasharray="2.6 2.6" />
    </Icon>
  ),
  tail: (
    <Icon box={36}>
      <path d="M24.5 30v-5.6c2.2 2.43 4.94 4.5 8.5 5.6z" fill="var(--accent)" stroke="none" opacity="0.45" />
      <S d="M3 30C7 30 8.5 9 13 9c5 0 7 17 20 21" color="var(--fg)" />
      <S d="M24.5 13v17" color="var(--accent)" />
    </Icon>
  ),
  ltv: (
    <Icon box={36}>
      <S d="M3 19h30" color="var(--line-2)" width={7} butt />
      <S d="M3 19h17" color="var(--accent)" width={7} butt />
      <S d="M26.5 10v18" color="var(--fg)" />
    </Icon>
  ),
  lender: (
    <Icon box={36}>
      <g transform="translate(2 2)">
        <S d="M4 12.5L16 5l12 7.5z" />
        <S d="M7.5 12.5V23M13.2 12.5V23M18.8 12.5V23M24.5 12.5V23" />
        <S d="M5 23h22" />
        <S d="M3 27.5h26" />
      </g>
    </Icon>
  ),
  insurer: (
    <Icon box={36}>
      <g transform="translate(2 2)">
        <S d="M16 3.5l10.5 4V15c0 6.2-4.5 10.8-10.5 13.5C10 25.8 5.5 21.2 5.5 15V7.5z" />
        <S d="M11.2 15.6l3.5 3.6 6.3-7.2" />
      </g>
    </Icon>
  ),
  investor: (
    <Icon box={36}>
      <g transform="translate(2 2)">
        <S d="M4.5 4.5v23h23" />
        <S d="M9 22l5.5-6.5 4.5 3.5 8-10" />
        <S d="M22 9h5v5" />
      </g>
    </Icon>
  ),
};

type Col = { head: string; mark: ReactNode; text: string };
type Step = { n: string; side: "science" | "finance"; title: string; ask: string; cols: Col[] };

const steps: Step[] = [
  {
    n: "01",
    side: "science",
    title: "Hazard",
    ask: "How deep, how fast, how hot?",
    cols: [
      { head: "Flood", mark: glyph.flood, text: "Water depth at each building for a range of return periods, from river flow, heavy rain and coastal water levels." },
      { head: "Hurricane", mark: glyph.hurricane, text: "Sustained wind at each building, from a wind field run along the official track of the storm." },
      { head: "Wildfire", mark: glyph.wildfire, text: "Whether fire reaches the neighbourhood, and how severe the fire is when it does." },
    ],
  },
  {
    n: "02",
    side: "science",
    title: "Exposure",
    ask: "What stands in the way?",
    cols: [
      { head: "Flood", mark: glyph.flood, text: `${(f.n_bldg / 1e6).toFixed(1)} million residential buildings, each with a location, a value, a building type, a foundation and a first-floor height.` },
      { head: "Hurricane", mark: glyph.hurricane, text: "Buildings by age, construction and the building code that was in force when they went up." },
      { head: "Wildfire", mark: glyph.wildfire, text: "Structures with their roof, siding, vents, eaves, windows, decks and fences, as inspectors recorded them." },
    ],
  },
  {
    n: "03",
    side: "science",
    title: "Damage",
    ask: "How badly does it break?",
    cols: [
      { head: "Flood", mark: glyph.flood, text: "Depth-damage curves for each building type, with the result calibrated against federal flood insurance claims." },
      { head: "Hurricane", mark: glyph.hurricane, text: `Damage probabilities fitted to FEMA assessments of ${int(home.hurricane.n_buildings)} buildings, and repair costs for ${int(home.hurricane.n_households)} homes.` },
      { head: "Wildfire", mark: glyph.wildfire, text: `Destruction probabilities fitted to ${int(home.wildfire.n_structures)} structures inspected after ${home.wildfire.n_fires} fires.` },
    ],
  },
  {
    n: "04",
    side: "finance",
    title: "Financial terms",
    ask: "What does it cost?",
    cols: [
      { head: "Expected annual loss", mark: glyph.average, text: "The average cost per year, in dollars and per $1,000 of value. The base of a rate or a reserve." },
      { head: "Tail loss", mark: glyph.tail, text: "The loss in a 1-in-100 or a 1-in-1,000 year, for a property, a portfolio or a whole book." },
      { head: "Loan-to-value after the event", mark: glyph.ltv, text: "What is left of the collateral once the repair cost is taken out, against the balance still owed." },
    ],
  },
  {
    n: "05",
    side: "finance",
    title: "Decision",
    ask: "What do you do about it?",
    cols: [
      { head: "Lenders and servicers", mark: glyph.lender, text: "Size the loan, find the collateral that loses its cushion, and stress the book under warming pathways." },
      { head: "Insurers and reinsurers", mark: glyph.insurer, text: "Set the rate, cap what accumulates in one event, and grant credit for mitigation that works." },
      { head: "Investors and risk teams", mark: glyph.investor, text: "Screen pools, compare scenarios, and disclose physical risk with a method that can be audited." },
    ],
  },
];

const N = steps.length;
const MEET = 0.6; // the two halves meet between the third and the fourth step
const TRACK_H = 108; // height of the band the line lives in
const BASE = 54; // the line's resting height: the middle of the 84 px medallions
const EASE = [0.2, 0.8, 0.2, 1] as const;
const smooth = (u: number) => {
  const v = Math.min(1, Math.max(0, u));
  return v * v * (3 - 2 * v);
};

function Medallion({ i, on, small }: { i: number; on: boolean; small?: boolean }) {
  return (
    <span
      className={`relative z-10 grid shrink-0 place-items-center rounded-full border outline-offset-4 outline-accent transition-colors duration-500 group-focus-visible:outline-2 ${small ? "h-14 w-14" : "h-[84px] w-[84px]"} ${
        on ? "border-fg bg-fg text-panel" : "border-line-2 bg-panel text-fg-2 group-hover:border-fg group-hover:text-fg"
      }`}
    >
      {on && <span aria-hidden className="ring-pulse absolute inset-0 rounded-full border border-fg" />}
      <span aria-hidden className={`absolute rounded-full border transition-colors duration-500 ${small ? "inset-[4px]" : "inset-[6px]"} ${on ? "border-panel/25" : "border-line"}`} />
      <span key={on ? "on" : "off"} className={`block ${small ? "h-[27px] w-[27px]" : "h-[38px] w-[38px]"} ${on ? "redraw" : ""}`}>
        {stepIcons[i]}
      </span>
    </span>
  );
}

/** What one step means for each peril, measure or client. */
function Cols({ step, on }: { step: Step; on: boolean }) {
  return (
    <>
      {step.cols.map((c) => (
        <div key={c.head} className="flex gap-4 md:max-lg:flex-col md:max-lg:gap-3 lg:gap-5">
          <span key={on ? "on" : "off"} className={`block h-9 w-9 shrink-0 text-fg lg:h-[42px] lg:w-[42px] ${on ? "redraw" : ""}`}>
            {c.mark}
          </span>
          <span className="min-w-0">
            <span className="block text-[15px] font-semibold tracking-[-0.01em] text-fg lg:text-[15.5px]">{c.head}</span>
            <span className="mt-1.5 block text-[13.5px] leading-relaxed text-fg-2 lg:text-[14px]">{c.text}</span>
          </span>
        </div>
      ))}
    </>
  );
}

export default function FlowDiagram() {
  const [active, setActive] = useState(0);
  const [touched, setTouched] = useState(false);
  const [box, visible] = useOnScreen<HTMLDivElement>("-8% 0px");
  const [seen, setSeen] = useState(false); // true from the first time the diagram is on screen
  const reduce = useReducedMotion();
  const activeRef = useRef(0);
  const anim = useRef({ t: 0, mx: -1 });

  const band = useRef<HTMLDivElement | null>(null);
  const svg = useRef<SVGSVGElement | null>(null);
  const rest = useRef<SVGPathElement | null>(null);
  const echo = useRef<SVGPathElement | null>(null);
  const done = useRef<SVGPathElement | null>(null);
  const ticks = useRef<SVGPathElement | null>(null);
  const clip = useRef<SVGRectElement | null>(null);
  const clipRest = useRef<SVGRectElement | null>(null);
  const dot = useRef<SVGCircleElement | null>(null);

  useEffect(() => {
    if (visible) setSeen(true);
  }, [visible]);

  useEffect(() => {
    // when the walk-through starts over, the marker comes in from the left again
    if (active === 0 && activeRef.current === N - 1 && !touched) anim.current.mx = 0;
    activeRef.current = active;
  }, [active, touched]);

  // walk through the steps until the visitor picks one; not on narrow screens, where a list that opens by
  // itself is a nuisance, and not for visitors who have animations switched off
  useEffect(() => {
    if (touched || !visible || reduce || !window.matchMedia("(min-width: 1024px)").matches) return;
    const id = setInterval(() => setActive((a) => (a + 1) % N), 4600);
    return () => clearInterval(id);
  }, [touched, visible, reduce]);

  // the line: water on the left, a ruled line on the right, and a marker that rides it
  const still = reduce ? active : -1;
  useEffect(() => {
    const el = band.current;
    if (!el) return;
    const s = anim.current;
    let W = 0;
    const centre = (i: number) => (W * (i + 0.5)) / N;
    const amp = (x: number) => 7.5 * Math.min(smooth(x / 80), smooth((W * MEET - x) / 190));
    const yAt = (x: number, t: number, k = 0, len = 58) => BASE + amp(x) * Math.sin((x / len) * Math.PI * 2 - t * 1.5 + k);
    const water = (t: number, k: number, len: number) => {
      let d = "";
      const xj = W * MEET;
      for (let x = 0; x < xj; x += 2) d += `${x ? "L" : "M"}${x} ${yAt(x, t, k, len).toFixed(2)}`;
      return `${d}L${xj.toFixed(1)} ${BASE}`;
    };
    const paint = () => {
      if (W < 40) return;
      const d = `${water(s.t, 0, 58)}L${W} ${BASE}`;
      rest.current?.setAttribute("d", d);
      done.current?.setAttribute("d", d);
      echo.current?.setAttribute("d", water(s.t * 0.75, 2.1, 77));
      clip.current?.setAttribute("width", String(Math.max(0, s.mx)));
      clipRest.current?.setAttribute("x", String(Math.max(0, s.mx)));
      clipRest.current?.setAttribute("width", String(Math.max(0, W - s.mx)));
      dot.current?.setAttribute("cx", s.mx.toFixed(1));
      dot.current?.setAttribute("cy", (s.mx < W * MEET ? yAt(s.mx, s.t) : BASE).toFixed(1));
    };
    const measure = () => {
      W = el.clientWidth;
      if (W < 40) return;
      svg.current?.setAttribute("viewBox", `0 0 ${W} ${TRACK_H}`);
      let d = "";
      for (let x = W * MEET + 13, k = 1; x < W; x += 9, k += 1) d += `M${x.toFixed(1)} ${BASE - (k % 5 === 0 ? 7 : 3.5)}v${k % 5 === 0 ? 14 : 7}`;
      ticks.current?.setAttribute("d", d);
      if (s.mx < 0) s.mx = 0; // the marker starts at the left edge and comes in when the diagram is first seen
      paint();
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);

    let raf = 0;
    let last = performance.now();
    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      s.t += dt;
      s.mx += (centre(activeRef.current) - s.mx) * (1 - Math.exp(-dt * 4.2));
      paint();
      raf = requestAnimationFrame(frame);
    };
    if (reduce) {
      s.mx = centre(activeRef.current);
      paint();
    } else if (visible) {
      raf = requestAnimationFrame(frame);
    }
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [visible, reduce, still]);

  const pick = (i: number) => {
    setTouched(true);
    setActive(i);
  };

  return (
    <div ref={box} className="card-raised mt-12 px-5 py-8 sm:px-9 sm:py-10 lg:mt-16 lg:px-14 lg:pb-14 lg:pt-12">
      {/* ── wide screens: one line through five steps ── */}
      <div className="hidden lg:block">
        {/* the two halves of the slogan, named where they meet */}
        <div className="relative h-4" aria-hidden>
          <span className="eyebrow absolute top-0 whitespace-nowrap pr-5" style={{ right: `${(1 - MEET) * 100}%` }}>
            Climate science
          </span>
          <span className="eyebrow absolute top-0 whitespace-nowrap pl-5 !text-accent" style={{ left: `${MEET * 100}%` }}>
            Financial intelligence
          </span>
        </div>

        <div ref={band} role="tablist" aria-label="Steps from hazard to decision" className="relative mt-7 grid grid-cols-5">
          <svg
            ref={svg}
            height={TRACK_H}
            preserveAspectRatio="none"
            aria-hidden
            className="pointer-events-none absolute inset-x-0 top-0 w-full [mask-image:linear-gradient(90deg,transparent,#000_6%,#000_94%,transparent)]"
          >
            <defs>
              <clipPath id="flow-done">
                <rect ref={clip} x="0" y="0" height={TRACK_H} width="0" />
              </clipPath>
              <clipPath id="flow-rest">
                <rect ref={clipRest} x="0" y="0" height={TRACK_H} width="0" />
              </clipPath>
            </defs>
            <path ref={ticks} fill="none" strokeWidth="1" className="stroke-line-2" />
            <path ref={echo} fill="none" strokeWidth="1" className="stroke-line-2" opacity="0.7" />
            <path ref={rest} fill="none" strokeWidth="1.25" className="stroke-line-2" clipPath="url(#flow-rest)" />
            <path ref={done} fill="none" strokeWidth="1.5" className="stroke-fg" clipPath="url(#flow-done)" />
            <circle ref={dot} r="4.5" strokeWidth="2" className="fill-fg stroke-panel" />
          </svg>
          {/* where climate science meets financial intelligence */}
          <span aria-hidden className="absolute w-px bg-line-2" style={{ left: `${MEET * 100}%`, top: -44, height: 44 + BASE - 9 }} />
          <span aria-hidden className="absolute h-[9px] w-[9px] -translate-x-1/2 -translate-y-1/2 rotate-45 bg-accent" style={{ left: `${MEET * 100}%`, top: BASE }} />

          {steps.map((s, i) => (
            <button
              key={s.n}
              type="button"
              role="tab"
              id={`flow-tab-${i}`}
              aria-selected={active === i}
              aria-controls={`flow-panel-${i}`}
              onClick={() => pick(i)}
              onPointerEnter={(e) => e.pointerType === "mouse" && pick(i)}
              onKeyDown={(e) => {
                const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
                if (!step) return;
                e.preventDefault();
                const j = (i + step + N) % N;
                pick(j);
                document.getElementById(`flow-tab-${j}`)?.focus();
              }}
              className="group flex flex-col items-center px-3 pt-3 text-center outline-none"
            >
              <Medallion i={i} on={seen && active === i} />
              <span className={`mono mt-7 text-[10.5px] tracking-[0.16em] ${s.side === "finance" ? "text-accent" : "text-fg-3"}`}>{s.n}</span>
              <span className={`mt-2.5 text-[18px] font-semibold leading-tight tracking-[-0.02em] transition-colors xl:text-[20px] duration-300 ${active === i ? "text-fg" : "text-fg-2 group-hover:text-fg"}`}>
                {s.title}
              </span>
              <span className="mt-2 text-[13.5px] leading-snug text-fg-3">{s.ask}</span>
            </button>
          ))}
        </div>

        {/* the five panels share one cell, so the card keeps its height while they change */}
        <div className="relative mt-11 grid border-t border-line pt-11">
          <span
            aria-hidden
            className="absolute -top-px h-[2px] w-[84px] bg-fg transition-[left] duration-700 ease-[cubic-bezier(0.2,0.8,0.2,1)]"
            style={{ left: `calc(${((active + 0.5) / N) * 100}% - 42px)` }}
          />
          {steps.map((s, i) => (
            <div
              key={s.n}
              role="tabpanel"
              id={`flow-panel-${i}`}
              aria-labelledby={`flow-tab-${i}`}
              aria-hidden={active !== i}
              data-on={active === i}
              className="flow-panel col-start-1 row-start-1 grid grid-cols-3 gap-x-14"
            >
              <Cols step={s} on={active === i} />
            </div>
          ))}
        </div>
      </div>

      {/* ── narrow screens: the same five steps down a rule, each opening in place ── */}
      <div className="relative lg:hidden">
        <span aria-hidden className="absolute bottom-7 left-7 top-12 w-px bg-line-2" />
        {steps.map((s, i) => (
          <div key={s.n}>
            {(i === 0 || i === 3) && <span className={`eyebrow block pb-3 pl-[76px] ${i === 3 ? "pt-5 !text-accent" : ""}`}>{i === 0 ? "Climate science" : "Financial intelligence"}</span>}
            <button type="button" aria-expanded={active === i} onClick={() => pick(i)} className="group flex w-full items-center gap-5 py-2.5 text-left outline-none">
              <Medallion i={i} on={seen && active === i} small />
              <span>
                <span className={`block text-[17px] font-semibold tracking-[-0.02em] ${active === i ? "text-fg" : "text-fg-2"}`}>{s.title}</span>
                <span className="mt-0.5 block text-[13px] text-fg-3">{s.ask}</span>
              </span>
            </button>
            <AnimatePresence initial={false}>
              {active === i && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: "auto", opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={{ duration: 0.42, ease: EASE }}
                  className="overflow-hidden pl-[76px]"
                >
                  <div className="grid gap-5 pb-5 pt-3 md:grid-cols-3 md:gap-6">
                    <Cols step={s} on />
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        ))}
      </div>
    </div>
  );
}
