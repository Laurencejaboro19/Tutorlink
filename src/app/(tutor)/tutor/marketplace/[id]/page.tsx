import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { DeliveryForm } from "@/components/delivery-form";
import { Cover } from "@/components/product-card";
import { CoverForm, ProductFiles, type FileRow } from "@/components/product-files";
import { ProductForm } from "@/components/product-form";
import { Alert, Badge, Card, CardHeader, Checkbox, Field, Input, PageHeader, buttonClass } from "@/components/ui";
import { requireTutor } from "@/lib/auth";
import { blobConfigured } from "@/lib/blob";
import { formatDateTime } from "@/lib/time";
import { deleteProductAction, discardRevisionAction, putOnSaleAction, saveProductAction, submitProductAction, takeOffSaleAction, withdrawProductAction } from "@/server/product-actions";
import { listFiles, nextVersion } from "@/server/product-files";
import { productOptions } from "@/server/product-options";
import { SCAN_LABELS } from "@/server/scanning";
import { isLive, isLocked, listCategories, ownProduct, PRODUCT_STATUS, productHistory, RIGHTS_STATEMENT, sellerState } from "@/server/products";

export const metadata = { title: "Product" };
export const dynamic = "force-dynamic";

export default async function ProductPage({ params }: PageProps<"/tutor/marketplace/[id]">) {
  const user = await requireTutor();
  const p = await ownProduct(user.id, (await params).id).catch(() => null);
  if (!p || p.origin !== "tutor") notFound();
  const [state, { options, priceHelp }, files, events, cats] = await Promise.all([sellerState(user.id), productOptions("marketplace"), listFiles(p.id, nextVersion(p), ["main", "preview"]), productHistory(p.id), listCategories("marketplace", true)]);
  const live = isLive(p);
  const printed = p.delivery === "physical";
  const closed = ["removed", "archived"].includes(p.status);
  const edit = state.canSell && !isLocked(p) && !closed;
  const d = p.revision ?? p;
  const rows = (kind: "main" | "preview"): FileRow[] => files.filter((f) => f.kind === kind).map((f) => ({ id: f.id, kind, title: f.title, contentType: f.contentType, sizeBytes: f.sizeBytes, pages: f.pages, warnings: f.warnings, isNew: f.addedIn > p.liveVersion && live, scan: SCAN_LABELS[f.scanStatus] ?? null }));
  const one = (action: typeof putOnSaleAction, label: string, variant: "outline" | "danger" = "outline") => (
    <ActionForm action={action} submitLabel={label} submitVariant={variant}><input type="hidden" name="id" value={p.id} /></ActionForm>
  );
  const waiting = p.status === "submitted" || p.revisionStatus === "submitted";
  const canSend = edit && (live ? !!p.revision : true);
  const st = PRODUCT_STATUS[p.status];
  return (
    <>
      <PageHeader eyebrow={<Link href="/tutor/marketplace" className="hover:underline">← My Marketplace</Link>} title={d.title} action={p.status === "published" ? <Link href={`/materials/${p.id}`} className={buttonClass("outline", "sm")}>See it in the shop</Link> : undefined} />
      <div className="mb-6 flex flex-wrap items-center gap-2"><Badge tone={st.tone}>{st.label}</Badge>{printed && <Badge tone={p.stock ? "neutral" : "warning"}>{p.stock ? `${p.stock} in stock` : "No copies"}</Badge>}{p.revisionStatus && <Badge tone={p.revisionStatus === "rejected" ? "danger" : "warning"}>{p.revisionStatus === "submitted" ? "Update in review" : p.revisionStatus === "rejected" ? "Update needs changes" : "Update not sent yet"}</Badge>}{live && <span className="text-sm text-ink-500">Edition {p.liveVersion}</span>}</div>
      {p.reviewNote && (p.status === "rejected" || p.revisionStatus === "rejected" || p.status === "suspended" || p.status === "removed") && <Alert tone="warning" title={p.status === "suspended" || p.status === "removed" ? "Message from our team" : "What to change"} className="mb-6">{p.reviewNote}</Alert>}
      {waiting && <Alert tone="info" title="Our team is checking it" className="mb-6">You will get a notification with the answer. Take it back if you want to change something first.</Alert>}
      {!state.canSell && !closed && <Alert tone="warning" className="mb-6">{state.reason} You can look at this product, but not change it.</Alert>}
      {live && edit && <Alert tone="info" className="mb-6">A new price works at once. Other changes and new files go to buyers after our team approves them, and people who already bought it get them too.</Alert>}

      <div className="grid gap-6 lg:grid-cols-[1fr_260px]">
        <div className="space-y-6">
          <Card className="space-y-6 p-5">
            <ProductFiles productId={p.id} kind="main" files={rows("main")} editable={edit} direct={blobConfigured()} title={printed ? "Files that come with it" : "What buyers get"} help={`${printed ? "Only if you want to give some. " : ""}PDF, Word, PowerPoint, Excel or EPUB up to 60 MB. Audio and video up to 500 MB. A web page with its files as a ZIP, up to 25 MB. Each copy carries the buyer's name.`} />
            <ProductFiles productId={p.id} kind="preview" files={rows("preview")} editable={edit} direct={blobConfigured()} title="Free preview" help={printed ? "Needed for printed material: a few sample pages or a photo. Up to 20 MB." : "A few sample pages, or a short clip, that anyone can open. Up to 20 MB."} />
          </Card>
          {printed && <Card className="p-5"><h2 className="mb-4 font-semibold text-ink-900">Copies and delivery</h2><DeliveryForm key={`${p.stock}:${p.updatedAt.getTime()}`} id={p.id} stock={p.stock} fee={p.deliveryFeeNgn} note={p.deliveryNote} disabled={!state.canSell || closed} /></Card>}
          <Card className="p-5">
            <ProductForm key={p.updatedAt.getTime()} action={saveProductAction} options={{ ...options, categories: options.categories.some((c) => c.id === d.categoryId) ? options.categories : cats }} priceHelp={priceHelp} disabled={!edit} value={{ id: p.id, title: d.title, description: d.description, categoryId: d.categoryId, subjectId: d.subjectId, examId: d.examId, level: d.level ?? "", length: d.length ?? "", priceNgn: p.priceNgn }}>
              {live && <Field label="What is new?" name="notes" help="Buyers see this with the update."><Input id="notes" name="notes" maxLength={500} defaultValue={p.revision?.notes ?? ""} /></Field>}
            </ProductForm>
          </Card>
        </div>
        <div className="space-y-6">
          <Card className="p-5">
            <div className="mx-auto mb-3 aspect-[3/4] w-40 overflow-hidden rounded-[var(--radius-md)]"><Cover p={{ coverAssetId: d.coverAssetId, title: d.title, origin: "tutor", category: cats.find((c) => c.id === d.categoryId)?.name ?? "" }} /></div>
            {edit && <CoverForm productId={p.id} has={!!d.coverAssetId} />}
          </Card>
          {canSend && (
            <Card className="p-5">
              <h2 className="font-semibold text-ink-900">Send for review</h2>
              <ActionForm action={submitProductAction} submitLabel={live ? "Send the update" : "Send for review"} className="mt-3 space-y-3">
                <input type="hidden" name="id" value={p.id} />
                <Checkbox name="rights" label={RIGHTS_STATEMENT} />
              </ActionForm>
            </Card>
          )}
          {!closed && (
            <Card className="flex flex-col gap-3 p-5">
              {waiting && one(withdrawProductAction, "Take it back")}
              {p.revision && p.revisionStatus !== "submitted" && one(discardRevisionAction, "Drop the changes")}
              {p.status === "published" && one(takeOffSaleAction, "Take off sale")}
              {p.status === "approved" && state.canSell && one(putOnSaleAction, "Put on sale")}
              {p.status !== "suspended" && !waiting && (
                <details><summary className="inline-flex min-h-11 cursor-pointer items-center text-sm font-medium text-danger-600">{live ? "Close this product" : "Delete this draft"}</summary><p className="mb-2 text-sm text-ink-600">{live ? "It leaves the shop for good. People who bought it keep it." : "The draft and its files are deleted."}</p>{one(deleteProductAction, live ? "Yes, close it" : "Yes, delete it", "danger")}</details>
              )}
            </Card>
          )}
          <Card>
            <CardHeader title="History" />
            <ul className="space-y-2 px-5 pb-5 text-xs text-ink-600">{events.map(({ e }) => <li key={e.id}><strong className="text-ink-800">{PRODUCT_STATUS[e.toStatus as keyof typeof PRODUCT_STATUS]?.label ?? e.toStatus}</strong>{e.note ? `: ${e.note}` : ""}<br />{formatDateTime(e.createdAt)}</li>)}</ul>
          </Card>
        </div>
      </div>
    </>
  );
}
