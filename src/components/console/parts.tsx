"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { asset } from "@/lib/site";

/** Fetch a JSON file from public/ once; `null` while loading, `undefined` if it failed. */
export function useJson<T>(path: string): T | null | undefined {
  const [data, setData] = useState<T | null | undefined>(null);
  useEffect(() => {
    let alive = true;
    fetch(asset(path))
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d) => alive && setData(d as T))
      .catch(() => alive && setData(undefined));
    return () => {
      alive = false;
    };
  }, [path]);
  return data;
}

/** True while the element is on screen; used to pause videos and animation loops that nobody sees. */
export function useOnScreen<T extends Element>(margin = "0px") {
  const ref = useRef<T | null>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting), { rootMargin: margin });
    io.observe(el);
    return () => io.disconnect();
  }, [margin]);
  return [ref, visible] as const;
}

export type Metric = { label: string; value: string; sub?: string; tone?: "loss" | "gain" | "accent" };

export function MetricRow({ metrics }: { metrics: Metric[] }) {
  return (
    <div className="grid grid-cols-2 border-t border-white/[0.08] sm:grid-cols-4">
      {metrics.map((m, i) => (
        <div
          key={m.label}
          className={`px-4 py-3.5 sm:px-[18px] ${i % 2 === 1 ? "border-l border-white/[0.08]" : ""} ${
            i >= 2 ? "border-t border-white/[0.08] sm:border-t-0" : ""
          } ${i === 2 ? "sm:border-l" : ""}`}
        >
          <div className="metric-label">{m.label}</div>
          <div
            className="metric-value mt-1.5"
            style={{
              color: m.tone === "loss" ? "var(--loss)" : m.tone === "gain" ? "var(--gain)" : m.tone === "accent" ? "var(--accent)" : undefined,
            }}
          >
            {m.value}
          </div>
          {m.sub && <div className="metric-sub mt-1">{m.sub}</div>}
        </div>
      ))}
    </div>
  );
}

/** Play / pause button and scrubber under the visual. */
export function Transport({
  playing,
  onToggle,
  value,
  max,
  onSeek,
  left,
  right,
}: {
  playing: boolean;
  onToggle: () => void;
  value: number;
  max: number;
  onSeek: (v: number) => void;
  left: ReactNode;
  right?: ReactNode;
}) {
  const fill = max > 0 ? `${(100 * value) / max}%` : "0%";
  return (
    <div className="flex items-center gap-3.5 border-t border-white/[0.08] px-4 py-2.5 sm:px-[18px]">
      <button
        type="button"
        onClick={onToggle}
        aria-label={playing ? "Pause" : "Play"}
        className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-white/15 bg-white/[0.06] text-white transition hover:bg-white/[0.14]"
      >
        {playing ? (
          <svg width="10" height="12" viewBox="0 0 10 12" aria-hidden>
            <rect width="3.2" height="12" rx="1" fill="currentColor" />
            <rect x="6.8" width="3.2" height="12" rx="1" fill="currentColor" />
          </svg>
        ) : (
          <svg width="11" height="12" viewBox="0 0 11 12" aria-hidden>
            <path d="M1 .9v10.2a.6.6 0 0 0 .9.5l8.4-5.1a.6.6 0 0 0 0-1L1.9.4A.6.6 0 0 0 1 .9Z" fill="currentColor" />
          </svg>
        )}
      </button>
      <div className="mono num w-[104px] shrink-0 whitespace-nowrap text-[11.5px] text-white/85">{left}</div>
      <input
        type="range"
        className="range"
        min={0}
        max={max}
        step={max / 1000 || 0.01}
        value={value}
        onChange={(e) => onSeek(+e.target.value)}
        style={{ ["--fill" as string]: fill }}
        aria-label="Timeline"
      />
      {right && <div className="mono hidden shrink-0 text-[11px] text-white/45 sm:block">{right}</div>}
    </div>
  );
}

/** Small label pinned on the visual. */
export function Tag({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <span
      className={`mono inline-flex items-center gap-1.5 rounded-md border border-white/12 bg-black/55 px-2 py-1 text-[10.5px] tracking-[0.04em] text-white/85 backdrop-blur-md ${className}`}
    >
      {children}
    </span>
  );
}

export function Skeleton({ label }: { label: string }) {
  return (
    <div className="absolute inset-0 grid place-items-center">
      <span className="mono text-[11px] tracking-[0.12em] text-white/35 uppercase">{label}</span>
    </div>
  );
}
