import { SITE } from "@/lib/site";
import Logo from "./Logo";

const cols = [
  {
    h: "Perils",
    links: [
      { label: "Flood", href: "#perils" },
      { label: "Hurricane", href: "#perils" },
      { label: "Wildfire", href: "#perils" },
    ],
  },
  {
    h: "Platform",
    links: [
      { label: "Scenario Lab", href: "#lab" },
      { label: "Launch FloodTwin", href: SITE.floodTwinUrl },
      { label: "Evidence", href: "#evidence" },
      { label: "Delivery", href: "#delivery" },
    ],
  },
  {
    h: "Company",
    links: [
      { label: "Entanglix", href: SITE.parentUrl },
      { label: "Request a demo", href: "#contact" },
      { label: SITE.email, href: `mailto:${SITE.email}` },
    ],
  },
];

export default function Footer() {
  return (
    <footer className="border-t border-white/[0.07] bg-[#030508]">
      <div className="wrap pb-10 pt-16">
        <div className="grid grid-cols-2 gap-10 md:grid-cols-[1.7fr_1fr_1fr_1fr]">
          <div className="col-span-2 md:col-span-1">
            <Logo />
            <p className="display mt-6 max-w-[22ch] text-[22px] leading-[1.2] text-white/80">{SITE.slogan}</p>
            <p className="mt-5 max-w-[38ch] text-[13px] leading-relaxed text-white/42">
              Entanglix Climate Intelligence is the climate risk business of{" "}
              <a href={SITE.parentUrl} className="text-white/70 underline decoration-white/25 underline-offset-4 hover:text-white">
                Entanglix
              </a>
              .
            </p>
          </div>
          {cols.map((c) => (
            <div key={c.h}>
              <h4 className="mb-4 text-[12px] font-semibold text-white/90">{c.h}</h4>
              <ul className="space-y-2.5">
                {c.links.map((l) => (
                  <li key={l.label}>
                    <a
                      href={l.href}
                      {...(l.href.startsWith("http") ? { target: "_blank", rel: "noopener noreferrer" } : {})}
                      className="text-[13px] text-white/50 transition-colors hover:text-white"
                    >
                      {l.label}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <div className="mt-14 flex flex-col justify-between gap-3 border-t border-white/[0.07] pt-6 text-[12px] text-white/38 sm:flex-row">
          <p>&copy; {new Date().getFullYear()} Entanglix Tech. All rights reserved.</p>
          <p className="max-w-[60ch] sm:text-right">
            Model estimates for screening and analysis. They do not replace a site survey, an engineering assessment or an
            official hazard map.
          </p>
        </div>
      </div>
    </footer>
  );
}
