import Image from "next/image";
// static import so the URL picks up basePath on GitHub Pages
import logo from "../../public/logo.png";

/**
 * Brand lockup. The business line, Climate Intelligence, is the name people should remember, so it carries
 * the weight; Entanglix sits above it as the parent. The ring is the parent's mark (cropped from logo.png,
 * which also holds the parent wordmark), shown in one tone so that it sits with the black and white versions.
 */
export default function Logo({ size = 34 }: { size?: number }) {
  // the ring occupies roughly the top 72% of the image
  const markH = Math.round(size * (logo.height / logo.width) * 0.72);
  return (
    <span className="inline-flex items-center gap-3">
      <span className="mark relative block shrink-0 overflow-hidden" style={{ width: size, height: markH }}>
        <Image src={logo} alt="" priority style={{ width: size, height: "auto", maxWidth: "none" }} />
      </span>
      <span className="flex flex-col leading-none">
        <span className="mono text-[9.5px] font-medium tracking-[0.22em] text-fg-3 uppercase">Entanglix</span>
        <span className="mt-[5px] whitespace-nowrap text-[16.5px] font-semibold tracking-[-0.025em] text-fg">Climate Intelligence</span>
      </span>
    </span>
  );
}
