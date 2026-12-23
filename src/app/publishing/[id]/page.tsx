import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { DeliveryForm } from "@/components/delivery-form";
import { Cover } from "@/components/product-card";
import { CoverForm, ProductFiles, type FileRow } from "@/components/product-files";
import { ProductForm } from "@/components/product-form";
import { Alert, Badge, Card, CardHeader, Checkbox, Field, Input, PageHeader, Select, Textarea, buttonClass } from "@/components/ui";
import { PUBLISHING_ROLES } from "@/db/schema";
import { blobConfigured } from "@/lib/blob";
import type { FileKind } from "@/lib/product-files";
import { formatDate, formatDateTime } from "@/lib/time";
import { openWork, PUBLISHING_LABEL, RIGHTS_BASIS } from "@/server/originals";
import { addContributorAction, moveWorkAction, releaseEditionAction, removeContributorAction, saveRightsAction, saveWorkAction } from "@/server/originals-actions";
import { productOptions } from "@/server/product-options";
import { SCAN_LABELS } from "@/server/scanning";
import { listCategories, PRODUCT_STATUS } from "@/server/products";
import { requirePublishing } from "@/server/publishing-access";
import { RightsFields } from "./rights-fields";

export const metadata = { title: "Work · Publishing" };
export const dynamic = "force-dynamic";

