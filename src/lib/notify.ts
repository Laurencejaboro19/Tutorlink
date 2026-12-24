import "server-only";
import { eq, sql } from "drizzle-orm";
import { db, type Tx } from "@/db";
import { notifications, users } from "@/db/schema";
import { categoryForType, emailEnabledFor, inAppAlertFor, pushEnabledFor } from "./notification-prefs";

/**
 * In-app notification. dedupeKey makes retries/webhook replays safe.
 *
 * It also decides whether the row joins the email queue, but it never sends: the caller
 * is usually inside `db.transaction` around a booking or a payment, and an SMTP
 * round-trip there would hold a database transaction open on the network. The row is
 * marked `queued` (with `emailQueuedAt`) and `flushEmailQueue()` in
 * `src/server/email-queue.ts` does the sending out of band. Anything we will not email —
 * an uncategorised type, a category the user switched off, an address we have not
 * verified, a closed account — is marked `skipped` with the reason, so "no email" is
 * always explained rather than silent.
 */
export async function notify(
  n: { userId: string; type: string; title: string; body: string; href?: string; dedupeKey?: string },
  tx?: Tx,
) {
  const exec = tx ?? db;
  const { email, push, quiet } = await decide(exec, n.userId, n.type);
  await exec
    .insert(notifications)
    .values({
      ...n,
      delivery: "in_app",
      deliveredAt: new Date(),
      readAt: quiet ? new Date() : null,
      emailStatus: email.status,
      emailQueuedAt: email.status === "queued" ? new Date() : null,
      emailError: email.reason ?? null,
      pushStatus: push ? "queued" : null,
    })
    .onConflictDoNothing({ target: notifications.dedupeKey });
}

type EmailDecision = { status: "queued" | "skipped"; reason?: string };

async function decide(exec: Tx | typeof db, userId: string, type: string): Promise<{ email: EmailDecision; push: boolean; quiet: boolean }> {
  if (!categoryForType(type)) return { email: { status: "skipped", reason: "Notification type is in-app only." }, push: false, quiet: false };
  const [recipient] = await exec
    .select({
      emailPrefs: users.emailPrefs,
      pushPrefs: users.pushPrefs,
      inAppPrefs: users.inAppPrefs,
      emailVerifiedAt: users.emailVerifiedAt,
      deletedAt: users.deletedAt,
      hasDevice: sql<boolean>`exists (select 1 from push_subscriptions s where s.user_id = "users"."id")`,
    })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  return { email: decideEmail(recipient, type), push: !!recipient?.hasDevice && !recipient.deletedAt && pushEnabledFor(recipient, type), quiet: !!recipient && !inAppAlertFor(recipient, type) };
}

function decideEmail(recipient: { emailPrefs: Record<string, boolean>; emailVerifiedAt: Date | null; deletedAt: Date | null } | undefined, type: string): EmailDecision {
  if (!recipient) return { status: "skipped", reason: "Recipient not found." };
  if (recipient.deletedAt) return { status: "skipped", reason: "Recipient account was deleted." };
  if (!recipient.emailVerifiedAt) return { status: "skipped", reason: "Email address is not verified." };
  if (!emailEnabledFor(recipient, type)) return { status: "skipped", reason: "Recipient turned this category off." };
  return { status: "queued" };
}
