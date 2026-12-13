"use client";

import { animate, useInView } from "framer-motion";
import { useEffect, useMemo, useRef, useState } from "react";
import home from "@/data/home.json";
import { clamp, interp, pct, usdFull } from "@/lib/format";
import { useReducedMotionSafe } from "@/lib/motion";
import { Key } from "../viz/tip";

const ddf = home.flood.ddf;
const X_MIN = ddf.x_ft[0];
const X_MAX = ddf.x_ft[ddf.x_ft.length - 1];

// the worked example: one home, one loan
const VALUE = 400_000;
const LOAN = 320_000;

function Step({ n, title, children }: { n: string; title: string; children: React.ReactNode }) {
  return (
    <div className="card relative flex flex-col p-5 sm:p-6">
      <div className="flex items-baseline gap-3">
        <span className="mono text-[10.5px] tracking-[0.12em] text-accent">{n}</span>
        <h3 className="text-[15px] font-semibold tracking-[-0.01em] text-fg">{title}</h3>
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
  const top = `M0 ${waterY} Q 20 ${waterY - 3} 40 ${waterY} T 80 ${waterY} T 120 ${waterY} T 160 ${waterY} T 200 ${waterY} T 240 ${waterY} T 280 ${waterY} T 320 ${waterY}`;
  return (
    <svg viewBox="0 0 320 190" className="chart mt-4 w-full rounded-[8px] bg-bg-2" role="img" aria-label={`Water ${depth.toFixed(1)} feet above the first floor of a one-storey home`}>
      <rect x="0" y={groundY} width="320" height={190 - groundY} className="fill-line" />
      <g className="fill-panel stroke-fg" strokeWidth="1.5" strokeLinejoin="round">
        <path d={`M68 ${topY} L160 ${topY - 36} L252 ${topY} Z`} />
        <rect x="84" y={topY} width="152" height={groundY - topY} />
        <rect x="147" y={floorY - 74} width="26" height="74" className="fill-bg-2" />
        <rect x="102" y={floorY - 72} width="30" height="34" className="fill-bg-2" />
        <rect x="188" y={floorY - 72} width="30" height="34" className="fill-bg-2" />
      </g>
      <line x1="8" y1={floorY} x2="312" y2={floorY} className="ref" style={{ strokeWidth: 1 }} />
      <text x="8" y={floorY - 6} fontSize="9" letterSpacing="0.6">
        FIRST FLOOR
      </text>
      <path d={`${top} V 190 H0 Z`} className="fill-flood" opacity="0.26" />
      <path d={top} fill="none" className="stroke-flood" strokeWidth="2" />
      {depth > 0.05 && (
        <g className="stroke-fg" strokeWidth="1">
          <line x1="292" y1={floorY} x2="292" y2={waterY} />
          <line x1="288" y1={floorY} x2="296" y2={floorY} />
          <line x1="288" y1={waterY} x2="296" y2={waterY} />
        </g>
      )}
    </svg>
  );
}

function Curve({ depth, ratio }: { depth: number; ratio: number }) {
  const W = 320;
  const H = 190;
  const m = { l: 36, r: 12, t: 12, b: 26 };
  const x = (v: number) => m.l + ((v - X_MIN) / (X_MAX - X_MIN)) * (W - m.l - m.r);
  const y = (v: number) => m.t + (1 - v) * (H - m.t - m.b);
  const line = (ys: number[]) => ys.map((v, i) => `${i ? "L" : "M"}${x(ddf.x_ft[i]).toFixed(1)} ${y(v).toFixed(1)}`).join(" ");
  const sPath = line(ddf.structure);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="chart mt-3 w-full" role="img" aria-label="Depth-damage curve: share of the structure value lost against water depth">
      {[0, 0.25, 0.5, 0.75, 1].map((g) => (
        <g key={g}>
          <line x1={m.l} x2={W - m.r} y1={y(g)} y2={y(g)} className={g === 0 ? "axis" : "grid"} />
          <text x={m.l - 7} y={y(g) + 3.5} textAnchor="end" fontSize="10">
            {g * 100}%
          </text>
        </g>
      ))}
      {[0, 4, 8, 12].map((g) => (
        <text key={g} x={x(g)} y={H - 8} textAnchor={g === 12 ? "end" : "middle"} fontSize="10">
          {g} ft
        </text>
      ))}
      <path d={`${sPath} L${x(X_MAX)} ${y(0)} L${x(X_MIN)} ${y(0)} Z`} className="fill-flood" opacity="0.1" />
      <path d={line(ddf.contents)} fill="none" className="stroke-fg-3" strokeWidth="2" strokeLinejoin="round" />
      <path d={sPath} fill="none" className="stroke-flood" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <line x1={x(depth)} x2={x(depth)} y1={y(0)} y2={y(ratio)} className="ref" style={{ strokeWidth: 1 }} />
      <line x1={m.l} x2={x(depth)} y1={y(ratio)} y2={y(ratio)} className="ref" style={{ strokeWidth: 1 }} />
      <circle cx={x(depth)} cy={y(ratio)} r="5" className="fill-flood stroke-panel" strokeWidth="2" />
    </svg>
  );
}

