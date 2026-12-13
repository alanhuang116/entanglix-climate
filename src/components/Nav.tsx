"use client";

import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useState } from "react";
import { BASE } from "@/lib/site";
import Logo from "./Logo";
import ThemeToggle from "./Theme";

const links = [
  { href: "#overview", label: "Overview" },
  { href: "#products", label: "Products" },
  { href: "#clients", label: "Who it serves" },
  { href: "#scale", label: "Data" },
  { href: "#lab", label: "Scenario Lab" },
  { href: "#evidence", label: "Evidence" },
];

/** `home` is false on the product pages, where the section links have to lead back to the home page. */
export default function Nav({ home = true }: { home?: boolean }) {
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);
  const to = (hash: string) => (home ? hash : `${BASE}/${hash}`);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 12);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const solid = scrolled || open;
  return (
    <header className="fixed inset-x-0 top-0 z-50">
      <div className={`border-b transition-colors duration-300 ${solid ? "border-line bg-bg" : "border-transparent"}`}>
        <nav className="wrap flex h-[68px] items-center justify-between gap-6" aria-label="Main">
          <a href={to("#top")} aria-label="Entanglix Climate Intelligence, home">
            <Logo />
          </a>

          <div className="hidden items-center gap-7 xl:flex">
            {links.map((l) => (
              <a key={l.href} href={to(l.href)} className="text-[13.5px] text-fg-2 transition-colors hover:text-fg">
                {l.label}
              </a>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <ThemeToggle />
            <a href={to("#contact")} className="btn btn-primary btn-sm hidden sm:inline-flex">
              Request a demo
            </a>
            <button type="button" onClick={() => setOpen(!open)} className="flex flex-col gap-[5px] p-2.5 xl:hidden" aria-label="Toggle menu" aria-expanded={open}>
              <span className={`h-[1.5px] w-5 bg-fg transition-transform duration-300 ${open ? "translate-y-[6.5px] rotate-45" : ""}`} />
              <span className={`h-[1.5px] w-5 bg-fg transition-opacity duration-300 ${open ? "opacity-0" : ""}`} />
              <span className={`h-[1.5px] w-5 bg-fg transition-transform duration-300 ${open ? "-translate-y-[6.5px] -rotate-45" : ""}`} />
            </button>
          </div>
        </nav>

        <AnimatePresence>
          {open && (
            <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden xl:hidden">
              <div className="wrap flex flex-col pb-6">
                {links.map((l) => (
                  <a key={l.href} href={to(l.href)} onClick={() => setOpen(false)} className="border-b border-line py-3.5 text-[17px] font-medium text-fg">
                    {l.label}
                  </a>
                ))}
                <a href={to("#contact")} onClick={() => setOpen(false)} className="btn btn-primary mt-5">
                  Request a demo
                </a>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </header>
  );
}
