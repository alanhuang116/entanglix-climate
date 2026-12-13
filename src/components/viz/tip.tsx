"use client";

import { useCallback, useRef, useState, type ReactNode } from "react";

export type TipContent = { value: string; label?: string; rows?: { k: string; v: string; color?: string }[] };
type TipState = TipContent & { x: number; y: number };

/**
 * Hover and focus readout shared by the charts. Wrap the chart in the returned `ref` box, call `show` from a
 * mark's pointer or focus handler and `hide` when the pointer leaves. The value leads and the label follows.
 * Nothing is shown only here: every chart also prints its key figures or carries a table.
 */
export function useTip<T extends HTMLElement = HTMLDivElement>() {
  const ref = useRef<T | null>(null);
  const [tip, setTip] = useState<TipState | null>(null);

  const show = useCallback((e: { clientX?: number; clientY?: number; currentTarget: Element }, c: TipContent) => {
    const box = ref.current?.getBoundingClientRect();
    if (!box) return;
    const t = e.currentTarget.getBoundingClientRect();
    const px = e.clientX || t.left + t.width / 2;
    const py = e.clientY || t.top;
    setTip({ ...c, x: px - box.left, y: py - box.top });
  }, []);
  const hide = useCallback(() => setTip(null), []);

  let node: ReactNode = null;
  if (tip) {
    const w = ref.current?.clientWidth ?? 0;
    const flip = tip.x > w - 190;
    node = (
      <div className="tip" role="status" style={{ top: Math.max(0, tip.y + 14), ...(flip ? { right: Math.max(0, w - tip.x + 12) } : { left: tip.x + 12 }) }}>
        <b>{tip.value}</b>
        {tip.label}
        {tip.rows && (
          <span className="mt-1.5 block border-t border-line pt-1.5">
            {tip.rows.map((r) => (
              <span key={r.k} className="flex items-center justify-between gap-5">
                <span className="flex items-center gap-1.5">
                  {r.color && <span className="key-line" style={{ ["--key" as string]: r.color }} />}
                  {r.k}
                </span>
                <span className="num font-medium text-fg">{r.v}</span>
              </span>
            ))}
          </span>
        )}
      </div>
    );
  }
  return { ref, show, hide, node };
}

/** Legend entry: a mark in the series colour beside a label in ink. */
export function Key({ color, line, hollow, round, children }: { color: string; line?: boolean; hollow?: boolean; round?: boolean; children: ReactNode }) {
  return (
    <span className="flex items-center gap-1.5 text-[12px] text-fg-2">
      {line ? (
        <span className="key-line" style={{ ["--key" as string]: color }} />
      ) : hollow ? (
        <span className="inline-block h-2.5 w-2.5 flex-none rounded-full border-2" style={{ borderColor: color }} />
      ) : (
        <span className={`key ${round ? "!rounded-full" : ""}`} style={{ ["--key" as string]: color }} />
      )}
      {children}
    </span>
  );
}
