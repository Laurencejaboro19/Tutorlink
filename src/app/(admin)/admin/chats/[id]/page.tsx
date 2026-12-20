import Link from "next/link";
import { Alert, Badge, Card, CardHeader, PageHeader } from "@/components/ui";
import { requireAdmin } from "@/lib/auth";
import { formatNgn } from "@/lib/money";
import { formatDateTime } from "@/lib/time";
import { investigateConversation } from "@/server/chat";

export const metadata = { title: "Reported conversation · Admin" };
export const dynamic = "force-dynamic";

export default async function ChatInvestigationPage({ params }: PageProps<"/admin/chats/[id]">) {
  const admin = await requireAdmin("chat.investigate");
  const { id } = await params;
  let data: Awaited<ReturnType<typeof investigateConversation>>;
  try {
    data = await investigateConversation(admin, id);
  } catch (e) {
    return <Alert tone="warning" title="Not available">{e instanceof Error ? e.message : "This conversation cannot be opened."}</Alert>;
  }
  const name = (uid: string | null) => data.people.find((p) => p.id === uid)?.fullName ?? (uid ? "Unknown" : "System");
  return (
    <>
      <p className="mb-2 text-sm">
        <Link href="/admin/reports" className="text-brand-600 hover:underline">
          ← Reports
        </Link>
      </p>
      <PageHeader title="Reported conversation" description={`${name(data.conversation.tutorId)} (tutor) and ${name(data.conversation.clientId)}`} />
      <Alert tone="info" className="mb-4">
        You are reading a private conversation because a participant reported a message in it. This access is recorded in the audit log.
      </Alert>
      <Card className="mb-4">
        <CardHeader title={`Reports (${data.reports.length})`} />
        <ul className="px-5 pb-4 text-sm">
          {data.reports.map((r) => (
            <li key={r.id}>
              {formatDateTime(r.createdAt)} · {r.reason.replaceAll("_", " ")} · by {name(r.reporterId)} · <Link className="text-brand-600 hover:underline" href={`/admin/reports/${r.id}`}>open report</Link>
              {r.details && <span className="block text-ink-600">“{r.details}”</span>}
            </li>
          ))}
        </ul>
      </Card>
      <ol className="space-y-2">
        {data.messages.map((m) => (
          <li key={m.id} className={`tl-card p-3 text-sm ${data.reportedIds.has(m.id) ? "border-2 border-danger-400" : ""}`}>
            <p className="text-xs text-ink-500">
              {name(m.senderId)} · {formatDateTime(m.createdAt)} {data.reportedIds.has(m.id) && <Badge tone="danger">Reported</Badge>} {m.flaggedContact && <Badge tone="warning">Contact details</Badge>}
            </p>
            <p className="whitespace-pre-wrap">{m.body}</p>
          </li>
        ))}
      </ol>
      {data.offers.length > 0 && (
        <Card className="mt-4">
          <CardHeader title="Price offers" />
          <ul className="px-5 pb-4 text-sm">
            {data.offers.map((o) => (
              <li key={o.id}>
                {formatDateTime(o.createdAt)} · {name(o.proposedBy)} offered {formatNgn(o.amountNgn)} (advertised {formatNgn(o.listPriceNgn)}) · {o.status}
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}
