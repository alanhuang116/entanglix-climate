import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono, Instrument_Serif } from "next/font/google";
import "./globals.css";

const sans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const mono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });
const display = Instrument_Serif({
  variable: "--font-instrument-serif",
  subsets: ["latin"],
  weight: "400",
  style: ["normal", "italic"],
});

const title = "Entanglix Climate Intelligence | Where Climate Science Meets Financial Intelligence";
const description =
  "Property-level flood, hurricane and wildfire risk for lenders, insurers and investors: expected loss, tail loss and loan-to-value after the event, simulated on real terrain and tested against real claims.";

export const metadata: Metadata = {
  title,
  description,
  keywords: [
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
  openGraph: { title, description, siteName: "Entanglix Climate Intelligence", type: "website" },
  // preview only: remove at launch so that search engines index the site
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { themeColor: "#05070b", colorScheme: "dark" };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${sans.variable} ${mono.variable} ${display.variable}`}>
      <body>{children}</body>
    </html>
  );
}
