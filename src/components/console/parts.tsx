"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { asset } from "@/lib/site";

/** Fetch a JSON file from public/ once; `null` while loading, `undefined` if it failed. */
/** Fetches a JSON file: null while loading (or while there is no path yet), undefined when it failed. */
export function useJson<T>(path: string | null): T | null | undefined {
  const [data, setData] = useState<T | null | undefined>(null);
  useEffect(() => {
    if (!path) return;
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

export type Metric = { label: string; value: string; sub?: string; tone?: "loss" | "gain" };

/**
 * Frame of one console panel: peril and event in the header, the picture, four figures read off the same model
 * run, and a control row. The picture is always dark; the frame follows the page theme.
 */
export function Panel({
  peril,
  color,
  event,
  children,
  metrics,
  controls,
  innerRef,
  twin,
}: {
  peril: string;
  color: string;
  event: string;
  children: ReactNode;
  metrics: Metric[];
  controls: ReactNode;
  innerRef?: React.Ref<HTMLElement>;
  /** the full simulator behind this panel, once it is live */
  twin?: { name: string; href: string };
}) {
  return (
    <article ref={innerRef} className="card-raised flex min-w-0 flex-col overflow-hidden">
      <header className="flex items-center justify-between gap-3 border-b border-line px-5 py-3.5">
        <span className="flex items-center gap-2.5">
          <span className="key" style={{ ["--key" as string]: color }} />
          <span className="text-[16px] font-semibold tracking-[-0.015em] text-fg">{peril}</span>
        </span>
        <span className="flex min-w-0 items-center gap-3">
          <span className="mono truncate text-[10.5px] tracking-[0.04em] text-fg-3">{event}</span>
          {twin?.href && (
            <a
              href={twin.href}
              className="mono flex shrink-0 items-center gap-1 rounded-full border border-line-2 px-2 py-[3px] text-[10px] tracking-[0.04em] text-fg-2 transition-colors hover:border-fg hover:text-fg"
              aria-label={`Open ${twin.name}, the full simulation`}
            >
              {twin.name}
              <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden>
                <path strokeLinecap="round" strokeLinejoin="round" d="M7 17 17 7M8 7h9v9" />
              </svg>
            </a>
          )}
        </span>
      </header>
      <div className="viewport aspect-[4/3] w-full">{children}</div>
      <dl className="grid grid-cols-2">
        {metrics.map((m, i) => (
          <div key={m.label} className={`min-w-0 border-t border-line px-5 py-4 ${i % 2 === 1 ? "border-l" : ""}`}>
            <dt className="metric-label flex items-center gap-1.5">
              {m.tone && <span className="dot" style={{ ["--dot" as string]: m.tone === "loss" ? "var(--loss)" : "var(--gain)" }} />}
              <span className="truncate">{m.label}</span>
            </dt>
            <dd className="metric-value mt-1">{m.value}</dd>
            {m.sub && <dd className="metric-sub mt-0.5 truncate">{m.sub}</dd>}
          </div>
        ))}
      </dl>
      <div className="mt-auto flex h-[52px] items-center gap-3 border-t border-line px-5">{controls}</div>
    </article>
  );
}

export function PlayButton({ playing, onToggle }: { playing: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-label={playing ? "Pause" : "Play"}
      className="grid h-7 w-7 shrink-0 place-items-center rounded-full border border-line-2 text-fg transition-colors hover:border-fg"
    >
      {playing ? (
        <svg width="8" height="10" viewBox="0 0 10 12" aria-hidden>
          <rect width="3.2" height="12" rx="1" fill="currentColor" />
          <rect x="6.8" width="3.2" height="12" rx="1" fill="currentColor" />
        </svg>
      ) : (
        <svg width="9" height="10" viewBox="0 0 11 12" aria-hidden>
          <path d="M1 .9v10.2a.6.6 0 0 0 .9.5l8.4-5.1a.6.6 0 0 0 0-1L1.9.4A.6.6 0 0 0 1 .9Z" fill="currentColor" />
        </svg>
      )}
    </button>
  );
}

/** Play / pause button, clock and scrubber. */
export function Transport({
  playing,
  onToggle,
  value,
  max,
  onSeek,
  left,
}: {
  playing: boolean;
  onToggle: () => void;
  value: number;
  max: number;
  onSeek: (v: number) => void;
  left: ReactNode;
}) {
  const fill = max > 0 ? `${(100 * value) / max}%` : "0%";
  return (
    <>
      <PlayButton playing={playing} onToggle={onToggle} />
      <div className="mono num w-[92px] shrink-0 whitespace-nowrap text-[11px] text-fg-2">{left}</div>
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
    </>
  );
}

/** Small label pinned on the picture. */
export function Tag({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <span className={`tag ${className}`}>{children}</span>;
}

export function Skeleton({ label }: { label: string }) {
  return (
    <div className="absolute inset-0 grid place-items-center">
      <span className="mono text-[10.5px] tracking-[0.12em] text-white/40 uppercase">{label}</span>
    </div>
  );
}
