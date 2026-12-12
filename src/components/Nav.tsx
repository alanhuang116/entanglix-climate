"use client";

import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useState } from "react";
import Logo from "./Logo";

const links = [
  { href: "#perils", label: "Perils" },
  { href: "#lab", label: "Scenario Lab" },
  { href: "#solutions", label: "Solutions" },
  { href: "#evidence", label: "Evidence" },
  { href: "#delivery", label: "Delivery" },
];

export default function Nav() {
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 20);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const solid = scrolled || open;
  return (
    <header className="fixed inset-x-0 top-0 z-50">
      <div
        className={`transition-[background,border-color,backdrop-filter] duration-500 ${
          solid ? "border-b border-white/[0.08] bg-[#05070b]/78 backdrop-blur-xl backdrop-saturate-150" : "border-b border-transparent"
        }`}
      >
        <nav className="wrap flex h-[64px] items-center justify-between" aria-label="Main">
          <a href="#top" aria-label="Entanglix Climate Intelligence, home">
            <Logo />
          </a>

          <div className="hidden items-center gap-8 lg:flex">
            {links.map((l) => (
              <a key={l.href} href={l.href} className="text-[13.5px] text-white/65 transition-colors hover:text-white">
                {l.label}
              </a>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <a href="#contact" className="btn btn-primary btn-sm hidden sm:inline-flex">
              Request a demo
            </a>
            <button
              type="button"
              onClick={() => setOpen(!open)}
              className="flex flex-col gap-[5px] p-3 lg:hidden"
              aria-label="Toggle menu"
              aria-expanded={open}
            >
              <span className={`h-[1.5px] w-5 bg-white transition-transform duration-300 ${open ? "translate-y-[6.5px] rotate-45" : ""}`} />
              <span className={`h-[1.5px] w-5 bg-white transition-opacity duration-300 ${open ? "opacity-0" : ""}`} />
              <span className={`h-[1.5px] w-5 bg-white transition-transform duration-300 ${open ? "-translate-y-[6.5px] -rotate-45" : ""}`} />
            </button>
          </div>
        </nav>

        <AnimatePresence>
          {open && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              className="overflow-hidden lg:hidden"
            >
              <div className="wrap flex flex-col pb-6">
                {links.map((l) => (
                  <a
                    key={l.href}
                    href={l.href}
                    onClick={() => setOpen(false)}
                    className="border-b border-white/[0.07] py-3.5 text-[17px] font-medium text-white/85"
                  >
                    {l.label}
                  </a>
                ))}
                <a href="#contact" onClick={() => setOpen(false)} className="btn btn-primary mt-5">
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
