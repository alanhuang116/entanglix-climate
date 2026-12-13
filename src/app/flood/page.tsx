import type { Metadata } from "next";
import Explorer from "@/components/flood/Explorer";
import SampleReports from "@/components/flood/Samples";
import Footer from "@/components/Footer";
import Nav from "@/components/Nav";
import Reveal from "@/components/Reveal";
import Head from "@/components/sections/Head";
import home from "@/data/home.json";
import scale from "@/data/scale.json";
import { asset, BASE } from "@/lib/site";

export const metadata: Metadata = {
  title: "Flood risk analytics | Entanglix Climate Intelligence",
  description:
    "Average annual loss and tail loss from river, rainfall and coastal flooding for 110.7 million US homes, by state, county and ZIP code, for today's climate and two warming pathways.",
};

const f = home.flood;
const fact = (id: string) => scale.flood.facts.find((x) => x.id === id)?.value ?? 0;
const int = (n: number) => Math.round(n).toLocaleString("en-US");
const s60 = f.scenarios.filter((s) => s.year === 2060);

const steps = [
  {
    n: "01",
    title: "Hazard",
    body: `Three flood sources are modelled on their own and then combined. Rivers: flood frequency from ${fact("flow_record_years")} years of hourly flow on ${(fact("reaches_flood_frequency") / 1e6).toFixed(2)} million river reaches. Rainfall: ${int(fact("rain_simulations"))} simulations of design storms over ${int(fact("watersheds"))} watersheds. Coast: storm tide.`,
  },
  {
    n: "02",
    title: "Exposure",
    body: `${(f.n_bldg / 1e6).toFixed(1)} million residential buildings, each with a value, a building type, a foundation and a first-floor height. Homes built after their community's first flood map are raised to the elevation the rules required. ${int(fact("levee_systems"))} levee systems are represented.`,
  },
  {
    n: "03",
    title: "Damage",
    body: "Depth-damage curves by building type turn the water depth at each home into a loss for the structure and its contents, at nine return periods from 1-in-2 to 1-in-1,000 years.",
  },
  {
    n: "04",
    title: "Calibration",
    body: `The result is calibrated against ${(fact("claims_calibration") / 1e6).toFixed(2)} million federal flood insurance claims from 1980 to 2024, ${f.nfip.within2} of ${f.nfip.n} states land within a factor of two of claims, and in states held out of the fit the model totals ${f.calibration.ratio_heldout.toFixed(2)} of claims.`,
  },
  {
    n: "05",
    title: "Climate",
    body: "Two warming pathways, SSP2-4.5 and SSP5-8.5, are run at 2030 and 2060. Each changes the rainfall, the river flow and the sea level. Flood defences either stay at today's height or are raised with the hazard.",
  },
];

const limits = [
  "These are model estimates for screening and portfolio analysis. They do not replace a site survey, an engineering assessment or an official flood map.",
  "Residential buildings only, in the 48 contiguous states and the District of Columbia.",
  "State calibration factors can leave a visible step at some state lines on the county map.",
  "The condition of individual levees is not assessed; defended areas are protected up to the design standard.",
];

