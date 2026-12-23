import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { Card, Checkbox, Field, Input, PageHeader, Textarea } from "@/components/ui";
import { getCurrentUser } from "@/lib/auth";
import { productPage } from "@/server/products";
import { reportCopyrightAction } from "@/server/product-actions";

export const metadata = { title: "Report copyright", robots: { index: false } };
export const dynamic = "force-dynamic";

export default async function ReportPage({ params }: PageProps<"/materials/[id]/report">) {
  const user = await getCurrentUser();
  const d = await productPage((await params).id, user);
  if (!d) notFound();
  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-8 sm:px-6">
      <PageHeader eyebrow={<Link href={`/materials/${d.id}`} className="hover:underline">← {d.title}</Link>} title="Report copyright" description="For the owner of the work, or someone who speaks for them. We take material down when a report is right." />
      <Card className="p-5">
        <ActionForm action={reportCopyrightAction} submitLabel="Send report" className="space-y-4" resetOnSuccess>
          <input type="hidden" name="productId" value={d.id} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Your name" name="name" required><Input id="name" name="name" defaultValue={user?.fullName} maxLength={120} required /></Field>
            <Field label="Email for our reply" name="email" required><Input id="email" name="email" type="email" defaultValue={user?.email} maxLength={200} required /></Field>
          </div>
          <Field label="Which work is yours, and what was copied?" name="work" required><Textarea id="work" name="work" maxLength={3000} required /></Field>
          <Field label="Where can we check? (ISBN, web address, publisher)" name="evidence"><Input id="evidence" name="evidence" maxLength={1000} /></Field>
          <Checkbox name="truth" label="I own this work or act for its owner, and what I wrote here is true." />
        </ActionForm>
      </Card>
    </div>
  );
}
