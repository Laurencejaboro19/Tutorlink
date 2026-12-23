import { addDays, platformDay, platformDayStart } from "./time";

/**
 * TutorLink Moments: dates, colours and choices. Pure and shared by the server, the admin
 * preview and tests. All days are platform days (Africa/Lagos).
 */
export type DateRule =
  | { type: "fixed"; month: number; day: number }
  | { type: "easter"; offset: number }
  | { type: "nth"; month: number; weekday: number; n: number } // n = 1..4, or -1 for the last one
  | { type: "dates"; from: string; to: string };

export type Shade = { a: string; b: string; wash: string };
export type Palette = { light: Shade; dark: Shade };
export type Interaction = { type: "none" } | { type: "fact"; title: string; text: string } | { type: "quiz"; question: string; options: string[]; answer: number; explanation: string } | { type: "challenge" };

export const MOTIFS = { tree: "Christmas tree", fireworks: "Fireworks", heart: "Heart", egg: "Easter egg", bloom: "Flower", spark: "Rising star", board: "Chalkboard and apple", balloons: "Balloons", earth: "Earth and leaf", flask: "Science flask", books: "Books", flag: "Nigerian flag", lantern: "Crescent and lantern", star: "Star" } as const;
export type MotifKey = keyof typeof MOTIFS;
export const ANIMATIONS = { none: "None", snow: "Falling snow", fireworks: "Fireworks", hearts: "Floating hearts", petals: "Petals", leaves: "Falling leaves", molecules: "Molecules", confetti: "Confetti", balloons: "Rising balloons", stars: "Twinkling stars", pages: "Drifting pages" } as const;
export type AnimationKey = keyof typeof ANIMATIONS;

const pad = (n: number) => String(n).padStart(2, "0");
const shift = (day: string, n: number) => platformDay(addDays(platformDayStart(day), n));
export const isDay = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;

/** Western Easter Sunday (Meeus/Jones/Butcher). */
export function easterSunday(year: number): string {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const n = h + l - 7 * m + 114;
  return `${year}-${pad(Math.floor(n / 31))}-${pad((n % 31) + 1)}`;
}

/** The event's own day or days in a given year, before lead and tail are added. */
export function eventDays(rule: DateRule, year: number): { from: string; to: string } | null {
  if (rule.type === "dates") return { from: rule.from, to: rule.to };
  if (rule.type === "easter") {
    const d = shift(easterSunday(year), rule.offset);
    return { from: d, to: d };
  }
  if (rule.type === "fixed") {
    const d = `${year}-${pad(rule.month)}-${pad(rule.day)}`;
    return isDay(d) ? { from: d, to: d } : null; // 29 February only in leap years
  }
  const first = new Date(Date.UTC(year, rule.month - 1, 1)).getUTCDay();
  const inMonth = new Date(Date.UTC(year, rule.month, 0)).getUTCDate();
  let day = 1 + ((rule.weekday - first + 7) % 7) + (Math.max(1, rule.n) - 1) * 7;
  if (rule.n === -1) day += Math.floor((inMonth - day) / 7) * 7;
  if (day > inMonth) return null;
  const d = `${year}-${pad(rule.month)}-${pad(day)}`;
  return { from: d, to: d };
}

type Dated = { rule: DateRule; leadDays: number; tailDays: number };

/** The current window, or the next one if it is not running today. Null when it has no more dates. */
export function eventWindow(e: Dated, today = platformDay()): { from: string; to: string; running: boolean } | null {
  const y = Number(today.slice(0, 4));
  for (const year of e.rule.type === "dates" ? [y] : [y - 1, y, y + 1, y + 2, y + 3, y + 4]) {
    const d = eventDays(e.rule, year);
    if (!d) continue;
    const from = shift(d.from, -e.leadDays);
    const to = shift(d.to, e.tailDays);
    if (to >= today) return { from, to, running: from <= today };
  }
  return null;
}

type Rankable = Dated & { kind: "theme" | "announcement"; enabled: boolean; priority: number; forcedUntil: Date | string | null; name: string };

/** One theme dresses the site; every other running event becomes a line of text. */
export function pickMoments<T extends Rankable>(events: T[], now = new Date()): { primary: T | null; others: T[] } {
  const today = platformDay(now);
  const forced = (e: T) => !!e.forcedUntil && new Date(e.forcedUntil) > now;
  const on = events.filter((e) => e.enabled && (forced(e) || eventWindow(e, today)?.running));
  const rank = (x: T, y: T) => Number(forced(y)) - Number(forced(x)) || y.priority - x.priority || x.name.localeCompare(y.name);
  const primary = on.filter((e) => e.kind === "theme").sort(rank)[0] ?? null;
  return { primary, others: on.filter((e) => e !== primary).sort(rank).slice(0, 2) };
}

export const HEX = /^#[0-9a-f]{6}$/i;
function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export const contrast = (x: string, y: string) => {
  const [hi, lo] = [luminance(x), luminance(y)].sort((m, n) => n - m);
  return (hi + 0.05) / (lo + 0.05);
};
/** Black or white, whichever reads better on this colour. */
export const inkOn = (hex: string) => (contrast(hex, "#ffffff") >= contrast(hex, "#0f1b2d") ? "#ffffff" : "#0f1b2d");

const vars = (s: Shade) => `--m-a:${s.a};--m-b:${s.b};--m-wash:${s.wash};--m-ink:${inkOn(s.a)}`;
/** Colours for the whole site. Light and dark both ship; the reader's own setting decides. */
export function momentCss(p: Palette): string {
  for (const s of [p.light, p.dark]) for (const c of [s.a, s.b, s.wash]) if (!HEX.test(c)) return "";
  return `:root{${vars(p.light)}}.dark{${vars(p.dark)}}`;
}
export const shadeStyle = (s: Shade) => ({ "--m-a": s.a, "--m-b": s.b, "--m-wash": s.wash, "--m-ink": HEX.test(s.a) ? inkOn(s.a) : "#fff" }) as React.CSSProperties;

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export function ruleLabel(r: DateRule): string {
  if (r.type === "fixed") return `Every ${r.day} ${MONTHS[r.month - 1]}`;
  if (r.type === "easter") return r.offset === 0 ? "Easter Sunday" : `${Math.abs(r.offset)} day${Math.abs(r.offset) === 1 ? "" : "s"} ${r.offset < 0 ? "before" : "after"} Easter Sunday`;
  if (r.type === "nth") return `${r.n === -1 ? "Last" : ["First", "Second", "Third", "Fourth"][r.n - 1]} ${WEEKDAYS[r.weekday]} of ${MONTHS[r.month - 1]}`;
  return "Chosen dates";
}
export { MONTHS, WEEKDAYS };
