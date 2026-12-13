import Reveal from "../Reveal";
import Head from "./Head";

const items = [
  {
    title: "Portfolio run",
    body: "Send a loan tape or a policy file. Get back expected loss, tail loss and loan-to-value after the event for every record.",
    icon: <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 10h16M4 14h10M4 18h7m6-3v6m0 0-2.5-2.5M17 21l2.5-2.5" />,
  },
  {
    title: "API",
    body: "Score one property at a time inside origination or underwriting. Models are versioned, so a result can be reproduced later.",
    icon: <path strokeLinecap="round" strokeLinejoin="round" d="m8 8-4 4 4 4m8-8 4 4-4 4M13.5 5l-3 14" />,
  },
  {
    title: "Data licence",
    body: "Property-level flood risk for the United States, for today's climate and two warming pathways, for your properties or rolled up to any geography, as tables for your own models.",
    icon: (
      <path strokeLinecap="round" strokeLinejoin="round" d="M4 7c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3Zm0 0v5c0 1.7 3.6 3 8 3s8-1.3 8-3V7M4 12v5c0 1.7 3.6 3 8 3s8-1.3 8-3v-5" />
    ),
  },
  {
    title: "Scenario Lab",
    body: "Run named storms and what-if cases in a browser, with your own portfolio loaded on the map.",
    icon: <path strokeLinecap="round" strokeLinejoin="round" d="M3 5h18v11H3zM8 20h8m-4-4v4M7 12l3-3 3 2 4-4" />,
  },
];

const path = [
  { step: "Scope", body: "One call on the book, the perils and the question to answer." },
  { step: "Sample", body: "We run a sample of your locations and return the figures." },
  { step: "Pilot", body: "A full portfolio run with a review of method and validation." },
  { step: "Production", body: "A licence, an API key or a scheduled run, with versioned models." },
];

export default function Delivery() {
  return (
    <section id="delivery" className="relative py-24 lg:py-32">
      <div className="wrap">
        <Head
          index="07"
          kicker="Delivery"
          title="Four ways to take it"
          lede="The same models sit behind each one, so a number in a batch file matches the number on the map."
        />
        <div className="mt-12 grid gap-px overflow-hidden rounded-[var(--radius)] border border-line bg-line sm:grid-cols-2 lg:grid-cols-4">
          {items.map((it, i) => (
            <Reveal key={it.title} delay={i * 0.05} className="bg-panel">
              <div className="h-full p-6 transition-colors duration-300 hover:bg-panel-2 sm:p-7">
                <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" className="text-accent" aria-hidden>
                  {it.icon}
                </svg>
                <h3 className="h3 mt-6 text-fg">{it.title}</h3>
                <p className="mt-2.5 text-[14px] leading-relaxed text-fg-2">{it.body}</p>
              </div>
            </Reveal>
          ))}
        </div>

        {/* how an engagement runs, from first call to production */}
        <Reveal className="mt-5">
          <ol className="card grid gap-y-6 p-6 sm:grid-cols-2 sm:p-7 lg:grid-cols-4">
            {path.map((p, i) => (
              <li key={p.step} className="relative pr-6">
                <div className="flex items-center gap-3">
                  <span className="mono grid h-7 w-7 shrink-0 place-items-center rounded-full border border-line-2 text-[10.5px] text-fg-2">{i + 1}</span>
                  <span className="text-[15px] font-semibold tracking-[-0.01em] text-fg">{p.step}</span>
                  {i < path.length - 1 && <span aria-hidden className="hidden h-px flex-1 bg-line-2 lg:block" />}
                </div>
                <p className="mt-2.5 pl-10 text-[13.5px] leading-relaxed text-fg-2">{p.body}</p>
              </li>
            ))}
          </ol>
        </Reveal>
      </div>
    </section>
  );
}
