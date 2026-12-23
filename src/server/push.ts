import "server-only";
import { and, eq, gte, inArray, sql } from "drizzle-orm";
import * as webpush from "web-push";
import { db } from "@/db";
import { notifications, platformSettings, pushSubscriptions, users } from "@/db/schema";
import { decryptSecret, encryptSecret } from "@/lib/crypto";
import { appBaseUrl } from "@/lib/brand";
import { pushEnabledFor } from "@/lib/notification-prefs";
import { rateLimit } from "@/lib/rate-limit";
import { DomainError } from "@/lib/result";

/**
 * Web push (Android, desktop, and iPhone when installed to the Home Screen).
 *
 * The site's own key pair is generated once and kept in platform_settings with the private half
 * encrypted, so no outside account is needed. `notify()` marks a row `queued`; this module sends
 * it from the 15-minute job and drops devices that the push service says are gone.
 */

const KEY = "push.vapid";
type Vapid = { publicKey: string; privateKey: string };
let cached: Vapid | null = null;

export async function vapidKeys(): Promise<Vapid> {
  if (cached) return cached;
  const read = async () => (await db.query.platformSettings.findFirst({ where: eq(platformSettings.key, KEY) }))?.value as { publicKey: string; privateEnc: string } | undefined;
  let row = await read();
  if (!row) {
    const k = webpush.generateVAPIDKeys();
    await db.insert(platformSettings).values({ key: KEY, value: { publicKey: k.publicKey, privateEnc: encryptSecret(k.privateKey) }, description: "Push notification keys (generated)" }).onConflictDoNothing();
    row = (await read())!;
  }
  cached = { publicKey: row.publicKey, privateKey: decryptSecret(row.privateEnc) };
  return cached;
}

/** Only the browsers' own push services. Anything else could make the server call an address of someone's choosing. */
export function isPushEndpoint(url: string): boolean {
  try {
    const u = new URL(url);
    if (u.protocol !== "https:" || u.port || u.username) return false;
    return u.hostname === "fcm.googleapis.com" || /^(.+\.)?push\.services\.mozilla\.com$/.test(u.hostname) || /\.notify\.windows\.com$/.test(u.hostname) || /\.push\.apple\.com$/.test(u.hostname);
  } catch {
    return false;
  }
}

export async function subscribePush(userId: string, sub: { endpoint: string; p256dh: string; auth: string; device?: string | null }) {
  if (!isPushEndpoint(sub.endpoint) || sub.endpoint.length > 1000 || !/^[\w-]{40,120}={0,2}$/.test(sub.p256dh) || !/^[\w-]{10,60}={0,2}$/.test(sub.auth)) throw new DomainError("This browser's push service is not supported.");
  if (!(await rateLimit(`push-sub:${userId}`, 20, 3600))) throw new DomainError("Please try again later.");
  const values = { userId, p256dh: sub.p256dh, auth: sub.auth, device: sub.device?.slice(0, 120) ?? null, failures: 0 };
  // A shared phone belongs to whoever turned it on last.
  await db.insert(pushSubscriptions).values({ ...values, endpoint: sub.endpoint }).onConflictDoUpdate({ target: pushSubscriptions.endpoint, set: values });
}

export async function unsubscribePush(userId: string, endpoint: string) {
  await db.delete(pushSubscriptions).where(and(eq(pushSubscriptions.userId, userId), eq(pushSubscriptions.endpoint, endpoint)));
}

export const deviceCount = (userId: string) => db.$count(pushSubscriptions, eq(pushSubscriptions.userId, userId));

export type PushSender = (sub: { endpoint: string; keys: { p256dh: string; auth: string } }, payload: string) => Promise<void>;

const sendReal: PushSender = async (sub, payload) => {
  const k = await vapidKeys();
  await webpush.sendNotification(sub, payload, { TTL: 6 * 3600, timeout: 8000, vapidDetails: { subject: appBaseUrl().startsWith("https") ? appBaseUrl() : "https://tutorlink.invalid", publicKey: k.publicKey, privateKey: k.privateKey } });
};

/** Send queued pushes. Old ones are dropped: a reminder from yesterday helps nobody. */
export async function flushPushQueue({ limit = 200, send = sendReal }: { limit?: number; send?: PushSender } = {}): Promise<{ sent: number; failed: number; skipped: number }> {
  const out = { sent: 0, failed: 0, skipped: 0 };
  await db.update(notifications).set({ pushStatus: "skipped" }).where(and(eq(notifications.pushStatus, "queued"), sql`${notifications.createdAt} < now() - interval '12 hours'`));
  const { rows } = await db.execute<{ id: string; user_id: string; type: string; title: string; body: string; href: string | null }>(sql`
    update notifications n set push_attempts = n.push_attempts + 1
    from (select id from notifications where push_status = 'queued' and push_attempts < 3 order by created_at limit ${Math.min(limit, 500)} for update skip locked) d
    where n.id = d.id returning n.id, n.user_id, n.type, n.title, n.body, n.href`);
  if (!rows.length) return out;
  const ids = [...new Set(rows.map((r) => r.user_id))];
  const [subs, people] = await Promise.all([db.select().from(pushSubscriptions).where(inArray(pushSubscriptions.userId, ids)), db.select({ id: users.id, pushPrefs: users.pushPrefs, status: users.status }).from(users).where(inArray(users.id, ids))]);
  const person = new Map(people.map((p) => [p.id, p]));
  const work = rows.map((n) => async () => {
    const mine = subs.filter((s) => s.userId === n.user_id);
    const p = person.get(n.user_id);
    if (!mine.length || !p || p.status !== "active" || !pushEnabledFor(p, n.type)) {
      await db.update(notifications).set({ pushStatus: "skipped" }).where(eq(notifications.id, n.id));
      out.skipped++;
      return;
    }
    const payload = JSON.stringify({ title: n.title, body: n.body.slice(0, 300), url: n.href ?? "/notifications", tag: n.type.startsWith("streak.") ? "streak" : n.id });
    let ok = false;
    for (const s of mine) {
      try {
        await send({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload);
        ok = true;
        await db.update(pushSubscriptions).set({ lastOkAt: new Date(), failures: 0 }).where(eq(pushSubscriptions.id, s.id));
      } catch (e) {
        const code = (e as { statusCode?: number })?.statusCode;
        if (code === 404 || code === 410 || s.failures >= 9) await db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, s.id));
        else await db.update(pushSubscriptions).set({ failures: s.failures + 1 }).where(eq(pushSubscriptions.id, s.id));
      }
    }
    await db.update(notifications).set(ok ? { pushStatus: "sent", pushedAt: new Date() } : { pushStatus: sql`case when ${notifications.pushAttempts} >= 3 then 'failed'::email_status else 'queued'::email_status end` }).where(eq(notifications.id, n.id));
    if (ok) out.sent++;
    else out.failed++;
  });
  for (let i = 0; i < work.length; i += 10) await Promise.all(work.slice(i, i + 10).map((f) => f()));
  return out;
}

export async function pushStats(days = 7) {
  const since = new Date(Date.now() - days * 86_400_000);
  const [r] = await db
    .select({ sent: sql<number>`count(*) filter (where ${notifications.pushStatus} = 'sent')::int`, failed: sql<number>`count(*) filter (where ${notifications.pushStatus} = 'failed')::int`, queued: sql<number>`count(*) filter (where ${notifications.pushStatus} = 'queued')::int` })
    .from(notifications)
    .where(gte(notifications.createdAt, since));
  return { ...r, devices: await db.$count(pushSubscriptions) };
}
