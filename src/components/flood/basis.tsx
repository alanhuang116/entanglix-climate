"use client";

import { useSyncExternalStore } from "react";
import { BASES, type Basis } from "./data";

/* The map and the sample reports on the flood page share one choice of loss basis. */
let current: Basis = "total";
const listeners = new Set<() => void>();

export function setBasis(b: Basis) {
  if (b === current) return;
  current = b;
  listeners.forEach((f) => f());
}

export function useBasis(): Basis {
  return useSyncExternalStore(
    (f) => {
      listeners.add(f);
      return () => listeners.delete(f);
    },
    () => current,
    () => "total",
  );
}

/** A row of exclusive options. */
export function Seg<T extends string>({ value, options, onChange, label }: { value: T; options: { id: T; label: string; disabled?: boolean }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div role="group" aria-label={label} className="seg">
      {options.map((o) => (
        <button key={o.id} type="button" aria-pressed={value === o.id} disabled={o.disabled} onClick={() => onChange(o.id)} className="disabled:cursor-not-allowed disabled:opacity-40">
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function BasisSwitch() {
  const basis = useBasis();
  return <Seg label="What the loss covers" value={basis} onChange={setBasis} options={BASES} />;
}
