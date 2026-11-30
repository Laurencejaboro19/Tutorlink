import "server-only";
import { and, count, eq, gte, sql } from "drizzle-orm";
import { db } from "@/db";
import { notifications } from "@/db/schema";
import { emailProviderConfigured, sendEmail } from "@/lib/email";
import { renderNotificationEmail } from "@/lib/email-templates";
import { categoryForType, emailEnabledFor } from "@/lib/notification-prefs";

/**
 * Email worker for the notification fan-out.
 *
 * `notify()` only marks a notification `queued`; this is what actually sends, outside any
 * business transaction. Rows are claimed oldest-first with `FOR UPDATE SKIP LOCKED`, and
 * the claim statement bumps `email_attempts` in the same statement, which doubles as the
 * backoff cursor: the next attempt for a row is only due at
 * `email_queued_at + BACKOFF_MINUTES[attempts]`. Two workers therefore never send the same
 * row twice — either the second one skips the locked row, or it sees the bumped attempt
 * count and the row is not due yet.
 *
 * Retries stop after MAX_ATTEMPTS. When no provider is configured nothing is attempted at
 * all: due rows are marked `skipped` with the reason (and their attempt count untouched),
 * so an unconfigured deployment never builds a backlog of failures that never happened.
 */

export const MAX_ATTEMPTS = 4;
/** Delay before attempt n+1, indexed by attempts already made: now, +5m, +20m, +60m. */
export const BACKOFF_MINUTES = [0, 5, 20, 60] as const;

const NOT_CONFIGURED = "Email provider is not configured on this deployment.";

export type FlushResult = {
  claimed: number;
  sent: number;
  failed: number;
  skipped: number;
  /** False when no SMTP/Resend provider is configured: nothing was attempted. */
  providerConfigured: boolean;
  note?: string;
};

type ClaimedRow = {
  id: string;
  type: string;
  title: string;
  body: string;
  href: string | null;
  attempts: number;
  email: string;
  fullName: string;
  displayName: string | null;
  emailPrefs: Record<string, boolean> | null;
  deletedAt: Date | null;
};

/**
 * `email_queued_at + backoff(attempts)`: when the next attempt for a row falls due.
 * The minutes are compile-time constants, so they are inlined rather than bound.
 */
const backoffInterval = sql.raw(
  `make_interval(mins => (array[${BACKOFF_MINUTES.join(", ")}]::int[])[least(c.email_attempts, ${BACKOFF_MINUTES.length - 1}) + 1])`,
);

/**
 * Sends up to `limit` queued notification emails.
 * `now` exists so tests can advance past the retry backoff without waiting.
 */
export async function flushEmailQueue({ limit = 50, now = new Date() }: { limit?: number; now?: Date } = {}): Promise<FlushResult> {
  const take = Math.max(1, Math.min(limit, 200));

  if (!emailProviderConfigured()) {
    const skipped = await skipUnconfigured(take, now);
    return { claimed: skipped, sent: 0, failed: 0, skipped, providerConfigured: false, note: NOT_CONFIGURED };
  }

  const rows = await claim(take, now);
  let sent = 0;
  let failed = 0;
  let skipped = 0;

  for (const row of rows) {
    const category = categoryForType(row.type);
    // Re-check at send time: the type map or the user's preferences may have changed
    // since the row was queued, and the preference must win.
    if (!category) {
      await markSkipped(row.id, "Notification type is in-app only.");
      skipped++;
      continue;
    }
    if (row.deletedAt) {
      await markSkipped(row.id, "Recipient account was deleted.");
      skipped++;
      continue;
    }
    if (!emailEnabledFor({ emailPrefs: row.emailPrefs }, row.type)) {
      await markSkipped(row.id, "Recipient turned this category off.");
      skipped++;
      continue;
    }

    const { subject, html, text } = renderNotificationEmail({
      user: { fullName: row.fullName, displayName: row.displayName, email: row.email },
      title: row.title,
      body: row.body,
      href: row.href,
      category,
    });

    let result: { delivered: boolean; error?: string };
    try {
      result = await sendEmail({ to: row.email, subject, html, text });
    } catch (e) {
      result = { delivered: false, error: e instanceof Error ? e.message : String(e) };
    }

    if (result.delivered) {
      await db
        .update(notifications)
        .set({ emailStatus: "sent", emailSentAt: new Date(), emailError: null })
        .where(eq(notifications.id, row.id));
      sent++;
    } else {
      const attempts = row.attempts;
      const error = (result.error ?? "Delivery was not confirmed by the provider.").slice(0, 500);
      await db
        .update(notifications)
        .set({
          emailStatus: "failed",
          emailError: attempts >= MAX_ATTEMPTS ? `${error} (gave up after ${attempts} attempts)` : `${error} (attempt ${attempts} of ${MAX_ATTEMPTS})`,
        })
        .where(eq(notifications.id, row.id));
      failed++;
    }
  }

  return { claimed: rows.length, sent, failed, skipped, providerConfigured: true };
}

