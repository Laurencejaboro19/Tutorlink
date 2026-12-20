import Link from "next/link";
import { Badge, Card, CardHeader, EmptyState, PageHeader, Stat } from "@/components/ui";
import { requireAdmin } from "@/lib/auth";
import { listAdmins, securityEvents } from "@/server/admin-console";
import { humanize } from "../_components/labels";
import { TableWrap, When } from "../_components/table";
import { db } from "@/db";
import { auditLogs } from "@/db/schema";
import { and, count, gte, like } from "drizzle-orm";

export const metadata = { title: "Security · Admin" };
export const dynamic = "force-dynamic";

async function countSince(prefix: string, hours: number) {
  const [{ n }] = await db
    .select({ n: count() })
    .from(auditLogs)
    .where(and(like(auditLogs.action, prefix), gte(auditLogs.createdAt, new Date(Date.now() - hours * 3_600_000))));
  return n;
}

export default async function SecurityPage() {
  await requireAdmin(["security.monitor", "admins.manage"]);
  const [events, admins, failed24, limited24, mfaFailed24] = await Promise.all([
    securityEvents(50),
    listAdmins(),
    countSince("security.login_failed", 24),
    countSince("security.login_rate_limited", 24),
    countSince("security.mfa_failed", 24),
  ]);
  const noMfa = admins.filter((a) => !a.mfaEnabledAt);
  return (
    <>
      <PageHeader title="Security" description="Sign-in failures, blocked guessing, two-step events and emergency actions. Every entry is also in the audit log." />
      <div className="tl-stagger mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Failed sign-ins (24h)" value={failed24} tone={failed24 > 50 ? "danger" : undefined} />
        <Stat label="Blocked by rate limit (24h)" value={limited24} tone={limited24 > 0 ? "warning" : undefined} />
        <Stat label="Wrong two-step codes (24h)" value={mfaFailed24} tone={mfaFailed24 > 5 ? "danger" : undefined} />
        <Stat label="Admins without two-step" value={noMfa.length} tone={noMfa.length ? "warning" : "success"} />
      </div>
      {noMfa.length > 0 && (
        <Card className="mb-6 border-warning-200">
          <CardHeader title="Admins still to set up two-step sign-in" description="They will be asked to set it up the next time they open the admin area." />
          <ul className="flex flex-wrap gap-2 px-5 pb-5">
            {noMfa.map((a) => (
              <li key={a.id}>
                <Link href={`/admin/users/${a.id}`}>
                  <Badge tone="warning">{a.fullName}</Badge>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}
      {events.length === 0 ? (
        <EmptyState title="No security events yet" />
      ) : (
        <TableWrap>
          <thead>
            <tr>
              <th>When</th>
              <th>Event</th>
              <th>IP</th>
              <th>Details</th>
            </tr>
          </thead>
          <tbody>
            {events.map((e) => (
              <tr key={e.id}>
                <td className="whitespace-nowrap">
                  <When d={e.createdAt} />
                </td>
                <td>
                  <Badge tone={e.action.includes("failed") || e.action.includes("lockdown") ? "danger" : e.action.includes("limited") ? "warning" : "neutral"}>{humanize(e.action.replace(/^(security|emergency)\./, ""))}</Badge>
                </td>
                <td className="text-xs text-ink-600">{e.ip ?? "—"}</td>
                <td className="max-w-[320px] truncate text-xs text-ink-600">{e.after ? JSON.stringify(e.after) : e.targetId ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </TableWrap>
      )}
    </>
  );
}
