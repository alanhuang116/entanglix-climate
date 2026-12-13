"use client";

import FloodView from "./FloodView";
import HurricaneView from "./HurricaneView";
import WildfireView from "./WildfireView";

/**
 * The scenario console in the hero: three perils side by side, each replaying a real event from the models.
 * Every panel reads its figures off the same run as its picture, so the two always agree.
 * On narrow screens the panels sit in a row that scrolls sideways, so all three stay one swipe apart.
 */
export default function Console() {
  return (
    <div className="-mx-5 flex snap-x snap-mandatory gap-4 overflow-x-auto px-5 pb-2 lg:mx-0 lg:grid lg:grid-cols-3 lg:gap-6 lg:overflow-visible lg:px-0 lg:pb-0">
      {[<FloodView key="f" />, <HurricaneView key="h" />, <WildfireView key="w" />].map((view) => (
        <div key={view.key} className="flex w-[86%] max-w-[440px] shrink-0 snap-center sm:w-[420px] lg:w-auto lg:max-w-none [&>*]:w-full">
          {view}
        </div>
      ))}
    </div>
  );
}
