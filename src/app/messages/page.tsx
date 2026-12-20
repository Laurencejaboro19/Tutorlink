import Link from "next/link";
import { AppHeader, SiteFooter } from "@/components/shell";
import { Alert, Badge, EmptyState, PageHeader, buttonClass } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { APP_NAME } from "@/lib/brand";
import { formatDateTime } from "@/lib/time";
import { listConversations } from "@/server/chat";

export const metadata = { title: "Messages" };
export const dynamic = "force-dynamic";

export default async function MessagesPage() {
  const user = await requireUser();
  const rows = await listConversations(user.id);
  return (
    <>
      <AppHeader user={user} />
      <main id="main" className="mx-auto w-full max-w-3xl flex-1 px-4 py-8 sm:px-6">
        <PageHeader title="Messages" description="Private conversations between tutors and students or parents." />
        <Alert tone="info" className="mb-4">
          Keep payments on {APP_NAME}: bookings paid here are protected by refunds and dispute support. Never send money to a bank account shared in chat.
        </Alert>
        {rows.length === 0 ? (
          <EmptyState
            title="No conversations yet"
            description="Open a tutor's profile and choose Message to ask a question or agree a price."
            action={
              <Link href="/tutors" className={buttonClass("primary", "sm")}>
                Find a tutor
              </Link>
            }
          />
        ) : (
          <ul className="tl-card divide-y divide-ink-100" role="list">
            {rows.map((c) => (
              <li key={c.id}>
                <Link href={`/messages/${c.id}`} className="flex items-start justify-between gap-3 px-5 py-4 transition-colors hover:bg-ink-50">
                  <span className="min-w-0">
                    <span className="block font-semibold text-ink-900">
                      {c.otherName}
                      {c.learnerName && <span className="font-normal text-ink-500"> · for {c.learnerName}</span>}
                    </span>
                    <span className="block truncate text-sm text-ink-600">{c.lastBody ?? "No messages yet"}</span>
                  </span>
                  <span className="flex shrink-0 flex-col items-end gap-1 text-xs text-ink-500">
                    {formatDateTime(c.lastMessageAt)}
                    {c.unread > 0 && <Badge tone="brand">{c.unread} new</Badge>}
                    {c.status === "blocked" && <Badge tone="danger">Blocked</Badge>}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </main>
      <SiteFooter />
    </>
  );
}
