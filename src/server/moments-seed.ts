import { eq } from "drizzle-orm";
import { MOMENTS } from "../data/moments";
import { db } from "../db";
import { platformSettings, themeEvents } from "../db/schema";

const SEED_KEY = "moments.seeded";

/** Adds built-in events that this database has not had yet. One a staff member deleted stays deleted. */
export async function seedMoments() {
  const row = await db.query.platformSettings.findFirst({ where: eq(platformSettings.key, SEED_KEY) });
  const had = new Set((row?.value as string[] | undefined) ?? []);
  const fresh = MOMENTS.filter((m) => !had.has(m.key));
  if (!fresh.length) return 0;
  await db.insert(themeEvents).values(fresh.map((m) => ({ key: m.key, name: m.name, rule: m.rule, leadDays: m.leadDays ?? 0, tailDays: m.tailDays ?? 0, message: m.message, palette: m.palette, motif: m.motif, animation: m.animation, interaction: m.interaction, priority: m.priority ?? 50, enabled: m.enabled ?? true, linkLabel: m.linkLabel ?? null, linkHref: m.linkHref ?? null }))).onConflictDoNothing({ target: themeEvents.key });
  const value = [...had, ...fresh.map((m) => m.key)];
  await db.insert(platformSettings).values({ key: SEED_KEY, value, description: "Built-in Moments already added" }).onConflictDoUpdate({ target: platformSettings.key, set: { value } });
  return fresh.length;
}
