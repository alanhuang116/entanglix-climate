/** Prefix for files in public/ (empty on a custom domain, "/<repo>" on GitHub Pages project sites). */
export const BASE = process.env.NEXT_PUBLIC_BASE_PATH || "";

export const asset = (path: string) => `${BASE}/${path.replace(/^\//, "")}`;

export const SITE = {
  name: "Entanglix Climate Intelligence",
  short: "Climate Intelligence",
  parent: "Entanglix",
  parentUrl: "https://entanglix.tech",
  slogan: "Where Climate Science Meets Financial Intelligence",
  email: "info@entanglix.tech",
  location: "Atlanta, Georgia, USA",
  /** demo requests are posted here (FormSubmit relays them to the mailbox; the first post triggers a one-time activation email) */
  formEndpoint: "https://formsubmit.co/ajax/info@entanglix.tech",
  /** FloodTwin: the earlier public build until the finance edition in public/floodtwin ships, then asset("floodtwin/") */
  floodTwinUrl: "https://alanhuang116.github.io/floodtwin/",
  /** the flood product page; empty until it ships, then asset("flood/") */
  floodPageUrl: "",
};

export type Peril = "flood" | "hurricane" | "wildfire";

export const PERILS: Record<Peril, { label: string; color: string }> = {
  flood: { label: "Flood", color: "var(--flood)" },
  hurricane: { label: "Hurricane", color: "var(--hurricane)" },
  wildfire: { label: "Wildfire", color: "var(--wildfire)" },
};
