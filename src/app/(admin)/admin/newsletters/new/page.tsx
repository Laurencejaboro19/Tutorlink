import Link from "next/link";
import { PageHeader } from "@/components/ui";
import { requireAdmin } from "@/lib/auth";
import { DYNAMIC, type DynamicKey } from "@/lib/newsletter-blocks";
import { SEGMENTS } from "@/server/newsletter";
import { saveCampaignAction } from "@/server/newsletter-actions";
import { dynamicData } from "@/server/newsletter-content";
import { Composer } from "../composer";

export const metadata = { title: "Write a newsletter · Admin" };
export const dynamic = "force-dynamic";

export default async function NewNewsletterPage() {
  await requireAdmin("newsletter.create");
  return (
    <>
      <PageHeader eyebrow={<Link href="/admin/newsletters" className="hover:underline">← Newsletters</Link>} title="Write a newsletter" />
      <Composer action={saveCampaignAction} hidden={{}} submitLabel="Save draft" name="" alsoNotify={false} segments={SEGMENTS} baseUrl="" dynamic={await dynamicData(Object.keys(DYNAMIC) as DynamicKey[], null)} initial={{ subject: "", preheader: "", audience: [], blocks: [{ type: "heading", text: "" }, { type: "text", text: "Hello {{first_name}},\n\n" }] }} />
    </>
  );
}
