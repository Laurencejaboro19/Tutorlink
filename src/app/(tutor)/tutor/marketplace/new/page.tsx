import { redirect } from "next/navigation";
import { ProductForm } from "@/components/product-form";
import { Card, PageHeader } from "@/components/ui";
import { requireTutor } from "@/lib/auth";
import { saveProductAction } from "@/server/product-actions";
import { productOptions } from "@/server/product-options";
import { sellerState } from "@/server/products";

export const metadata = { title: "New product" };
export const dynamic = "force-dynamic";

export default async function NewProductPage() {
  const user = await requireTutor();
  if (!(await sellerState(user.id)).canSell) redirect("/tutor/marketplace");
  const { options, priceHelp } = await productOptions("marketplace");
  return (
    <>
      <PageHeader eyebrow="My Marketplace" title="Add a product" description="Start with the details. You add the files, or copies and delivery, next. Then you send it for review." />
      <Card className="p-5"><ProductForm action={saveProductAction} options={options} priceHelp={priceHelp} /></Card>
    </>
  );
}
