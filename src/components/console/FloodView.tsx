"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { clamp, int, interp, usd } from "@/lib/format";
import { asset, SITE } from "@/lib/site";
import { Panel, Skeleton, Tag, Transport, useJson, useOnScreen, type Metric } from "./parts";

/** public/data/hero/flood.json, written by tools/capture_floodtwin.mjs from a FloodTwin run. */
type FloodData = {
  event: string;
  date: string;
  place: string;
  model: string;
  video: { mp4: string; webm?: string; poster?: string; width: number; height: number; fps: number; duration: number };
  book?: { n: number; upb_usd?: number; value_usd?: number; ltv_mean?: number };
  series: {
    vt: number[];
    clock: string[];
    level_m?: number[];
    bldg_wet?: number[];
    loss_usd?: number[];
    book_ltv100?: number[];
  };
};

const M_TO_FT = 3.28084;

export default function FloodView() {
  const data = useJson<FloodData>("data/hero/flood.json");
  const [ref, active] = useOnScreen<HTMLElement>("120px");
  const video = useRef<HTMLVideoElement | null>(null);
  const [vt, setVt] = useState(0);
  const [playing, setPlaying] = useState(true);

  // follow the video clock; the figures below are read off the model series at that time
  useEffect(() => {
    if (!active) return;
    let raf = 0;
    let n = 0;
    const tick = () => {
      const v = video.current;
      n += 1;
      if (v && n % 3 === 0) setVt(v.currentTime);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [active]);

  useEffect(() => {
    const v = video.current;
    if (!v) return;
    if (active && playing) v.play().catch(() => setPlaying(false));
    else v.pause();
  }, [active, playing, data]);

  const seek = useCallback((t: number) => {
    const v = video.current;
    if (v) v.currentTime = t;
    setVt(t);
  }, []);

  const s = data?.series;
  const dur = data?.video.duration ?? 1;
  const at = useCallback((ys?: number[]) => (s && ys ? interp(s.vt, ys, clamp(vt, 0, dur)) : null), [s, vt, dur]);

  const clock = useMemo(() => {
    if (!s) return "--:--";
    let i = 0;
    while (i < s.vt.length - 1 && s.vt[i + 1] <= vt) i += 1;
    return s.clock[i];
  }, [s, vt]);

  const metrics: Metric[] = useMemo(() => {
    const level = at(s?.level_m);
    const wet = at(s?.bldg_wet);
    const loss = at(s?.loss_usd);
    const ltv = at(s?.book_ltv100);
    return [
      { label: "Water level", value: level == null ? "–" : `${(level * M_TO_FT).toFixed(1)} ft`, sub: "at The Battery, NAVD88" },
      { label: "Buildings flooded", value: wet == null ? "–" : int(wet), sub: "water at the walls" },
      { label: "Expected loss", value: loss == null ? "–" : usd(loss), sub: "structure and contents", tone: "loss" },
      {
        label: "Loans over 100% LTV",
        value: ltv == null ? "–" : int(ltv),
        sub: data?.book ? `of ${int(data.book.n)} in a sample book` : "sample mortgage book",
        tone: "loss",
      },
    ];
  }, [at, s, data]);

  return (
    <Panel
      innerRef={ref}
      peril="Flood"
      color="var(--flood)"
      event="Hurricane Sandy · 29 Oct 2012"
      twin={{ name: "FloodTwin", href: SITE.floodTwinUrl }}
      metrics={metrics}
      controls={
        <Transport playing={playing} onToggle={() => setPlaying((p) => !p)} value={clamp(vt, 0, dur)} max={dur} onSeek={seek} left={<>29 Oct · {clock}</>} />
      }
    >
      {data ? (
        <video
          ref={video}
          className="absolute inset-0 h-full w-full object-cover"
          poster={data.video.poster ? asset(data.video.poster) : undefined}
          muted
          loop
          playsInline
          preload="metadata"
          aria-label={`${data.event} replay over ${data.place}, rendered from the flood model`}
        >
          {data.video.webm && <source src={asset(data.video.webm)} type="video/webm" />}
          <source src={asset(data.video.mp4)} type="video/mp4" />
        </video>
      ) : (
        <Skeleton label={data === undefined ? "Replay unavailable" : "Loading replay"} />
      )}
      <div className="absolute left-2.5 top-2.5">
        <Tag>Hoboken, NJ · Manhattan West Side</Tag>
      </div>
      <div className="absolute bottom-2.5 left-2.5">
        <Tag>4 m shallow-water model, solved on GPU</Tag>
      </div>
    </Panel>
  );
}
