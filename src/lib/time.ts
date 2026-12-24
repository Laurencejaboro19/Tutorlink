/** Time helpers. All storage is UTC; the platform day for challenges is Africa/Lagos (UTC+1, no DST). */

export const PLATFORM_TZ = "Africa/Lagos";

export const DATE_FORMATS = { medium: "24 Dec 2026", dmy: "24/12/2026", mdy: "12/24/2026", iso: "2026-12-24" } as const;
export type DateFormat = keyof typeof DATE_FORMATS;
export type TimePrefs = { tz: string; date: DateFormat; hour12: boolean };
const PLATFORM_PREFS: TimePrefs = { tz: PLATFORM_TZ, date: "medium", hour12: false };

/**
 * Pages show dates the way the signed-in person chose. lib/auth.ts registers where to find that
 * choice for the page being drawn. Emails, scheduled jobs and visitors have none and get Lagos.
 */
let source: (() => TimePrefs | null) | null = null;
export function registerTimePrefs(fn: () => TimePrefs | null) {
  source = fn;
}
export const timePrefs = (): TimePrefs => source?.() ?? PLATFORM_PREFS;

function day(d: Date, tz: string, f: DateFormat) {
  if (f === "medium") return new Intl.DateTimeFormat("en-NG", { dateStyle: "medium", timeZone: tz }).format(d);
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(d).map((x) => [x.type, x.value]));
  return f === "iso" ? `${p.year}-${p.month}-${p.day}` : f === "mdy" ? `${p.month}/${p.day}/${p.year}` : `${p.day}/${p.month}/${p.year}`;
}

/** A time away from Lagos always names its zone, so nobody misses a session over it. */
function clock(d: Date, tz: string, hour12: boolean) {
  const t = new Intl.DateTimeFormat("en-NG", hour12 ? { hour: "numeric", minute: "2-digit", hour12: true, timeZone: tz } : { timeStyle: "short", timeZone: tz }).format(d);
  return tz === PLATFORM_TZ ? t : `${t} ${zoneName(tz, d)}`;
}

export function zoneName(tz: string, at = new Date()) {
  return new Intl.DateTimeFormat("en-GB", { timeZone: tz, timeZoneName: "short" }).formatToParts(at).find((p) => p.type === "timeZoneName")?.value ?? tz;
}

export function isTimeZone(tz: string) {
  try {
    return !!new Intl.DateTimeFormat("en-NG", { timeZone: tz });
  } catch {
    return false;
  }
}

export function formatDateTime(d: Date, tz?: string) {
  const p = timePrefs();
  return `${day(d, tz ?? p.tz, p.date)}, ${clock(d, tz ?? p.tz, p.hour12)}`;
}

/** A plain day such as "2026-12-24" is a platform day and never moves with the reader's zone. */
export function formatDate(d: Date | string, tz?: string) {
  const p = timePrefs();
  if (typeof d === "string" && d.length === 10) return day(platformDayStart(d), PLATFORM_TZ, p.date);
  return day(new Date(d), tz ?? p.tz, p.date);
}

export function formatTime(d: Date, tz?: string) {
  const p = timePrefs();
  return clock(d, tz ?? p.tz, p.hour12);
}

/** YYYY-MM-DD for the platform day containing `d`. */
export function platformDay(d = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: PLATFORM_TZ, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)!.value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/** Start of the given platform day (YYYY-MM-DD) as a UTC Date. Lagos is UTC+1 with no DST. */
export function platformDayStart(day: string): Date {
  return new Date(`${day}T00:00:00+01:00`);
}

export function addDays(d: Date, days: number) {
  return new Date(d.getTime() + days * 86_400_000);
}

export function addMinutes(d: Date, minutes: number) {
  return new Date(d.getTime() + minutes * 60_000);
}

/** Minutes from midnight in the platform timezone and weekday (0 = Sunday). */
export function localParts(d: Date, tz = PLATFORM_TZ) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "2-digit", minute: "2-digit", weekday: "short", hour12: false }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "0";
  const weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const hour = Number(get("hour")) % 24;
  return { minute: hour * 60 + Number(get("minute")), weekday: weekdays.indexOf(get("weekday")) };
}

export function minutesToLabel(m: number) {
  const h = Math.floor(m / 60);
  const mm = m % 60;
  const suffix = h >= 12 ? "pm" : "am";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(mm).padStart(2, "0")} ${suffix}`;
}

export function relativeDays(d: Date) {
  const diff = Math.round((d.getTime() - Date.now()) / 86_400_000);
  if (diff === 0) return "today";
  if (diff === 1) return "tomorrow";
  if (diff === -1) return "yesterday";
  return diff > 0 ? `in ${diff} days` : `${-diff} days ago`;
}

/** "Good morning" and so on, by the clock where the person is. */
export function greeting(at = new Date()) {
  const hour = Number(new Intl.DateTimeFormat("en-NG", { hour: "numeric", hour12: false, timeZone: timePrefs().tz }).format(at));
  return hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
}
