import "server-only";
import { and, eq, inArray, sql } from "drizzle-orm";
import { rowSecurityReady } from "@/db/member";
import { db } from "@/db";
import { adminPermissionOverrides, users } from "@/db/schema";
import { blobConfigured } from "@/lib/blob";
import { emailProviderConfigured } from "@/lib/email";
import { notify } from "@/lib/notify";
import { effectivePermissions, type AdminRole } from "@/lib/permissions";
import { platformDay } from "@/lib/time";
import { serviceStates } from "@/server/services";
import { flutterwaveConfigured, flutterwaveMode } from "@/server/flutterwave";

/**
 * Health checks an admin can read at a glance, and alerts the daily job sends to
 * security monitors. Only internal signals are watched here; uptime from outside and
 * error tracking need an outside service (see the setup notes).
 */

export type Check = { key: string; label: string; status: "ok" | "warn" | "fail"; detail: string };

export async function healthChecks(): Promise<Check[]> {
  const checks: Check[] = [];
  const t0 = Date.now();
  try {
    await db.execute(sql`select 1`);
    const ms = Date.now() - t0;
    checks.push({ key: "db", label: "Database", status: ms > 1500 ? "warn" : "ok", detail: `Answered in ${ms} ms` });
  } catch {
    checks.push({ key: "db", label: "Database", status: "fail", detail: "Not reachable" });
    return checks;
  }
  const rls = await rowSecurityReady();
  checks.push({ key: "rls", label: "Row level security", status: rls ? "ok" : "warn", detail: rls ? "On: private reads run as the signed-in person" : "The restricted database role is missing. App checks still apply." });
  checks.push({ key: "payments", label: "Payments (Flutterwave)", status: flutterwaveConfigured() ? "ok" : "fail", detail: flutterwaveConfigured() ? `${flutterwaveMode()} mode` : "Secret key missing" });
  checks.push({ key: "webhook", label: "Payment webhook secret", status: process.env.FLUTTERWAVE_WEBHOOK_HASH ? "ok" : "fail", detail: process.env.FLUTTERWAVE_WEBHOOK_HASH ? "Set (must match the Flutterwave dashboard)" : "Missing: payments cannot be confirmed by webhook" });
  checks.push({ key: "email", label: "Email", status: emailProviderConfigured() ? "ok" : "warn", detail: emailProviderConfigured() ? "Configured" : "No email provider" });
  checks.push({ key: "blob", label: "File storage", status: blobConfigured() ? "ok" : "warn", detail: blobConfigured() ? "Vercel Blob" : "Local storage only (uploads will not persist on Vercel)" });

  const r = (
    await db.execute(sql`
    select
      (select max(started_at) from cron_runs where job = 'daily' and finished_at is not null and error is null) as last_daily,
      (select count(*)::int from cron_runs where started_at > now() - interval '2 days' and error is not null) as cron_errors,
      (select count(*)::int from webhook_events where received_at > now() - interval '1 day' and error is not null) as webhook_errors,
      (select count(*)::int from payments where created_at > now() - interval '1 day' and status = 'failed') as failed_payments,
      (select count(*)::int from payments where created_at > now() - interval '1 day' and status = 'successful') as ok_payments,
      (select count(*)::int from notifications where email_status = 'failed' and created_at > now() - interval '1 day') as email_failures,
      (select count(*)::int from verification_requests where status in ('under_review','processing') and submitted_at < now() - interval '48 hours') as stale_verifications,
      (select count(*)::int from support_tickets where status = 'open' and assigned_to is null and created_at < now() - interval '24 hours') as stale_tickets,
      (select count(*)::int from reports where status = 'open' and created_at < now() - interval '24 hours') as stale_reports,
      (select count(*)::int from audit_logs where action = 'security.login_rate_limited' and created_at > now() - interval '1 day') as login_limits`)
  ).rows[0] as Record<string, number | string | null>;

  // A service that is on and whose newest call failed: usually an empty wallet or a changed key.
  for (const s of await serviceStates()) {
    if (s.state !== "on" || !s.last) continue;
    checks.push({ key: `service_${s.key}`, label: s.label, status: s.last.ok ? "ok" : "warn", detail: s.last.ok ? `Working, through ${s.provider?.name}` : (s.last.note ?? "The last call failed") });
  }

  const lastDaily = r.last_daily ? new Date(String(r.last_daily)) : null;
  const hoursSince = lastDaily ? (Date.now() - lastDaily.getTime()) / 3_600_000 : null;
  checks.push({ key: "cron", label: "Daily housekeeping job", status: hoursSince === null ? "warn" : hoursSince > 30 ? "fail" : Number(r.cron_errors) > 0 ? "warn" : "ok", detail: hoursSince === null ? "Has not run yet" : `Last finished ${Math.round(hoursSince)} h ago${Number(r.cron_errors) ? `, ${r.cron_errors} failed run(s) in 2 days` : ""}` });
  const failed = Number(r.failed_payments);
  const ok = Number(r.ok_payments);
  checks.push({ key: "payment_failures", label: "Payment failures (24 h)", status: failed >= 5 && failed > ok ? "fail" : failed >= 3 ? "warn" : "ok", detail: `${failed} failed, ${ok} successful` });
  checks.push({ key: "webhook_errors", label: "Webhook errors (24 h)", status: Number(r.webhook_errors) > 0 ? "warn" : "ok", detail: `${r.webhook_errors}` });
  checks.push({ key: "email_failures", label: "Emails that failed (24 h)", status: Number(r.email_failures) > 5 ? "warn" : "ok", detail: `${r.email_failures}` });
  checks.push({ key: "verification_backlog", label: "ID checks waiting over 48 h", status: Number(r.stale_verifications) > 0 ? "warn" : "ok", detail: `${r.stale_verifications}` });
  checks.push({ key: "support_backlog", label: "Unassigned support requests over 24 h", status: Number(r.stale_tickets) > 0 ? "warn" : "ok", detail: `${r.stale_tickets}` });
  checks.push({ key: "reports_backlog", label: "Open reports over 24 h", status: Number(r.stale_reports) > 0 ? "warn" : "ok", detail: `${r.stale_reports}` });
  checks.push({ key: "login_limits", label: "Blocked sign-in bursts (24 h)", status: Number(r.login_limits) > 20 ? "warn" : "ok", detail: `${r.login_limits}` });
  return checks;
}

/** Daily: tell every admin with security.monitor about anything not "ok". One message per day. */
export async function sendHealthAlerts(): Promise<number> {
  const problems = (await healthChecks()).filter((c) => c.status !== "ok");
  if (!problems.length) return 0;
  const staff = await db.select({ id: users.id, role: users.adminRole }).from(users).where(and(sql`${users.adminRole} is not null`, eq(users.status, "active")));
  const overrides = staff.length ? await db.select().from(adminPermissionOverrides).where(inArray(adminPermissionOverrides.userId, staff.map((s) => s.id))) : [];
  const recipients = staff.filter((s) => effectivePermissions(s.role as AdminRole, overrides.filter((o) => o.userId === s.id)).has("security.monitor"));
  const day = platformDay();
  const body = problems.map((p) => `${p.label}: ${p.detail}`).join("; ").slice(0, 900);
  for (const r of recipients) {
    await notify({ userId: r.id, type: "ops.health_alert", title: `${problems.length} platform check${problems.length === 1 ? "" : "s"} need attention`, body, href: "/admin/health", dedupeKey: `health:${day}:${r.id}` });
  }
  return recipients.length;
}
