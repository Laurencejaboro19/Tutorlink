import Link from "next/link";
import { ActionForm, FieldError } from "@/components/action-form";
import { PushToggle } from "@/components/push-toggle";
import { Card, CardHeader, Checkbox, Field, Input, PageHeader, Select } from "@/components/ui";
import { requireStudent } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { INTERESTS, isMinor, learningProfile, LEVEL_GROUP_LABEL, LEVEL_GROUPS, levelGroup } from "@/server/engagement";
import { learningProfileAction, remindersAction } from "@/server/engagement-actions";
import { deviceCount, vapidKeys } from "@/server/push";

export const metadata = { title: "Level and reminders" };
export const dynamic = "force-dynamic";

const hour = (h: number) => `${h % 12 || 12}:00 ${h < 12 ? "am" : "pm"}`;

export default async function LearnSettingsPage() {
  const user = await requireStudent();
  const [p, minor, d, keys, devices] = await Promise.all([learningProfile(user.id), isMinor(user.id), getSettings(["engagement.morning_hour", "engagement.evening_hour"]), vapidKeys(), deviceCount(user.id)]);
  return (
    <>
      <PageHeader
        eyebrow={
          <Link href="/dashboard/365" className="hover:underline">
            ← TutorLink 365
          </Link>
        }
        title="Level and reminders"
      />
      <div className="space-y-6">
        <Card>
          <CardHeader title="Your learning" description="Sets the challenges and games you get." />
          <ActionForm action={learningProfileAction} className="space-y-5 px-5 pb-5" submitLabel="Save">
            <Field label="Level" name="level" required>
              <Select id="level" name="level" defaultValue={p.level ? levelGroup(p.level) : ""}>
                <option value="" disabled>
                  Choose your level
                </option>
                {LEVEL_GROUPS.map((l) => (
                  <option key={l} value={l}>
                    {LEVEL_GROUP_LABEL[l]}
                  </option>
                ))}
              </Select>
              <FieldError name="level" />
            </Field>
            <fieldset>
              <legend className="tl-label">Interests</legend>
              <div className="grid gap-2 sm:grid-cols-2">
                {INTERESTS.map((i) => (
                  <Checkbox key={i} name="interests[]" value={i} defaultChecked={p.interests.includes(i)} label={i} />
                ))}
              </div>
            </fieldset>
            <fieldset id="privacy">
              <legend className="tl-label">On leaderboards and my achievement page, show</legend>
              <div className="space-y-2 text-sm text-ink-700">
                {(
                  [
                    ["name", `My display name (${user.displayName ?? user.fullName.split(" ")[0]})`],
                    ["alias", "A nickname"],
                    ["hidden", "Nothing. Leave me off the boards"],
                  ] as const
                )
                  .filter(([v]) => v !== "name" || !minor)
                  .map(([v, label]) => (
                    <label key={v} className="flex min-h-[32px] items-center gap-2">
                      <input type="radio" name="visibility" value={v} defaultChecked={(minor && p.visibility === "name" ? "alias" : p.visibility) === v} className="h-4 w-4 accent-brand-600" />
                      {label}
                    </label>
                  ))}
              </div>
              {minor && <p className="tl-help">Learners under 18 always appear under a nickname.</p>}
            </fieldset>
            <Field label="Nickname" name="alias">
              <Input id="alias" name="alias" defaultValue={p.alias} maxLength={24} />
              <FieldError name="alias" />
            </Field>
            <Checkbox name="showAchievements" defaultChecked={p.showAchievements} label="Let people open my achievement page (badges and streak only)" />
          </ActionForm>
        </Card>
        <Card>
          <CardHeader title="Daily reminders" description={`At most two a day, and none once you have learned. Times are in your timezone (${user.timezone}).`} />
          <ActionForm action={remindersAction} className="space-y-4 px-5 pb-5" submitLabel="Save reminder times">
            <div className="flex items-center justify-between gap-3">
              <Checkbox name="morning" defaultChecked={p.morningReminder} label="Morning reminder" />
              <Select name="morningHour" defaultValue={p.morningHour ?? d["engagement.morning_hour"]} aria-label="Morning time" className="!w-32">
                {[4, 5, 6, 7, 8, 9, 10, 11, 12].map((h) => (
                  <option key={h} value={h}>
                    {hour(h)}
                  </option>
                ))}
              </Select>
            </div>
            <div className="flex items-center justify-between gap-3">
              <Checkbox name="evening" defaultChecked={p.eveningReminder} label="Evening reminder, if my streak is at risk" />
              <Select name="eveningHour" defaultValue={p.eveningHour ?? d["engagement.evening_hour"]} aria-label="Evening time" className="!w-32">
                {[13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23].map((h) => (
                  <option key={h} value={h}>
                    {hour(h)}
                  </option>
                ))}
              </Select>
            </div>
          </ActionForm>
          <div className="border-t border-ink-100 px-5 py-4">
            <PushToggle publicKey={keys.publicKey} devices={devices} />
            <p className="mt-3 text-xs text-ink-500">
              Choose which news also comes by email or push in{" "}
              <Link href="/account#notifications" className="font-semibold text-brand-600 hover:underline">
                Account settings
              </Link>
              .
            </p>
          </div>
        </Card>
      </div>
    </>
  );
}
