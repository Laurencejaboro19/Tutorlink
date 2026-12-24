import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { db, type Tx } from "@/db";
import { newsletterAutomations, newsletterCampaigns, themeEvents } from "@/db/schema";
import { audit } from "@/lib/audit";
import { eventDays } from "@/lib/moments";
import { DomainError } from "@/lib/result";
import { getSetting } from "@/lib/settings";
import { localParts, platformDay } from "@/lib/time";
import { requirePermission, type AdminActor } from "./admin";
import { checkCampaign, startCampaign, type CampaignInput } from "./newsletter";
import { dynamicData } from "./newsletter-content";

/**
 * Automatic newsletters. Each run makes an ordinary campaign with a unique run key, so a second
 * job on the same day can never make a second campaign. Nothing runs unless a person with the
 * approval permission has switched that automation on.
 */
export type Automation = typeof newsletterAutomations.$inferSelect;

export const listAutomations = () => db.select().from(newsletterAutomations).orderBy(newsletterAutomations.name);
export const getAutomation = (key: string) => db.query.newsletterAutomations.findFirst({ where: eq(newsletterAutomations.key, key) });

export async function saveAutomation(actor: AdminActor, key: string, d: Omit<CampaignInput, "name" | "alsoNotify"> & { config: Automation["config"] }) {
  const role = requirePermission(actor, "newsletter.edit");
  checkCampaign({ ...d, name: "x", alsoNotify: false });
  const a = await getAutomation(key);
  if (!a) throw new DomainError("Automatic newsletter not found.");
  const { hour = 9, weekday, day } = d.config;
  if (hour < 0 || hour > 23 || (weekday !== undefined && (weekday < 0 || weekday > 6)) || (day !== undefined && (day < 1 || day > 28))) throw new DomainError("Choose a valid time.");
  // New words are not approved words: a running automation pauses until an approver looks again.
  const pause = a.status === "active" && !(actor.adminRole === "super");
  await db.update(newsletterAutomations).set({ subject: d.subject.trim(), preheader: d.preheader.trim(), blocks: d.blocks, audience: d.audience, config: { ...a.config, ...d.config }, ...(pause ? { status: "paused" as const } : {}), updatedBy: actor.id, updatedAt: new Date() }).where(eq(newsletterAutomations.key, key));
  await audit({ actorId: actor.id, actorRole: role, action: "newsletter.automation_edit", targetType: "newsletter_automation", after: { key, paused: pause } });
  return { paused: pause };
}

export async function setAutomationStatus(actor: AdminActor, key: string, status: Automation["status"]) {
  const role = requirePermission(actor, "newsletter.approve");
  const a = await getAutomation(key);
  if (!a) throw new DomainError("Automatic newsletter not found.");
  if (status === "active") checkCampaign({ ...a, alsoNotify: false });
  // Switching on from "off" starts a clean slate, so nobody gets mail about the past. Resuming keeps its place.
  await db.update(newsletterAutomations).set({ status, ...(status === "active" && a.status === "off" ? { activatedAt: new Date() } : {}) }).where(eq(newsletterAutomations.key, key));
  await audit({ actorId: actor.id, actorRole: role, action: `newsletter.automation_${status}`, targetType: "newsletter_automation", before: { status: a.status }, after: { key, status } });
}

async function makeCampaign(tx: Tx, a: Automation, runKey: string, label: string, now: Date) {
  const [c] = await tx.insert(newsletterCampaigns).values({ name: `${a.name}: ${label}`.slice(0, 120), subject: a.subject, preheader: a.preheader, blocks: a.blocks, audience: a.audience, status: "scheduled", scheduledAt: now, automationKey: a.key, runKey, approvedBy: a.updatedBy, approvedAt: a.activatedAt }).onConflictDoNothing({ target: newsletterCampaigns.runKey }).returning();
  return c ?? null;
}

const content = (a: Automation) => a.blocks.flatMap((b) => (b.type === "dynamic" ? [b.source] : []));

