"use client";

import { animate, useInView, useReducedMotion } from "framer-motion";
import { useEffect, useRef } from "react";

function fmt(v: number, decimals: number, prefix: string, suffix: string) {
  return `${prefix}${v.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}${suffix}`;
}

/** A figure that counts up to its value the first time it scrolls into view. */
export default function CountUp({
  value,
  decimals = 0,
  prefix = "",
  suffix = "",
  duration = 1.6,
  className,
}: {
  value: number;
  decimals?: number;
  prefix?: string;
  suffix?: string;
  duration?: number;
  className?: string;
}) {
  const ref = useRef<HTMLSpanElement | null>(null);
  const inView = useInView(ref, { once: true, margin: "0px 0px -10% 0px" });
  const reduce = useReducedMotion();

  useEffect(() => {
    const el = ref.current;
    if (!el || !inView || reduce) return;
    const controls = animate(0, value, {
      duration,
      ease: [0.16, 1, 0.3, 1],
      onUpdate: (v) => {
        el.textContent = fmt(v, decimals, prefix, suffix);
      },
    });
    return () => controls.stop();
  }, [inView, value, decimals, prefix, suffix, duration, reduce]);

  // the final value is in the static HTML, so it is right without JavaScript and for crawlers
  return (
    <span ref={ref} className={className}>
      {fmt(value, decimals, prefix, suffix)}
    </span>
  );
}
