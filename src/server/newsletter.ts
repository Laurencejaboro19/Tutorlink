import "server-only";
import { timingSafeEqual } from "node:crypto";
import { and, asc, count, desc, eq, inArray, isNull, sql, type SQL } from "drizzle-orm";
import { db, type Tx } from "@/db";
import { emailSuppressions, newsletterCampaigns, newsletterLinks, newsletterRecipients, newsletterSubscriptions, users } from "@/db/schema";
import { audit } from "@/lib/audit";
import { appBaseUrl } from "@/lib/brand";
import { keyedHash } from "@/lib/crypto";
import { emailProviderConfigured, sendEmail, type OutgoingEmail, type SentEmail } from "@/lib/email";
import { blockUrls, merge, okUrl, renderNewsletter, validateBlocks, type Block, type DynamicKey } from "@/lib/newsletter-blocks";
import { effectivePermissions, type Permission } from "@/lib/permissions";
import { rateLimit } from "@/lib/rate-limit";
import { DomainError } from "@/lib/result";
import { getSetting, getSettings } from "@/lib/settings";
import { requirePermission, type AdminActor } from "./admin";
import { dynamicData, mergeValues } from "./newsletter-content";

/**
 * Newsletters. Promotional email lives here and nowhere else: account, booking and payment
 * messages go through `notify()` and are never affected by an unsubscribe.
 *
 * A campaign is written, approved, scheduled, then turned into one row per person. The
 * 15-minute job sends those rows within a daily limit. Unique indexes on (campaign, person) and
 * (campaign, address) make a second copy impossible, and a row whose outcome is unknown after a
 * crash is marked failed rather than sent again.
 */
export type Campaign = typeof newsletterCampaigns.$inferSelect;

export const SEGMENTS = {
  all: "All registered users",
  students: "Students",
  tutors: "Tutors",
  guardians: "Guardians",
  verified_tutors: "Verified tutors",
  unverified_tutors: "Unverified tutors",
  active: "Active in the last 30 days",
  inactive: "Inactive for 30 days or more",
} as const;
export type Segment = keyof typeof SEGMENTS;
const WHERE: Record<Segment, SQL> = {
  all: sql`true`,
  students: sql`u.is_student`,
  tutors: sql`u.is_tutor`,
  guardians: sql`u.is_guardian`,
  verified_tutors: sql`(u.is_tutor and tl_is_verified(u.id, 'tutor'))`,
  unverified_tutors: sql`(u.is_tutor and not tl_is_verified(u.id, 'tutor'))`,
  active: sql`coalesce(u.last_seen_at, u.created_at) > now() - interval '30 days'`,
  inactive: sql`coalesce(u.last_seen_at, u.created_at) <= now() - interval '30 days'`,
};
const cleanSegments = (list: string[]) => [...new Set(list)].filter((s): s is Segment => s in SEGMENTS);

/** People in any of the groups, once each. `consent` false keeps people who may not be emailed, for counting. */
function audienceSql(segments: Segment[], optIn: boolean, consent = true): SQL {
  const groups = segments.length ? sql.join(segments.map((s) => WHERE[s]), sql` or `) : sql`false`;
  return sql`from users u left join newsletter_subscriptions s on s.user_id = u.id
    where (${groups}) and u.status = 'active' and u.deleted_at is null and u.deactivated_at is null and u.email_verified_at is not null
    ${consent ? sql`and ${optIn ? sql`coalesce(s.subscribed, false)` : sql`coalesce(s.subscribed, true)`} and not exists (select 1 from email_suppressions x where x.email = lower(u.email))` : sql``}`;
}

export async function estimateAudience(list: string[]) {
  const segments = cleanSegments(list);
  const optIn = await getSetting("newsletter.require_opt_in");
  const [a, b] = await Promise.all([db.execute<{ n: number }>(sql`select count(*)::int as n ${audienceSql(segments, optIn, false)}`), db.execute<{ n: number }>(sql`select count(distinct lower(u.email))::int as n ${audienceSql(segments, optIn)}`)]);
  return { matching: a.rows[0].n, willReceive: b.rows[0].n, optIn };
}

/* ------------------------------------------------------------------ */
/* Consent                                                             */
/* ------------------------------------------------------------------ */

