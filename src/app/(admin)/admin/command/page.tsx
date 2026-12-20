import Link from "next/link";
import { Badge, Card, CardHeader, PageHeader, Stat } from "@/components/ui";
import { requireAdmin } from "@/lib/auth";
import { ADMIN_ROLE_LABELS } from "@/lib/permissions";
import { getSetting } from "@/lib/settings";
import { overviewStats } from "@/server/admin";
import { listAdmins, premiumOverview, recentAdminActivity } from "@/server/admin-console";
import { humanize } from "../_components/labels";
import { When } from "../_components/table";

export const metadata = { title: "Command centre · Admin" };
export const dynamic = "force-dynamic";

const SWITCH_KEYS = [
  ["emergency.payments_disabled", "Payments paused"],
  ["emergency.premium_frozen", "Premium frozen"],
  ["emergency.registrations_closed", "Sign-ups closed"],
  ["emergency.maintenance_mode", "Maintenance"],
] as const;

export default async function CommandCentrePage() {
  await requireAdmin("admins.manage");
  const [s, admins, premium, activity, switches] = await Promise.all([
    overviewStats(),
    listAdmins(),
    premiumOverview(),
    recentAdminActivity(15),
    Promise.all(SWITCH_KEYS.map(([k]) => getSetting(k))),
  ]);
  const active = SWITCH_KEYS.filter((_, i) => switches[i]);
  const premiumTotal = premium.bySource.reduce((a, b) => a + b.n, 0);
  const queue = [
    { label: "Identity reviews", n: s.tutors.identityPending, href: "/admin/tutors" },
    { label: "Qualification reviews", n: s.tutors.qualificationPending, href: "/admin/tutors" },
    { label: "Open reports", n: s.openReports, href: "/admin/reports" },
    { label: "Refunds requested", n: s.refundsRequested, href: "/admin/payments/refunds" },
    { label: "Payouts requested", n: s.payoutsRequested, href: "/admin/payments/payouts?status=requested" },
    { label: "Challenges in review", n: s.challengesInReview, href: "/admin/challenges" },
  ];
  const links = [
    ["/admin/users", "Users", "Search, suspend, restrict, flag, notes"],
    ["/admin/admins", "Admins & permissions", "Roles, individual permissions, sessions"],
    ["/admin/premium", "Premium access", "Grants, extensions, activation codes"],
    ["/admin/subscriptions", "Subscriptions & plans", "All subscriptions, pricing"],
    ["/admin/payments", "Payments & refunds", "Transactions, reconciliation, refunds, payouts"],
    ["/admin/tutors", "Verification", "Identity and qualification review"],
    ["/admin/security", "Security", "Failed sign-ins, two-step, lockdown events"],
    ["/admin/emergency", "Emergency controls", "Pause payments, maintenance, lockdown"],
    ["/admin/settings", "Platform settings", "Business rules without code changes"],
    ["/admin/audit", "Audit log", "Every sensitive action, by everyone"],
  ] as const;
  return (
    <>
      <PageHeader
        title="Super Admin command centre"
        description="Everything that needs you, in one place."
        action={active.length ? <Badge tone="danger">{active.map(([, l]) => l).join(" · ")}</Badge> : <Badge tone="success">All systems normal</Badge>}
      />
      <form action="/admin/users" className="tl-card mb-6 flex flex-col gap-2 p-4 sm:flex-row" role="search">
        <label htmlFor="cc-q" className="sr-only">
          Find a user
        </label>
        <input id="cc-q" name="q" className="tl-input flex-1" placeholder="Find anyone by name, email, phone or user ID" />
        <button className="h-11 rounded-[var(--radius-md)] bg-brand-600 px-5 font-semibold text-white hover:bg-brand-800">Search</button>
      </form>
      <div className="tl-stagger grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Users" value={s.users.total.toLocaleString()} hint={`${s.users.students} students · ${s.users.tutors} tutors`} />
        <Stat label="Admins" value={admins.length} hint={`${admins.filter((a) => !a.mfaEnabledAt).length} without two-step`} tone="brand" />
        <Stat label="Active premium" value={premiumTotal} tone="teal" />
        <Stat label="Suspended accounts" value={s.users.suspended} tone={s.users.suspended ? "warning" : undefined} />
      </div>
      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <Card>
          <CardHeader title="Waiting for a decision" />
          <ul className="divide-y divide-ink-100">
            {queue.map((q) => (
              <li key={q.label}>
                <Link href={q.href} className="flex items-center justify-between px-5 py-3 text-sm transition-colors hover:bg-ink-50">
                  <span className="text-ink-700">{q.label}</span>
                  <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${q.n > 0 ? "bg-warning-100 text-warning-600" : "bg-ink-100 text-ink-500"}`}>{q.n}</span>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
        <Card className="lg:col-span-2">
          <CardHeader title="Recent admin activity" description="What every admin did, newest first." action={<Link href="/admin/audit" className="text-sm font-semibold text-brand-600 hover:underline">Full audit log →</Link>} />
          <ul className="divide-y divide-ink-100">
            {activity.length === 0 && <li className="px-5 py-4 text-sm text-ink-500">No admin activity yet.</li>}
            {activity.map(({ entry, actorName }) => (
              <li key={entry.id} className="flex flex-wrap items-baseline justify-between gap-2 px-5 py-2.5 text-sm">
                <span>
                  <span className="font-semibold text-ink-900">{actorName}</span> <span className="text-ink-600">{humanize(entry.action.replace(/^admin\./, "").replaceAll(".", " "))}</span>
                  {entry.actorRole && <span className="ml-1 text-xs text-ink-400">({ADMIN_ROLE_LABELS[entry.actorRole as keyof typeof ADMIN_ROLE_LABELS] ?? entry.actorRole})</span>}
                </span>
                <span className="text-xs text-ink-500">
                  <When d={entry.createdAt} />
                </span>
              </li>
            ))}
          </ul>
        </Card>
      </div>
      <h2 className="mb-3 mt-10 text-lg font-bold text-ink-900">All dashboards</h2>
      <div className="tl-stagger grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {links.map(([href, title, desc]) => (
          <Link key={href} href={href} className="tl-card tl-card-hover block p-4">
            <p className="font-semibold text-ink-900">{title}</p>
            <p className="mt-1 text-sm text-ink-500">{desc}</p>
          </Link>
        ))}
      </div>
    </>
  );
}
