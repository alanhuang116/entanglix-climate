import Reveal from "../Reveal";

const items = [
  {
    title: "Portfolio batch",
    body: "Send a loan tape or a policy file. Get back expected loss, tail loss and loan-to-value after the event for every record.",
    icon: (
      <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 10h16M4 14h10M4 18h7m6-3v6m0 0-2.5-2.5M17 21l2.5-2.5" />
    ),
  },
  {
    title: "API",
    body: "Score one property at a time inside origination or underwriting. Models are versioned, so a result can be reproduced later.",
    icon: <path strokeLinecap="round" strokeLinejoin="round" d="m8 8-4 4 4 4m8-8 4 4-4 4M13.5 5l-3 14" />,
  },
  {
    title: "Data licence",
    body: "ZIP-level flood risk for the United States, for today's climate and two warming pathways, as tables for your own models.",
    icon: (
      <path strokeLinecap="round" strokeLinejoin="round" d="M4 7c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3Zm0 0v5c0 1.7 3.6 3 8 3s8-1.3 8-3V7M4 12v5c0 1.7 3.6 3 8 3s8-1.3 8-3v-5" />
    ),
  },
  {
    title: "Scenario Lab",
    body: "Run named storms and what-if cases in a browser, with your own portfolio loaded on the map.",
    icon: (
      <path strokeLinecap="round" strokeLinejoin="round" d="M3 5h18v11H3zM8 20h8m-4-4v4M7 12l3-3 3 2 4-4" />
    ),
  },
];

export default function Delivery() {
  return (
    <section id="delivery" className="relative py-24 lg:py-32">
      <div className="wrap">
        <Reveal className="max-w-[46rem]">
          <span className="eyebrow">Delivery</span>
          <h2 className="display mt-5 text-[clamp(34px,4.6vw,62px)] text-white">Four ways to take it</h2>
          <p className="lede mt-6">
            The same models sit behind each one, so a number in a batch file matches the number on the map.
          </p>
        </Reveal>
        <div className="mt-12 grid gap-px overflow-hidden rounded-[18px] border border-white/[0.08] bg-white/[0.08] sm:grid-cols-2 lg:grid-cols-4">
          {items.map((it, i) => (
            <Reveal key={it.title} delay={i * 0.06} className="bg-[var(--bg)]">
              <div className="h-full p-6 transition-colors duration-300 hover:bg-white/[0.03] sm:p-7">
                <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" className="text-[var(--brand-1)]" aria-hidden>
                  {it.icon}
                </svg>
                <h3 className="mt-6 text-[17px] font-semibold tracking-[-0.02em] text-white">{it.title}</h3>
                <p className="mt-2.5 text-[14px] leading-relaxed text-white/58">{it.body}</p>
              </div>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}
