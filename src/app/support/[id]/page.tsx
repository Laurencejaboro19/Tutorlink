import Link from "next/link";
import { notFound } from "next/navigation";
import { AppHeader, SiteFooter } from "@/components/shell";
import { Alert, Badge, PageHeader } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { APP_NAME } from "@/lib/brand";
import { formatDateTime } from "@/lib/time";
import { TICKET_STATUS_LABELS, ticketForUser } from "@/server/support";
import { ReplyForm } from "../support-forms";

export const metadata = { title: "Support request" };
export const dynamic = "force-dynamic";

export default async function TicketPage({ params }: PageProps<"/support/[id]">) {
  const user = await requireUser();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const data = await ticketForUser(user.id, id).catch(() => null);
  if (!data) notFound();
  const { ticket, messages } = data;
  return (
    <>
      <AppHeader user={user} />
      <main id="main" className="mx-auto w-full max-w-3xl flex-1 px-4 py-8 sm:px-6">
        <Link href="/support" className="text-sm text-brand-600 hover:underline">
          ← All requests
        </Link>
        <PageHeader title={ticket.subject} action={<Badge tone="info">{TICKET_STATUS_LABELS[ticket.status]}</Badge>} />
        <ol className="space-y-3">
          {messages.map((m) => (
            <li key={m.id} className={`tl-card p-4 ${m.fromStaff ? "border-l-4 border-l-brand-500" : ""}`}>
              <p className="mb-1 text-xs font-semibold text-ink-500">
                {m.fromStaff ? `${APP_NAME} support` : "You"} · {formatDateTime(m.createdAt)}
              </p>
              <p className="whitespace-pre-wrap text-sm text-ink-800">{m.body}</p>
            </li>
          ))}
        </ol>
        <div className="mt-6">{ticket.status === "closed" ? <Alert tone="info">This request is closed. Open a new one if you still need help.</Alert> : <ReplyForm ticketId={ticket.id} />}</div>
      </main>
      <SiteFooter />
    </>
  );
}
