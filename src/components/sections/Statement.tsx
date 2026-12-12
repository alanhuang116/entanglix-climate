"use client";

import { motion, useReducedMotion, useScroll, useTransform, type MotionValue } from "framer-motion";
import { useRef, type CSSProperties } from "react";
import Chain from "./Chain";

const LINE_1 = "Hazard models tell you where the water goes.";
const LINE_2 = "We reveal";
const LINE_2_EM = "what’s at stake.";

function Word({
  text,
  progress,
  range,
  lit,
  className,
  style,
}: {
  text: string;
  progress: MotionValue<number>;
  range: [number, number];
  lit: number;
  className?: string;
  style?: CSSProperties;
}) {
  const opacity = useTransform(progress, range, [0.16, lit]);
  return (
    <>
      <motion.span style={{ ...style, opacity }} className={className}>
        {text}
      </motion.span>{" "}
    </>
  );
}

/** The positioning statement, lit word by word as it scrolls through the viewport, then the worked example. */
export default function Statement() {
  const ref = useRef<HTMLDivElement | null>(null);
  const reduce = useReducedMotion();
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start 0.85", "start 0.25"] });

  const w1 = LINE_1.split(" ");
  const w2 = LINE_2.split(" ");
  const w3 = LINE_2_EM.split(" ");
  const total = w1.length + w2.length + w3.length;
  const range = (i: number): [number, number] => [i / total, Math.min(1, (i + 1.6) / total)];

  return (
    <section className="relative py-24 lg:py-36">
      <div className="wrap">
        <div ref={ref}>
          <span className="eyebrow">What we do</span>
          {reduce ? (
            <p className="display mt-7 text-[clamp(36px,5.4vw,78px)]">
              <span className="block text-white/50">{LINE_1}</span>
              <span className="block text-white">
                {LINE_2} <em className="text-spectrum">{LINE_2_EM}</em>
              </span>
            </p>
          ) : (
            <p className="display mt-7 text-[clamp(36px,5.4vw,78px)]" aria-label={`${LINE_1} ${LINE_2} ${LINE_2_EM}`}>
              <span aria-hidden className="block text-white">
                {w1.map((w, i) => (
                  <Word key={`a${i}`} text={w} progress={scrollYProgress} range={range(i)} lit={0.5} />
                ))}
              </span>
              <span aria-hidden className="block text-white">
                {w2.map((w, i) => (
                  <Word key={`b${i}`} text={w} progress={scrollYProgress} range={range(w1.length + i)} lit={1} />
                ))}
                {/* each word carries its own slice of the spectrum, so the gradient runs across the phrase */}
                {w3.map((w, i) => (
                  <Word
                    key={`c${i}`}
                    text={w}
                    progress={scrollYProgress}
                    range={range(w1.length + w2.length + i)}
                    lit={1}
                    className="text-spectrum italic"
                    style={{ backgroundSize: `${w3.length * 100}% 100%`, backgroundPosition: `${(i / (w3.length - 1)) * 100}% 0` }}
                  />
                ))}
              </span>
            </p>
          )}
          <p className="lede mt-9 max-w-[41rem]">
            A flood depth, a wind speed or a fire perimeter is not a risk measure. We carry each hazard through to the
            building and on to the balance sheet: how badly the structure is damaged, what it costs to repair, and what
            that does to the loan or the policy written on it.
          </p>
        </div>
        <Chain />
      </div>
    </section>
  );
}
