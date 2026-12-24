import Link from "next/link";
import { AppHeader, SiteFooter } from "@/components/shell";
import { Badge, Card, CardHeader, EmptyState, PageHeader, buttonClass } from "@/components/ui";
import { getCurrentUser } from "@/lib/auth";
import { APP_NAME, SUPPORT_EMAIL } from "@/lib/brand";
import { formatDateTime } from "@/lib/time";
import { TICKET_CATEGORIES, TICKET_STATUS_LABELS, myTickets } from "@/server/support";
import { NewTicketForm } from "./support-forms";

export const metadata = { title: "Contact support" };
export const dynamic = "force-dynamic";

export default async function SupportPage({ searchParams }: PageProps<"/support">) {
  const { about } = await searchParams;
  const topic = typeof about === "string" && about in TICKET_CATEGORIES ? about : undefined;
  const user = await getCurrentUser();
  const tickets = user ? await myTickets(user.id) : [];
  return (
    <>
      <AppHeader user={user} />
      <main id="main" className="mx-auto w-full max-w-3xl flex-1 px-4 py-8 sm:px-6">
        <PageHeader title={topic === "technical" ? "Report a problem" : "Contact support"} description={`Ask the ${APP_NAME} team about your account, payments, bookings or safety.`} action={<Link href="/help" className="text-sm font-semibold text-brand-600 hover:underline">Read the help centre</Link>} />
        {!user ? (
          <Card>
            <div className="space-y-3 p-5 text-sm text-ink-700">
              <p>Sign in to open a support request and follow our replies in one place.</p>
              <div className="flex gap-2">
                <Link href={`/login?next=${encodeURIComponent(topic ? `/support?about=${topic}` : "/support")}`} className={buttonClass("primary", "sm")}>
                  Sign in
                </Link>
                <Link href="/register" className={buttonClass("outline", "sm")}>
                  Create an account
                </Link>
              </div>
              {SUPPORT_EMAIL && (
                <p>
                  Can&apos;t sign in? Email <a className="font-semibold text-brand-600 underline" href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>.
                </p>
              )}
              <p>If a child is in danger right now, call 112 or the police first.</p>
            </div>
          </Card>
        ) : (
          <div className={topic ? "flex flex-col-reverse gap-6" : "space-y-6"}>
            <Card>
              <CardHeader title="Your requests" />
              {tickets.length === 0 ? (
                <div className="px-5 pb-5">
                  <EmptyState title="No requests yet" description="Anything you send us appears here with our replies." />
                </div>
              ) : (
                <ul className="divide-y divide-ink-100" role="list">
                  {tickets.map((t) => (
                    <li key={t.id}>
                      <Link href={`/support/${t.id}`} className="flex items-center justify-between gap-3 px-5 py-3 hover:bg-ink-50">
                        <span>
                          <span className="block font-medium text-ink-900">{t.subject}</span>
                          <span className="text-xs text-ink-500">{formatDateTime(t.lastMessageAt)}</span>
                        </span>
                        <Badge tone={t.status === "awaiting_user" ? "warning" : t.status === "open" ? "info" : "neutral"}>{TICKET_STATUS_LABELS[t.status]}</Badge>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
            <Card>
              <CardHeader title="Start a new request" description="A person on our team reads every request. Safety reports are answered first." />
              <div className="px-5 pb-5">
                <NewTicketForm categories={Object.entries(TICKET_CATEGORIES)} topic={topic} />
              </div>
            </Card>
          </div>
        )}
      </main>
      <SiteFooter />
    </>
  );
}
