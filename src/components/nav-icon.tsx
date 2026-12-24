import { cn } from "./ui";

/** Line icons for the menus, drawn on a 24 by 24 grid. */
const P: Record<string, string> = {
  home: "M3 11 12 4l9 7M5 10v10h5v-6h4v6h5V10",
  compass: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM15.5 8.5l-2 5-5 2 2-5 5-2Z",
  chart: "M4 20V10M10 20V4M16 20v-7M21 20H3",
  users: "M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM2 21v-1a6 6 0 0 1 6-6h2a6 6 0 0 1 6 6v1M16 3.5a4 4 0 0 1 0 7.5M18 14.5a6 6 0 0 1 4 5.5V21",
  user: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4 21a8 8 0 0 1 16 0",
  cap: "M2 9l10-5 10 5-10 5L2 9ZM6 11v5c3 3 9 3 12 0v-5M22 9v6",
  key: "M8 19a5 5 0 1 0 0-10 5 5 0 0 0 0 10ZM11.5 10.5 21 3M17 6l3 3M14 9l2 2",
  shield: "M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6l8-3Z",
  check: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM8 12l3 3 5-6",
  sliders: "M4 6h10M18 6h2M4 12h2M10 12h10M4 18h8M16 18h4M16 4v4M8 10v4M14 16v4",
  calendar: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4",
  wallet: "M3 7h16a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Zm0 0 12-3v3M16 13.5h2",
  repeat: "M4 11V9a3 3 0 0 1 3-3h12M16 3l3 3-3 3M20 13v2a3 3 0 0 1-3 3H5M8 21l-3-3 3-3",
  star: "M12 3l2.7 5.7 6.3.8-4.6 4.3 1.2 6.200L12 17l-5.6 3 1.2-6.200L3 9.5l6.3-.8L12 3Z",
  gift: "M4 11h16v9H4zM3 7h18v4H3zM12 7v13M12 7S10.5 3 8 3.5 7.5 7 12 7ZM12 7s1.5-4 4-3.5S16.5 7 12 7Z",
  trophy: "M7 4h10v5a5 5 0 0 1-10 0V4ZM7 5H4c0 3 1 5 3 5M17 5h3c0 3-1 5-3 5M12 14v4M8 20h8M9.5 20c0-1.5 1-2 2.5-2s2.5.5 2.5 2",
  book: "M12 6c-2-1.5-5-2-9-2v14c4 0 7 .5 9 2 2-1.5 5-2 9-2V4c-4 0-7 .5-9 2ZM12 6v14",
  bag: "M5 8h14l1 12H4L5 8ZM9 8V7a3 3 0 0 1 6 0v1",
  pen: "M4 20l1-4L16 5l3 3L8 19l-4 1ZM14 7l3 3",
  flame: "M12 21a6 6 0 0 0 6-6c0-4-3-5.5-4-9-2 1-3 3-3 5-1 0-2-1-2-2-2 1.5-3 3.5-3 6a6 6 0 0 0 6 6Z",
  bolt: "M13 3 5 14h6l-1 7 8-11h-6l1-7Z",
  help: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM9.5 9.5a2.5 2.5 0 1 1 3.5 2.300c-.7.3-1 .8-1 1.700M12 17h.01",
  flag: "M5 21V4h12l-2 4 2 4H5",
  mail: "M3 6h18v12H3zM3 7l9 6 9-6",
  sparkle: "M12 3l1.8 5.200L19 10l-5.2 1.800L12 17l-1.8-5.200L5 10l5.2-1.800L12 3ZM19 16v4M17 18h4",
  list: "M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01",
  lock: "M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3",
  pulse: "M3 12h4l3-7 4 14 3-7h4",
  alert: "M12 4 2.5 20h19L12 4ZM12 10v4M12 17h.01",
  plug: "M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0V8ZM12 17v4",
  gear: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM19 12l2-1.5-2-3.5-2.4 1a7 7 0 0 0-1.6-1L14.5 4h-5L9 7a7 7 0 0 0-1.6 1L5 7l-2 3.5L5 12l-2 1.5L5 17l2.4-1a7 7 0 0 0 1.6 1l.5 3h5l.5-3a7 7 0 0 0 1.6-1l2.4 1 2-3.5L19 12Z",
  search: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14ZM16 16l5 5",
  bookmark: "M6 3h12v18l-6-4-6 4V3Z",
  layers: "M12 3 2.5 8 12 13l9.5-5L12 3ZM3 12.5l9 4.5 9-4.5M3 16.5 12 21l9-4.5",
  clock: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 7v5l3 2",
  chat: "M4 5h16v11H9l-5 4V5ZM8 9.5h8M8 12.5h5",
  bell: "M6 9a6 6 0 1 1 12 0c0 6 2.5 8 2.5 8h-17S6 15 6 9ZM10 20a2 2 0 0 0 4 0",
  medal: "M12 21a6 6 0 1 0 0-12 6 6 0 0 0 0 12ZM8.5 10 5 3h5l2 4 2-4h5l-3.5 7M12 13v4",
  game: "M7 8h10a5 5 0 0 1 5 5c0 5-4 5-5.5 2h-9C6 18 2 18 2 13a5 5 0 0 1 5-5ZM7 11v3M5.5 12.5h3M15.5 11.5h.01M18 13h.01",
  receipt: "M6 3h12v18l-3-2-3 2-3-2-3 2V3ZM9 8h6M9 12h6",
  exit: "M14 4h5v16h-5M10 8l-4 4 4 4M6 12h9",
};

export function NavIcon({ name, size = 20, className }: { name: string; size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={cn("shrink-0", className)}>
      <path d={P[name] ?? P.star} />
    </svg>
  );
}

export function Chevron({ open, size = 18 }: { open: boolean; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={open ? "rotate-180 opacity-70 transition-transform" : "opacity-70 transition-transform"}>
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}