/**
 * Claims due rows and records the attempt in one statement. `email_attempts` comes back
 * already incremented, so it is the number of the attempt we are about to make.
 */
async function claim(limit: number, now: Date): Promise<ClaimedRow[]> {
  const { rows } = await db.execute<{
    id: string;
    type: string;
    title: string;
    body: string;
    href: string | null;
    email_attempts: number;
    email: string;
    full_name: string;
    display_name: string | null;
    email_prefs: Record<string, boolean> | null;
    deleted_at: Date | null;
  }>(sql`
    update notifications n
       set email_attempts = n.email_attempts + 1
      from (
            select c.id
              from notifications c
             where c.email_status in ('queued', 'failed')
               and c.email_attempts < ${MAX_ATTEMPTS}
               and c.email_queued_at is not null
               and c.email_queued_at + ${backoffInterval} <= ${now}
             order by c.email_queued_at asc
             limit ${limit}
               for update skip locked
           ) due,
           users u
     where n.id = due.id
       and u.id = n.user_id
    returning n.id, n.type, n.title, n.body, n.href, n.email_attempts,
              u.email, u.full_name, u.display_name, u.email_prefs, u.deleted_at
  `);
  return rows.map((r) => ({
    id: r.id,
    type: r.type,
    title: r.title,
    body: r.body,
    href: r.href,
    attempts: Number(r.email_attempts),
    email: r.email,
    fullName: r.full_name,
    displayName: r.display_name,
    emailPrefs: r.email_prefs,
    deletedAt: r.deleted_at,
  }));
}

async function markSkipped(id: string, reason: string) {
  await db.update(notifications).set({ emailStatus: "skipped", emailError: reason }).where(eq(notifications.id, id));
}

/** No provider: mark due queued rows `skipped` with the reason, without counting an attempt. */
async function skipUnconfigured(limit: number, now: Date): Promise<number> {
  const { rows } = await db.execute<{ id: string }>(sql`
    update notifications n
       set email_status = 'skipped', email_error = ${NOT_CONFIGURED}
      from (
            select c.id
              from notifications c
             where c.email_status = 'queued'
               and c.email_queued_at is not null
               and c.email_queued_at <= ${now}
             order by c.email_queued_at asc
             limit ${limit}
               for update skip locked
           ) due
     where n.id = due.id
    returning n.id
  `);
  return rows.length;
}

export type EmailDeliveryStats = {
  days: number;
  queued: number;
  sent: number;
  failed: number;
  skipped: number;
  providerConfigured: boolean;
};

/** Read-only delivery counts for the admin overview. */
export async function emailDeliveryStats(days = 7): Promise<EmailDeliveryStats> {
  const since = new Date(Date.now() - days * 86_400_000);
  const rows = await db
    .select({ status: notifications.emailStatus, n: count() })
    .from(notifications)
    .where(and(gte(notifications.createdAt, since), sql`${notifications.emailStatus} is not null`))
    .groupBy(notifications.emailStatus);
  const by = new Map(rows.map((r) => [r.status, Number(r.n)]));
  return {
    days,
    queued: by.get("queued") ?? 0,
    sent: by.get("sent") ?? 0,
    failed: by.get("failed") ?? 0,
    skipped: by.get("skipped") ?? 0,
    providerConfigured: emailProviderConfigured(),
  };
}
