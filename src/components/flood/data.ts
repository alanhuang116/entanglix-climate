/** Types and helpers for public/data/flood/*.json (built by tools/build_flood_data.py). */

/** What a loss covers: the building with its contents, or the building alone (the collateral of a loan). */
export type Basis = "total" | "structure";
export const BASES: { id: Basis; label: string }[] = [
  { id: "total", label: "Structure + contents" },
  { id: "structure", label: "Structure only" },
];
/** The value a loss is measured against, as it reads in a label. */
export const valueOf = (b: Basis) => (b === "structure" ? "structure value" : "value");
export const inBasis = (text: string, b: Basis) => (b === "structure" ? text.replace("of value", "of structure value") : text);

export type Scenario = "baseline" | "ssp245_2030" | "ssp245_2060" | "ssp585_2030" | "ssp585_2060";
export type PerilKey = "combined" | "fluvial" | "pluvial" | "coastal";
export type Defence = "fixed" | "raised";

type Arr = (number | null)[];
export type Nested = {
  fixed: Record<Scenario, Record<PerilKey, number[]>>;
  raised: Partial<Record<Scenario, Partial<Record<PerilKey, Arr>>>>;
};
type NestedOne = {
  fixed: Record<Scenario, Record<PerilKey, number>>;
  raised: Partial<Record<Scenario, Partial<Record<PerilKey, number | null>>>>;
};

/** One table of areas (states or counties): every array is aligned with `fips`. Money is in thousand USD. */
export type Areas = {
  fips: string[];
  name: string[];
  abbr?: string[];
  n: number[];
  units: number[];
  value: number[];
  n_defended: number[];
  n_postfirm: number[];
  aal: Nested;
  l100: Nested;
  l1000: Nested;
  nfl100: Nested;
  national?: { n: number; units: number; value: number; n_defended: number; n_postfirm: number; aal: NestedOne; l100: NestedOne; l1000: NestedOne; nfl100: NestedOne };
};

export const SCENARIOS: { id: Scenario; label: string; short: string; year: number }[] = [
  { id: "baseline", label: "Today's climate", short: "Today", year: 2020 },
  { id: "ssp245_2030", label: "2030, SSP2-4.5", short: "2030 · SSP2-4.5", year: 2030 },
  { id: "ssp585_2030", label: "2030, SSP5-8.5", short: "2030 · SSP5-8.5", year: 2030 },
  { id: "ssp245_2060", label: "2060, SSP2-4.5", short: "2060 · SSP2-4.5", year: 2060 },
  { id: "ssp585_2060", label: "2060, SSP5-8.5", short: "2060 · SSP5-8.5", year: 2060 },
];

export const PERIL_LABEL: Record<PerilKey, string> = { combined: "All flood types", fluvial: "River", pluvial: "Rainfall", coastal: "Coastal" };

/** The raised-crest variant only stores what it changes; everything else falls back to fixed crests. */
export function val(m: Nested, d: Defence, s: Scenario, p: PerilKey, i: number): number {
  if (d === "raised") {
    const r = m.raised[s]?.[p]?.[i];
    if (r != null) return r;
  }
  return m.fixed[s][p][i];
}
export function valOne(m: NestedOne, d: Defence, s: Scenario, p: PerilKey): number {
  if (d === "raised") {
    const r = m.raised[s]?.[p];
    if (r != null) return r;
  }
  return m.fixed[s][p];
}

/** A single area (or the nation) read out of a table, in dollars. */
export type Row = {
  key: string;
  name: string;
  kind: "nation" | "state" | "county";
  n: number;
  units: number;
  value: number;
  defended: number;
  postfirm: number;
  get: (metric: "aal" | "l100" | "l1000" | "nfl100", d: Defence, s: Scenario, p: PerilKey) => number;
};

export function rowOf(t: Areas, i: number, kind: "state" | "county", stateAbbr?: string): Row {
  return {
    key: t.fips[i],
    name: kind === "county" && stateAbbr ? `${t.name[i]}, ${stateAbbr}` : t.name[i],
    kind,
    n: t.n[i],
    units: t.units[i],
    value: t.value[i] * 1000,
    defended: t.n_defended[i],
    postfirm: t.n_postfirm[i],
    get: (m, d, s, p) => val(t[m], d, s, p, i) * (m === "nfl100" ? 1 : 1000),
  };
}

export function nationRow(t: Areas): Row | null {
  const n = t.national;
  if (!n) return null;
  return {
    key: "US",
    name: "United States",
    kind: "nation",
    n: n.n,
    units: n.units,
    value: n.value * 1000,
    defended: n.n_defended,
    postfirm: n.n_postfirm,
    get: (m, d, s, p) => valOne(n[m], d, s, p) * (m === "nfl100" ? 1 : 1000),
  };
}

export type Metric = "rate" | "aal" | "l100" | "chg";

export const METRICS: { id: Metric; label: string; unit: string; breaks: { state: number[]; county: number[] }; fmt: (v: number) => string }[] = [
  {
    id: "rate",
    label: "Loss per $1,000",
    unit: "Average annual loss per $1,000 of value",
    breaks: { state: [0.1, 0.15, 0.25, 0.4, 0.6, 1], county: [0.1, 0.2, 0.4, 0.8, 1.6, 3.2] },
    fmt: (v) => `$${v < 1 ? v.toFixed(2) : v.toFixed(1)}`,
  },
  {
    id: "aal",
    label: "Annual loss",
    unit: "Average annual loss, US$ million",
    breaks: { state: [50, 100, 250, 500, 1000, 2000], county: [0.5, 1, 2.5, 5, 10, 25] },
    fmt: (v) => (v >= 1000 ? `$${(v / 1000).toFixed(1)}B` : `$${v >= 10 ? v.toFixed(0) : v.toFixed(1)}M`),
  },
  {
    id: "l100",
    label: "1-in-100 loss",
    unit: "Loss in each building's 1-in-100-year flood, % of value",
    breaks: { state: [0.15, 0.25, 0.4, 0.6, 1, 1.5], county: [0.15, 0.3, 0.6, 1.2, 2.4, 4.8] },
    fmt: (v) => `${v < 1 ? v.toFixed(2) : v.toFixed(1)}%`,
  },
  {
    id: "chg",
    label: "Change from today",
    unit: "Change in average annual loss from today's climate",
    breaks: { state: [5, 10, 20, 30, 45, 60], county: [5, 10, 20, 30, 45, 70] },
    fmt: (v) => `${v >= 0 ? "+" : "−"}${Math.abs(v).toFixed(0)}%`,
  },
];

/** The value of a metric for one area, in the unit the metric is shown in; null where it has no meaning. */
export function metricValue(r: Row, m: Metric, d: Defence, s: Scenario, p: PerilKey): number | null {
  if (m === "rate") return r.value > 0 ? (r.get("aal", d, s, p) / r.value) * 1000 : null;
  if (m === "aal") return r.get("aal", d, s, p) / 1e6;
  if (m === "l100") return r.value > 0 ? (r.get("l100", d, s, p) / r.value) * 100 : null;
  const base = r.get("aal", "fixed", "baseline", p);
  return base > 0 ? (r.get("aal", d, s, p) / base - 1) * 100 : null;
}

export const classOf = (v: number | null, breaks: number[]) => (v == null ? 0 : breaks.filter((b) => v >= b).length + 1);
