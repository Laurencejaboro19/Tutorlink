import { ActionForm } from "@/components/action-form";
import { Card, CardHeader, Field, Input, PageHeader, Select, buttonClass } from "@/components/ui";
import { PUBLISHING_ROLES } from "@/db/schema";
import { listPublishingStaff, PUBLISHING_LABEL } from "@/server/originals";
import { publishingRoleAction } from "@/server/originals-actions";
import { requirePublishing } from "@/server/publishing-access";

export const metadata = { title: "Team · Publishing" };
export const dynamic = "force-dynamic";

const DOES = { author: "Writes and edits their own works, then submits them.", content_developer: "Same as an author, for exercises, slides and media.", editor: "Runs the editorial review and may edit during it.", academic_reviewer: "Checks the facts and gives the final approval." };

export default async function PeoplePage() {
  await requirePublishing("manage");
  const staff = await listPublishingStaff();
  return (
    <>
      <PageHeader eyebrow="Publishing" title="Team" description="These roles open only this workspace. They give no access to users, payments or verification." />
      <Card className="mb-6">
        <CardHeader title="Add someone" description="They need a TutorLink-NG account first." />
        <ActionForm action={publishingRoleAction} submitLabel="Add to the team" className="space-y-4 px-5 pb-5" resetOnSuccess>
          <input type="hidden" name="on" value="on" />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Email of their account" name="email"><Input id="email" name="email" type="email" /></Field>
            <Field label="Role" name="role"><Select id="role" name="role">{PUBLISHING_ROLES.map((r) => <option key={r} value={r}>{PUBLISHING_LABEL[r]}</option>)}</Select></Field>
          </div>
          <dl className="grid gap-2 text-sm text-ink-600 sm:grid-cols-2">{PUBLISHING_ROLES.map((r) => <div key={r}><dt className="font-semibold text-ink-900">{PUBLISHING_LABEL[r]}</dt><dd>{DOES[r]}</dd></div>)}</dl>
        </ActionForm>
      </Card>
      <Card>
        <CardHeader title={`On the team (${staff.length})`} />
        <ul className="divide-y divide-ink-100 text-sm">
          {!staff.length && <li className="px-5 pb-5 text-ink-600">Nobody yet. Admins with Originals permissions can do every step.</li>}
          {staff.map((s) => (
            <li key={s.userId} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
              <span><strong className="text-ink-900">{s.name}</strong><span className="block text-xs text-ink-500">{s.email}</span></span>
              <span className="flex flex-wrap gap-2">{s.roles.map((r) => <ActionForm key={r} action={publishingRoleAction} hideSubmit submitLabel=""><input type="hidden" name="email" value={s.email} /><input type="hidden" name="role" value={r} /><button className={buttonClass("outline", "sm")} aria-label={`Remove ${PUBLISHING_LABEL[r]} from ${s.name}`}>{PUBLISHING_LABEL[r]} ×</button></ActionForm>)}</span>
            </li>
          ))}
        </ul>
      </Card>
    </>
  );
}
