import { Badge, Card, CardHeader, Checkbox, Field, Input, PageHeader, Select, Textarea } from "@/components/ui";
import { requireAdmin } from "@/lib/auth";
import { formatDate } from "@/lib/time";
import { redemptionAction, rewardItemAction } from "@/server/engagement-admin-actions";
import { GAME_KEYS, GAMES } from "@/server/games";
import { listRedemptions, listRewardItems, REWARD_KIND_LABEL, type RewardItem } from "@/server/rewards";
import { AdminForm, FieldError } from "../../_components/forms";
import { Tabs365 } from "../nav";

export const metadata = { title: "Rewards · TutorLink 365 · Admin" };
export const dynamic = "force-dynamic";

function ItemForm({ i }: { i?: RewardItem }) {
  const id = i?.id ?? "new";
  return (
    <AdminForm action={rewardItemAction} hidden={i ? { id: i.id } : {}} submitLabel={i ? "Save reward" : "Add reward"}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Kind" name="kind" required>
          <Select id={`kind-${id}`} name="kind" defaultValue={i?.kind ?? "opportunity"}>
            {Object.entries(REWARD_KIND_LABEL).map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Cost in credits" name="costNgn" required>
          <Input id={`cost-${id}`} name="costNgn" inputMode="decimal" defaultValue={i ? Number(i.costNgn) : ""} required />
          <FieldError name="costNgn" />
        </Field>
        <Field label="Name" name="name" required>
          <Input id={`name-${id}`} name="name" defaultValue={i?.name} maxLength={80} required />
          <FieldError name="name" />
        </Field>
        <Field label="Times each student can redeem it" name="perUserLimit">
          <Input id={`limit-${id}`} name="perUserLimit" type="number" min={1} max={100} defaultValue={i?.perUserLimit ?? 1} />
        </Field>
        <Field label="Game to unlock" name="game" help="Only for a game reward.">
          <Select id={`game-${id}`} name="game" defaultValue={i?.payload.game ?? ""}>
            <option value="">None</option>
            {GAME_KEYS.map((g) => (
              <option key={g} value={g}>
                {GAMES[g].name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Resource address" name="url" help="Only for a learning resource.">
          <Input id={`url-${id}`} name="url" defaultValue={i?.payload.url ?? ""} placeholder="https://" />
        </Field>
        <Field label="How many are left" name="stock" help="Blank means no limit.">
          <Input id={`stock-${id}`} name="stock" type="number" min={0} defaultValue={i?.stock ?? ""} />
        </Field>
      </div>
      <Field label="Description" name="description" required>
        <Textarea id={`desc-${id}`} name="description" defaultValue={i?.description} maxLength={400} className="!min-h-[70px]" required />
        <FieldError name="description" />
      </Field>
      <Checkbox name="active" defaultChecked={i?.active ?? true} label="Students can redeem this" />
    </AdminForm>
  );
}

export default async function Rewards365Page() {
  await requireAdmin("engagement.manage");
  const [items, redemptions] = await Promise.all([listRewardItems(), listRedemptions()]);
  const pending = redemptions.filter((r) => r.r.status === "pending");
  return (
    <>
      <PageHeader title="Rewards" description="What students can use credits on, besides money off sessions. The share of a session that credits can cover is in Platform settings." />
      <Tabs365 at="/rewards" />
      {pending.length > 0 && (
        <Card className="mb-6">
          <CardHeader title={`Waiting for you (${pending.length})`} description="Arrange the opportunity, or give the credits back." />
          <ul className="divide-y divide-ink-100 border-t border-ink-100">
            {pending.map(({ r, item, name, email }) => (
              <li key={r.id} className="grid gap-3 px-5 py-4 md:grid-cols-2">
                <p className="text-sm">
                  <span className="font-semibold text-ink-900">{item}</span>
                  <span className="block text-ink-600">
                    {name} · {email}
                  </span>
                  <span className="block text-xs text-ink-500">
                    {formatDate(r.createdAt)} · {Number(r.costNgn)} credits
                  </span>
                </p>
                <AdminForm action={redemptionAction} hidden={{ id: r.id }} submitLabel="Save">
                  <Select name="outcome" aria-label="Outcome" defaultValue="fulfilled">
                    <option value="fulfilled">Done</option>
                    <option value="refunded">Return the credits</option>
                  </Select>
                  <Input name="note" placeholder="Note the student will see" aria-label="Note" maxLength={300} required />
                  <FieldError name="note" />
                </AdminForm>
              </li>
            ))}
          </ul>
        </Card>
      )}
      <Card className="mb-6">
        <CardHeader title="Rewards on offer" />
        <ul className="divide-y divide-ink-100 border-t border-ink-100">
          {items.map((i) => (
            <li key={i.id}>
              <details>
                <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2 px-5 py-3 text-sm">
                  <span className="font-medium text-ink-900">
                    {i.name} <span className="font-normal text-ink-500">· {REWARD_KIND_LABEL[i.kind]}</span>
                  </span>
                  <span className="flex items-center gap-2">
                    <span className="font-semibold">{Number(i.costNgn).toLocaleString("en-NG")} credits</span>
                    {!i.active && <Badge tone="neutral">Off</Badge>}
                  </span>
                </summary>
                <div className="px-5 pb-5">
                  <ItemForm i={i} />
                </div>
              </details>
            </li>
          ))}
        </ul>
        <details className="border-t border-ink-100 px-5 py-4">
          <summary className="cursor-pointer text-sm font-semibold text-brand-600">Add a reward</summary>
          <div className="mt-4">
            <ItemForm />
          </div>
        </details>
      </Card>
      <Card>
        <CardHeader title="Recent redemptions" />
        <ul className="divide-y divide-ink-100 px-5 pb-3 text-sm">
          {redemptions.length === 0 && <li className="py-2 text-ink-600">None yet.</li>}
          {redemptions.map(({ r, item, name }) => (
            <li key={r.id} className="flex justify-between gap-3 py-2">
              <span>
                {item} · {name}
              </span>
              <span className="shrink-0 text-ink-500">
                {r.status} · {formatDate(r.createdAt)}
              </span>
            </li>
          ))}
        </ul>
      </Card>
    </>
  );
}
