import { BadgeArt } from "@/components/badge-art";
import { Badge, Card, CardHeader, Checkbox, Field, Input, PageHeader, Select } from "@/components/ui";
import { requireAdmin } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { settingDescriptions } from "@/server/admin";
import { BADGE_ICONS, BADGE_TONES, ENGAGEMENT_SETTINGS, listApprovedActivities, listBadges, listEntitlements, listMilestones } from "@/server/engagement-admin";
import { approvedActivityAction, approvedActivityToggleAction, badgeAction, engagementSettingAction, entitlementAction, milestoneAction } from "@/server/engagement-admin-actions";
import { formatDate, platformDay } from "@/lib/time";
import { AdminForm, FieldError } from "../../_components/forms";
import { Tabs365 } from "../nav";

export const metadata = { title: "Milestones and rules · Admin" };
export const dynamic = "force-dynamic";

const PLAN = { free: "Free", premium: "Premium", premium_plus: "Premium+" } as const;
const FEATURE: Record<string, string> = { "challenge.create": "Create challenges", "marketplace.sell": "Sell on the marketplace" };
const label = (k: string) => k.replace("engagement.", "").replaceAll("_", " ").replace(/^./, (c) => c.toUpperCase());

export default async function Setup365Page() {
  const viewer = await requireAdmin("engagement.manage");
  const [milestones, badges, settings, plans, codes] = await Promise.all([listMilestones(), listBadges(), getSettings(ENGAGEMENT_SETTINGS), listEntitlements(), listApprovedActivities()]);
  const badgeOptions = badges.filter((b) => b.b.active);
  const milestoneFields = (m?: (typeof milestones)[number]) => (
    <div className="grid gap-3 sm:grid-cols-2">
      {!m && (
        <Field label="Days in a row" name="days" required>
          <Input id="days" name="days" type="number" min={1} max={3650} required />
          <FieldError name="days" />
        </Field>
      )}
      <Field label="Title" name="title" required>
        <Input id={`title-${m?.days ?? "new"}`} name="title" defaultValue={m?.title} maxLength={60} required />
        <FieldError name="title" />
      </Field>
      <Field label="Credits" name="rewardNgn" required>
        <Input id={`reward-${m?.days ?? "new"}`} name="rewardNgn" inputMode="decimal" defaultValue={m ? Number(m.rewardNgn) : 0} required />
        <FieldError name="rewardNgn" />
      </Field>
      <Field label="Protection tokens" name="protectionTokens">
        <Input id={`tokens-${m?.days ?? "new"}`} name="protectionTokens" type="number" min={0} max={5} defaultValue={m?.protectionTokens ?? 0} />
      </Field>
      <Field label="Badge" name="badgeKey">
        <Select id={`badge-${m?.days ?? "new"}`} name="badgeKey" defaultValue={m?.badgeKey ?? ""}>
          <option value="">No badge</option>
          {badgeOptions.map(({ b }) => (
            <option key={b.key} value={b.key}>
              {b.name}
            </option>
          ))}
        </Select>
      </Field>
      <div className="self-end pb-2">
        <Checkbox name="active" defaultChecked={m?.active ?? true} label="In use" />
      </div>
    </div>
  );
  return (
    <>
      <PageHeader title="Milestones and rules" description="Changes apply from now on. Rewards already given are never taken back by a change here." />
      <Tabs365 at="/setup" />
      <div className="space-y-6">
        <Card>
          <CardHeader title="Streak milestones" />
          <ul className="divide-y divide-ink-100 border-t border-ink-100">
            {milestones.map((m) => (
              <li key={m.days}>
                <details>
                  <summary className="flex cursor-pointer flex-wrap items-center gap-3 px-5 py-3 text-sm">
                    <BadgeArt icon={m.icon} tone={m.tone} size={36} locked={!m.active} />
                    <span className="w-20 font-bold tabular-nums text-ink-900">{m.days} days</span>
                    <span className="min-w-0 flex-1 text-ink-700">{m.title}</span>
                    <span className="font-semibold text-ink-900">{Number(m.rewardNgn).toLocaleString("en-NG")} credits</span>
                    {m.protectionTokens > 0 && <Badge tone="teal">+{m.protectionTokens} token{m.protectionTokens > 1 ? "s" : ""}</Badge>}
                    {!m.active && <Badge tone="neutral">Off</Badge>}
                  </summary>
                  <div className="px-5 pb-5">
                    <AdminForm action={milestoneAction} hidden={{ days: String(m.days) }} submitLabel="Save milestone">
                      {milestoneFields(m)}
                    </AdminForm>
                  </div>
                </details>
              </li>
            ))}
          </ul>
          <details className="border-t border-ink-100 px-5 py-4">
            <summary className="cursor-pointer text-sm font-semibold text-brand-600">Add a milestone</summary>
            <div className="mt-4">
              <AdminForm action={milestoneAction} hidden={{ isNew: "on" }} submitLabel="Add milestone">
                {milestoneFields()}
              </AdminForm>
            </div>
          </details>
        </Card>

        <Card>
          <CardHeader title="Achievement badges" />
          <ul className="grid gap-px border-t border-ink-100 sm:grid-cols-2">
            {[...badges.map((x) => x), null].map((x) => (
              <li key={x?.b.key ?? "new"} className="px-5 py-3">
                <details>
                  <summary className="flex cursor-pointer items-center gap-3 text-sm">
                    <BadgeArt icon={x?.b.icon ?? "star"} tone={x?.b.tone ?? "brand"} size={36} locked={!x || !x.b.active} />
                    <span className={x ? "font-semibold text-ink-900" : "font-semibold text-brand-600"}>
                      {x?.b.name ?? "Create a badge"}
                      {x && <span className="block text-xs font-normal text-ink-500">Held by {x.holders}</span>}
                    </span>
                  </summary>
                  <div className="mt-3">
                    <AdminForm action={badgeAction} hidden={x ? { key: x.b.key } : {}} submitLabel={x ? "Save badge" : "Create badge"}>
                      <Input name="name" defaultValue={x?.b.name} placeholder="Name" aria-label="Badge name" maxLength={60} required />
                      <FieldError name="name" />
                      <Input name="description" defaultValue={x?.b.description} placeholder="How it is earned" aria-label="Description" maxLength={200} required />
                      <FieldError name="description" />
                      <div className="grid grid-cols-2 gap-2">
                        <Select name="icon" defaultValue={x?.b.icon ?? "star"} aria-label="Icon">
                          {BADGE_ICONS.map((i) => (
                            <option key={i}>{i}</option>
                          ))}
                        </Select>
                        <Select name="tone" defaultValue={x?.b.tone ?? "brand"} aria-label="Colour">
                          {BADGE_TONES.map((t) => (
                            <option key={t}>{t}</option>
                          ))}
                        </Select>
                      </div>
                      <Checkbox name="active" defaultChecked={x?.b.active ?? true} label="In use" />
                    </AdminForm>
                  </div>
                </details>
              </li>
            ))}
          </ul>
        </Card>

        <Card id="settings">
          <CardHeader title="Protection, reminders, leaderboards and games" />
          <ul className="divide-y divide-ink-100 border-t border-ink-100">
            {ENGAGEMENT_SETTINGS.map((k) => {
              const v = settings[k];
              return (
                <li key={k} className="grid gap-2 px-5 py-3 md:grid-cols-[1fr_260px] md:items-center">
                  <div>
                    <p className="text-sm font-medium text-ink-900">{label(k)}</p>
                    <p className="text-xs text-ink-500">{settingDescriptions[k]}</p>
                  </div>
                  <AdminForm action={engagementSettingAction} hidden={{ key: k }} submitLabel="Save" variant="outline" className="flex items-center gap-2 [&>div:last-child]:!mt-0">
                    {typeof v === "boolean" ? (
                      <Select name="value" defaultValue={String(v)} aria-label={label(k)}>
                        <option value="true">On</option>
                        <option value="false">Off</option>
                      </Select>
                    ) : (
                      <Input name="value" type="number" defaultValue={String(v)} aria-label={label(k)} />
                    )}
                  </AdminForm>
                </li>
              );
            })}
          </ul>
        </Card>

        <Card>
          <CardHeader title="What each tutor plan includes" description="Free tutors can never create challenges, and selling needs Premium+. Those two rules are fixed." />
          <ul className="divide-y divide-ink-100 border-t border-ink-100">
            {plans
              .filter((p) => !(p.feature === "challenge.create" && p.planCode === "free") && !(p.feature === "marketplace.sell" && p.planCode !== "premium_plus"))
              .map((p) => (
                <li key={`${p.planCode}-${p.feature}`} className="px-5 py-4">
                  <p className="mb-2 text-sm font-medium text-ink-900">
                    {PLAN[p.planCode]}: {FEATURE[p.feature] ?? p.feature}
                  </p>
                  {viewer.permissions.has("plans.configure") ? (
                    <AdminForm action={entitlementAction} hidden={{ planCode: p.planCode, feature: p.feature }} submitLabel="Save rule" variant="outline" stepUp>
                      <Checkbox name="allowed" defaultChecked={p.allowed} label="Included in this plan" />
                      <Input name="monthlyLimit" type="number" min={0} defaultValue={p.monthlyLimit ?? ""} placeholder="No monthly limit" aria-label="New items per month" />
                    </AdminForm>
                  ) : (
                    <p className="text-sm text-ink-600">
                      {p.allowed ? "Included" : "Not included"}
                      {p.monthlyLimit !== null ? `, ${p.monthlyLimit} a month` : ""}
                    </p>
                  )}
                </li>
              ))}
          </ul>
        </Card>

        <Card>
          <CardHeader title="Approved learning activities" description="For webinars, school programmes and competitions. Give the code out during the event; it counts one learning day per student." />
          <div className="grid gap-6 px-5 pb-5 lg:grid-cols-2">
            <AdminForm action={approvedActivityAction} hidden={{}} submitLabel="Approve activity">
              <Field label="Title" name="title" required>
                <Input id="act-title" name="title" maxLength={140} required />
                <FieldError name="title" />
              </Field>
              <Field label="Code" name="code" required help="6 or more letters and numbers. It is stored scrambled, so note it down.">
                <Input id="act-code" name="code" maxLength={30} autoComplete="off" required />
                <FieldError name="code" />
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="First day" name="opensOn" required>
                  <Input id="act-from" name="opensOn" type="date" defaultValue={platformDay()} required />
                </Field>
                <Field label="Last day" name="closesOn" required>
                  <Input id="act-to" name="closesOn" type="date" defaultValue={platformDay()} required />
                </Field>
              </div>
            </AdminForm>
            <ul className="divide-y divide-ink-100 text-sm">
              {codes.length === 0 && <li className="text-ink-600">None yet.</li>}
              {codes.map(({ a, used }) => (
                <li key={a.id} className="flex items-start justify-between gap-3 py-3">
                  <span>
                    <span className="font-medium text-ink-900">{a.title}</span>
                    <span className="block text-xs text-ink-500">
                      {formatDate(a.opensOn)} to {formatDate(a.closesOn)} · used by {used}
                    </span>
                  </span>
                  <AdminForm action={approvedActivityToggleAction} hidden={{ id: a.id, active: a.active ? "false" : "true" }} submitLabel={a.active ? "Turn off" : "Turn on"} variant="outline" inline />
                </li>
              ))}
            </ul>
          </div>
        </Card>
      </div>
    </>
  );
}
