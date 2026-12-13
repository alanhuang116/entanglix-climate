import home from "@/data/home.json";
import scale from "@/data/scale.json";
import { asset } from "@/lib/site";
import Console from "./console/Console";
import CountUp from "./CountUp";

const audiences = ["Mortgage lenders and servicers", "Insurers and reinsurers", "Investors and risk teams"];

const lossEvaluations = scale.flood.facts.find((f) => f.id === "loss_evaluations")?.value ?? 0;

export default function Hero() {
  const proof = [
    { value: home.flood.n_bldg / 1e6, decimals: 1, suffix: "M", label: "US homes in the flood model, each one modelled" },
    { value: lossEvaluations / 1e9, decimals: 1, suffix: "B", label: "building-level loss evaluations across perils and scenarios" },
    { value: home.hurricane.n_households, label: "FEMA-inspected homes behind hurricane loss" },
    { value: home.wildfire.n_structures, label: "CAL FIRE-inspected structures behind wildfire" },
  ];

  return (
    <section id="top" className="relative overflow-hidden pt-[68px]">
      <div aria-hidden className="contours inset-x-0 top-0 h-[760px]" style={{ ["--contours" as string]: `url(${asset("brand/contours.svg")})` }} />
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-[360px] h-[400px] bg-gradient-to-b from-transparent to-bg" />

      <div className="wrap relative pb-14 pt-14 lg:pb-20 lg:pt-20">
        <span className="eyebrow eyebrow-rule">Physical climate risk for finance and insurance</span>

        {/* The two words that stay lit spell the name of the business: Climate Intelligence. */}
        <h1 className="display mt-7 text-[clamp(40px,6.9vw,96px)] text-fg" aria-label="Where Climate Science Meets Financial Intelligence">
          <span aria-hidden>
            <span className="quiet">Where</span> Climate <span className="quiet">Science</span>
            <br className="hidden sm:block" /> <span className="quiet">Meets Financial</span> Intelligence
          </span>
        </h1>

        <div className="mt-9 grid items-end gap-8 lg:grid-cols-[minmax(0,1fr)_auto] lg:gap-16">
          <p className="lede max-w-[40rem]">
            <strong className="font-medium text-fg">Climate intelligence</strong> is flood, hurricane and wildfire risk for every property, delivered in the
            terms credit and underwriting teams use: expected loss, tail loss and loan-to-value after the event.
          </p>
          <div className="flex flex-col gap-3 sm:flex-row">
            <a href="#contact" className="btn btn-primary">
              Request a demo
            </a>
            <a href="#lab" className="btn btn-ghost">
              Run a live scenario
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
                <path strokeLinecap="round" strokeLinejoin="round" d="M5 12h14m-6-6 6 6-6 6" />
              </svg>
            </a>
          </div>
        </div>

        <div className="mt-14 lg:mt-16">
          <div className="mb-4 flex flex-wrap items-end justify-between gap-x-8 gap-y-2">
            <span className="eyebrow flex items-center gap-2.5">
              <span className="dot dot-live" style={{ ["--dot" as string]: "var(--gain)" }} />
              Scenario console · three real events, replayed from the models
            </span>
            <ul className="flex flex-wrap gap-x-5 gap-y-1">
              {audiences.map((a) => (
                <li key={a} className="text-[12.5px] text-fg-3">
                  {a}
                </li>
              ))}
            </ul>
          </div>
          <Console />
          <p className="caption mt-4">Every frame and figure in the console comes from a model run of a real event. Drag a timeline or the hardening slider.</p>
        </div>
      </div>

      <div className="band-alt relative">
        <dl className="wrap grid grid-cols-2 lg:grid-cols-4">
          {proof.map((p, i) => (
            <div
              key={p.label}
              className={`py-8 pr-5 ${i % 2 === 1 ? "border-l border-line pl-5 lg:pl-8" : ""} ${i >= 2 ? "border-t border-line lg:border-t-0" : ""} ${
                i === 2 ? "lg:border-l lg:pl-8" : ""
              }`}
            >
              <div className="flex flex-col-reverse">
                <dt className="mt-2 max-w-[24ch] text-[13px] leading-snug text-fg-3">{p.label}</dt>
                <dd className="text-[clamp(28px,3vw,42px)] font-medium tracking-[-0.04em] text-fg">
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
