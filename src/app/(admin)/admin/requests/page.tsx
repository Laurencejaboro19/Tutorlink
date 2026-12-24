import Link from "next/link";
import { Card, CardHeader, EmptyState, PageHeader } from "@/components/ui";
import { requireAdmin } from "@/lib/auth";
import { formatDateTime } from "@/lib/time";
import { listIdentityChanges } from "@/server/profile";
import { DecisionForm } from "./decision-form";

export const metadata = { title: "Correction requests · Admin" };
export const dynamic = "force-dynamic";

export default async function RequestsPage() {
  const admin = await requireAdmin("verification.review");
  const rows = await listIdentityChanges(admin);
  return (
    <>
      <PageHeader title="Correction requests" description="People whose identity was checked, asking to correct their name or date of birth. Approving changes only those details. Their verification stays as it is." />
      {rows.length === 0 && <EmptyState title="Nothing waiting" description="New requests appear here, oldest first." />}
      <div className="space-y-4">
        {rows.map(({ r, name, email, dateOfBirth }) => (
          <Card key={r.id}>
            <CardHeader title={name} description={`${email} · asked ${formatDateTime(r.createdAt)}`} action={<Link href={`/admin/verification/people/${r.userId}`} className="text-sm font-semibold text-brand-600 hover:underline">See their verification</Link>} />
            <div className="space-y-4 px-5 pb-5 text-sm">
              <dl className="grid gap-3 sm:grid-cols-2">
                {r.details.fullName && <Change label="Full name" from={name} to={r.details.fullName} />}
                {r.details.dateOfBirth && <Change label="Date of birth" from={dateOfBirth ?? "Not given"} to={r.details.dateOfBirth} />}
              </dl>
              <p className="rounded-[var(--radius-md)] bg-ink-50 p-3 text-ink-700">{r.reason}</p>
              {r.userId === admin.id ? <p className="text-ink-600">This is your own request, so another admin has to answer it.</p> : <DecisionForm id={r.id} />}
            </div>
          </Card>
        ))}
      </div>
    </>
  );
}

function Change({ label, from, to }: { label: string; from: string; to: string }) {
  return (
    <div>
      <dt className="text-ink-500">{label}</dt>
      <dd>
        <span className="text-ink-500 line-through">{from}</span> <span className="font-semibold text-ink-900">{to}</span>
      </dd>
    </div>
  );
}
