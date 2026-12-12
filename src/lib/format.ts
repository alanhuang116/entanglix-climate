/** Number formatting shared by the console, charts and tables. */

export const int = (n: number) => Math.round(n).toLocaleString("en-US");

/** US$ with a magnitude suffix: $18.4M, $1.2B, $640K. */
export function usd(n: number, digits = 1): string {
  const a = Math.abs(n);
  if (a >= 1e12) return `$${(n / 1e12).toFixed(digits)}T`;
  if (a >= 1e9) return `$${(n / 1e9).toFixed(digits)}B`;
  if (a >= 1e6) return `$${(n / 1e6).toFixed(a >= 1e8 ? 0 : digits)}M`;
  if (a >= 1e3) return `$${(n / 1e3).toFixed(0)}K`;
  return `$${Math.round(n)}`;
}

export const usdFull = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;

export const pct = (x: number, digits = 0) => `${(x * 100).toFixed(digits)}%`;

export const signedPct = (x: number, digits = 0) => `${x >= 0 ? "+" : "−"}${Math.abs(x * 100).toFixed(digits)}%`;

export const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Linear interpolation of ys at position x on a sorted xs axis. */
export function interp(xs: readonly number[], ys: readonly number[], x: number): number {
  const n = xs.length;
  if (n === 0) return 0;
  if (x <= xs[0]) return ys[0];
  if (x >= xs[n - 1]) return ys[n - 1];
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (xs[mid] <= x) lo = mid;
    else hi = mid;
  }
  const t = (x - xs[lo]) / (xs[hi] - xs[lo] || 1);
  return ys[lo] + (ys[hi] - ys[lo]) * t;
}

export const MS_TO_MPH = 2.236936;

/** Saffir-Simpson category from 1-minute sustained wind in m/s (0 = below hurricane force). */
export function saffir(ms: number): number {
  const kt = ms * 1.943844;
  if (kt >= 137) return 5;
  if (kt >= 113) return 4;
  if (kt >= 96) return 3;
  if (kt >= 83) return 2;
  if (kt >= 64) return 1;
  return 0;
}
