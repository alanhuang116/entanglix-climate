"use client";

import { animate, useInView, useReducedMotion } from "framer-motion";
import { useEffect, useMemo, useRef, useState } from "react";
import home from "@/data/home.json";
import { clamp, interp, pct, usdFull } from "@/lib/format";

const ddf = home.flood.ddf;
const X_MIN = ddf.x_ft[0];
const X_MAX = ddf.x_ft[ddf.x_ft.length - 1];

// the worked example: one home, one loan
const VALUE = 400_000;
const LOAN = 320_000;

function Step({ n, title, children }: { n: string; title: string; children: React.ReactNode }) {
  return (
    <div className="panel relative flex flex-col p-5 sm:p-6">
      <div className="flex items-baseline gap-3">
        <span className="mono text-[11px] text-[var(--flood)]">{n}</span>
        <h3 className="text-[15px] font-semibold tracking-[-0.01em] text-white">{title}</h3>
      </div>
      {children}
    </div>
  );
}

/** Cross-section of a one-storey house with the water level against it. */
function House({ depth }: { depth: number }) {
  const ft = 11; // px per foot
  const floorY = 150; // first floor line, one foot above grade
  const groundY = floorY + ft;
  const topY = floorY - 9 * ft; // nine-foot walls
  const waterY = floorY - depth * ft;
  const wave = `M0 ${waterY} Q 20 ${waterY - 3} 40 ${waterY} T 80 ${waterY} T 120 ${waterY} T 160 ${waterY} T 200 ${waterY} T 240 ${waterY} T 280 ${waterY} T 320 ${waterY} V 190 H0 Z`;
  return (
    <svg viewBox="0 0 320 190" className="mt-4 w-full" role="img" aria-label={`Water ${depth.toFixed(1)} feet above the first floor of a one-storey home`}>
      <defs>
        <linearGradient id="water" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#2fd4f5" stopOpacity="0.55" />
          <stop offset="1" stopColor="#2fd4f5" stopOpacity="0.12" />
        </linearGradient>
        <clipPath id="frame">
          <rect x="0" y="0" width="320" height="190" rx="10" />
        </clipPath>
      </defs>
      <g clipPath="url(#frame)">
        <rect width="320" height="190" fill="rgba(255,255,255,0.02)" />
        {/* ground */}
        <rect x="0" y={groundY} width="320" height={190 - groundY} fill="rgba(255,255,255,0.05)" />
        <line x1="0" y1={groundY} x2="320" y2={groundY} stroke="rgba(255,255,255,0.22)" />
        {/* house */}
        <g stroke="rgba(255,255,255,0.75)" strokeWidth="1.5" fill="rgba(9,13,20,0.9)" strokeLinejoin="round">
          <path d={`M68 ${topY} L160 ${topY - 36} L252 ${topY} Z`} />
          <rect x="84" y={topY} width="152" height={groundY - topY} />
          <rect x="147" y={floorY - 74} width="26" height="74" fill="rgba(255,255,255,0.04)" />
          <rect x="102" y={floorY - 72} width="30" height="34" fill="rgba(255,255,255,0.04)" />
          <rect x="188" y={floorY - 72} width="30" height="34" fill="rgba(255,255,255,0.04)" />
        </g>
        <line x1="8" y1={floorY} x2="312" y2={floorY} stroke="rgba(255,255,255,0.4)" strokeDasharray="3 4" />
        <text x="8" y={floorY - 5} className="mono" fontSize="8.5" fill="rgba(255,255,255,0.5)">
          FIRST FLOOR
        </text>
        {/* water */}
        <path d={wave} fill="url(#water)" />
        <path d={wave.split(" V")[0]} fill="none" stroke="#2fd4f5" strokeWidth="1.5" />
        {/* depth gauge */}
        {depth > 0.05 && (
          <g stroke="#2fd4f5" strokeWidth="1">
            <line x1="286" y1={floorY} x2="286" y2={waterY} />
            <line x1="282" y1={floorY} x2="290" y2={floorY} />
            <line x1="282" y1={waterY} x2="290" y2={waterY} />
          </g>
        )}
      </g>
    </svg>
  );
}

