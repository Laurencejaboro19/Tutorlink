import { Badge, Card, Field, Input, PageHeader, Select, Textarea } from "@/components/ui";
import { requireAdmin } from "@/lib/auth";
import { formatDate } from "@/lib/time";
import { listBank } from "@/server/daily-challenge";
import { LEVEL_GROUP_LABEL, LEVEL_GROUPS, levelGroup } from "@/server/engagement";
import { bankQuestionAction, bankToggleAction } from "@/server/engagement-admin-actions";
import { AdminForm, FieldError } from "../../_components/forms";
import { FilterBar, FilterField, FilterSelect, str } from "../../_components/table";
import { Tabs365 } from "../nav";

export const metadata = { title: "Question bank · Admin" };
export const dynamic = "force-dynamic";

export default async function QuestionBankPage({ searchParams }: PageProps<"/admin/365/questions">) {
  await requireAdmin("engagement.manage");
  const level = str(await searchParams, "level") ?? "senior_secondary";
  const rows = await listBank(level);
  return (
    <>
      <PageHeader title="Question bank" description="The automatic daily challenge takes the questions used least recently, across topics, and adds a fresh sum. The more questions here, the longer before one comes back." />
      <Tabs365 at="/questions" />
      <Card className="mb-6">
        <details>
          <summary className="cursor-pointer px-5 py-4 text-sm font-semibold text-brand-600">Add a question</summary>
          <div className="px-5 pb-5">
            <AdminForm action={bankQuestionAction} hidden={{}} submitLabel="Add question">
              <div className="grid gap-3 sm:grid-cols-3">
                <Field label="Level" name="level" required>
                  <Select id="q-level" name="level" defaultValue={level}>
                    {LEVEL_GROUPS.map((l) => (
                      <option key={l} value={l}>
                        {LEVEL_GROUP_LABEL[l]}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Topic" name="topic" required>
                  <Input id="q-topic" name="topic" maxLength={40} required />
                  <FieldError name="topic" />
                </Field>
                <Field label="Difficulty" name="difficulty">
                  <Select id="q-diff" name="difficulty" defaultValue="medium">
                    <option value="easy">Easy</option>
                    <option value="medium">Medium</option>
                    <option value="hard">Hard</option>
                  </Select>
                </Field>
              </div>
              <Field label="Question" name="prompt" required>
                <Textarea id="q-prompt" name="prompt" maxLength={1000} className="!min-h-[70px]" required />
                <FieldError name="prompt" />
              </Field>
              <div className="grid gap-3 sm:grid-cols-2">
                {(["a", "b", "c", "d"] as const).map((k) => (
                  <Field key={k} label={`Option ${k.toUpperCase()}`} name={k} required>
                    <Input id={`q-${k}`} name={k} maxLength={300} required />
                    <FieldError name={k} />
                  </Field>
                ))}
              </div>
              <Field label="Right answer" name="correctKey" required>
                <Select id="q-correct" name="correctKey" defaultValue="A" className="!w-28">
                  {["A", "B", "C", "D"].map((k) => (
                    <option key={k}>{k}</option>
                  ))}
                </Select>
              </Field>
              <Field label="Explanation" name="explanation" help="Shown after the student submits.">
                <Input id="q-exp" name="explanation" maxLength={1000} />
              </Field>
            </AdminForm>
          </div>
        </details>
      </Card>
      <FilterBar action="/admin/365/questions">
        <FilterField label="Level" name="level">
          <FilterSelect name="level" value={level} options={LEVEL_GROUPS.map((l) => ({ value: l, label: LEVEL_GROUP_LABEL[l] }))} />
        </FilterField>
      </FilterBar>
      <Card>
        <ul className="divide-y divide-ink-100">
          {rows.map(({ q, by }) => (
            <li key={q.id} className="flex items-start justify-between gap-4 px-5 py-4 text-sm">
              <div className={q.active ? "" : "opacity-60"}>
                <p className="font-medium text-ink-900">{q.prompt}</p>
                <p className="mt-1 text-success-600">{q.options.find((o) => o.key === q.correctKey)?.text}</p>
                <p className="mt-1 text-xs text-ink-500">
                  {LEVEL_GROUP_LABEL[levelGroup(q.level)]} · {q.topic} · {q.difficulty}
                  {q.lastUsedOn ? ` · last used ${formatDate(q.lastUsedOn)}` : " · not used yet"}
                  {by ? ` · added by ${by}` : ""}
                </p>
                {!q.active && <Badge tone="neutral">Out of use</Badge>}
              </div>
              <AdminForm action={bankToggleAction} hidden={{ id: q.id, active: q.active ? "false" : "true" }} submitLabel={q.active ? "Stop using" : "Use again"} variant="outline" inline />
            </li>
          ))}
        </ul>
      </Card>
    </>
  );
}
