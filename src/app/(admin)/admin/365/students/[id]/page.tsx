import Link from "next/link";
import { notFound } from "next/navigation";
import { Card, CardHeader, Input, PageHeader, Select, Stat } from "@/components/ui";
import { requireAdmin } from "@/lib/auth";
import { formatDate, formatDateTime } from "@/lib/time";
import { listBadges, studentEngagement } from "@/server/engagement-admin";
import { giveBadgeAction, removeDayAction, tokensAction } from "@/server/engagement-admin-actions";
import { AdminForm, FieldError } from "../../../_components/forms";

export const metadata = { title: "Student streak · Admin" };
export const dynamic = "force-dynamic";

export default async function Student365Page({ params }: PageProps<"/admin/365/students/[id]">) {
  await requireAdmin("engagement.manage");
  const { id } = await params;
  const d = /^[0-9a-f-]{36}$/.test(id) ? await studentEngagement(id) : null;
  if (!d) notFound();
  const badges = (await listBadges()).filter((b) => b.b.active && !d.badges.some((x) => x.badgeKey === b.b.key));
  return (
    <>
      <PageHeader eyebrow={<Link href="/admin/365/students" className="hover:underline">← Student streaks</Link>} title={d.user.fullName} description={d.user.email} />
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Streak" value={d.streak} />
        <Stat label="Longest" value={d.state?.longest ?? 0} />
        <Stat label="Learning days" value={d.state?.totalDays ?? 0} />
        <Stat label="Protection tokens" value={d.state?.protectionTokens ?? 0} />
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Activity" />
          <ul className="divide-y divide-ink-100 px-5 pb-4 text-sm">
            {d.events.length === 0 && <li className="py-2 text-ink-600">Nothing yet.</li>}
            {d.events.map((e) => (
              <li key={e.id} className="flex justify-between gap-3 py-2">
                <span>
                  {e.label} <span className="text-ink-500">· {e.kind}</span>
                </span>
                <span className="shrink-0 text-ink-500">{formatDateTime(e.createdAt)}</span>
              </li>
            ))}
          </ul>
        </Card>
        <div className="space-y-6">
          <Card>
            <CardHeader title="Protection tokens" />
            <div className="px-5 pb-5">
              <AdminForm action={tokensAction} hidden={{ userId: id }} submitLabel="Change tokens" variant="outline">
                <Input name="change" type="number" min={-10} max={10} defaultValue={1} aria-label="Change (use a minus to remove)" />
                <Input name="note" placeholder="Reason (the student sees it when you add)" aria-label="Reason" maxLength={200} required />
                <FieldError name="note" />
              </AdminForm>
              <ul className="mt-4 divide-y divide-ink-100 text-sm">
                {d.tokens.map((t) => (
                  <li key={t.id} className="flex justify-between gap-3 py-2 text-ink-700">
                    <span>
                      {t.reason.replaceAll("_", " ")}
                      {t.day ? ` (${formatDate(t.day)})` : ""}
                      {t.note ? `: ${t.note}` : ""}
                    </span>
                    <span className="font-semibold">{t.delta > 0 ? `+${t.delta}` : t.delta}</span>
                  </li>
                ))}
              </ul>
            </div>
          </Card>
          <Card>
            <CardHeader title="Badges" description={d.badges.map((b) => b.title).join(", ") || "None yet"} />
            {badges.length > 0 && (
              <div className="px-5 pb-5">
                <AdminForm action={giveBadgeAction} hidden={{ userId: id }} submitLabel="Give badge" variant="outline">
                  <Select name="badgeKey" aria-label="Badge" defaultValue="">
                    <option value="" disabled>
                      Choose a badge
                    </option>
                    {badges.map(({ b }) => (
                      <option key={b.key} value={b.key}>
                        {b.name}
                      </option>
                    ))}
                  </Select>
                  <FieldError name="badgeKey" />
                </AdminForm>
              </div>
            )}
          </Card>
          <Card>
            <CardHeader title="Remove a day" description="For fraud only. The streak is counted again. Reverse any credits under Credit transactions." />
            <div className="px-5 pb-5">
              <AdminForm action={removeDayAction} hidden={{ userId: id }} submitLabel="Remove day" variant="danger">
                <Input name="day" type="date" aria-label="Day" required />
                <FieldError name="day" />
                <Input name="note" placeholder="Reason, for the record" aria-label="Reason" maxLength={200} required />
                <FieldError name="note" />
              </AdminForm>
            </div>
          </Card>
        </div>
      </div>
    </>
  );
}
