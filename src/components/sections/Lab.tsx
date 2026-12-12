"use client";

import { useCallback, useRef, useState } from "react";
import { int, usd } from "@/lib/format";
import { asset, SITE } from "@/lib/site";
import { useJson } from "../console/parts";
import Reveal from "../Reveal";

/** public/data/hero/flood-wall.json: the same storm run twice, without and with the waterfront wall. */
type Case = { loss_usd?: number; bldg_wet?: number; bldg_aboveff?: number; book_flooded?: number; book_loss_usd?: number; book_ltv100?: number };
type WallData = { crest_m: number; clock: string; open: Case; wall: Case; wall_only?: Case };

const M_TO_FT = 3.28084;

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
      className="relative aspect-[16/9] w-full cursor-ew-resize touch-none select-none overflow-hidden rounded-[18px] border border-white/12 bg-[#070a10]"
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
      <span className="mono absolute left-3 top-3 rounded-md border border-white/12 bg-black/60 px-2 py-1 text-[10.5px] tracking-[0.04em] text-white/90 backdrop-blur-md">
        {labelBefore}
      </span>
      <span className="mono absolute right-3 top-3 rounded-md border border-white/12 bg-black/60 px-2 py-1 text-[10.5px] tracking-[0.04em] text-white/90 backdrop-blur-md">
        {labelAfter}
      </span>
      <div className="absolute inset-y-0 w-px bg-white" style={{ left: `${pos * 100}%` }}>
        <button
          type="button"
          aria-label="Drag to compare the two cases"
          className="absolute left-1/2 top-1/2 grid h-10 w-10 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border border-white/40 bg-[#0b1018]/90 text-white shadow-[0_8px_30px_rgba(0,0,0,0.6)] backdrop-blur"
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

const planned = [
  {
    name: "StormTwin",
    color: "var(--hurricane)",
    event: "Hurricane Michael, 2018",
    place: "Mexico Beach to Panama City, Florida",
    body: "The wind field along the storm's track over every building, with damage and loss by building, then storm surge. Shift the landfall, strengthen the storm or upgrade the building code, and read the change in loss.",
    check: "Checked against FEMA damage assessments for 130,744 buildings",
  },
  {
    name: "FireTwin",
    color: "var(--wildfire)",
    event: "Camp Fire, 2018",
    place: "Paradise, California",
    body: "The fire front over real terrain and fuels, with ember spotting and house-to-house ignition. Change the wind, the fuel moisture or the share of hardened homes, and read the change in structures lost.",
    check: "Checked against 18,666 CAL FIRE structure inspections",
  },
];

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
    <section id="lab" className="relative border-t border-white/[0.07] py-24 lg:py-32">
      <div aria-hidden className="aurora left-[-200px] top-1/3 h-[520px] w-[520px] bg-[#22d3ee]/[0.09]" />
      <div className="wrap relative">
        <Reveal className="max-w-[46rem]">
          <span className="eyebrow">Scenario Lab</span>
          <h2 className="display mt-5 text-[clamp(34px,4.6vw,62px)] text-white">
            Run the storm. Then change it.
          </h2>
          <p className="lede mt-6">
            The Lab is a physical simulation that runs in a browser on real terrain and real buildings. Replay a
            historical event, change the hazard or the defence, and read the effect on a portfolio in dollars.
          </p>
        </Reveal>

        <div className="mt-12 grid items-start gap-8 lg:grid-cols-[minmax(0,1.22fr)_minmax(0,0.78fr)] lg:gap-8">
          <Reveal>
            <Compare
              before={asset("media/lab/sandy-peak-open.webp")}
              after={asset("media/lab/sandy-peak-wall.webp")}
              labelBefore="As it happened"
              labelAfter={wall ? `Defended, crest ${crestFt} ft` : "Defended"}
            />
            <p className="mt-3 text-[12px] leading-relaxed text-white/40">
              FloodTwin, Hoboken and Manhattan&apos;s West Side at the peak of Hurricane Sandy{wall ? ` (${wall.clock} on 29 October 2012)` : ""}.
              Both frames are model runs of the same storm; the defended run adds a wall along the waterfront and a line
              along the rail yard. Drag the handle to compare.
            </p>
          </Reveal>

          <Reveal delay={0.1}>
            <div className="panel p-6">
              <div className="flex items-center justify-between">
                <h3 className="text-[17px] font-semibold tracking-[-0.02em] text-white">FloodTwin</h3>
                <span className="chip" style={{ ["--accent" as string]: "var(--flood)" }}>
                  <span className="dot dot-live" /> Live
                </span>
              </div>
              <p className="mt-3 text-[14px] leading-relaxed text-white/60">
                A shallow-water model on a 4 m grid, solved on the graphics card. Surge, cloudbursts, sea level rise,
                walls and pumps, with loss for every building and for a loan book.
              </p>
              {cases.length > 0 && (
                <table className="dtable mt-5">
                  <thead>
                    <tr>
                      <th>At the peak</th>
                      <th>Loss</th>
                      <th>Flooded</th>
                      <th>LTV &gt; 100%</th>
                    </tr>
                  </thead>
                  <tbody>
                    {cases.map(({ name, c, best }) => (
                      <tr key={name}>
                        <td className="!whitespace-normal text-white/75">{name}</td>
                        <td style={best ? { color: "var(--gain)" } : undefined}>{c.loss_usd != null ? usd(c.loss_usd) : "–"}</td>
                        <td>{c.bldg_wet != null ? int(c.bldg_wet) : "–"}</td>
                        <td>{c.book_ltv100 != null ? int(c.book_ltv100) : "–"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              {cases.length > 0 && (
                <p className="mono mt-3 text-[10px] leading-relaxed tracking-[0.03em] text-white/38">
                  Loss: expected building loss. Flooded: buildings. LTV: loans in a 600-loan sample book pushed above 100%.
                </p>
              )}
              {wall?.wall_only?.loss_usd != null && wall.wall.loss_usd != null && (
                <p className="mt-4 border-t border-white/[0.07] pt-4 text-[13px] leading-relaxed text-white/65">
                  A wall on the waterfront alone is outflanked through the rail yard. Closing that gap takes the loss from{" "}
                  <span className="num text-white">{usd(wall.wall_only.loss_usd)}</span> to{" "}
                  <span className="num font-semibold text-[var(--gain)]">{usd(wall.wall.loss_usd)}</span>.
                </p>
              )}
              <a href={SITE.floodTwinUrl} target="_blank" rel="noopener noreferrer" className="btn btn-primary mt-6 w-full">
                Launch FloodTwin
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M7 17 17 7M8 7h9v9" />
                </svg>
              </a>
              <p className="mt-3 text-center text-[11.5px] text-white/38">Opens the simulation. Best on a computer with a dedicated GPU.</p>
            </div>
          </Reveal>
        </div>

        <div className="mt-6 grid gap-5 md:grid-cols-2">
          {planned.map((p, i) => (
            <Reveal key={p.name} delay={i * 0.08}>
              <div className="panel h-full p-6" style={{ ["--accent" as string]: p.color }}>
                <div className="flex items-center justify-between">
                  <h3 className="text-[17px] font-semibold tracking-[-0.02em] text-white">{p.name}</h3>
                  <span className="chip">In build</span>
                </div>
                <p className="mono mt-2 text-[11px] tracking-[0.04em]" style={{ color: p.color }}>
                  {p.event} · {p.place}
                </p>
                <p className="mt-3 text-[14px] leading-relaxed text-white/60">{p.body}</p>
                <p className="mt-4 border-t border-white/[0.07] pt-4 text-[12.5px] text-white/45">{p.check}</p>
              </div>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}
