import Link from "next/link";
import { Badge, Card, CardHeader, PageHeader } from "@/components/ui";
import { requireAdmin } from "@/lib/auth";
import { orNotFound } from "@/lib/or-not-found";
import { formatDateTime } from "@/lib/time";
import { auditTrailFor } from "@/server/admin";
import { TICKET_CATEGORIES, staffTicket } from "@/server/support";
import { AuditTrail, DL } from "../../_components/table";
import { StaffReplyForm, TicketControls } from "./ticket-forms";

export const metadata = { title: "Support ticket · Admin" };
export const dynamic = "force-dynamic";

export default async function StaffTicketPage({ params }: PageProps<"/admin/support/[id]">) {
  const admin = await requireAdmin("support.handle");
  const { id } = await params;
  const t = await orNotFound(staffTicket(admin, id));
  const trail = await auditTrailFor("ticket", id);
  return (
    <>
      <p className="mb-2 text-sm">
        <Link href="/admin/support" className="text-brand-600 hover:underline">
          ← Support inbox
        </Link>
      </p>
      <PageHeader title={t.ticket.subject} description={TICKET_CATEGORIES[t.ticket.category as keyof typeof TICKET_CATEGORIES]} action={t.ticket.escalated ? <Badge tone="danger">Escalated</Badge> : <Badge tone="info">{t.ticket.status.replace("_", " ")}</Badge>} />
      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <div className="space-y-4">
          <ol className="space-y-3">
            {t.messages.map(({ m, senderName }) => (
              <li key={m.id} className={`tl-card p-4 ${m.internal ? "border-l-4 border-l-warning-500 bg-warning-50" : m.fromStaff ? "border-l-4 border-l-brand-500" : ""}`}>
                <p className="mb-1 text-xs font-semibold text-ink-500">
                  {m.internal ? "Internal note · " : ""}
                  {senderName} · {formatDateTime(m.createdAt)}
                </p>
                <p className="whitespace-pre-wrap text-sm text-ink-800">{m.body}</p>
              </li>
            ))}
          </ol>
          <Card>
            <div className="p-5">
              <StaffReplyForm ticketId={id} />
            </div>
          </Card>
          <AuditTrail rows={trail} />
        </div>
        <div className="space-y-4">
          <Card>
            <CardHeader title="User" />
            <div className="px-5 pb-5 text-sm">
              <DL items={[{ label: "Name", value: <Link className="text-brand-600 hover:underline" href={`/admin/users/${t.user.id}`}>{t.user.fullName}</Link> }, { label: "Email", value: t.user.email }, { label: "Opened", value: formatDateTime(t.ticket.createdAt) }]} />
            </div>
          </Card>
          <Card>
            <CardHeader title="Handle" />
            <div className="px-5 pb-5">
              <TicketControls ticketId={id} agents={t.agents} current={t.ticket} canOversee={admin.permissions.has("support.oversee")} />
            </div>
          </Card>
        </div>
      </div>
    </>
  );
}