export async function setNewsletterConsent(userId: string, subscribed: boolean, source: string, exec: Tx | typeof db = db) {
  const row = { subscribed, source, changedAt: new Date() };
  await exec.insert(newsletterSubscriptions).values({ userId, ...row }).onConflictDoUpdate({ target: newsletterSubscriptions.userId, set: row });
}
export const newsletterConsent = async (userId: string) => (await db.query.newsletterSubscriptions.findFirst({ where: eq(newsletterSubscriptions.userId, userId) }))?.subscribed ?? null;

/** Links in an email carry the recipient row and a signature, never an address or an account id. */
const mac = (recipientId: string) => keyedHash("newsletter", recipientId).slice(0, 24);
export const newsToken = (recipientId: string) => `${recipientId}.${mac(recipientId)}`;
export function readToken(token: string): string | null {
  const [id, sig, extra] = token.split(".");
  if (extra !== undefined || !/^[0-9a-f-]{36}$/.test(id ?? "") || sig?.length !== 24) return null;
  return timingSafeEqual(Buffer.from(sig), Buffer.from(mac(id))) ? id : null;
}

export async function unsubscribe(token: string, how: "email_link" | "one_click"): Promise<boolean> {
  const id = readToken(token);
  const r = id && (await db.query.newsletterRecipients.findFirst({ where: eq(newsletterRecipients.id, id) }));
  if (!r) return false;
  await setNewsletterConsent(r.userId, false, how);
  await db.update(newsletterRecipients).set({ unsubscribedAt: sql`coalesce(${newsletterRecipients.unsubscribedAt}, now())` }).where(eq(newsletterRecipients.id, r.id));
  return true;
}
export async function resubscribe(token: string): Promise<boolean> {
  const id = readToken(token);
  const r = id && (await db.query.newsletterRecipients.findFirst({ where: eq(newsletterRecipients.id, id) }));
  if (!r) return false;
  await setNewsletterConsent(r.userId, true, "email_link");
  return true;
}

export async function recordOpen(token: string) {
  const id = readToken(token);
  if (id) await db.update(newsletterRecipients).set({ openedAt: sql`coalesce(${newsletterRecipients.openedAt}, now())` }).where(eq(newsletterRecipients.id, id));
}

/** Where a click goes. Only an address stored for that person's own campaign, so it cannot be turned into an open redirect. */
export async function recordClick(token: string, linkId: number): Promise<string | null> {
  const id = readToken(token);
  if (!id || !Number.isInteger(linkId) || linkId < 1 || linkId > 2_000_000_000) return null;
  const [row] = await db.select({ url: newsletterLinks.url }).from(newsletterRecipients).innerJoin(newsletterLinks, and(eq(newsletterLinks.campaignId, newsletterRecipients.campaignId), eq(newsletterLinks.id, linkId))).where(eq(newsletterRecipients.id, id));
  if (!row || !okUrl(row.url)) return null;
  await Promise.all([db.update(newsletterLinks).set({ clicks: sql`${newsletterLinks.clicks} + 1` }).where(eq(newsletterLinks.id, linkId)), db.update(newsletterRecipients).set({ clickedAt: sql`coalesce(${newsletterRecipients.clickedAt}, now())`, openedAt: sql`coalesce(${newsletterRecipients.openedAt}, now())` }).where(eq(newsletterRecipients.id, id))]);
  return row.url.startsWith("/") ? appBaseUrl() + row.url : row.url;
}

/* ------------------------------------------------------------------ */
/* Writing and approval                                                */
/* ------------------------------------------------------------------ */

export type CampaignInput = { name: string; subject: string; preheader: string; blocks: Block[]; audience: string[]; alsoNotify: boolean };
const has = (a: AdminActor, p: Permission) => (a.permissions ?? effectivePermissions(a.adminRole)).has(p);
const EDITABLE = ["draft", "in_review", "approved"];

export function checkCampaign(d: CampaignInput) {
  if (!d.subject.trim()) throw new DomainError("Write a subject.");
  const bad = validateBlocks(d.blocks);
  if (bad) throw new DomainError(bad);
  if (!cleanSegments(d.audience).length) throw new DomainError("Choose at least one group of readers.");
}

