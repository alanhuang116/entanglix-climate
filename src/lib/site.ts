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
  /** the existing public FloodTwin; replaced by the in-site Scenario Lab when it ships */
  floodTwinUrl: "https://alanhuang116.github.io/floodtwin/",
};

export type Peril = "flood" | "hurricane" | "wildfire";

export const PERILS: Record<Peril, { label: string; color: string; soft: string }> = {
  flood: { label: "Flood", color: "var(--flood)", soft: "rgba(47, 212, 245, 0.16)" },
  hurricane: { label: "Hurricane", color: "var(--hurricane)", soft: "rgba(142, 132, 255, 0.18)" },
  wildfire: { label: "Wildfire", color: "var(--wildfire)", soft: "rgba(255, 122, 61, 0.18)" },
};
