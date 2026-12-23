import { Card, CardHeader, Checkbox, Field, Input } from "@/components/ui";
import { requireAdmin } from "@/lib/auth";
import { saveCategoryAction } from "@/server/marketplace-admin-actions";
import { listCategories } from "@/server/products";
import { AdminForm } from "../../_components/forms";
import { MarketplaceHeader } from "../tabs";

export const metadata = { title: "Marketplace categories · Admin" };
export const dynamic = "force-dynamic";

export default async function ShelvesPage() {
  const admin = await requireAdmin("marketplace.manage");
  const all = await listCategories(undefined, true);
  return (
    <>
      <MarketplaceHeader admin={admin} at="/shelves" />
      <div className="grid gap-6 lg:grid-cols-2">
        {(["marketplace", "originals"] as const).map((scope) => (
          <Card key={scope}>
            <CardHeader title={scope === "marketplace" ? "What tutors can sell" : "TutorLink Originals"} description="Switching one off hides it from new products. Old products keep it." />
            <ul className="divide-y divide-ink-100">
              {[...all.filter((c) => c.scope === scope), null].map((c) => (
                <li key={c?.id ?? "new"} className="px-5 py-3">
                  <AdminForm action={saveCategoryAction} hidden={{ id: c ? String(c.id) : "", scope }} submitLabel={c ? "Save" : "Add"} variant="outline" className="flex flex-wrap items-end gap-3">
                    <div className="min-w-[160px] flex-1"><Field label={c ? "Name" : "New category"} name="name"><Input id={`n-${scope}-${c?.id ?? "new"}`} name="name" defaultValue={c?.name} maxLength={80} /></Field></div>
                    <div className="w-20"><Field label="Order" name="sortOrder"><Input id={`o-${scope}-${c?.id ?? "new"}`} name="sortOrder" type="number" min={0} max={999} defaultValue={c?.sortOrder ?? 100} /></Field></div>
                    <Checkbox name="active" label="On" defaultChecked={c?.active ?? true} />
                  </AdminForm>
                </li>
              ))}
            </ul>
          </Card>
        ))}
      </div>
    </>
  );
}
