import Link from "next/link";
import { Badge, ButtonLink, Card, EmptyState, PageHeader } from "@/components/ui";
import { requireAdmin } from "@/lib/auth";
import { formatDateTime } from "@/lib/time";
import { listCampaigns, SEGMENTS, STATUS_LABEL, type Segment } from "@/server/newsletter";
import { NewsTabs, STATUS_TONE } from "./tabs";

export const metadata = { title: "Newsletters · Admin" };
export const dynamic = "force-dynamic";

const rate = (n: number, of: number) => (of ? `${Math.round((n / of) * 100)}%` : "0%");

export default async function NewslettersPage({ searchParams }: PageProps<"/admin/newsletters">) {
  const viewer = await requireAdmin("newsletter.view");
  const archive = (await searchParams).view === "archive";
  const rows = await listCampaigns(archive ? "archive" : "current");
  const analytics = viewer.permissions.has("newsletter.analytics");
  return (
    <>
      <PageHeader
        title="Newsletters"
        description="News and promotions by email. Account, booking and payment messages are sent separately and are not affected by anything here."
        action={viewer.permissions.has("newsletter.create") ? <ButtonLink href="/admin/newsletters/new" variant="secondary" size="sm">Write a newsletter</ButtonLink> : undefined}
      />
      <NewsTabs at={archive ? "?view=archive" : ""} />
      {rows.length === 0 ? (
        <EmptyState title={archive ? "Nothing sent yet" : "No drafts"} description={archive ? "Sent newsletters stay here for good." : "Write one, or switch on an automatic newsletter."} />
      ) : (
        <Card>
          <ul className="divide-y divide-ink-100">
            {rows.map(({ c, s }) => (
              <li key={c.id}>
                <Link href={`/admin/newsletters/${c.id}`} className="flex flex-wrap items-center gap-3 px-5 py-4 hover:bg-ink-50">
                  <span className="min-w-0 flex-1 basis-60">
                    <span className="block truncate font-semibold text-ink-900">{c.name}</span>
                    <span className="block truncate text-xs text-ink-500">
                      {c.audience.map((a) => SEGMENTS[a as Segment] ?? a).join(", ")}
                      {c.status === "scheduled" && c.scheduledAt ? ` · goes out ${formatDateTime(c.scheduledAt)}` : c.finishedAt ? ` · ${formatDateTime(c.finishedAt)}` : ` · changed ${formatDateTime(c.updatedAt)}`}
                    </span>
                  </span>
                  {analytics && s && (
                    <span className="text-xs text-ink-600">
                      {s.sent} of {s.total} sent · {rate(s.opened, s.sent)} opened · {rate(s.clicked, s.sent)} clicked
                    </span>
                  )}
                  <Badge tone={STATUS_TONE[c.status]}>{STATUS_LABEL[c.status]}</Badge>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}