export async function saveCampaign(actor: AdminActor, id: string | null, d: CampaignInput): Promise<Campaign> {
  const role = requirePermission(actor, id ? "newsletter.edit" : "newsletter.create");
  checkCampaign(d);
  return db.transaction(async (tx) => {
    const before = id ? (await tx.select().from(newsletterCampaigns).where(eq(newsletterCampaigns.id, id)).for("update"))[0] : null;
    if (id && !before) throw new DomainError("Newsletter not found.");
    if (before && !EDITABLE.includes(before.status)) throw new DomainError("This newsletter can no longer be edited. Pause or copy it instead.");
    const audience = cleanSegments(d.audience);
    if (before && !has(actor, "newsletter.audience") && [...before.audience].sort().join() !== [...audience].sort().join()) throw new DomainError("You need the audience permission to change who gets this.");
    // Any change after approval needs a fresh approval, or the approval would mean nothing.
    const values = { name: d.name.trim() || d.subject.trim().slice(0, 120), subject: d.subject.trim(), preheader: d.preheader.trim(), blocks: d.blocks, audience, alsoNotify: d.alsoNotify, status: "draft" as const, approvedBy: null, approvedAt: null, updatedBy: actor.id, updatedAt: new Date() };
    const [row] = before ? await tx.update(newsletterCampaigns).set(values).where(eq(newsletterCampaigns.id, before.id)).returning() : await tx.insert(newsletterCampaigns).values({ ...values, createdBy: actor.id }).returning();
    await audit({ actorId: actor.id, actorRole: role, action: before ? "newsletter.edit" : "newsletter.create", targetType: "newsletter", targetId: row.id, after: { subject: row.subject, audience } }, tx);
    return row;
  });
}

async function move(actor: AdminActor, id: string, perm: Permission, action: string, from: Campaign["status"][], change: (c: Campaign, tx: Tx) => Partial<Campaign> | Promise<Partial<Campaign>>) {
  const role = requirePermission(actor, perm);
  return db.transaction(async (tx) => {
    const [c] = await tx.select().from(newsletterCampaigns).where(eq(newsletterCampaigns.id, id)).for("update");
    if (!c) throw new DomainError("Newsletter not found.");
    if (!from.includes(c.status)) throw new DomainError(`That is not possible while the newsletter is ${STATUS_LABEL[c.status].toLowerCase()}.`);
    const [row] = await tx.update(newsletterCampaigns).set({ ...(await change(c, tx)), updatedAt: new Date() }).where(eq(newsletterCampaigns.id, id)).returning();
    await audit({ actorId: actor.id, actorRole: role, action, targetType: "newsletter", targetId: id, before: { status: c.status }, after: { status: row.status, scheduledAt: row.scheduledAt } }, tx);
    return row;
  });
}

export const STATUS_LABEL: Record<Campaign["status"], string> = { draft: "Draft", in_review: "Waiting for approval", approved: "Approved", scheduled: "Scheduled", sending: "Sending", paused: "Paused", sent: "Sent", cancelled: "Cancelled" };

export const submitCampaign = (actor: AdminActor, id: string) => move(actor, id, "newsletter.edit", "newsletter.submit", ["draft"], (c) => (checkCampaign(c), { status: "in_review", submittedBy: actor.id, reviewNote: null }));

/** Approval is by someone other than the writer, except that the Super Admin may approve their own. */
export const reviewCampaign = (actor: AdminActor, id: string, ok: boolean, note: string) =>
  move(actor, id, "newsletter.approve", ok ? "newsletter.approve" : "newsletter.return", ok ? ["draft", "in_review"] : ["in_review", "approved"], (c) => {
    if (ok) checkCampaign(c);
    if (ok && actor.adminRole !== "super" && [c.createdBy, c.updatedBy, c.submittedBy].includes(actor.id)) throw new DomainError("Someone else has to approve a newsletter you wrote.");
    if (!ok && !note.trim()) throw new DomainError("Say what should change.");
    return ok ? { status: "approved", approvedBy: actor.id, approvedAt: new Date(), reviewNote: null } : { status: "draft", approvedBy: null, approvedAt: null, reviewNote: note.trim().slice(0, 300) };
  });

