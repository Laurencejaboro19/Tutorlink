import Link from "next/link";
import { notFound } from "next/navigation";
import { Card, CardHeader, Field, Input, PageHeader } from "@/components/ui";
import { requireAdmin } from "@/lib/auth";
import { formatDateTime, platformDay } from "@/lib/time";
import { getEvent } from "@/server/moments";
import { activateEventAction, deleteEventAction, eventArtAction } from "@/server/moments-actions";
import { mediaUrl } from "@/server/media";
import { AdminForm } from "../../_components/forms";
import { EventEditor } from "../event-editor";

export const metadata = { title: "Event · Admin" };
export const dynamic = "force-dynamic";

const ART = [
  ["doodle", "Logo for this event", "PNG with a clear background works best. It shows beside the message; the normal logo stays in the menu."],
  ["hero", "Homepage picture", "Shown faintly behind the top of the homepage."],
] as const;

export default async function EventPage({ params }: PageProps<"/admin/moments/[id]">) {
  await requireAdmin("moments.manage");
  const { id } = await params;
  const e = /^[0-9a-f-]{36}$/.test(id) ? await getEvent(id) : null;
  if (!e) notFound();
  const forced = e.forcedUntil && e.forcedUntil > new Date();
  const url = { doodle: e.doodleAssetId && mediaUrl(e.doodleAssetId), hero: e.heroAssetId && mediaUrl(e.heroAssetId) };
  return (
    <>
      <PageHeader eyebrow={<Link href="/admin/moments" className="hover:underline">← Moments and themes</Link>} title={e.name} />
      <EventEditor key={e.updatedAt.toISOString()} initial={{ id: e.id, name: e.name, kind: e.kind, rule: e.rule, leadDays: e.leadDays, tailDays: e.tailDays, message: e.message, linkLabel: e.linkLabel, linkHref: e.linkHref, palette: e.palette, motif: e.motif, animation: e.animation, interaction: e.interaction, priority: e.priority, enabled: e.enabled, doodleUrl: url.doodle || null, heroUrl: url.hero || null }} />
      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        {ART.map(([slot, title, help]) => (
          <Card key={slot}>
            <CardHeader title={title} description={help} />
            <div className="space-y-3 px-5 pb-5">
              {url[slot] && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={url[slot]} alt="" className="max-h-28 rounded-[var(--radius-md)] border border-ink-100 object-contain" />
              )}
              <AdminForm action={eventArtAction} hidden={{ id: e.id, slot }} submitLabel="Upload" variant="outline">
                <input type="file" name="file" accept="image/png,image/jpeg,image/webp" aria-label={title} className="block w-full text-sm" />
              </AdminForm>
              {url[slot] && <AdminForm action={eventArtAction} hidden={{ id: e.id, slot, clear: "true" }} submitLabel="Remove picture" variant="outline" inline />}
            </div>
          </Card>
        ))}
        <Card>
          <CardHeader title="Switch on now" description="Shows this event straight away, ahead of any other, until the end of the day you choose." />
          <div className="space-y-3 px-5 pb-5">
            {forced && <p className="text-sm font-medium text-success-600">On by hand until {formatDateTime(e.forcedUntil!)}.</p>}
            <AdminForm action={activateEventAction} hidden={{ id: e.id }} submitLabel="Switch on now" variant="secondary">
              <Field label="Last day" name="until">
                <Input id="until" name="until" type="date" min={platformDay()} defaultValue={platformDay()} required />
              </Field>
            </AdminForm>
            {forced && <AdminForm action={activateEventAction} hidden={{ id: e.id, until: "" }} submitLabel="Go back to its dates" variant="outline" inline />}
          </div>
        </Card>
        <Card>
          <CardHeader title="Delete" description="Removes the event and its pictures. Switching it off keeps it for next year." />
          <div className="px-5 pb-5">
            <AdminForm action={deleteEventAction} hidden={{ id: e.id }} submitLabel="Delete event" variant="danger" />
          </div>
        </Card>
      </div>
    </>
  );
}
