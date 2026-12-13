"use client";

import { useCallback, useRef, useState } from "react";
import scale from "@/data/scale.json";
import { int, usd } from "@/lib/format";
import { asset, SITE } from "@/lib/site";
import { useJson } from "../console/parts";
import Reveal from "../Reveal";
import Head from "./Head";

/** public/data/hero/flood-wall.json: the same storm run three times, with and without defences. */
type Case = { loss_usd?: number; bldg_wet?: number; book_ltv100?: number };
type WallData = { crest_m: number; clock: string; open: Case; wall: Case; wall_only?: Case };

const M_TO_FT = 3.28084;

// what one replay of the storm takes, from src/data/scale.json
const twin = (id: string) => scale.floodtwin.facts.find((f) => f.id === id)?.value ?? 0;
const engine: [string, string][] = [
  [int(twin("grid_cells")), "grid cells at 4 m"],
  [int(twin("time_steps_per_replay")), "time steps in one replay"],
  [`${(twin("cell_updates_per_replay") / 1e9).toFixed(0)} billion`, "cell updates in one replay"],
  [int(twin("buildings")), "buildings in the scene"],
];

/** Two renders of the same moment; drag the divider to move between them. */
function Compare({ before, after, labelBefore, labelAfter }: { before: string; after: string; labelBefore: string; labelAfter: string }) {
  const box = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState(0.5);
  const drag = useRef(false);

  const move = useCallback((clientX: number) => {
    const r = box.current?.getBoundingClientRect();
    if (!r) return;
    setPos(Math.min(1, Math.max(0, (clientX - r.left) / r.width)));
  }, []);

  return (
    <div
      ref={box}
      className="viewport aspect-[16/9] w-full cursor-ew-resize touch-none select-none rounded-[var(--radius)] border border-line shadow-[var(--shadow-2)]"
      onPointerDown={(e) => {
        drag.current = true;
        e.currentTarget.setPointerCapture(e.pointerId);
        move(e.clientX);
      }}
      onPointerMove={(e) => drag.current && move(e.clientX)}
      onPointerUp={() => (drag.current = false)}
      onPointerCancel={() => (drag.current = false)}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={after} alt={labelAfter} className="absolute inset-0 h-full w-full object-cover" draggable={false} />
      <div className="absolute inset-0" style={{ clipPath: `inset(0 ${(1 - pos) * 100}% 0 0)` }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={before} alt={labelBefore} className="absolute inset-0 h-full w-full object-cover" draggable={false} />
      </div>
      <span className="tag absolute left-3 top-3">{labelBefore}</span>
      <span className="tag absolute right-3 top-3">{labelAfter}</span>
      <div className="absolute inset-y-0 w-px bg-white" style={{ left: `${pos * 100}%` }}>
        <button
          type="button"
          aria-label="Drag to compare the two cases"
          className="absolute left-1/2 top-1/2 grid h-10 w-10 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-white text-[#0a0a0a] shadow-[0_6px_24px_rgba(0,0,0,0.45)]"
          onKeyDown={(e) => {
            if (e.key === "ArrowLeft") setPos((p) => Math.max(0, p - 0.05));
            if (e.key === "ArrowRight") setPos((p) => Math.min(1, p + 0.05));
          }}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
            <path strokeLinecap="round" strokeLinejoin="round" d="m9 6-6 6 6 6m6-12 6 6-6 6" />
          </svg>
        </button>
      </div>
    </div>
  );
}

export default function Lab() {
  const wall = useJson<WallData>("data/hero/flood-wall.json");
  // the same storm three times: no defence, the waterfront wall, the wall with the gap at the rail yard closed
  const cases: { name: string; c: Case; best?: boolean }[] = wall
    ? [
        { name: "As it happened", c: wall.open },
        ...(wall.wall_only ? [{ name: "Waterfront wall", c: wall.wall_only }] : []),
        { name: wall.wall_only ? "Wall and rail-yard line" : "With the wall", c: wall.wall, best: true },
      ]
    : [];
  const crestFt = wall ? (wall.crest_m * M_TO_FT).toFixed(1) : "";

  return (
    <section id="lab" className="relative py-24 lg:py-32">
      <div className="wrap">
        <Head
          index="05"
          kicker="Scenario Lab"
          title="Run the storm. Then change it."
          lede="The Lab is a physical simulation that runs in a browser on real terrain and real buildings. Replay a historical event, change the hazard or the defence, and read the effect on a portfolio in dollars."
        />

        <div className="mt-12 grid items-start gap-5 lg:grid-cols-12">
          <Reveal className="lg:col-span-7">
            <Compare
              before={asset("media/lab/sandy-peak-open.webp")}
              after={asset("media/lab/sandy-peak-wall.webp")}
              labelBefore="As it happened"
              labelAfter={wall ? `Defended, crest ${crestFt} ft` : "Defended"}
            />
            <p className="caption mt-3">
              FloodTwin, Hoboken and Manhattan&apos;s West Side at the peak of Hurricane Sandy{wall ? ` (${wall.clock} on 29 October 2012)` : ""}. Both frames are
              model runs of the same storm. The defended run adds a wall along the waterfront and a line along the rail yard; the line is an illustrative
              alignment, not a surveyed one. Drag the handle to compare.
            </p>
          </Reveal>

          <Reveal delay={0.08} className="lg:col-span-5">
            <div className="card-raised p-6">
              <div className="flex items-center justify-between">
                <h3 className="h3 text-fg">FloodTwin</h3>
                <span className="chip">
                  <span className="dot dot-live" style={{ ["--dot" as string]: "var(--gain)" }} /> Live
                </span>
              </div>
              <p className="mt-3 text-[14px] leading-relaxed text-fg-2">
                A shallow-water model on a 4 m grid, solved on the graphics card. Surge, cloudbursts, sea level rise, walls and pumps, with loss for every
                building and for a loan book.
              </p>
              <dl className="mt-5 grid grid-cols-2 gap-x-5 gap-y-3.5 border-y border-line py-4">
                {engine.map(([v, k]) => (
                  <div key={k}>
                    <dd className="text-[18px] font-medium leading-none tracking-[-0.03em] text-fg">{v}</dd>
                    <dt className="caption mt-1">{k}</dt>
                  </div>
                ))}
              </dl>
              {cases.length > 0 && (
                <table className="dtable mt-5">
                  <thead>
                    <tr>
                      <th>At the peak</th>
                      <th>Loss</th>
                      <th>Flooded</th>
                      <th>Over 100% LTV</th>
                    </tr>
                  </thead>
                  <tbody>
                    {cases.map(({ name, c, best }) => (
                      <tr key={name}>
                        <td className="!whitespace-normal">
                          <span className="flex items-center gap-2">
                            {best && <span className="dot" style={{ ["--dot" as string]: "var(--gain)" }} />}
                            {name}
                          </span>
                        </td>
                        <td className={best ? "font-semibold" : ""}>{c.loss_usd != null ? usd(c.loss_usd) : "–"}</td>
                        <td>{c.bldg_wet != null ? int(c.bldg_wet) : "–"}</td>
                        <td>{c.book_ltv100 != null ? int(c.book_ltv100) : "–"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              {cases.length > 0 && (
                <p className="caption mt-3">Loss: expected building loss. Flooded: buildings. Over 100% LTV: loans in a 600-loan sample book.</p>
              )}
              {wall?.wall_only?.loss_usd != null && wall.wall.loss_usd != null && (
                <p className="mt-4 border-t border-line pt-4 text-[13.5px] leading-relaxed text-fg-2">
                  A wall on the waterfront alone is outflanked through the rail yard. Closing that gap takes the loss from{" "}
                  <span className="num font-medium text-fg">{usd(wall.wall_only.loss_usd)}</span> to{" "}
                  <span className="num font-medium text-fg">{usd(wall.wall.loss_usd)}</span>.
                </p>
              )}
              <a href={SITE.floodTwinUrl} className="btn btn-primary mt-6 w-full" {...(SITE.floodTwinUrl.startsWith("http") ? { target: "_blank", rel: "noopener noreferrer" } : {})}>
                Launch FloodTwin
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M7 17 17 7M8 7h9v9" />
                </svg>
              </a>
              <p className="caption mt-3 text-center">Opens the simulation. Best on a computer with a dedicated graphics card.</p>
            </div>
          </Reveal>
        </div>
      </div>
    </section>
  );
}
