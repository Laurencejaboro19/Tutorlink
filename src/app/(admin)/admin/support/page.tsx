import Link from "next/link";
import { Badge, EmptyState, PageHeader, Stat } from "@/components/ui";
import { requireAdmin } from "@/lib/auth";
import { TICKET_CATEGORIES, TICKET_STATUSES, supportInbox } from "@/server/support";
import { FilterBar, FilterField, FilterSelect, str, TableWrap, When } from "../_components/table";

export const metadata = { title: "Support inbox · Admin" };
export const dynamic = "force-dynamic";

const PRIORITY_TONE = { urgent: "danger", high: "warning", normal: "neutral", low: "neutral" } as const;

export default async function SupportInboxPage({ searchParams }: PageProps<"/admin/support">) {
  const admin = await requireAdmin("support.handle");
  const sp = await searchParams;
  const f = { status: str(sp, "status"), view: str(sp, "view"), category: str(sp, "category"), priority: str(sp, "priority") };
  const { rows, counts } = await supportInbox(admin, f);
  return (
    <>
      <PageHeader title="Support inbox" description="Requests from users. Urgent and oldest first." />
      <div className="mb-4 grid gap-3 sm:grid-cols-4">
        <Stat label="Open" value={counts.open} tone={counts.open ? "brand" : undefined} />
        <Stat label="Unassigned" value={counts.unassigned} tone={counts.unassigned ? "warning" : undefined} />
        <Stat label="Waiting on user" value={counts.awaiting} />
        <Stat label="Escalated" value={counts.escalated} tone={counts.escalated ? "danger" : undefined} />
      </div>
      <FilterBar action="/admin/support">
        <FilterField label="View" name="view">
          <FilterSelect name="view" value={f.view} allLabel="All I can see" options={[{ value: "mine", label: "Assigned to me" }, { value: "unassigned", label: "Unassigned" }, { value: "escalated", label: "Escalated" }]} />
        </FilterField>
        <FilterField label="Status" name="status">
          <FilterSelect name="status" value={f.status} allLabel="Open + waiting" options={TICKET_STATUSES.map((s) => ({ value: s, label: s.replace("_", " ") }))} />
        </FilterField>
        <FilterField label="Category" name="category">
          <FilterSelect name="category" value={f.category} options={Object.entries(TICKET_CATEGORIES).map(([value, label]) => ({ value, label }))} />
        </FilterField>
      </FilterBar>
      {rows.length === 0 ? (
        <EmptyState title="Inbox is clear" description="No requests match this filter." />
      ) : (
        <TableWrap>
          <thead>
            <tr>
              <th>Request</th>
              <th>From</th>
              <th>Priority</th>
              <th>Assigned</th>
              <th>Last activity</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ ticket: t, userName, userEmail, assigneeName }) => (
              <tr key={t.id}>
                <td>
                  <Link href={`/admin/support/${t.id}`} className="font-semibold text-brand-600 hover:underline">
                    {t.subject}
                  </Link>
                  <div className="text-xs text-ink-500">
                    {TICKET_CATEGORIES[t.category as keyof typeof TICKET_CATEGORIES] ?? t.category} · {t.status.replace("_", " ")}
                    {t.escalated && " · escalated"}
                  </div>
                </td>
                <td>
                  {userName}
                  <div className="text-xs text-ink-500">{userEmail}</div>
                </td>
                <td>
                  <Badge tone={PRIORITY_TONE[t.priority]}>{t.priority}</Badge>
                </td>
                <td>{assigneeName ?? <span className="text-ink-500">Nobody</span>}</td>
                <td>
                  <When d={t.lastMessageAt} />
                </td>
              </tr>
            ))}
          </tbody>
        </TableWrap>
      )}
    </>
  );
}
