import { ProductForm } from "@/components/product-form";
import { Card, PageHeader } from "@/components/ui";
import { saveWorkAction } from "@/server/originals-actions";
import { productOptions } from "@/server/product-options";
import { requirePublishing } from "@/server/publishing-access";

export const metadata = { title: "New work · Publishing" };
export const dynamic = "force-dynamic";

export default async function NewWorkPage() {
  await requirePublishing("write");
  const { options, priceHelp } = await productOptions("originals");
  return (
    <>
      <PageHeader eyebrow="Publishing" title="New work" description="Details first. Files, people and rights come on the next page." />
      <Card className="p-5"><ProductForm action={saveWorkAction} options={options} priceHelp={priceHelp} /></Card>
    </>
  );
}