/** One home followed from a flood depth to a damage ratio, a repair cost and the loan-to-value after the event. */
export default function Chain() {
  const ref = useRef<HTMLDivElement | null>(null);
  const inView = useInView(ref, { once: true, margin: "0px 0px -20% 0px" });
  const reduce = useReducedMotionSafe();
  // null until the opening animation or the visitor sets a depth; with animations off it starts at three feet
  const [depthSet, setDepth] = useState<number | null>(null);
  const depth = depthSet ?? (reduce ? 3 : 0);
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
    <div ref={ref} className="mt-6">
      <div className="card-raised overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 border-b border-line px-5 py-3.5 sm:px-7">
          <h3 className="text-[14px] font-semibold tracking-[-0.01em] text-fg">Worked example: one home, one flood, three steps</h3>
          <p className="mono text-[10.5px] tracking-[0.03em] text-fg-3">
            Home value {usdFull(VALUE)} · loan balance {usdFull(LOAN)} · {ddf.label.toLowerCase()}
          </p>
        </div>

        <div className="grid gap-4 bg-bg-2 p-4 sm:p-5 lg:grid-cols-3">
          <Step n="01" title="Hazard: how deep">
            <House depth={clamp(depth, X_MIN, X_MAX)} />
            <div className="mt-4 flex items-baseline justify-between">
              <span className="metric-label">Water above the first floor</span>
              <span className="text-[22px] font-medium tracking-[-0.03em] text-fg">{depth.toFixed(1)} ft</span>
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
              style={{ ["--fill" as string]: `${((depth - X_MIN) / (X_MAX - X_MIN)) * 100}%` }}
              aria-label="Water depth above the first floor, in feet"
            />
            <p className="caption mt-3">This is where most flood models stop.</p>
          </Step>

          <Step n="02" title="Damage: how bad">
            <div className="mt-4 flex gap-4">
              <Key color="var(--flood)" line>
                Structure
              </Key>
              <Key color="var(--fg-3)" line>
                Contents
              </Key>
            </div>
            <Curve depth={clamp(depth, X_MIN, X_MAX)} ratio={m.ratio} />
            <div className="mt-4 flex items-baseline justify-between">
              <span className="metric-label">Structure value lost</span>
              <span className="text-[22px] font-medium tracking-[-0.03em] text-fg">{pct(m.ratio)}</span>
            </div>
            <p className="caption mt-3">
              Depth-damage curve for this building type ({ddf.source}). Every building type has its own.
            </p>
          </Step>

          <Step n="03" title="Dollars: what is at stake">
            <div className="mt-5">
              <div className="metric-label flex items-center gap-1.5">
                <span className="dot" style={{ ["--dot" as string]: "var(--loss)" }} />
                Expected repair cost
              </div>
              <div className="mt-1.5 text-[clamp(34px,3.4vw,46px)] font-medium leading-none tracking-[-0.045em] text-fg">{usdFull(m.loss)}</div>
            </div>

            <div className="mt-7">
              <div className="flex items-baseline justify-between">
                <span className="metric-label">Loan-to-value</span>
                <span className="num text-[15px] font-medium text-fg">
                  {pct(before)} <span className="text-fg-3">to</span> <span style={{ color: under ? "var(--loss)" : undefined }}>{pct(m.after)}</span>
                </span>
              </div>
              <div className="relative mt-3 h-2 rounded-full bg-line">
                <div
                  className="absolute inset-y-0 left-0 rounded-full transition-[width,background-color] duration-150"
                  style={{ width: `${clamp(m.after / scaleMax, 0, 1) * 100}%`, background: under ? "var(--loss)" : "var(--fg)" }}
                />
                <div className="absolute inset-y-[-5px] w-px bg-fg-3" style={{ left: `${(before / scaleMax) * 100}%` }} />
                <div className="absolute inset-y-[-5px] w-[1.5px] bg-fg" style={{ left: `${(1 / scaleMax) * 100}%` }} />
              </div>
              <div className="mono relative mt-2.5 h-4 text-[9.5px] tracking-[0.06em] text-fg-3">
                <span className="absolute -translate-x-full pr-1.5" style={{ left: `${(before / scaleMax) * 100}%` }}>
                  BEFORE
                </span>
                <span className="absolute pl-1.5 text-fg" style={{ left: `${(1 / scaleMax) * 100}%` }}>
                  100% LTV
                </span>
              </div>
            </div>

            <dl className="mt-5 space-y-2 border-t border-line pt-4 text-[13px]">
              {[
                ["Collateral before", usdFull(VALUE)],
                ["Collateral after", usdFull(VALUE - m.loss)],
                ["Loan balance", usdFull(LOAN)],
              ].map(([k, v]) => (
                <div key={k} className="flex justify-between">
                  <dt className="text-fg-3">{k}</dt>
                  <dd className="num text-fg">{v}</dd>
                </div>
              ))}
            </dl>

            <p className="caption mt-auto pt-5">
              {under
                ? "The loan is now larger than the collateral behind it. The same test runs on every loan in a book."
                : "The collateral still covers the loan. Raise the water to find where that stops being true."}
            </p>
          </Step>
        </div>
      </div>
    </div>
  );
}