export default function FloodPage() {
  return (
    <>
      <Nav home={false} />
      <main>
        <section className="relative overflow-hidden pt-[68px]">
          <div aria-hidden className="contours inset-x-0 top-0 h-[620px]" style={{ ["--contours" as string]: `url(${asset("brand/contours.svg")})` }} />
          <div aria-hidden className="pointer-events-none absolute inset-x-0 top-[300px] h-[320px] bg-gradient-to-b from-transparent to-bg" />
          <div className="wrap relative pb-14 pt-12 lg:pb-16 lg:pt-16">
            <nav className="mono flex items-center gap-2 text-[11px] tracking-[0.08em] text-fg-3 uppercase" aria-label="Breadcrumb">
              <a href={`${BASE}/#products`} className="hover:text-fg">
                Products
              </a>
              <span>/</span>
              <span className="flex items-center gap-2 text-fg">
                <span className="key" style={{ ["--key" as string]: "var(--flood)" }} /> Flood risk analytics
              </span>
            </nav>
            <h1 className="display mt-7 max-w-[17ch] text-[clamp(38px,5.6vw,78px)] text-fg">
              <span className="quiet">Flood loss for</span> {(f.n_bldg / 1e6).toFixed(1)} million US homes
            </h1>
            <div className="mt-8 grid items-end gap-8 lg:grid-cols-[minmax(0,1fr)_auto] lg:gap-16">
              <p className="lede max-w-[42rem]">
                Average annual loss and tail loss from river, rainfall and coastal flooding, for today&apos;s climate and two warming pathways. Explore it
                by state and county below; the tables for {int(f.n_zip)} ZIP codes are licensed.
              </p>
              <div className="flex flex-col gap-3 sm:flex-row">
                <a href={`${BASE}/#contact`} className="btn btn-primary">
                  Request the ZIP-code tables
                </a>
                <a href="#samples" className="btn btn-ghost">
                  See a sample report
                </a>
              </div>
            </div>

            <dl className="card-raised mt-12 grid grid-cols-2 lg:grid-cols-4">
              {[
                { v: `$${f.aal_bn.toFixed(1)}B`, k: "average annual loss today", d: `$${(f.aal_ratio_bp / 10).toFixed(2)} per $1,000 of value` },
                { v: `+${Math.round(Math.min(...s60.map((s) => s.chg)) * 100)} to +${Math.round(Math.max(...s60.map((s) => s.chg)) * 100)}%`, k: "by 2060", d: "depending on the warming pathway" },
                { v: `$${f.value_tn.toFixed(1)}T`, k: "replacement value covered", d: `${int(fact("counties"))} counties in 48 states and DC` },
                { v: `${f.nfip.within2} of ${f.nfip.n}`, k: "states within 2× of claims", d: "against federal flood insurance experience" },
              ].map((t, i) => (
                <div key={t.k} className={`px-5 py-6 sm:px-7 ${i % 2 === 1 ? "border-l border-line" : ""} ${i >= 2 ? "border-t border-line lg:border-t-0" : ""} ${i === 2 ? "lg:border-l" : ""}`}>
                  <dd className="text-[clamp(26px,2.7vw,38px)] font-medium leading-none tracking-[-0.04em] text-fg">{t.v}</dd>
                  <dt className="mt-2.5 text-[13.5px] font-medium text-fg">{t.k}</dt>
                  <dd className="caption mt-0.5">{t.d}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        <section id="map" className="relative pb-24 lg:pb-32">
          <div className="wrap">
            <Head
              index="01"
              kicker="Explore"
              title="Where the loss is, and where it grows"
              lede="Choose a measure, a flood type and a climate. Click a state to open its counties. The panel on the right follows the pointer."
            />
            <Reveal className="mt-10">
              <Explorer />
            </Reveal>
          </div>
        </section>

        <section id="samples" className="band-alt relative py-24 lg:py-32">
          <div className="wrap">
            <Head
              index="02"
              kicker="Sample reports"
              title="What a ZIP-code record contains"
              lede={`Six ZIP codes, published in full. The licensed product carries the same record for all ${int(f.n_zip)}, by flood type, scenario and defence case.`}
              aside={
                <a href={`${BASE}/#contact`} className="link">
                  Request the full table
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M5 12h14m-6-6 6 6-6 6" />
                  </svg>
                </a>
              }
            />
            <Reveal className="mt-10">
              <SampleReports />
            </Reveal>
          </div>
        </section>

        <section id="method" className="relative py-24 lg:py-32">
          <div className="wrap">
            <Head index="03" kicker="Method in brief" title="Built up from each building, then tested against claims" />
            <ol className="mt-12 grid gap-px overflow-hidden rounded-[var(--radius)] border border-line bg-line md:grid-cols-2 lg:grid-cols-5">
              {steps.map((s) => (
                <li key={s.n} className="bg-panel p-6">
                  <span className="mono text-[10.5px] tracking-[0.12em] text-accent">{s.n}</span>
                  <h3 className="h3 mt-3 text-fg">{s.title}</h3>
                  <p className="mt-2.5 text-[13.5px] leading-relaxed text-fg-2">{s.body}</p>
                </li>
              ))}
            </ol>
            <div className="mt-5 grid gap-5 lg:grid-cols-2">
              <div className="card p-6 sm:p-7">
                <h3 className="text-[14px] font-semibold tracking-[-0.01em] text-fg">What to keep in mind</h3>
                <ul className="mt-4 space-y-3">
                  {limits.map((l) => (
                    <li key={l} className="flex gap-3 text-[13.5px] leading-relaxed text-fg-2">
                      <span aria-hidden className="mt-[9px] h-px w-3 shrink-0 bg-fg-3" />
                      {l}
                    </li>
                  ))}
                </ul>
              </div>
              <div className="on-dark surface rounded-[var(--radius)] p-6 sm:p-7">
                <span className="eyebrow eyebrow-rule">Licensed</span>
                <h3 className="display mt-5 text-[clamp(26px,2.6vw,36px)] text-fg">
                  <span className="quiet">The full table for</span> {int(f.n_zip)} ZIP codes
                </h3>
                <p className="mt-4 max-w-[46ch] text-[14px] leading-relaxed text-fg-2">
                  Every measure by flood type, scenario and defence case, with the method document and the validation record. Delivered as tables, as a
                  portfolio run or through an API.
                </p>
                <a href={`${BASE}/#contact`} className="btn btn-primary mt-7">
                  Request access
                </a>
              </div>
            </div>
          </div>
        </section>
      </main>
      <Footer home={false} />
    </>
  );
}
