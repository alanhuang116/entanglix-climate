import type { NextConfig } from "next";

// Static export for GitHub Pages. The deploy workflow passes PAGES_BASE_PATH: "/<repo>" while the site
// lives at <user>.github.io/<repo>, and an empty string once a custom domain is set.
const basePath = process.env.PAGES_BASE_PATH || "";

const nextConfig: NextConfig = {
  output: "export",
  basePath,
  trailingSlash: true,
  images: { unoptimized: true },
  // files in public/ are fetched at run time, so the client needs the prefix too (see src/lib/site.ts)
  env: { NEXT_PUBLIC_BASE_PATH: basePath },
};

export default nextConfig;
