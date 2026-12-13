import type { ReactNode } from "react";
import Reveal from "../Reveal";

/**
 * Section opening. The index and kicker sit in a narrow left column and the title in the wide one, on a
 * hairline that runs the width of the page, so each section reads as a numbered chapter.
 */
export default function Head({ index, kicker, title, lede, aside }: { index: string; kicker: string; title: ReactNode; lede?: ReactNode; aside?: ReactNode }) {
  return (
    <Reveal className="grid gap-x-10 gap-y-5 border-t border-line-2 pt-7 lg:grid-cols-12">
      <div className="flex items-baseline gap-4 lg:col-span-3 lg:flex-col lg:gap-3">
        <span className="mono text-[11px] font-medium tracking-[0.16em] text-accent">{index}</span>
        <span className="eyebrow">{kicker}</span>
      </div>
      <div className="lg:col-span-9">
        <h2 className="h2 max-w-[21ch] text-fg">{title}</h2>
        {(lede || aside) && (
          <div className="mt-6 flex flex-wrap items-end justify-between gap-x-10 gap-y-5">
            {lede && <p className="lede max-w-[43rem]">{lede}</p>}
            {aside}
          </div>
        )}
      </div>
    </Reveal>
  );
}
