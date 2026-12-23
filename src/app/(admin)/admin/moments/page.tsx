import Link from "next/link";
import { Motif } from "@/components/moment-art";
import { Badge, ButtonLink, Card, PageHeader } from "@/components/ui";
import { requireAdmin } from "@/lib/auth";
import { ruleLabel, shadeStyle } from "@/lib/moments";
import { formatDate, platformDay } from "@/lib/time";
import { listEvents } from "@/server/moments";
import { toggleEventAction } from "@/server/moments-actions";
import { AdminForm } from "../_components/forms";

export const metadata = { title: "Moments and themes · Admin" };
export const dynamic = "force-dynamic";

const STATE = { primary: ["On now", "success"], secondary: ["Message showing now", "brand"], waiting: ["Ready", "neutral"], off: ["Off", "neutral"] } as const;

export default async function MomentsPage() {
  await requireAdmin("moments.manage");
  const events = await listEvents();
  const today = platformDay();
  return (
    <>
      <PageHeader title="Moments and themes" description="Each event dresses the site on its dates and takes itself off afterwards. When two overlap, the higher priority wins and the other shows as a message." action={<ButtonLink href="/admin/moments/new" variant="secondary" size="sm">Create event</ButtonLink>} />
      <Card>
        <ul className="divide-y divide-ink-100">
          {events.map(({ e, window, state }) => (
            <li key={e.id} className="flex flex-wrap items-center gap-4 px-5 py-3">
              <span style={shadeStyle(e.palette.light)} className="rounded-[var(--radius-md)] bg-ink-50 p-1.5">
                <Motif name={e.motif} size={34} />
              </span>
              <div className="min-w-0 flex-1 basis-52">
                <Link href={`/admin/moments/${e.id}`} className="font-semibold text-ink-900 hover:text-brand-600">
                  {e.name}
                </Link>
                <p className="text-xs text-ink-500">
                  {ruleLabel(e.rule)}
                  {window ? ` · ${window.running ? "until" : "next"} ${formatDate(window.running ? window.to : window.from)}` : " · dates have passed"}
                  {e.kind === "announcement" ? " · message only" : ""} · priority {e.priority}
                </p>
              </div>
              <Badge tone={STATE[state][1]}>{STATE[state][0]}</Badge>
              <AdminForm action={toggleEventAction} hidden={{ id: e.id, enabled: e.enabled ? "false" : "true" }} submitLabel={e.enabled ? "Switch off" : "Switch on"} variant="outline" inline />
            </li>
          ))}
        </ul>
      </Card>
      <p className="mt-4 text-sm text-ink-500">Today is {formatDate(today)}. Eid follows the moon, so its two events are off until you confirm the dates.</p>
    </>
  );
}
