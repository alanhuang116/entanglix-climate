import type { Metadata, Viewport } from "next";
import { asset, SITE } from "@/lib/site";
import "./globals.css";

const title = "Entanglix Climate Intelligence | Where Climate Science Meets Financial Intelligence";
const description =
  "Climate intelligence for lenders, insurers and investors: flood, hurricane and wildfire risk for every property, as expected loss, tail loss and loan-to-value after the event. Simulated on real terrain and tested against real claims.";

export const metadata: Metadata = {
  title,
  description,
  keywords: [
    "climate intelligence",
    "climate risk",
    "physical risk",
    "flood risk",
    "hurricane risk",
    "wildfire risk",
    "mortgage",
    "insurance",
    "average annual loss",
    "loan-to-value",
    "catastrophe simulation",
    "digital twin",
  ],
  metadataBase: new URL(SITE.url),
  alternates: { canonical: "/" },
  openGraph: { title, description, siteName: "Entanglix Climate Intelligence", type: "website", url: "/", images: [{ url: "/og.png", width: 1200, height: 630 }] },
  twitter: { card: "summary_large_image", title, description, images: ["/og.png"] },
};

export const viewport: Viewport = { themeColor: "#fbfaf7" };

/**
 * Runs before first paint. The visitor's choice of version (white by default, or black) and headline face is read from
 * the address (?theme=light, ?type=serif), then from the last visit, and written on <html> for brand.css.
 */
const boot = `(function(){var d=document.documentElement;try{var q=new URLSearchParams(location.search),s=localStorage,
t=q.get("theme")||s.getItem("eci-theme"),y=q.get("type")||s.getItem("eci-type");
t=t==="dark"?"dark":"light";y=y==="serif"?"serif":"sans";d.dataset.theme=t;d.dataset.type=y;
if(q.get("theme"))s.setItem("eci-theme",t);if(q.get("type"))s.setItem("eci-type",y);}catch(e){d.dataset.theme="light";d.dataset.type="sans";}})();`;

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" data-theme="light" data-type="sans" suppressHydrationWarning>
      <head>
        <link rel="preload" as="font" type="font/woff2" crossOrigin="anonymous" href={asset("brand/fonts/hanken-grotesk.woff2")} />
        <link rel="stylesheet" href={asset("brand/brand.css")} />
        <script dangerouslySetInnerHTML={{ __html: boot }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