/** Schedule for later, or send now by leaving the time out. */
export async function scheduleCampaign(actor: AdminActor, id: string, at: Date | null) {
  const needsApproval = actor.adminRole !== "super" && (await getSetting("newsletter.require_approval"));
  if (at && at.getTime() < Date.now() + 60_000) throw new DomainError("Choose a time in the future, or send now.");
  if (at && at.getTime() > Date.now() + 366 * 86_400_000) throw new DomainError("Schedule within the next year.");
  return move(actor, id, at ? "newsletter.schedule" : "newsletter.send", at ? "newsletter.schedule" : "newsletter.send", ["draft", "in_review", "approved", "scheduled"], (c) => {
    checkCampaign(c);
    if (needsApproval && !c.approvedBy) throw new DomainError("This newsletter needs approval before it can go out.");
    return { status: "scheduled", scheduledAt: at ?? new Date(), ...(c.approvedBy ? {} : { approvedBy: actor.id, approvedAt: new Date() }) };
  });
}
export const pauseCampaign = (actor: AdminActor, id: string) => move(actor, id, "newsletter.send", "newsletter.pause", ["scheduled", "sending"], () => ({ status: "paused" }));
export const resumeCampaign = (actor: AdminActor, id: string) => move(actor, id, "newsletter.send", "newsletter.resume", ["paused"], (c) => ({ status: c.startedAt ? "sending" : "scheduled", scheduledAt: c.scheduledAt ?? new Date() }));
export const cancelCampaign = (actor: AdminActor, id: string) =>
  move(actor, id, "newsletter.send", "newsletter.cancel", ["draft", "in_review", "approved", "scheduled", "sending", "paused"], async (c, tx) => {
    await tx.update(newsletterRecipients).set({ status: "skipped", error: "Newsletter cancelled" }).where(and(eq(newsletterRecipients.campaignId, c.id), eq(newsletterRecipients.status, "queued")));
    return { status: "cancelled", finishedAt: new Date() };
  });

export async function copyCampaign(actor: AdminActor, id: string) {
  const c = await getCampaign(id);
  if (!c) throw new DomainError("Newsletter not found.");
  return saveCampaign(actor, null, { name: `${c.name} (copy)`.slice(0, 120), subject: c.subject, preheader: c.preheader, blocks: c.blocks, audience: c.audience, alsoNotify: c.alsoNotify });
}

export const getCampaign = (id: string) => db.query.newsletterCampaigns.findFirst({ where: eq(newsletterCampaigns.id, id) });

/* ------------------------------------------------------------------ */
/* Sending                                                             */
/* ------------------------------------------------------------------ */

export type Sender = (m: OutgoingEmail) => Promise<SentEmail>;
const sources = (blocks: Block[]) => blocks.flatMap((b) => (b.type === "dynamic" ? [b.source] : [])) as DynamicKey[];

async function compose(c: Pick<Campaign, "subject" | "preheader" | "blocks">, userId: string, token: string | null, links: Map<string, number>) {
  const [values, dynamic] = await Promise.all([mergeValues(userId), dynamicData(sources(c.blocks), userId)]);
  const base = appBaseUrl();
  return renderNewsletter({ ...c, values, dynamic, baseUrl: base, link: token ? (u) => (links.has(u) && !u.startsWith("mailto:") ? `/n/c/${token}/${links.get(u)}` : u) : undefined, unsubscribeUrl: token ? `${base}/unsubscribe/${token}` : `${base}/settings/notifications#newsletter`, openUrl: token ? `${base}/n/o/${token}` : undefined });
}

/** A test copy, only ever to the address of the staff member who asks for it. */
export async function sendTest(actor: AdminActor, id: string, send: Sender = sendEmail) {
  requirePermission(actor, "newsletter.create");
  const c = await getCampaign(id);
  const me = await db.query.users.findFirst({ where: eq(users.id, actor.id), columns: { email: true } });
  if (!c || !me) throw new DomainError("Newsletter not found.");
  checkCampaign(c);
  if (!(await rateLimit(`newsletter-test:${actor.id}`, 10, 3600))) throw new DomainError("That is a lot of tests. Please wait an hour.");
  const m = await compose(c, actor.id, null, new Map());
  const r = await send({ to: me.email, subject: `[Test] ${m.subject}`, html: m.html, text: m.text });
  if (!r.delivered) throw new DomainError(emailProviderConfigured() ? "The test email could not be sent. Check the email settings." : "Email is not set up on this site yet.");
}

