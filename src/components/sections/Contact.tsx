"use client";

import { AnimatePresence, motion } from "framer-motion";
import { useState, type FormEvent } from "react";
import { SITE } from "@/lib/site";
import Reveal from "../Reveal";

type Status = "idle" | "sending" | "success" | "error";

const field =
  "w-full h-12 rounded-[12px] border border-white/[0.12] bg-white/[0.04] px-4 text-[15px] text-white placeholder-white/30 transition focus:border-[var(--brand-2)] focus:bg-white/[0.06] focus:outline-none";
const label = "mb-2 block text-[12.5px] font-medium text-white/60";

const roles = ["Lending or servicing", "Insurance or reinsurance", "Investment management", "Risk or regulation", "Other"];
const interests = ["Flood", "Hurricane", "Wildfire", "Scenario Lab"];

export default function Contact() {
  const [status, setStatus] = useState<Status>("idle");
  const [error, setError] = useState("");
  const [picked, setPicked] = useState<string[]>([]);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setStatus("sending");
    setError("");
    const form = e.currentTarget;
    const data = new FormData(form);
    data.set("Interested in", picked.join(", ") || "Not specified");
    try {
      const res = await fetch(SITE.formEndpoint, { method: "POST", headers: { Accept: "application/json" }, body: data });
      const json = await res.json();
      if (json.success === "true" || json.success === true) {
        setStatus("success");
        form.reset();
        setPicked([]);
      } else {
        setError(json.message || "Something went wrong. Please try again or write to us directly.");
        setStatus("error");
      }
    } catch {
      setError("Network error. Please try again or write to us directly.");
      setStatus("error");
    }
  }

  return (
    <section id="contact" className="relative overflow-hidden border-t border-white/[0.07] py-24 lg:py-32">
      <div aria-hidden className="aurora animate-drift bottom-[-320px] left-[8%] h-[640px] w-[640px] bg-[#22d3ee]/[0.12]" />
      <div aria-hidden className="aurora animate-drift bottom-[-320px] right-[4%] h-[640px] w-[640px] bg-[#8b5cf6]/[0.16]" />
      <div className="wrap relative grid items-start gap-12 lg:grid-cols-2 lg:gap-20">
        <Reveal>
          <span className="eyebrow">Request a demo</span>
          <h2 className="display mt-5 text-[clamp(38px,5vw,68px)] text-white">
            See your portfolio under <em className="text-spectrum pr-1">water, wind and fire.</em>
          </h2>
          <p className="lede mt-6 max-w-[34rem]">
            Send a sample of locations and we will return the three perils for it, or walk you through the Scenario Lab
            on a call.
          </p>
          <dl className="mt-10 space-y-5">
            {[
              { k: "Email", v: SITE.email, href: `mailto:${SITE.email}` },
              { k: "Group", v: "entanglix.tech", href: SITE.parentUrl },
              { k: "Based in", v: SITE.location, href: null },
            ].map((r) => (
              <div key={r.k} className="flex items-baseline gap-6 border-t border-white/[0.08] pt-5">
                <dt className="mono w-20 text-[12px] text-white/40">{r.k}</dt>
                <dd className="text-[16px] text-white">
                  {r.href ? (
                    <a href={r.href} className="transition-colors hover:text-[var(--brand-1)]">
                      {r.v}
                    </a>
                  ) : (
                    r.v
                  )}
                </dd>
              </div>
            ))}
          </dl>
        </Reveal>

        <Reveal delay={0.1}>
          <div className="panel p-6 sm:p-8">
            <AnimatePresence mode="wait">
              {status === "success" ? (
                <motion.div key="ok" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="py-14 text-center">
                  <div className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-[var(--gain)]/15 text-[var(--gain)]">
                    <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden>
                      <path strokeLinecap="round" strokeLinejoin="round" d="m5 13 4 4L19 7" />
                    </svg>
                  </div>
                  <h3 className="mt-6 text-[22px] font-semibold tracking-[-0.02em] text-white">Request received.</h3>
                  <p className="mt-2 text-[15px] text-white/60">We will reply within one business day.</p>
                  <button type="button" onClick={() => setStatus("idle")} className="btn btn-ghost btn-sm mt-7">
                    Send another
                  </button>
                </motion.div>
              ) : (
                <motion.form key="form" onSubmit={submit} initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-5">
                  <input type="hidden" name="_subject" value="Entanglix Climate Intelligence: demo request" />
                  <input type="hidden" name="_template" value="table" />
                  <input type="text" name="_honey" className="hidden" tabIndex={-1} autoComplete="off" />
                  <div className="grid gap-5 sm:grid-cols-2">
                    <div>
                      <label htmlFor="c-name" className={label}>
                        Name
                      </label>
                      <input id="c-name" name="Name" required className={field} autoComplete="name" />
                    </div>
                    <div>
                      <label htmlFor="c-email" className={label}>
                        Work email
                      </label>
                      <input id="c-email" name="email" type="email" required className={field} autoComplete="email" />
                    </div>
                  </div>
                  <div className="grid gap-5 sm:grid-cols-2">
                    <div>
                      <label htmlFor="c-org" className={label}>
                        Organization
                      </label>
                      <input id="c-org" name="Organization" required className={field} autoComplete="organization" />
                    </div>
                    <div>
                      <label htmlFor="c-role" className={label}>
                        Line of business
                      </label>
                      <select id="c-role" name="Line of business" className={`${field} appearance-none`} defaultValue={roles[0]}>
                        {roles.map((r) => (
                          <option key={r} value={r} className="bg-[#0b1018]">
                            {r}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <fieldset>
                    <legend className={label}>Interested in</legend>
                    <div className="flex flex-wrap gap-2">
                      {interests.map((i) => {
                        const on = picked.includes(i);
                        return (
                          <button
                            key={i}
                            type="button"
                            aria-pressed={on}
                            onClick={() => setPicked((p) => (on ? p.filter((x) => x !== i) : [...p, i]))}
                            className={`h-9 rounded-full border px-4 text-[13px] transition ${
                              on ? "border-white bg-white text-[#06080c]" : "border-white/15 text-white/70 hover:border-white/40"
                            }`}
                          >
                            {i}
                          </button>
                        );
                      })}
                    </div>
                  </fieldset>
                  <div>
                    <label htmlFor="c-msg" className={label}>
                      What would you like to see?
                    </label>
                    <textarea id="c-msg" name="Message" rows={4} className={`${field} h-auto resize-y py-3`} placeholder="Portfolio type, region, the question you are trying to answer" />
                  </div>
                  {status === "error" && (
                    <p role="alert" className="text-[13.5px] text-[var(--loss)]">
                      {error}
                    </p>
                  )}
                  <button type="submit" disabled={status === "sending"} className="btn btn-primary w-full disabled:opacity-60">
                    {status === "sending" ? "Sending…" : "Request a demo"}
                  </button>
                  <p className="text-center text-[11.5px] text-white/38">We use these details only to reply to you.</p>
                </motion.form>
              )}
            </AnimatePresence>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