function Curve({ depth, ratio }: { depth: number; ratio: number }) {
  const W = 320;
  const H = 190;
  const m = { l: 34, r: 10, t: 10, b: 26 };
  const x = (v: number) => m.l + ((v - X_MIN) / (X_MAX - X_MIN)) * (W - m.l - m.r);
  const y = (v: number) => m.t + (1 - v) * (H - m.t - m.b);
  const line = (ys: number[]) => ys.map((v, i) => `${i ? "L" : "M"}${x(ddf.x_ft[i]).toFixed(1)} ${y(v).toFixed(1)}`).join(" ");
  const sPath = line(ddf.structure);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="mt-4 w-full" role="img" aria-label="Depth-damage curve: share of the structure value lost against water depth">
      {[0, 0.25, 0.5, 0.75, 1].map((g) => (
        <g key={g}>
          <line x1={m.l} x2={W - m.r} y1={y(g)} y2={y(g)} stroke="rgba(255,255,255,0.07)" />
          <text x={m.l - 7} y={y(g) + 3} textAnchor="end" fontSize="9" className="mono" fill="rgba(255,255,255,0.42)">
            {g * 100}%
          </text>
        </g>
      ))}
      {[0, 4, 8, 12].map((g) => (
        <text key={g} x={x(g)} y={H - 9} textAnchor={g === 12 ? "end" : "middle"} fontSize="9" className="mono" fill="rgba(255,255,255,0.42)">
          {g} ft
        </text>
      ))}
      <path d={line(ddf.contents)} fill="none" stroke="rgba(255,255,255,0.28)" strokeWidth="1.25" strokeDasharray="3 4" />
      <path d={`${sPath} L${x(X_MAX)} ${y(0)} L${x(X_MIN)} ${y(0)} Z`} fill="rgba(47,212,245,0.08)" />
      <path d={sPath} fill="none" stroke="#2fd4f5" strokeWidth="2" strokeLinecap="round" />
      <line x1={x(depth)} x2={x(depth)} y1={y(0)} y2={y(ratio)} stroke="rgba(255,255,255,0.45)" strokeDasharray="2 3" />
      <line x1={m.l} x2={x(depth)} y1={y(ratio)} y2={y(ratio)} stroke="rgba(255,255,255,0.45)" strokeDasharray="2 3" />
      <circle cx={x(depth)} cy={y(ratio)} r="9" fill="rgba(47,212,245,0.18)" />
      <circle cx={x(depth)} cy={y(ratio)} r="4" fill="#fff" stroke="#2fd4f5" strokeWidth="2" />
      <text x={W - m.r} y={y(ddf.contents[ddf.contents.length - 1]) + 13} textAnchor="end" fontSize="9" className="mono" fill="rgba(255,255,255,0.42)">
        contents
      </text>
      <text x={W - m.r} y={y(ddf.structure[ddf.structure.length - 1]) - 7} textAnchor="end" fontSize="9" className="mono" fill="#2fd4f5">
        structure
      </text>
    </svg>
  );
}