/** Turns a due campaign into one queued row per person. Safe to run twice. */
export async function startCampaign(id: string, tx: Tx, userIds?: string[]): Promise<number> {
  const [c] = await tx.select().from(newsletterCampaigns).where(eq(newsletterCampaigns.id, id)).for("update");
  if (!c || !["scheduled", "sending"].includes(c.status)) return 0;
  const optIn = await getSetting("newsletter.require_opt_in");
  const urls = blockUrls(c.blocks).filter((u) => !u.startsWith("mailto:"));
  if (urls.length) await tx.insert(newsletterLinks).values(urls.map((url) => ({ campaignId: id, url }))).onConflictDoNothing();
  const only = userIds ? sql`and u.id in (${sql.join(userIds.map((x) => sql`${x}::uuid`), sql`, `)})` : sql``;
  const segs = cleanSegments(c.audience);
  const added = await tx.execute(sql`insert into newsletter_recipients (campaign_id, user_id, email) select distinct on (lower(u.email)) ${id}::uuid, u.id, u.email ${audienceSql(segs, optIn)} ${only} order by lower(u.email), u.created_at on conflict do nothing`);
  if (c.alsoNotify && !c.startedAt) {
    // In the app for everyone in the groups, and by push where their own settings allow it.
    await tx.execute(sql`insert into notifications (user_id, type, title, body, href, dedupe_key, delivery, delivered_at, email_status, email_error, push_status)
      select u.id, 'opportunity.new', ${merge(c.subject, { first_name: "", streak: "", credits: "" }).replace(/\s+([,.!?])/g, "$1").trim()}, ${c.preheader || "Open the app to read more."}, ${urls.find((u) => u.startsWith("/")) ?? "/notifications"}, ${`news:${id}:`} || u.id::text, 'in_app', now(), 'skipped', 'Sent as a newsletter.', case when exists (select 1 from push_subscriptions p where p.user_id = u.id) then 'queued'::email_status end
      ${audienceSql(segs, false, false)} ${only} on conflict (dedupe_key) do nothing`);
  }
  const total = await tx.$count(newsletterRecipients, eq(newsletterRecipients.campaignId, id));
  await tx.update(newsletterCampaigns).set({ status: "sending", startedAt: c.startedAt ?? new Date(), recipientCount: total, updatedAt: new Date() }).where(eq(newsletterCampaigns.id, id));
  return added.rowCount ?? 0;
}

export async function startDueCampaigns(now = new Date()): Promise<number> {
  const due = await db.select({ id: newsletterCampaigns.id }).from(newsletterCampaigns).where(and(eq(newsletterCampaigns.status, "scheduled"), sql`${newsletterCampaigns.scheduledAt} <= ${now}`)).orderBy(asc(newsletterCampaigns.scheduledAt)).limit(10);
  for (const { id } of due) await db.transaction((tx) => startCampaign(id, tx));
  return due.length;
}

/** A refusal that will not change on a second try. */
const isHardBounce = (e: string) => /\b5\.1\.[0-9]+\b|\b550\b|\b553\b|user unknown|no such user|mailbox (not found|unavailable)|does not exist|invalid recipient/i.test(e);
const MAX_TRIES = 3;

export async function suppress(email: string, reason: "bounce" | "complaint" | "manual", detail: string, by: string | null = null) {
  await db.insert(emailSuppressions).values({ email: email.trim().toLowerCase(), reason, detail: detail.slice(0, 300), createdBy: by }).onConflictDoNothing();
}

export type NewsFlush = { sent: number; failed: number; retry: number; skipped: number; note?: string };

