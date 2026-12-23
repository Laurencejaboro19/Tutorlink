import Link from "next/link";
import { PageHeader } from "@/components/ui";
import { requireAdmin } from "@/lib/auth";
import { platformDay } from "@/lib/time";
import { EventEditor } from "../event-editor";

export const metadata = { title: "Create event · Admin" };
export const dynamic = "force-dynamic";

export default async function NewEventPage() {
  await requireAdmin("moments.manage");
  const today = platformDay();
  return (
    <>
      <PageHeader eyebrow={<Link href="/admin/moments" className="hover:underline">← Moments and themes</Link>} title="Create event" />
      <EventEditor initial={{ name: "", kind: "theme", rule: { type: "dates", from: today, to: today }, leadDays: 0, tailDays: 0, message: "", linkLabel: null, linkHref: null, palette: { light: { a: "#024ea2", b: "#01a09c", wash: "#eaf2fb" }, dark: { a: "#6aa0e3", b: "#2cc2bd", wash: "#0f2547" } }, motif: "star", animation: "none", interaction: { type: "none" }, priority: 50, enabled: false, doodleUrl: null, heroUrl: null }} />
    </>
  );
}