/** One home followed from a flood depth to a damage ratio, a repair cost and the loan-to-value after the event. */
export default function Chain() {
  const ref = useRef<HTMLDivElement | null>(null);
  const inView = useInView(ref, { once: true, margin: "0px 0px -20% 0px" });
  const reduce = useReducedMotion();
  const [depth, setDepth] = useState(reduce ? 3 : 0);
  const touched = useRef(false);

  // first time on screen: let the water rise to three feet
  useEffect(() => {
    if (!inView || reduce) return;
    const c = animate(0, 3, {
      duration: 2.4,
      delay: 0.3,
      ease: [0.3, 0, 0.2, 1],
      onUpdate: (v) => {
        if (!touched.current) setDepth(v);
      },
    });
    return () => c.stop();
  }, [inView, reduce]);

  const m = useMemo(() => {
    const ratio = interp(ddf.x_ft, ddf.structure, depth);
    const loss = ratio * VALUE;
    const after = LOAN / Math.max(1, VALUE - loss);
    return { ratio, loss, after };
  }, [depth]);

  const before = LOAN / VALUE;
  const scaleMax = 2; // the bar shows 0 to 200% LTV
  const under = m.after > 1;

  return (
    <div ref={ref} className="mt-16 lg:mt-20">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <h2 className="text-[clamp(20px,2vw,26px)] font-semibold tracking-[-0.025em] text-white">
          One home, one flood, three steps
        </h2>
        <p className="mono text-[11.5px] text-white/45">
          Home value {usdFull(VALUE)} · loan balance {usdFull(LOAN)} · {ddf.label.toLowerCase()}
        </p>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Step n="01" title="Hazard: how deep">
          <House depth={clamp(depth, X_MIN, X_MAX)} />
          <div className="mt-4 flex items-baseline justify-between">
            <span className="metric-label">Water above the first floor</span>
            <span className="num text-[22px] font-semibold tracking-[-0.03em] text-white">{depth.toFixed(1)} ft</span>
          </div>
          <input
            type="range"
            className="range mt-2"
            min={X_MIN}
            max={X_MAX}
            step={0.1}
            value={depth}
            onChange={(e) => {
              touched.current = true;
              setDepth(+e.target.value);
            }}
            style={{ ["--accent" as string]: "var(--flood)", ["--fill" as string]: `${((depth - X_MIN) / (X_MAX - X_MIN)) * 100}%` }}
            aria-label="Water depth above the first floor, in feet"
          />
          <p className="mt-3 text-[12.5px] leading-relaxed text-white/45">Drag the water level. This is where most flood models stop.</p>
        </Step>

        <Step n="02" title="Damage: how bad">
          <Curve depth={clamp(depth, X_MIN, X_MAX)} ratio={m.ratio} />
          <div className="mt-4 flex items-baseline justify-between">
            <span className="metric-label">Structure value lost</span>
            <span className="num text-[22px] font-semibold tracking-[-0.03em] text-[var(--flood)]">{pct(m.ratio)}</span>
          </div>
          <p className="mt-3 text-[12.5px] leading-relaxed text-white/45">
            Depth-damage curve for this building type ({ddf.source}). Every archetype has its own.
          </p>
        </Step>

        <Step n="03" title="Dollars: what is at stake">
          <div className="mt-5">
            <div className="metric-label">Expected repair cost</div>
            <div className="num mt-1.5 text-[clamp(34px,3.4vw,46px)] font-semibold leading-none tracking-[-0.04em] text-[var(--loss)]">
              {usdFull(m.loss)}
            </div>
          </div>

          <div className="mt-7">
            <div className="flex items-baseline justify-between">
              <span className="metric-label">Loan-to-value</span>
              <span className="num text-[15px] font-semibold text-white">
                {pct(before)} <span className="text-white/40">to</span>{" "}
                <span style={{ color: under ? "var(--loss)" : "var(--ink)" }}>{pct(m.after)}</span>
              </span>
            </div>
            <div className="relative mt-3 h-3 rounded-full bg-white/[0.08]">
              <div
                className="absolute inset-y-0 left-0 rounded-full transition-[width,background] duration-150"
                style={{ width: `${clamp(m.after / scaleMax, 0, 1) * 100}%`, background: under ? "var(--loss)" : "var(--flood)" }}
              />
              <div className="absolute inset-y-[-4px] w-px bg-white/70" style={{ left: `${(before / scaleMax) * 100}%` }} />
              <div className="absolute inset-y-[-4px] w-px bg-white" style={{ left: `${(1 / scaleMax) * 100}%` }} />
            </div>
            <div className="mono relative mt-2 h-4 text-[9.5px] text-white/45">
              <span className="absolute -translate-x-1/2" style={{ left: `${(before / scaleMax) * 100}%` }}>
                BEFORE
              </span>
              <span className="absolute -translate-x-1/2 text-white/80" style={{ left: `${(1 / scaleMax) * 100}%` }}>
                100%
              </span>
            </div>
          </div>

          <dl className="mt-5 space-y-2 border-t border-white/[0.07] pt-4 text-[13px]">
            <div className="flex justify-between">
              <dt className="text-white/50">Collateral before</dt>
              <dd className="num text-white">{usdFull(VALUE)}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-white/50">Collateral after</dt>
              <dd className="num text-white">{usdFull(VALUE - m.loss)}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-white/50">Loan balance</dt>
              <dd className="num text-white">{usdFull(LOAN)}</dd>
            </div>
          </dl>

          <p className="mt-auto pt-5 text-[12.5px] leading-relaxed text-white/45">
            {under
              ? "The loan is now larger than the collateral behind it. The same test runs on every loan in a book."
              : "The collateral still covers the loan. Raise the water to find where that stops being true."}
          </p>
        </Step>
      </div>
    </div>
  );
}