export async function flushNewsletters({ now = new Date(), send = sendEmail, configured = emailProviderConfigured() }: { now?: Date; send?: Sender; configured?: boolean } = {}): Promise<NewsFlush> {
  const out: NewsFlush = { sent: 0, failed: 0, retry: 0, skipped: 0 };
  // Rows left "sending" by a run that died: we cannot know if they went, so they are not repeated.
  await db.execute(sql`update newsletter_recipients set status = 'failed', error = 'The job stopped while sending. Not repeated, to avoid a second copy.' where status = 'sending' and next_attempt_at < ${now}::timestamptz - interval '1 hour'`);
  if (configured) {
    const s = await getSettings(["newsletter.daily_cap", "newsletter.per_run", "newsletter.require_opt_in"]);
    const [{ n }] = await db.select({ n: count() }).from(newsletterRecipients).where(sql`${newsletterRecipients.sentAt} > ${now}::timestamptz - interval '24 hours'`);
    const room = Math.min(s["newsletter.per_run"], s["newsletter.daily_cap"] - n, 200);
    if (room <= 0) out.note = "Daily limit reached. The rest goes out later.";
    else {
      const { rows } = await db.execute<{ id: string; campaign_id: string; user_id: string; email: string; attempts: number; ok: boolean }>(sql`
        update newsletter_recipients r set status = 'sending', attempts = r.attempts + 1, next_attempt_at = ${now}
        from (select r2.id from newsletter_recipients r2 join newsletter_campaigns c on c.id = r2.campaign_id where c.status = 'sending' and r2.status = 'queued' and r2.next_attempt_at <= ${now} order by c.started_at, r2.next_attempt_at limit ${room} for update of r2 skip locked) d
        where r.id = d.id
        returning r.id, r.campaign_id, r.user_id, r.email, r.attempts,
          (exists (select 1 from users u left join newsletter_subscriptions s on s.user_id = u.id where u.id = r.user_id and u.status = 'active' and u.deleted_at is null and u.deactivated_at is null and coalesce(s.subscribed, ${!s["newsletter.require_opt_in"]}))
            and not exists (select 1 from email_suppressions x where x.email = lower(r.email))) as ok`);
      const ids = [...new Set(rows.map((r) => r.campaign_id))];
      const campaigns = new Map(ids.length ? (await db.select().from(newsletterCampaigns).where(inArray(newsletterCampaigns.id, ids))).map((c) => [c.id, c]) : []);
      const links = ids.length ? await db.select().from(newsletterLinks).where(inArray(newsletterLinks.campaignId, ids)) : [];
      for (const r of rows) {
        const set = (v: Partial<typeof newsletterRecipients.$inferInsert>) => db.update(newsletterRecipients).set(v).where(eq(newsletterRecipients.id, r.id));
        if (!r.ok) {
          await set({ status: "skipped", error: "Unsubscribed, blocked or closed since it was queued." });
          out.skipped++;
          continue;
        }
        const token = newsToken(r.id);
        let res: SentEmail;
        try {
          const m = await compose(campaigns.get(r.campaign_id)!, r.user_id, token, new Map(links.filter((l) => l.campaignId === r.campaign_id).map((l) => [l.url, l.id])));
          res = await send({ to: r.email, subject: m.subject, html: m.html, text: m.text, bulk: true, headers: { "List-Unsubscribe": `<${appBaseUrl()}/n/u/${token}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click", Precedence: "bulk" } });
        } catch (e) {
          res = { delivered: false, error: e instanceof Error ? e.message : "Unknown error" };
        }
        const error = (res.error ?? "The mail service did not confirm it.").slice(0, 300);
        if (res.delivered) {
          await set({ status: "sent", sentAt: now, providerId: res.id?.slice(0, 120) ?? null, error: null });
          out.sent++;
        } else if (isHardBounce(error)) {
          await set({ status: "bounced", error });
          await suppress(r.email, "bounce", error);
          out.failed++;
        } else if (r.attempts >= MAX_TRIES) {
          await set({ status: "failed", error });
          out.failed++;
        } else {
          await set({ status: "queued", error, nextAttemptAt: new Date(now.getTime() + r.attempts * 30 * 60_000) });
          out.retry++;
        }
      }
    }
  } else out.note = "Email is not set up on this site.";
  await db.execute(sql`update newsletter_campaigns c set status = 'sent', finished_at = ${now}, updated_at = ${now} where c.status = 'sending' and not exists (select 1 from newsletter_recipients r where r.campaign_id = c.id and r.status in ('queued', 'sending'))`);
  return out;
}

/** The receiving mail server accepted it. Never turns a bounce that was already reported back into a delivery. */
export async function recordDelivered(providerId: string) {
  await db.update(newsletterRecipients).set({ deliveredAt: new Date() }).where(and(eq(newsletterRecipients.providerId, providerId), eq(newsletterRecipients.status, "sent"), isNull(newsletterRecipients.deliveredAt)));
}

/** Bounce and complaint reports from the mail service, matched by its message id or the address. */
export async function recordProviderEvent(e: { type: "bounced" | "complained"; providerId: string | null; email: string | null; detail: string }) {
  const row = e.providerId ? await db.query.newsletterRecipients.findFirst({ where: eq(newsletterRecipients.providerId, e.providerId) }) : null;
  const email = row?.email ?? e.email;
  if (!email) return false;
  if (row) await db.update(newsletterRecipients).set({ status: e.type, error: e.detail.slice(0, 300) }).where(eq(newsletterRecipients.id, row.id));
  await suppress(email, e.type === "bounced" ? "bounce" : "complaint", e.detail);
  if (e.type === "complained" && row) await setNewsletterConsent(row.userId, false, "complaint");
  return true;
}

/* ------------------------------------------------------------------ */
/* Reading                                                             */
/* ------------------------------------------------------------------ */

const statsSelect = {
  total: count(),
  sent: sql<number>`count(*) filter (where ${newsletterRecipients.sentAt} is not null and ${newsletterRecipients.status} not in ('bounced', 'complained'))::int`,
  failed: sql<number>`count(*) filter (where ${newsletterRecipients.status} in ('failed', 'bounced'))::int`,
  delivered: sql<number>`count(*) filter (where ${newsletterRecipients.deliveredAt} is not null and ${newsletterRecipients.status} not in ('bounced', 'complained'))::int`,
  waiting: sql<number>`count(*) filter (where ${newsletterRecipients.status} in ('queued', 'sending'))::int`,
  skipped: sql<number>`count(*) filter (where ${newsletterRecipients.status} = 'skipped')::int`,
  opened: sql<number>`count(${newsletterRecipients.openedAt})::int`,
  clicked: sql<number>`count(${newsletterRecipients.clickedAt})::int`,
  unsubscribed: sql<number>`count(${newsletterRecipients.unsubscribedAt})::int`,
  complained: sql<number>`count(*) filter (where ${newsletterRecipients.status} = 'complained')::int`,
};

export async function campaignResults(id: string) {
  const [[stats], links, problems] = await Promise.all([
    db.select(statsSelect).from(newsletterRecipients).where(eq(newsletterRecipients.campaignId, id)),
    db.select().from(newsletterLinks).where(eq(newsletterLinks.campaignId, id)).orderBy(desc(newsletterLinks.clicks)),
    db.select({ email: newsletterRecipients.email, status: newsletterRecipients.status, error: newsletterRecipients.error, attempts: newsletterRecipients.attempts }).from(newsletterRecipients).where(and(eq(newsletterRecipients.campaignId, id), inArray(newsletterRecipients.status, ["failed", "bounced", "complained"]))).limit(100),
  ]);
  return { stats, links, problems };
}

export async function listCampaigns(view: "current" | "archive") {
  const st: Campaign["status"][] = view === "archive" ? ["sent", "cancelled"] : ["draft", "in_review", "approved", "scheduled", "sending", "paused"];
  const rows = await db.select().from(newsletterCampaigns).where(inArray(newsletterCampaigns.status, st)).orderBy(desc(sql`coalesce(${newsletterCampaigns.finishedAt}, ${newsletterCampaigns.updatedAt})`)).limit(200);
  const stats = rows.length ? await db.select({ id: newsletterRecipients.campaignId, ...statsSelect }).from(newsletterRecipients).where(inArray(newsletterRecipients.campaignId, rows.map((r) => r.id))).groupBy(newsletterRecipients.campaignId) : [];
  return rows.map((c) => ({ c, s: stats.find((x) => x.id === c.id) ?? null }));
}

export async function deliveryOverview() {
  const [[last30], [today], blocked, [subs]] = await Promise.all([
    db.select(statsSelect).from(newsletterRecipients).where(sql`coalesce(${newsletterRecipients.sentAt}, ${newsletterRecipients.nextAttemptAt}) > now() - interval '30 days'`),
    db.select({ n: count() }).from(newsletterRecipients).where(sql`${newsletterRecipients.sentAt} > now() - interval '24 hours'`),
    db.select().from(emailSuppressions).orderBy(desc(emailSuppressions.createdAt)).limit(200),
    db.select({ yes: sql<number>`count(*) filter (where ${newsletterSubscriptions.subscribed})::int`, no: sql<number>`count(*) filter (where not ${newsletterSubscriptions.subscribed})::int` }).from(newsletterSubscriptions),
  ]);
  return { last30, today: today.n, blocked, subs };
}

export async function blockAddress(actor: AdminActor, email: string, note: string) {
  const role = requirePermission(actor, "newsletter.audience");
  await suppress(email, "manual", note, actor.id);
  await audit({ actorId: actor.id, actorRole: role, action: "newsletter.block_address", targetType: "email", after: { note } });
}
export async function unblockAddress(actor: AdminActor, email: string) {
  const role = requirePermission(actor, "newsletter.audience");
  await db.delete(emailSuppressions).where(eq(emailSuppressions.email, email.toLowerCase()));
  await audit({ actorId: actor.id, actorRole: role, action: "newsletter.unblock_address", targetType: "email" });
}
