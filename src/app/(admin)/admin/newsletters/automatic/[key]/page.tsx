import Link from "next/link";
import { notFound } from "next/navigation";
import { Field, Input, PageHeader, Select } from "@/components/ui";
import { requireAdmin } from "@/lib/auth";
import { WEEKDAYS } from "@/lib/moments";
import { DYNAMIC, type DynamicKey } from "@/lib/newsletter-blocks";
import { SEGMENTS } from "@/server/newsletter";
import { saveAutomationAction } from "@/server/newsletter-actions";
import { getAutomation } from "@/server/newsletter-automations";
import { dynamicData } from "@/server/newsletter-content";
import { Composer } from "../../composer";

export const metadata = { title: "Automatic newsletter · Admin" };
export const dynamic = "force-dynamic";

export default async function AutomationPage({ params }: PageProps<"/admin/newsletters/automatic/[key]">) {
  await requireAdmin("newsletter.edit");
  const a = await getAutomation((await params).key);
  if (!a) notFound();
  return (
    <>
      <PageHeader eyebrow={<Link href="/admin/newsletters/automatic" className="hover:underline">← Automatic newsletters</Link>} title={a.name} description={a.description} />
      <Composer
        action={saveAutomationAction}
        hidden={{ key: a.key }}
        submitLabel="Save"
        segments={SEGMENTS}
        baseUrl=""
        dynamic={await dynamicData(Object.keys(DYNAMIC) as DynamicKey[], null)}
        initial={{ subject: a.subject, preheader: a.preheader, blocks: a.blocks, audience: a.audience }}
        extra={
          a.trigger === "signup" ? null : (
            <div className="grid gap-3 sm:grid-cols-2">
              {a.trigger === "weekly" && (
                <Field label="Day of the week" name="weekday">
                  <Select id="weekday" name="weekday" defaultValue={a.config.weekday ?? 1}>{WEEKDAYS.map((w, i) => <option key={w} value={i}>{w}</option>)}</Select>
                </Field>
              )}
              {a.trigger === "monthly" && <Field label="Day of the month" name="day"><Input id="day" name="day" type="number" min={1} max={28} defaultValue={a.config.day ?? 1} /></Field>}
              <Field label="From this hour (Lagos)" name="hour">
                <Select id="hour" name="hour" defaultValue={a.config.hour ?? 9}>{Array.from({ length: 16 }, (_, i) => i + 6).map((h) => <option key={h} value={h}>{`${h % 12 || 12}:00 ${h < 12 ? "am" : "pm"}`}</option>)}</Select>
              </Field>
            </div>
          )
        }
      />
    </>
  );
}
