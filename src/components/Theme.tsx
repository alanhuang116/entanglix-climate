"use client";

import { useSyncExternalStore } from "react";

export type Theme = "dark" | "light";

const subscribe = (cb: () => void) => {
  const mo = new MutationObserver(cb);
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  return () => mo.disconnect();
};
const read = (): Theme => (document.documentElement.dataset.theme === "dark" ? "dark" : "light");

/** The version on screen (black or white). Charts drawn on a canvas use it to pick their inks. */
export function useTheme(): Theme {
  return useSyncExternalStore(subscribe, read, () => "light");
}

export function setTheme(t: Theme) {
  document.documentElement.dataset.theme = t;
  try {
    localStorage.setItem("eci-theme", t);
  } catch {
    /* private mode: the choice lasts for this page only */
  }
}

/** Switch between the black and the white version. */
export default function ThemeToggle({ className = "" }: { className?: string }) {
  const theme = useTheme();
  const next: Theme = theme === "dark" ? "light" : "dark";
  return (
    <button
      type="button"
      onClick={() => setTheme(next)}
      className={`inline-flex h-9 items-center gap-2 rounded-full border border-line-2 px-3 text-[12.5px] font-medium text-fg-2 transition-colors hover:border-fg hover:text-fg ${className}`}
      aria-label={`Switch to the ${next === "light" ? "white" : "black"} version`}
      title={`Switch to the ${next === "light" ? "white" : "black"} version`}
    >
      <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden>
        <circle cx="8" cy="8" r="6.25" fill="none" stroke="currentColor" strokeWidth="1.5" />
        <path d="M8 1.75a6.25 6.25 0 0 1 0 12.5Z" fill="currentColor" />
      </svg>
      <span suppressHydrationWarning>{next === "light" ? "White" : "Black"}</span>
    </button>
  );
}
