"use client";

import { useSyncExternalStore } from "react";

const QUERY = "(prefers-reduced-motion: reduce)";
const subscribe = (onChange: () => void) => {
  const mq = window.matchMedia(QUERY);
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
};

/**
 * The visitor's reduced-motion setting, for use in what a component renders. It reads false on the server and
 * while the page hydrates, and the real value straight after, so the first client render always matches the
 * static HTML. (framer-motion's useReducedMotion reads the real value at once: fine inside an effect, but in
 * markup it makes hydration fail for every visitor who has animations switched off.)
 */
export function useReducedMotionSafe() {
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(QUERY).matches,
    () => false,
  );
}
