import Image from "next/image";
// static import so the URL picks up basePath on GitHub Pages
import logo from "../../public/logo.png";

/**
 * Brand lockup: the Entanglix ring (cropped from logo.png, which also carries the parent wordmark),
 * the parent name in the sans face and the business line in the display serif.
 */
export default function Logo({ size = 30, compact = false }: { size?: number; compact?: boolean }) {
  // the ring occupies roughly the top 72% of the image
  const markH = Math.round(size * (logo.height / logo.width) * 0.72);
  return (
    <span className="inline-flex items-center gap-2.5">
      <span className="relative block shrink-0 overflow-hidden" style={{ width: size, height: markH }}>
        <Image src={logo} alt="" priority style={{ width: size, height: "auto", maxWidth: "none" }} />
      </span>
      <span className="flex items-baseline gap-2.5 leading-none">
        <span className="text-[16.5px] font-semibold tracking-[-0.03em] text-white">Entanglix</span>
        {!compact && (
          <span className="display whitespace-nowrap border-l border-white/20 pl-2.5 text-[17px] italic text-white/85 sm:text-[19px]">
            Climate Intelligence
          </span>
        )}
      </span>
    </span>
  );
}
