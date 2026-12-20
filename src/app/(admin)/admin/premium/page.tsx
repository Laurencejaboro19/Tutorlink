import Link from "next/link";
import { Badge, Card, CardHeader, EmptyState, PageHeader, Stat } from "@/components/ui";
import { requireAdmin } from "@/lib/auth";
import { getSetting } from "@/lib/settings";
import { listPremiumCodes, premiumOverview } from "@/server/admin-console";
import { humanize } from "../_components/labels";
import { TableWrap, When } from "../_components/table";
import { CreateCodesForm, GrantPremiumForm, RevokeCodeButton } from "./premium-forms";

export const metadata = { title: "Premium access · Admin" };
export const dynamic = "force-dynamic";

const SOURCE_LABEL: Record<string, string> = {
  paid: "Paid",
  admin_grant: "Granted by admin",
  complimentary: "Complimentary",
  promotional: "Promotional",
  activation_code: "Activation code",
};

export default async function PremiumPage() {
  await requireAdmin("premium.grant");
  const [{ bySource, rows }, codes, frozen] = await Promise.all([premiumOverview(), listPremiumCodes(), getSetting("emergency.premium_frozen")]);
  const total = bySource.reduce((a, b) => a + b.n, 0);
  const sum = (src: string) => bySource.filter((b) => b.source === src).reduce((a, b) => a + b.n, 0);
  return (
    <>
      <PageHeader title="Premium access" description="Grant, extend and track tutor Premium and Premium+ without payment, and issue activation codes. Paid plans only activate after Flutterwave verifies the payment." />
      {frozen && (
        <p className="mb-6 rounded-[var(--radius-md)] border border-danger-200 bg-danger-100 px-4 py-3 text-sm text-danger-600" role="alert">
          Premium activations are frozen under Emergency controls. Grants and codes will be refused until that is switched off.
        </p>
      )}
      <div className="tl-stagger mb-6 grid grid-cols-2 gap-3 md:grid-cols-5">
        <Stat label="Active premium" value={total} />
        <Stat label="Paid" value={sum("paid")} />
        <Stat label="Granted by admin" value={sum("admin_grant")} />
        <Stat label="Complimentary / promo" value={sum("complimentary") + sum("promotional")} />
        <Stat label="From codes" value={sum("activation_code")} />
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Grant premium" description="One email, or many separated by commas or new lines. A grant starts after any time the tutor already has, unless you tick Start now." />
          <div className="px-5 pb-5">
            <GrantPremiumForm />
          </div>
        </Card>
        <Card>
          <CardHeader title="Create activation codes" description="Tutors redeem codes on their Subscription page. Codes are shown once, then only their last four characters." />
          <div className="px-5 pb-5">
            <CreateCodesForm />
          </div>
        </Card>
      </div>
      <h2 className="mb-3 mt-10 text-lg font-bold text-ink-900">Active premium tutors</h2>
      {rows.length === 0 ? (
        <EmptyState title="No active premium yet" description="Grants, codes and paid plans will appear here." />
      ) : (
        <TableWrap>
          <thead>
            <tr>
              <th>Tutor</th>
              <th>Plan</th>
              <th>Source</th>
              <th>Ends</th>
              <th>Granted by</th>
              <th>Reason</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ sub, tutorEmail, tutorName, grantedBy }) => (
              <tr key={sub.id}>
                <td>
                  <Link href={`/admin/users/${sub.tutorId}`} className="font-semibold text-brand-600 hover:underline">
                    {tutorName}
                  </Link>
                  <div className="text-xs text-ink-500">{tutorEmail}</div>
                </td>
                <td>{humanize(sub.planCode)}</td>
                <td>
                  <Badge tone={sub.source === "paid" ? "success" : "info"}>{SOURCE_LABEL[sub.source] ?? humanize(sub.source)}</Badge>
                </td>
                <td className="whitespace-nowrap">{sub.lifetime ? "Lifetime" : <When d={sub.endsAt} />}</td>
                <td className="text-xs text-ink-600">{grantedBy ?? "—"}</td>
                <td className="max-w-[240px] whitespace-normal text-xs text-ink-600">{sub.grantReason ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </TableWrap>
      )}
      <h2 className="mb-3 mt-10 text-lg font-bold text-ink-900">Activation codes</h2>
      {codes.length === 0 ? (
        <EmptyState title="No codes yet" />
      ) : (
        <TableWrap>
          <thead>
            <tr>
              <th>Code</th>
              <th>Plan</th>
              <th>Duration</th>
              <th>Used</th>
              <th>Expires</th>
              <th>Created by</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {codes.map(({ code: c, createdByEmail }) => (
              <tr key={c.id}>
                <td>
                  <code className="text-xs">…{c.hint}</code>
                  {c.label && <div className="text-xs text-ink-500">{c.label}</div>}
                </td>
                <td>{humanize(c.planCode)}</td>
                <td>{c.durationDays === null ? "Lifetime" : `${c.durationDays} days`}</td>
                <td className="tabular-nums">
                  {c.redeemedCount} / {c.maxRedemptions}
                </td>
                <td>{c.expiresAt ? <When d={c.expiresAt} /> : "Never"}</td>
                <td className="text-xs text-ink-600">{createdByEmail ?? "—"}</td>
                <td>{c.revokedAt ? <Badge tone="neutral">Revoked</Badge> : <RevokeCodeButton codeId={c.id} />}</td>
              </tr>
            ))}
          </tbody>
        </TableWrap>
      )}
    </>
  );
}
