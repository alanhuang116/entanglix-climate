"use client";

import { useCallback, useRef, useState, type ReactNode } from "react";
import scale from "@/data/scale.json";
import { int, usd } from "@/lib/format";
import { asset, SITE } from "@/lib/site";
import { useJson } from "../console/parts";
import Reveal from "../Reveal";
import Head from "./Head";

/** public/data/hero/flood-wall.json: the same storm run three times, with and without defences. */
type Case = { loss_usd?: number; bldg_wet?: number; book_ltv100?: number };
type WallData = { crest_m: number; clock: string; open: Case; wall: Case; wall_only?: Case };
/** public/data/hero/storm-cases.json, written by tools/qa_stormtwin.mjs --cases from StormTwin itself. */
type StormCases = { n_buildings: number; recorded: { damaged: number; severe: number }; cases: { name: string; damaged: number; severe: number }[] };
/** public/stormtwin/surge/data/validation.json, written by tools/build_stormtwin_surge.py: the surge runs and their check against surveyed marks. */
type SurgeCase = { bldg_wet: number; loss_usd: number; book_ltv100: number };
type SurgeData = {
  end: { sensor: SurgeCase; dune: SurgeCase; dune_gates: SurgeCase };
  observed: { town_buildings: number; destroyed: number };
  stats: { all: { n_marks: number; raw: { mae: number }; corrected: { mae: number } } };
};
/** public/data/hero/fire-cases.json, written by tools/qa_firetwin.mjs --cases from FireTwin itself. */
type FireCases = { n_structures: number; recorded: { destroyed: number }; overlap?: number[]; cases: { name: string; reached: number; destroyed: number }[] };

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
function Compare({ before, after, labelBefore, labelAfter, flush }: { before: string; after: string; labelBefore: string; labelAfter: string; flush?: boolean }) {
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
      className={`viewport aspect-[16/9] w-full cursor-ew-resize touch-none select-none ${flush ? "" : "rounded-[var(--radius)] border border-line shadow-[var(--shadow-2)]"}`}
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
      <img src={after} alt={labelAfter} className="absolute inset-0 h-full w-full object-cover" draggable={false} loading="lazy" />
      <div className="absolute inset-0" style={{ clipPath: `inset(0 ${(1 - pos) * 100}% 0 0)` }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={before} alt={labelBefore} className="absolute inset-0 h-full w-full object-cover" draggable={false} loading="lazy" />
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

function Live({ on }: { on: boolean }) {
  return (
    <span className="chip">
      {on && <span className="dot dot-live" style={{ ["--dot" as string]: "var(--gain)" }} />}
      {on ? "Live" : "In build"}
    </span>
  );
}

function Launch({ href, children, block }: { href: string; children: ReactNode; block?: boolean }) {
  return (
    <a href={href} className={`btn btn-primary ${block ? "w-full" : ""}`}>
      {children}
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden>
        <path strokeLinecap="round" strokeLinejoin="round" d="M7 17 17 7M8 7h9v9" />
      </svg>
    </a>
  );
}

/** One of the two newer twins: a comparison of two runs on top, the figures of the cases below. */
function TwinCard({
  name,
  color,
  url,
  event,
  body,
  compare,
  children,
  extra,
}: {
  name: string;
  color: string;
  url: string;
  event: string;
  body: string;
  compare?: { before: string; after: string; labelBefore: string; labelAfter: string };
  children?: ReactNode;
  extra?: { href: string; label: string };
}) {
  return (
    <div className="card-raised flex h-full flex-col overflow-hidden">
      {url && compare && <Compare {...compare} flush />}
      <div className="flex flex-1 flex-col p-6">
        <div className="flex items-center justify-between gap-3">
          <h3 className="h3 flex items-center gap-2.5 text-fg">
            <span className="key" style={{ ["--key" as string]: color }} />
            {name}
          </h3>
          <Live on={!!url} />
        </div>
        <p className="mono mt-2 text-[10.5px] leading-relaxed tracking-[0.03em] text-fg-3">{event}</p>
        <p className="mt-3 text-[14px] leading-relaxed text-fg-2">{body}</p>
        {url && children}
        {url && (
          <div className="mt-auto flex flex-wrap items-center gap-x-5 gap-y-3 pt-6">
            <Launch href={url}>Launch {name}</Launch>
            {extra && (
              <a href={extra.href} className="link">
                {extra.label}
              </a>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/** StormTwin has two modules: the wind field over the whole footprint, and the surge at Mexico Beach street by street. */
function StormCard({ wind, surge }: { wind: StormCases | null; surge: SurgeData | null }) {
  const [mode, setMode] = useState<"wind" | "surge">("wind");
  const hasSurge = !!SITE.stormSurgeUrl;
  const onSurge = hasSurge && mode === "surge";
  return (
    <div className="card-raised flex h-full flex-col overflow-hidden">
      {onSurge ? (
        <Compare
          key="surge"
          before={asset("media/lab/stormtwin-surge-peak.webp")}
          after={asset("media/lab/stormtwin-surge-dune.webp")}
          labelBefore="As recorded"
          labelAfter="With a raised dune"
          flush
        />
      ) : (
        <Compare
          key="wind"
          before={asset("media/lab/stormtwin-actual.webp")}
          after={asset("media/lab/stormtwin-west.webp")}
          labelBefore="As it happened"
          labelAfter="Landfall 20 km west"
          flush
        />
      )}
      <div className="flex flex-1 flex-col p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="h3 flex items-center gap-2.5 text-fg">
            <span className="key" style={{ ["--key" as string]: "var(--hurricane)" }} />
            StormTwin
          </h3>
          <div className="flex items-center gap-2.5">
            {hasSurge && (
              <div role="tablist" aria-label="StormTwin module" className="seg">
                <button type="button" role="tab" aria-selected={mode === "wind"} onClick={() => setMode("wind")}>
                  Wind
                </button>
                <button type="button" role="tab" aria-selected={mode === "surge"} onClick={() => setMode("surge")}>
                  Surge
                </button>
              </div>
            )}
            <Live on />
          </div>
        </div>
        <p className="mono mt-2 text-[10.5px] leading-relaxed tracking-[0.03em] text-fg-3">
          Hurricane Michael, 10 October 2018 · {onSurge ? "Mexico Beach, Florida" : "Florida Panhandle"}
        </p>

        {onSurge ? (
          <>
            <p className="mt-3 text-[14px] leading-relaxed text-fg-2">
              The surge at Mexico Beach on a 4 m grid, on the FloodTwin solver, driven by the storm-tide sensor at the town pier. Raise the sea, restore the
              dune or close its gaps, and read the loss for every building and for a loan book.
            </p>
            {surge && (
              <>
                <table className="dtable mt-5">
                  <thead>
                    <tr>
                      <th>After the surge</th>
                      <th>Loss</th>
                      <th>Flooded</th>
                      <th>Over 100% LTV</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(
                      [
                        ["As recorded", surge.end.sensor],
                        ["Raised dune", surge.end.dune],
                        ["Dune with its gaps closed", surge.end.dune_gates],
                      ] as [string, SurgeCase][]
                    ).map(([name, c]) => (
                      <tr key={name}>
                        <td className="!whitespace-normal">{name}</td>
                        <td>{usd(c.loss_usd)}</td>
                        <td>{int(c.bldg_wet)}</td>
                        <td>{int(c.book_ltv100)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="caption mt-3">
                  Still water only: waves, which did much of the damage here, are not modelled, so the loss is a floor. The hurricane centre counts{" "}
                  {int(surge.observed.destroyed)} of {int(surge.observed.town_buildings)} buildings in the town destroyed by wind, waves and surge together.
                  Against {surge.stats.all.n_marks} surveyed high-water marks the model stands {surge.stats.all.raw.mae.toFixed(2)} m low on average, and{" "}
                  {surge.stats.all.corrected.mae.toFixed(2)} m off with a wave allowance. The dune line is an illustrative alignment.
                </p>
              </>
            )}
          </>
        ) : (
          <>
            <p className="mt-3 text-[14px] leading-relaxed text-fg-2">
              The wind field of the storm, run along the official track over 130,744 buildings in 13 counties. Move the landfall, change the storm&apos;s size
              or speed, or apply a newer building code, and read the change in expected damage.
            </p>
            {wind && (
              <>
                <table className="dtable mt-5">
                  <thead>
                    <tr>
                      <th>End of the event</th>
                      <th>Damaged</th>
                      <th>Severe</th>
                    </tr>
                  </thead>
                  <tbody>
                    {wind.cases.map((c) => (
                      <tr key={c.name}>
                        <td>{c.name}</td>
                        <td>{int(c.damaged)}</td>
                        <td>{int(c.severe)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="caption mt-3">
                  Expected buildings with any FEMA damage level, and with major damage or destroyed, of {int(wind.n_buildings)}. The model was fitted to this
                  storm, so the first row is in-sample: FEMA recorded {int(wind.recorded.damaged)} and {int(wind.recorded.severe)}.
                </p>
              </>
            )}
          </>
        )}

        <div className="mt-auto pt-6">
          <Launch href={onSurge ? SITE.stormSurgeUrl : SITE.stormTwinUrl}>{onSurge ? "Launch the surge module" : "Launch StormTwin"}</Launch>
        </div>
      </div>
    </div>
  );
}

export default function Lab() {
  const wall = useJson<WallData>("data/hero/flood-wall.json");
  const storm = useJson<StormCases>(SITE.stormTwinUrl ? "data/hero/storm-cases.json" : "data/hero/flood-wall.json");
  const surge = useJson<SurgeData>(SITE.stormSurgeUrl ? "stormtwin/surge/data/validation.json" : "data/hero/flood-wall.json");
  const fire = useJson<FireCases>(SITE.fireTwinUrl ? "data/hero/fire-cases.json" : "data/hero/flood-wall.json");
  // the same storm three times: no defence, the waterfront wall, the wall with the gap at the rail yard closed
  const cases: { name: string; c: Case; best?: boolean }[] = wall
    ? [
        { name: "As it happened", c: wall.open },
        ...(wall.wall_only ? [{ name: "Waterfront wall", c: wall.wall_only }] : []),
        { name: wall.wall_only ? "Wall and rail-yard line" : "With the wall", c: wall.wall, best: true },
      ]
    : [];
  const crestFt = wall ? (wall.crest_m * M_TO_FT).toFixed(1) : "";
  const stormCases = SITE.stormTwinUrl && storm && "cases" in storm ? storm : null;
  const fireCases = SITE.fireTwinUrl && fire && "cases" in fire ? fire : null;
  const surgeData = SITE.stormSurgeUrl && surge && "end" in surge ? surge : null;

  return (
    <section id="lab" className="relative py-24 lg:py-32">
      <div className="wrap">
        <Head
          index="05"
          kicker="Scenario Lab"
          title="Run the event. Then change it."
          lede="Three physical simulations run in a browser on real terrain and real buildings: a flood, a hurricane and a wildfire. Replay the event, change the hazard or the defence, and read the effect on a portfolio."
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
                <h3 className="h3 flex items-center gap-2.5 text-fg">
                  <span className="key" style={{ ["--key" as string]: "var(--flood)" }} />
                  FloodTwin
                </h3>
                <Live on />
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
              {cases.length > 0 && <p className="caption mt-3">Loss: expected building loss. Flooded: buildings. Over 100% LTV: loans in a 600-loan sample book.</p>}
              {wall?.wall_only?.loss_usd != null && wall.wall.loss_usd != null && (
                <p className="mt-4 border-t border-line pt-4 text-[13.5px] leading-relaxed text-fg-2">
                  A wall on the waterfront alone is outflanked through the rail yard. Closing that gap takes the loss from{" "}
                  <span className="num font-medium text-fg">{usd(wall.wall_only.loss_usd)}</span> to{" "}
                  <span className="num font-medium text-fg">{usd(wall.wall.loss_usd)}</span>.
                </p>
              )}
              <div className="mt-6">
                <Launch href={SITE.floodTwinUrl} block>
                  Launch FloodTwin
                </Launch>
              </div>
              <p className="caption mt-3 text-center">Opens the simulation. Best on a computer with a dedicated graphics card.</p>
            </div>
          </Reveal>
        </div>

        <div className="mt-5 grid gap-5 lg:grid-cols-2">
          <Reveal>
            <StormCard wind={stormCases} surge={surgeData} />
          </Reveal>
          <Reveal delay={0.08}>
            <TwinCard
              name="FireTwin"
              color="var(--wildfire)"
              url={SITE.fireTwinUrl}
              event="Camp Fire, 8 November 2018 · Paradise, California"
              body="Fire spread over real terrain and fuels, from the ignition at Pulga into Concow, Paradise and Magalia. Change the wind, the fuel moisture or the share of hardened homes, draw a fuel break, and read the structures lost."
              compare={{
                before: asset("media/lab/firetwin-base.webp"),
                after: asset("media/lab/firetwin-light-wind.webp"),
                labelBefore: "As it happened, 18:44",
                labelAfter: "Half the wind, 18:44",
              }}
            >
              {fireCases && (
                <>
                  <table className="dtable mt-5">
                    <thead>
                      <tr>
                        <th>End of the run</th>
                        <th>Reached</th>
                        <th>Destroyed</th>
                      </tr>
                    </thead>
                    <tbody>
                      {fireCases.cases.map((c) => (
                        <tr key={c.name}>
                          <td>{c.name}</td>
                          <td>{int(c.reached)}</td>
                          <td>{int(c.destroyed)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <p className="caption mt-3">
                    Structures the fire reaches and structures expected destroyed, of {int(fireCases.n_structures)} inspected. CAL FIRE recorded{" "}
                    {int(fireCases.recorded.destroyed)} destroyed.
                    {fireCases.overlap?.length
                      ? ` The base run is calibrated to this fire: its burned area overlaps the mapped perimeters at ${Math.min(...fireCases.overlap).toFixed(2)} to ${Math.max(...fireCases.overlap).toFixed(2)}. The other rows are what-if runs.`
                      : ""}
                  </p>
                </>
              )}
            </TwinCard>
          </Reveal>
        </div>
      </div>
    </section>
  );
}
