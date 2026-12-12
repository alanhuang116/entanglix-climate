import home from "@/data/home.json";
import Console from "./console/Console";
import CountUp from "./CountUp";

const audiences = ["Mortgage lenders and servicers", "Insurers and reinsurers", "Investors and risk teams"];

export default function Hero() {
  const proof = [
    { value: home.flood.n_bldg / 1e6, decimals: 1, suffix: "M", label: "US homes in the flood model" },
    { value: home.hurricane.n_households, label: "FEMA-inspected homes behind hurricane loss" },
    { value: home.wildfire.n_structures, label: "CAL FIRE-inspected structures behind wildfire" },
    { value: home.floodtwin.stats.corrected_all.mae, decimals: 2, suffix: " m", label: "mean error at Hurricane Sandy high-water marks" },
  ];

  return (
    <section id="top" className="relative overflow-hidden pt-[64px]">
      <div aria-hidden className="grid-bg absolute inset-0" />
      <div aria-hidden className="aurora animate-drift -left-40 top-[-180px] h-[560px] w-[560px] bg-[#22d3ee]/[0.13]" />
      <div aria-hidden className="aurora animate-drift right-[-220px] top-[40px] h-[640px] w-[640px] bg-[#8b5cf6]/[0.16]" />

      <div className="wrap relative grid items-center gap-12 pb-14 pt-12 lg:grid-cols-[minmax(0,0.86fr)_minmax(0,1.14fr)] lg:gap-14 lg:pb-20 lg:pt-20">
        <div>
          <span className="chip">
            <span className="dot" style={{ ["--accent" as string]: "var(--brand-1)" }} />
            Physical climate risk for finance and insurance
          </span>
          <h1 className="display mt-7 text-[clamp(44px,5.5vw,82px)] text-white">
            Where Climate Science Meets <em className="text-spectrum pr-1">Financial Intelligence</em>
          </h1>
          <p className="lede mt-7 max-w-[34rem]">
            Flood, hurricane and wildfire risk at property level, delivered in the terms your credit and underwriting teams
            use: expected loss, tail loss and loan-to-value after the event.
          </p>
          <div className="mt-9 flex flex-col gap-3 sm:flex-row">
            <a href="#contact" className="btn btn-primary">
              Request a demo
            </a>
            <a href="#lab" className="btn btn-ghost">
              Run a live scenario
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden>
                <path strokeLinecap="round" strokeLinejoin="round" d="M5 12h14m-6-6 6 6-6 6" />
              </svg>
            </a>
          </div>
          <ul className="mt-10 flex flex-wrap gap-x-6 gap-y-2 border-t border-white/[0.08] pt-6">
            {audiences.map((a) => (
              <li key={a} className="flex items-center gap-2 text-[13px] text-white/60">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" className="text-[var(--brand-1)]" aria-hidden>
                  <path strokeLinecap="round" strokeLinejoin="round" d="m5 13 4 4L19 7" />
                </svg>
                {a}
              </li>
            ))}
          </ul>
        </div>

        <div className="relative">
          <Console />
          <p className="mt-3.5 text-center text-[11.5px] leading-relaxed text-white/38">
            Every frame and figure in the console comes from a model run of a real event.
          </p>
        </div>
      </div>

      <div className="relative border-y border-white/[0.08] bg-white/[0.015]">
        <dl className="wrap grid grid-cols-2 lg:grid-cols-4">
          {proof.map((p, i) => (
            <div
              key={p.label}
              className={`py-7 pr-5 ${i % 2 === 1 ? "border-l border-white/[0.08] pl-5 lg:pl-8" : ""} ${
                i >= 2 ? "border-t border-white/[0.08] lg:border-t-0" : ""
              } ${i === 2 ? "lg:border-l lg:pl-8" : ""}`}
            >
              <div className="flex flex-col-reverse">
                <dt className="mt-1.5 max-w-[22ch] text-[12.5px] leading-snug text-white/50">{p.label}</dt>
                <dd className="num text-[clamp(26px,2.6vw,36px)] font-semibold tracking-[-0.035em] text-white">
                  <CountUp value={p.value} decimals={p.decimals ?? 0} suffix={p.suffix ?? ""} />
                </dd>
              </div>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}