export default async function WorkPage({ params }: PageProps<"/publishing/[id]">) {
  const { actor, c } = await requirePublishing();
  const d = await openWork(actor, (await params).id);
  if (!d) notFound();
  const { p, moves, edit } = d;
  const [{ options, priceHelp }, cats] = await Promise.all([productOptions("originals"), listCategories("originals", true)]);
  const rows = (kind: FileKind): FileRow[] => d.files.filter((f) => f.kind === kind).map((f) => ({ id: f.id, kind, title: f.title, contentType: f.contentType, sizeBytes: f.sizeBytes, pages: f.pages, warnings: f.warnings, isNew: f.addedIn > p.liveVersion && p.liveVersion > 0, scan: SCAN_LABELS[f.scanStatus] ?? null }));
  const direct = blobConfigured();
  const pending = p.status === "published" && d.files.some((f) => f.addedIn > p.liveVersion && f.kind !== "rights");
  const people = c.manage || c.rights;
  return (
    <>
      <PageHeader eyebrow={<Link href="/publishing" className="hover:underline">← Works</Link>} title={p.title} action={p.status === "published" ? <Link href={`/materials/${p.id}`} className={buttonClass("outline", "sm")}>See it in the shop</Link> : undefined} />
      <div className="mb-6 flex flex-wrap items-center gap-2"><Badge tone={PRODUCT_STATUS[p.status].tone}>{p.status === "published" ? "Published" : PRODUCT_STATUS[p.status].label}</Badge>{p.liveVersion > 0 && <span className="text-sm text-ink-500">Edition {p.liveVersion}{p.publishedAt ? `, first published ${formatDate(p.publishedAt)}` : ""}</span>}</div>
      {p.reviewNote && p.status === "rejected" && <Alert tone="warning" title="What to change" className="mb-6">{p.reviewNote}</Alert>}
      {d.rightsProblem && (c.rights || c.publish) && !["draft", "in_development", "archived"].includes(p.status) && <Alert tone="warning" title="Cannot be published yet" className="mb-6">{d.rightsProblem}</Alert>}
      <div className="grid gap-6 lg:grid-cols-[1fr_300px]">
        <div className="space-y-6">
          <Card className="space-y-6 p-5">
            <ProductFiles productId={p.id} kind="main" files={rows("main")} editable={edit} direct={direct} title={p.delivery === "physical" ? "Files that come with it" : "The work"} help="PDF, Word, PowerPoint, Excel or EPUB up to 60 MB. Audio and video up to 500 MB. An interactive web page with its files as a ZIP, up to 25 MB." />
            <ProductFiles productId={p.id} kind="preview" files={rows("preview")} editable={edit} direct={direct} title="Free preview" help="Sample pages or a short clip that anyone can open. Up to 20 MB." />
          </Card>
          {p.delivery === "physical" && <Card className="p-5"><h2 className="mb-4 font-semibold text-ink-900">Copies and delivery</h2><DeliveryForm key={`${p.stock}:${p.updatedAt.getTime()}`} id={p.id} stock={p.stock} fee={p.deliveryFeeNgn} note={p.deliveryNote} disabled={!(c.manage || (edit && !p.liveVersion))} /></Card>}
          <Card className="p-5">
            <ProductForm key={p.updatedAt.getTime()} action={saveWorkAction} options={{ ...options, categories: options.categories.some((x) => x.id === p.categoryId) ? options.categories : cats }} priceHelp={priceHelp} disabled={!edit} value={{ id: p.id, title: p.title, description: p.description, categoryId: p.categoryId, subjectId: p.subjectId, examId: p.examId, level: p.level ?? "", length: p.length ?? "", priceNgn: p.priceNgn }} />
          </Card>
          <Card>
            <CardHeader title="People" description="Credited names show on the product page." />
            <ul className="divide-y divide-ink-100 text-sm">
              {d.people.map((x) => (
                <li key={x.id} className="flex flex-wrap items-start justify-between gap-2 px-5 py-3"><span><strong className="text-ink-900">{x.name}</strong>, {PUBLISHING_LABEL[x.role].toLowerCase()}{x.credited ? "" : " (not credited)"}{people && x.terms && <span className="block text-xs text-ink-500">Terms: {x.terms}</span>}</span>{people && <ActionForm action={removeContributorAction} submitLabel="Remove" submitVariant="outline"><input type="hidden" name="id" value={p.id} /><input type="hidden" name="contributorId" value={x.id} /></ActionForm>}</li>
              ))}
              {!d.people.length && <li className="px-5 pb-4 text-ink-600">Nobody added yet.</li>}
            </ul>
            {people && (
              <details className="border-t border-ink-100 px-5 py-3"><summary className="inline-flex min-h-11 cursor-pointer items-center text-sm font-medium text-brand-600">Add someone</summary>
                <ActionForm action={addContributorAction} submitLabel="Add" submitVariant="outline" className="mt-2 space-y-3" resetOnSuccess>
                  <input type="hidden" name="id" value={p.id} />
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label="Name" name="name"><Input id="c-name" name="name" maxLength={120} /></Field>
                    <Field label="Email of their account" name="email" help="Lets them open this work. Leave empty if they have none."><Input id="c-email" name="email" type="email" maxLength={200} /></Field>
                    <Field label="Role" name="role"><Select id="c-role" name="role">{PUBLISHING_ROLES.map((r) => <option key={r} value={r}>{PUBLISHING_LABEL[r]}</option>)}</Select></Field>
                    <Field label="What we agreed with them" name="terms"><Input id="c-terms" name="terms" maxLength={1000} /></Field>
                  </div>
                  <Checkbox name="credited" label="Show their name to buyers" defaultChecked />
                </ActionForm>
              </details>
            )}
          </Card>
          {(c.rights || c.manage) && (
            <Card className="p-5">
              <h2 className="text-lg font-bold text-ink-900">Rights</h2>
              <p className="mb-4 text-sm text-ink-600">Only you and others who handle rights can see this.</p>
              <ProductFiles productId={p.id} kind="rights" files={rows("rights")} editable={c.rights} direct={direct} title="Agreements" help="The signed licence, transfer or contract, as a PDF or a clear picture." />
              <ActionForm key={p.updatedAt.getTime()} action={saveRightsAction} submitLabel="Save rights" submitVariant="outline" hideSubmit={!c.rights} className="mt-5 space-y-4">
                <input type="hidden" name="id" value={p.id} />
                <RightsFields basis={p.rightsBasis ?? "owned"} options={RIGHTS_BASIS} holder={p.rightsHolder ?? ""} note={p.rightsNote ?? ""} transferred={!!p.rightsTransferred} expires={p.rightsExpiresOn ?? ""} disabled={!c.rights} />
              </ActionForm>
            </Card>
          )}
        </div>
        <div className="space-y-6">
          {moves.length > 0 && (
            <Card className="space-y-4 p-5">
              <h2 className="font-semibold text-ink-900">Next step</h2>
              {moves.map((m, i) => {
                const form = <ActionForm action={moveWorkAction} submitLabel={m.label} submitVariant={i === 0 ? "primary" : "outline"} className="space-y-2"><input type="hidden" name="id" value={p.id} /><input type="hidden" name="to" value={m.to} />{m.note && <Textarea name="note" maxLength={1000} placeholder="What should change?" aria-label="What should change" className="!min-h-[80px]" />}</ActionForm>;
                return m.to === "archived" ? <details key={m.to}><summary className="inline-flex min-h-11 cursor-pointer items-center text-sm font-medium text-ink-600">Archive this work</summary><p className="mb-2 text-sm text-ink-600">It leaves the shelf. Buyers keep it.</p>{form}</details> : <div key={m.to}>{form}</div>;
              })}
            </Card>
          )}
          {pending && c.publish && (
            <Card className="p-5">
              <h2 className="font-semibold text-ink-900">Release edition {p.liveVersion + 1}</h2>
              <ActionForm action={releaseEditionAction} submitLabel="Release it" className="mt-3 space-y-3">
                <input type="hidden" name="id" value={p.id} />
                <Field label="What is new?" name="notes"><Textarea id="e-notes" name="notes" maxLength={500} className="!min-h-[70px]" /></Field>
                <Checkbox name="checked" label="An academic reviewer checked the new files." />
              </ActionForm>
            </Card>
          )}
          <Card className="p-5">
            <div className="mx-auto mb-3 aspect-[3/4] w-40 overflow-hidden rounded-[var(--radius-md)]"><Cover p={{ ...p, category: cats.find((x) => x.id === p.categoryId)?.name ?? "" }} /></div>
            {edit && <CoverForm productId={p.id} has={!!p.coverAssetId} />}
          </Card>
          <Card><CardHeader title="History" /><ul className="space-y-2 px-5 pb-5 text-xs text-ink-600">{d.events.map(({ e, by }) => <li key={e.id}><strong className="text-ink-800">{e.toStatus === "published" ? "Published" : (PRODUCT_STATUS[e.toStatus as keyof typeof PRODUCT_STATUS]?.label ?? e.toStatus)}</strong>{e.note ? `: ${e.note}` : ""}<br />{by ?? "The system"}, {formatDateTime(e.createdAt)}</li>)}</ul></Card>
        </div>
      </div>
    </>
  );
}
