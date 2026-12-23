import "server-only";
import { cache } from "react";
import { unstable_cache } from "next/cache";
import { asc, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { themeEvents } from "@/db/schema";
import { audit } from "@/lib/audit";
import { ANIMATIONS, eventWindow, HEX, isDay, MOTIFS, pickMoments, type DateRule, type Interaction, type Palette } from "@/lib/moments";
import { DomainError } from "@/lib/result";
import { addDays, platformDay, platformDayStart } from "@/lib/time";
import { requirePermission, type AdminActor } from "./admin";
import { mediaUrl, removeMedia, saveMedia } from "./media";

export type ThemeEvent = typeof themeEvents.$inferSelect;
export const MOMENTS_TAG = "moments";

const enabledEvents = unstable_cache(() => db.select().from(themeEvents).where(eq(themeEvents.enabled, true)).orderBy(desc(themeEvents.priority)), ["moments-enabled"], { tags: [MOMENTS_TAG], revalidate: 300 });

export type Moment = Pick<ThemeEvent, "id" | "name" | "message" | "linkLabel" | "linkHref" | "palette" | "motif" | "animation" | "interaction"> & { doodleUrl: string | null; heroUrl: string | null };
export const toMoment = (e: ThemeEvent): Moment => ({ id: e.id, name: e.name, message: e.message, linkLabel: e.linkLabel, linkHref: e.linkHref, palette: e.palette, motif: e.motif, animation: e.animation, interaction: e.interaction, doodleUrl: e.doodleAssetId ? mediaUrl(e.doodleAssetId) : null, heroUrl: e.heroAssetId ? mediaUrl(e.heroAssetId) : null });

/** What the site is dressed in right now. Decoration must never break a page, so errors mean "nothing on". */
export const currentMoments = cache(async (): Promise<{ primary: Moment | null; others: Moment[] }> => {
  try {
    const { primary, others } = pickMoments(await enabledEvents());
    return { primary: primary && toMoment(primary), others: others.map(toMoment) };
  } catch (e) {
    console.error("moments unavailable", e instanceof Error ? e.message : e);
    return { primary: null, others: [] };
  }
});

/* ------------------------------------------------------------------ */
/* Event and theme manager                                             */
/* ------------------------------------------------------------------ */

export async function listEvents(now = new Date()) {
  const rows = await db.select().from(themeEvents).orderBy(desc(themeEvents.priority), asc(themeEvents.name));
  const { primary, others } = pickMoments(rows, now);
  return rows
    .map((e) => ({ e, window: eventWindow(e, platformDay(now)), state: e.id === primary?.id ? ("primary" as const) : others.some((o) => o.id === e.id) ? ("secondary" as const) : e.enabled ? ("waiting" as const) : ("off" as const) }))
    .sort((x, y) => (x.window?.from ?? "9999").localeCompare(y.window?.from ?? "9999"));
}

export const getEvent = (id: string) => db.query.themeEvents.findFirst({ where: eq(themeEvents.id, id) });

export type EventInput = { name: string; kind: "theme" | "announcement"; rule: DateRule; leadDays: number; tailDays: number; message: string; linkLabel: string | null; linkHref: string | null; palette: Palette; motif: string; animation: string; interaction: Interaction; priority: number; enabled: boolean };

function check(d: EventInput) {
  const r = d.rule;
  const max = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (r.type === "fixed" && !(r.month >= 1 && r.month <= 12 && r.day >= 1 && r.day <= max[r.month - 1])) throw new DomainError("That day does not exist.");
  if (r.type === "nth" && !(r.month >= 1 && r.month <= 12 && r.weekday >= 0 && r.weekday <= 6 && (r.n === -1 || (r.n >= 1 && r.n <= 4)))) throw new DomainError("Choose which weekday of which month.");
  if (r.type === "easter" && Math.abs(r.offset) > 60) throw new DomainError("Stay within 60 days of Easter.");
  if (r.type === "dates" && (!isDay(r.from) || !isDay(r.to) || r.from > r.to)) throw new DomainError("Choose a first and last day, in that order.");
  if (d.leadDays < 0 || d.leadDays > 60 || d.tailDays < 0 || d.tailDays > 60) throw new DomainError("Days before and after must be between 0 and 60.");
  if (!(d.motif in MOTIFS) || !(d.animation in ANIMATIONS)) throw new DomainError("Choose a drawing and an animation from the lists.");
  for (const s of [d.palette.light, d.palette.dark]) for (const c of [s.a, s.b, s.wash]) if (!HEX.test(c)) throw new DomainError("Colours must look like #1a2b3c.");
  if (d.linkHref && !/^(\/(?!\/)|https:\/\/)/.test(d.linkHref)) throw new DomainError("The link must start with / or https://.");
  if (Boolean(d.linkHref) !== Boolean(d.linkLabel)) throw new DomainError("Give the link both words and an address.");
  const i = d.interaction;
  if (i.type === "fact" && (!i.title.trim() || !i.text.trim())) throw new DomainError("Write the fact's title and text.");
  if (i.type === "quiz" && (!i.question.trim() || i.options.length < 2 || i.options.some((o) => !o.trim()) || !(i.answer in i.options))) throw new DomainError("A quiz needs a question, at least two answers and the right one marked.");
}

export async function saveEvent(actor: AdminActor, id: string | null, d: EventInput): Promise<string> {
  const role = requirePermission(actor, "moments.manage");
  check(d);
  return db.transaction(async (tx) => {
    const before = id ? await tx.query.themeEvents.findFirst({ where: eq(themeEvents.id, id) }) : null;
    if (id && !before) throw new DomainError("Event not found.");
    const [row] = id ? await tx.update(themeEvents).set({ ...d, updatedBy: actor.id, updatedAt: new Date() }).where(eq(themeEvents.id, id)).returning() : await tx.insert(themeEvents).values({ ...d, createdBy: actor.id, updatedBy: actor.id }).returning();
    await audit({ actorId: actor.id, actorRole: role, action: id ? "moment.update" : "moment.create", targetType: "theme_event", targetId: row.id, before: before && { name: before.name, enabled: before.enabled, priority: before.priority }, after: { name: row.name, enabled: row.enabled, priority: row.priority } }, tx);
    return row.id;
  });
}

export async function setEventEnabled(actor: AdminActor, id: string, enabled: boolean) {
  const role = requirePermission(actor, "moments.manage");
  const [row] = await db.update(themeEvents).set({ enabled, ...(enabled ? {} : { forcedUntil: null }), updatedBy: actor.id, updatedAt: new Date() }).where(eq(themeEvents.id, id)).returning();
  if (!row) throw new DomainError("Event not found.");
  await audit({ actorId: actor.id, actorRole: role, action: enabled ? "moment.enable" : "moment.disable", targetType: "theme_event", targetId: id });
}

/** Switch a theme on by hand until the end of a day, whatever its dates say. Null ends it. */
export async function activateEvent(actor: AdminActor, id: string, untilDay: string | null) {
  const role = requirePermission(actor, "moments.manage");
  const until = untilDay ? addDays(platformDayStart(untilDay), 1) : null;
  if (until && (until <= new Date() || until > addDays(new Date(), 62))) throw new DomainError("Choose a last day within the next 60 days.");
  const [row] = await db.update(themeEvents).set({ forcedUntil: until, ...(until ? { enabled: true } : {}), updatedBy: actor.id, updatedAt: new Date() }).where(eq(themeEvents.id, id)).returning();
  if (!row) throw new DomainError("Event not found.");
  await audit({ actorId: actor.id, actorRole: role, action: until ? "moment.activate" : "moment.deactivate", targetType: "theme_event", targetId: id, after: { until: untilDay } });
}

export async function deleteEvent(actor: AdminActor, id: string) {
  const role = requirePermission(actor, "moments.manage");
  const [row] = await db.delete(themeEvents).where(eq(themeEvents.id, id)).returning();
  if (!row) throw new DomainError("Event not found.");
  await audit({ actorId: actor.id, actorRole: role, action: "moment.delete", targetType: "theme_event", targetId: id, before: row });
  for (const a of [row.doodleAssetId, row.heroAssetId]) if (a) await removeMedia(a);
}

/** Upload or clear the event's own logo variation (doodle) or homepage picture (hero). */
export async function setEventArt(actor: AdminActor, id: string, slot: "doodle" | "hero", file: File | null) {
  const role = requirePermission(actor, "moments.manage");
  const before = await getEvent(id);
  if (!before) throw new DomainError("Event not found.");
  const asset = file ? (await saveMedia(actor.id, "theme", file, `${before.name} ${slot === "doodle" ? "logo" : "picture"}`)).id : null;
  await db.update(themeEvents).set({ [slot === "doodle" ? "doodleAssetId" : "heroAssetId"]: asset, updatedBy: actor.id, updatedAt: new Date() }).where(eq(themeEvents.id, id));
  await audit({ actorId: actor.id, actorRole: role, action: asset ? "moment.art_upload" : "moment.art_clear", targetType: "theme_event", targetId: id, after: { slot } });
  const old = slot === "doodle" ? before.doodleAssetId : before.heroAssetId;
  if (old) await removeMedia(old);
}
