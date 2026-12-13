import { BASE, SITE } from "@/lib/site";
import Logo from "./Logo";

/** `home` is false on the product pages, where the section links have to lead back to the home page. */
export default function Footer({ home = true }: { home?: boolean }) {
  const to = (hash: string) => (home ? hash : `${BASE}/${hash}`);
  const cols = [
    {
      h: "Products",
      links: [
        { label: "Flood risk analytics", href: SITE.floodPageUrl || to("#products") },
        { label: "Hurricane risk analytics", href: to("#products") },
        { label: "Wildfire risk analytics", href: to("#products") },
        { label: "FloodTwin", href: SITE.floodTwinUrl },
      ],
    },
    {
      h: "Platform",
      links: [
        { label: "Overview", href: to("#overview") },
        { label: "Who it serves", href: to("#clients") },
        { label: "Data", href: to("#scale") },
        { label: "Evidence", href: to("#evidence") },
        { label: "Delivery", href: to("#delivery") },
      ],
    },
    {
      h: "Company",
      links: [
        { label: "Entanglix", href: SITE.parentUrl },
        { label: "Request a demo", href: to("#contact") },
        { label: SITE.email, href: `mailto:${SITE.email}` },
      ],
    },
  ];

  return (
    <footer className="on-dark surface border-t border-line">
      <div className="wrap pb-10 pt-16">
        <div className="grid grid-cols-2 gap-10 md:grid-cols-[1.7fr_1fr_1fr_1fr]">
          <div className="col-span-2 md:col-span-1">
            <Logo />
            <p className="display mt-7 max-w-[20ch] text-[24px] leading-[1.15] text-fg">
              <span className="quiet">Where</span> Climate <span className="quiet">Science Meets Financial</span> Intelligence
            </p>
            <p className="mt-5 max-w-[38ch] text-[13px] leading-relaxed text-fg-3">
              Entanglix Climate Intelligence is the climate risk business of{" "}
              <a href={SITE.parentUrl} className="text-fg-2 underline decoration-line-2 underline-offset-4 hover:text-fg">
                Entanglix
              </a>
              .
            </p>
          </div>
          {cols.map((c) => (
            <div key={c.h}>
              <h4 className="eyebrow mb-4">{c.h}</h4>
              <ul className="space-y-2.5">
                {c.links.map((l) => (
                  <li key={l.label}>
                    <a href={l.href} {...(l.href.startsWith("http") ? { target: "_blank", rel: "noopener noreferrer" } : {})} className="text-[13.5px] text-fg-2 transition-colors hover:text-fg">
                      {l.label}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <div className="mt-14 flex flex-col justify-between gap-3 border-t border-line pt-6 text-[12px] text-fg-3 sm:flex-row">
          <p>&copy; {new Date().getFullYear()} Entanglix Tech. All rights reserved.</p>
          <p className="max-w-[60ch] sm:text-right">
            Model estimates for screening and analysis. They do not replace a site survey, an engineering assessment or an official hazard map.
          </p>
        </div>
      </div>
    </footer>
  );
}
