/** Prefix for files in public/ (empty on a custom domain, "/<repo>" on GitHub Pages project sites). */
export const BASE = process.env.NEXT_PUBLIC_BASE_PATH || "";

export const asset = (path: string) => `${BASE}/${path.replace(/^\//, "")}`;

export const SITE = {
  name: "Entanglix Climate Intelligence",
  short: "Climate Intelligence",
  parent: "Entanglix",
  parentUrl: "https://entanglix.tech",
  /** the site's own address: canonical links, the sitemap and link previews are built from it */
  url: "https://climate-intel.com",
  slogan: "Where Climate Science Meets Financial Intelligence",
  email: "info@entanglix.tech",
  location: "Atlanta, Georgia, USA",
  /** demo requests are posted here (FormSubmit relays them to the mailbox; the first post triggers a one-time activation email) */
  formEndpoint: "https://formsubmit.co/ajax/info@entanglix.tech",
  /** FloodTwin, finance and insurance edition: a static app in public/floodtwin */
  floodTwinUrl: asset("floodtwin/"),
  /** StormTwin and FireTwin: static apps in public/stormtwin and public/firetwin; empty while one is in build */
  stormTwinUrl: asset("stormtwin/"),
  stormSurgeUrl: asset("stormtwin/surge/"),
  fireTwinUrl: asset("firetwin/"),
  /** the flood product page */
  floodPageUrl: asset("flood/"),
};

export type Peril = "flood" | "hurricane" | "wildfire";

export const PERILS: Record<Peril, { label: string; color: string }> = {
  flood: { label: "Flood", color: "var(--flood)" },
  hurricane: { label: "Hurricane", color: "var(--hurricane)" },
  wildfire: { label: "Wildfire", color: "var(--wildfire)" },
};
