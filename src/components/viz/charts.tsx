"use client";

import { useState } from "react";
import { clamp, interp } from "@/lib/format";
import { useTip } from "./tip";

/**
 * Small charts shared by the product cards. Marks follow one spec: bars at most 24 px thick with a rounded
 * data end, 2 px lines, hairline grid, text in ink (never in the series colour), and a hover readout.
 */

type Scenario = { id: string; ssp: string; year: number; aal_bn: number; aal_raised_bn: number; chg: number; chg_raised: number };

/** National flood average annual loss today and under two warming pathways at 2030 and 2060. */
export function ScenarioBars({ scenarios, color = "var(--flood)" }: { scenarios: Scenario[]; color?: string }) {
  const tip = useTip();
  const [hot, setHot] = useState<string | null>(null);
  const W = 320;
  const H = 168;
  const m = { l: 8, r: 8, t: 22, b: 36 };
  const max = Math.max(...scenarios.map((s) => s.aal_bn));
  const slot = (W - m.l - m.r) / scenarios.length;
  const bw = 24;
  const y = (v: number) => m.t + (1 - v / max) * (H - m.t - m.b);
  const base = H - m.b;
  return (
    <div ref={tip.ref} className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="chart w-full" role="img" aria-label="National flood average annual loss today and under two warming pathways at 2030 and 2060">
        <line x1={m.l} x2={W - m.r} y1={base} y2={base} className="axis" />
        {scenarios.map((s, i) => {
          const cx = m.l + slot * (i + 0.5);
          const present = s.id === "baseline";
          const top = y(s.aal_bn);
          return (
            <g
              key={s.id}
              tabIndex={0}
              className="cursor-default outline-none"
              onPointerMove={(e) => {
                setHot(s.id);
                tip.show(e, {
                  value: `$${s.aal_bn.toFixed(1)}B a year`,
                  label: present ? "Today's climate" : `${s.ssp}, ${s.year}`,
                  rows: present ? undefined : [
                    { k: "Against today", v: `+${Math.round(s.chg * 100)}%` },
                    { k: "With defences raised", v: `$${s.aal_raised_bn.toFixed(1)}B` },
                  ],
                });
              }}
              onPointerLeave={() => {
                setHot(null);
                tip.hide();
              }}
              onFocus={(e) => tip.show(e, { value: `$${s.aal_bn.toFixed(1)}B a year`, label: present ? "Today's climate" : `${s.ssp}, ${s.year}` })}
              onBlur={tip.hide}
            >
              <rect x={cx - slot / 2} y={m.t - 16} width={slot} height={H - m.t + 16} fill="transparent" />
              <path
                d={`M${cx - bw / 2} ${base} V${top + 4} q0 -4 4 -4 h${bw - 8} q4 0 4 4 V${base} Z`}
                style={{ fill: present ? "var(--fg-3)" : color, opacity: hot && hot !== s.id ? 0.45 : 1, transition: "opacity .15s" }}
              />
              <text x={cx} y={top - 7} textAnchor="middle" fontSize="11" style={{ fill: "var(--fg)", fontWeight: 500 }}>
                ${s.aal_bn.toFixed(1)}B
              </text>
              <text x={cx} y={base + 14} textAnchor="middle" fontSize="10" style={{ fill: "var(--fg-2)" }}>
                {present ? "Today" : s.year}
              </text>
              <text x={cx} y={base + 27} textAnchor="middle" fontSize="9.5">
                {present ? "" : s.ssp}
              </text>
            </g>
          );
        })}
      </svg>
      {tip.node}
    </div>
  );
}

/** Two response curves on one small plot (the reference building and the mitigated one), with a crosshair. */
export function ResponseCurves({
  xs,
  a,
  b,
  color,
  xTicks,
  labelA,
  labelB,
  caption,
  xLabel,
}: {
  xs: number[];
  a: number[];
  b: number[];
  color: string;
  xTicks: { v: number; label: string }[];
  labelA: string;
  labelB: string;
  caption: string;
  xLabel: (x: number) => string;
}) {
  const tip = useTip();
  const [hx, setHx] = useState<number | null>(null);
  const W = 320;
  const H = 168;
  const m = { l: 34, r: 10, t: 12, b: 24 };
  const x0 = xs[0];
  const x1 = xs[xs.length - 1];
  const x = (v: number) => m.l + ((v - x0) / (x1 - x0)) * (W - m.l - m.r);
  const y = (v: number) => m.t + (1 - v) * (H - m.t - m.b);
  const path = (ys: number[]) => ys.map((v, i) => `${i ? "L" : "M"}${x(xs[i]).toFixed(1)} ${y(v).toFixed(1)}`).join(" ");
  const pct = (v: number) => `${(v * 100).toFixed(v < 0.1 ? 1 : 0)}%`;
  return (
    <div ref={tip.ref} className="relative">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="chart w-full touch-none"
        role="img"
        aria-label={caption}
        onPointerMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          const v = clamp(x0 + (((e.clientX - r.left) / r.width) * W - m.l) / (W - m.l - m.r) * (x1 - x0), x0, x1);
          setHx(v);
          tip.show(e, {
            value: xLabel(v),
            rows: [
              { k: labelA, v: pct(interp(xs, a, v)), color },
              { k: labelB, v: pct(interp(xs, b, v)), color: "var(--fg-3)" },
            ],
          });
        }}
        onPointerLeave={() => {
          setHx(null);
          tip.hide();
        }}
      >
        {[0, 0.5, 1].map((g) => (
          <g key={g}>
            <line x1={m.l} x2={W - m.r} y1={y(g)} y2={y(g)} className={g === 0 ? "axis" : "grid"} />
            <text x={m.l - 6} y={y(g) + 3.5} textAnchor="end" fontSize="10">
              {g * 100}%
            </text>
          </g>
        ))}
        {xTicks.map((t) => (
          <text key={t.v} x={x(t.v)} y={H - 7} textAnchor="middle" fontSize="10">
            {t.label}
          </text>
        ))}
        <path d={`${path(a)} L${x(x1)} ${y(0)} L${x(x0)} ${y(0)} Z`} style={{ fill: color }} opacity="0.1" />
        <path d={path(b)} fill="none" strokeWidth="2" strokeLinejoin="round" style={{ stroke: "var(--fg-3)" }} />
        <path d={path(a)} fill="none" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ stroke: color }} />
        {hx != null && (
          <g>
            <line x1={x(hx)} x2={x(hx)} y1={m.t} y2={H - m.b} style={{ stroke: "var(--fg-2)" }} strokeWidth="1" />
            <circle cx={x(hx)} cy={y(interp(xs, b, hx))} r="4" strokeWidth="2" style={{ fill: "var(--fg-3)", stroke: "var(--panel)" }} />
            <circle cx={x(hx)} cy={y(interp(xs, a, hx))} r="4" strokeWidth="2" style={{ fill: color, stroke: "var(--panel)" }} />
          </g>
        )}
      </svg>
      {tip.node}
    </div>
  );
}