/** Is there a reason to write today? Returns the label for the run, or null. */
async function dueLabel(a: Automation, now: Date): Promise<{ run: string; label: string } | null> {
  const today = platformDay(now);
  const { minute, weekday } = localParts(now);
  const since = a.lastRunAt ?? a.activatedAt ?? now;
  if (minute < (a.config.hour ?? 9) * 60) return null;
  const once = { run: `auto:${a.key}:${today}`, label: today };
  if (a.trigger === "weekly") return weekday === (a.config.weekday ?? 1) ? once : null;
  if (a.trigger === "monthly") return Number(today.slice(8)) === (a.config.day ?? 1) ? once : null;
  if (a.trigger === "moment") {
    const events = await db.select().from(themeEvents).where(eq(themeEvents.enabled, true));
    const own = ["christmas", "new_year"];
    const hit = events.find((e) => (a.config.events?.length ? a.config.events.includes(e.key ?? "") : !own.includes(e.key ?? "") && e.kind === "theme") && eventDays(e.rule, Number(today.slice(0, 4)))?.from === today);
    return hit ? { run: `auto:${a.key}:${hit.id}:${today}`, label: `${hit.name} ${today}` } : null;
  }
  if (a.trigger === "new_content") {
    const q =
      a.key === "opportunities"
        ? sql`select (exists (select 1 from reward_items where kind = 'opportunity' and active and created_at > ${since}) or exists (select 1 from approved_activities where active and created_at > ${since} and closes_on >= ${today})) as yes`
        : a.key === "competitions"
          ? sql`select exists (select 1 from leaderboard_cycles where status = 'open' and starts_at > ${since}) as yes`
          : sql`select (${a.updatedAt}::timestamptz > coalesce(${a.lastRunAt}::timestamptz, '-infinity')) as yes`;
    return (await db.execute<{ yes: boolean }>(q)).rows[0]?.yes ? once : null;
  }
  return null;
}

/** Welcome letters go out in monthly batches: each new person joins the batch once, ever. */
async function runWelcome(a: Automation, now: Date): Promise<number> {
  const optIn = await getSetting("newsletter.require_opt_in");
  const month = platformDay(now).slice(0, 7);
  return db.transaction(async (tx) => {
    const fresh = await tx.execute<{ id: string }>(sql`select u.id from users u left join newsletter_subscriptions s on s.user_id = u.id where coalesce(s.subscribed, ${!optIn}) and u.created_at > ${a.activatedAt} and u.email_verified_at is not null and u.onboarding_step = 'complete' and u.status = 'active' and u.deactivated_at is null
      and not exists (select 1 from newsletter_recipients r join newsletter_campaigns c on c.id = r.campaign_id where r.user_id = u.id and c.automation_key = 'welcome') limit 500`);
    if (!fresh.rows.length) return 0;
    await makeCampaign(tx, a, `auto:welcome:${month}`, month, now);
    const [c] = await tx.select().from(newsletterCampaigns).where(eq(newsletterCampaigns.runKey, `auto:welcome:${month}`)).for("update");
    if (!c || c.status === "paused" || c.status === "cancelled") return 0;
    if (c.status === "sent") await tx.update(newsletterCampaigns).set({ status: "sending", finishedAt: null }).where(eq(newsletterCampaigns.id, c.id));
    return startCampaign(c.id, tx, fresh.rows.map((r) => r.id));
  });
}

export async function runAutomations(now = new Date()): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const a of await db.select().from(newsletterAutomations).where(eq(newsletterAutomations.status, "active"))) {
    if (a.trigger === "signup") {
      const n = await runWelcome(a, now);
      if (n) {
        out[a.key] = `${n} welcomed`;
        await db.update(newsletterAutomations).set({ lastRunAt: now, lastRunNote: `${n} new people` }).where(eq(newsletterAutomations.key, a.key));
      }
      continue;
    }
    const due = await dueLabel(a, now);
    if (!due) continue;
    // A letter made only of live lists is not sent when every list is empty.
    const dyn = content(a);
    const hasWords = a.blocks.some((b) => b.type === "heading" || b.type === "image" || (b.type === "text" && b.text.length > 60));
    if (dyn.length && !hasWords && !Object.values(await dynamicData(dyn, null)).some((d) => d?.items.length)) continue;
    const made = await db.transaction(async (tx) => {
      const c = await makeCampaign(tx, a, due.run, due.label, now);
      if (c) await tx.update(newsletterAutomations).set({ lastRunAt: now, lastRunNote: due.label.slice(0, 200) }).where(and(eq(newsletterAutomations.key, a.key), eq(newsletterAutomations.status, "active")));
      return !!c;
    });
    if (made) out[a.key] = due.label;
  }
  return out;
}
