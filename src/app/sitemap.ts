import type { MetadataRoute } from "next";
import { SITE } from "@/lib/site";

export const dynamic = "force-static";

/** The pages of the site and the simulators that live beside it in public/. */
export default function sitemap(): MetadataRoute.Sitemap {
  const pages = ["", "flood/", "floodtwin/", "stormtwin/", "stormtwin/surge/", "firetwin/"];
  return pages.map((p, i) => ({ url: `${SITE.url}/${p}`, changeFrequency: "monthly", priority: i === 0 ? 1 : 0.7 }));
}
