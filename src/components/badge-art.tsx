import { cn } from "./ui";

/** Achievement badge drawings, as small inline SVG so they need no download. */
const ICONS: Record<string, string> = {
  spark: "M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M18 6l-2.5 2.5M8.5 15.5 6 18",
  book: "M12 6.5C10 5 7 4.5 4 5v13c3-.5 6 0 8 1.5 2-1.5 5-2 8-1.5V5c-3-.5-6 0-8 1.5zM12 6.5V19",
  trophy: "M8 4h8v5a4 4 0 0 1-8 0zM8 5H5v1a3 3 0 0 0 3 3M16 5h3v1a3 3 0 0 1-3 3M12 13v4M8.5 20h7M10 17h4",
  compass: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM15.5 8.5l-2 5-5 2 2-5z",
  medal: "M8 3l2.5 6M16 3l-2.5 6M12 21a6 6 0 1 0 0-12 6 6 0 0 0 0 12zM12 12.5l1 2 2.2.3-1.6 1.5.4 2.2-2-1-2 1 .4-2.2-1.6-1.5 2.2-.3z",
  rocket: "M12 3c3 2 4.5 5 4.5 8.5L14 15h-4l-2.5-3.5C7.5 8 9 5 12 3zM12 11a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM8 13l-3 3 3 .5M16 13l3 3-3 .5M12 17v4",
  mountain: "M3 19l6-11 4 6 2-3 6 8zM9 8l1.5 3-1.5 1-1.5-1z",
  crown: "M4 8l4 4 4-7 4 7 4-4-1.5 10h-13zM6 21h12",
  star: "M12 3.5l2.6 5.3 5.9.900-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8L3.5 9.7l5.9-.9z",
  flask: "M9 3h6M10 3v6l-5 9a2 2 0 0 0 1.8 3h10.4a2 2 0 0 0 1.8-3l-5-9V3M8 15h8",
  leaf: "M5 19c0-8 5-14 15-14 0 10-6 15-14 14M5 19c3-5 6-7 9-8",
  heart: "M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.5A4 4 0 0 1 19 10c0 5.5-7 10-7 10z",
  calculator: "M6 3h12v18H6zM9 7h6M9 12h.01M12 12h.01M15 12h.01M9 16h.01M12 16h.01M15 16h.01",
  letters: "M4 18l4-12 4 12M5.5 14h5M15 6h3a2.5 2.5 0 0 1 0 5h-3zM15 11h3.5a3 3 0 0 1 0 6H15z",
  map: "M9 4 4 6v14l5-2 6 2 5-2V4l-5 2zM9 4v14M15 6v14",
  bolt: "M13 3 5 13h6l-1 8 8-11h-6z",
  shield: "M12 3l7 3v5c0 5-3 8.5-7 10-4-1.5-7-5-7-10V6zM9 12l2 2 4-4",
  flame: "M12 3c1 3 5 5 5 10a5 5 0 0 1-10 0c0-2 1-3 2-4 0 2 1 3 2 3 0-3-1-5 1-9z",
  gift: "M4 10h16v3H4zM6 13v8h12v-8M12 10v11M12 10c-3 0-5-1-5-3s3-3 5 3c2-6 5-5 5-3s-2 3-5 3",
};
const TONES: Record<string, string> = {
  brand: "from-[#0f62b8] to-[#024ea2]",
  teal: "from-[#1fb0ab] to-[#018784]",
  gold: "from-[#f5b942] to-[#c67a08]",
  rose: "from-[#ef6f8f] to-[#c02a55]",
};

export function Icon({ name, size = 20, className }: { name: string; size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
      <path d={ICONS[name] ?? ICONS.star} />
    </svg>
  );
}

export function BadgeArt({ icon, tone, size = 56, locked, className }: { icon: string | null | undefined; tone: string | null | undefined; size?: number; locked?: boolean; className?: string }) {
  return (
    <span className={cn("inline-flex shrink-0 items-center justify-center rounded-full", locked ? "bg-ink-100 text-ink-400" : cn("bg-gradient-to-br text-white shadow-[inset_0_0_0_3px_rgba(255,255,255,0.35)]", TONES[tone ?? "brand"] ?? TONES.brand), className)} style={{ width: size, height: size }}>
      <Icon name={icon ?? "star"} size={Math.round(size * 0.52)} />
    </span>
  );
}
