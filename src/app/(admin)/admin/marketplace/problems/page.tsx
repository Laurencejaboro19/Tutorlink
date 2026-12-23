import Link from "next/link";
import { Badge, Card, CardHeader, Field, Textarea } from "@/components/ui";
import { requireAdmin } from "@/lib/auth";
import { formatNgn } from "@/lib/money";
import { formatDateTime } from "@/lib/time";
import { settleClaimAction, settleIssueAction } from "@/server/marketplace-admin-actions";
import { ISSUE_KINDS, listIssues, type IssueKind } from "@/server/product-orders";
import { listClaims, PRODUCT_STATUS } from "@/server/products";
import { AdminForm } from "../../_components/forms";
import { StatusBadge } from "../../_components/table";
import { MarketplaceHeader } from "../tabs";

export const metadata = { title: "Problems and copyright · Admin" };
export const dynamic = "force-dynamic";

export default async function ProblemsPage() {
  const admin = await requireAdmin("marketplace.manage");
  const [open, closed, claims, oldClaims] = await Promise.all([listIssues(true), listIssues(false), listClaims("open"), listClaims("closed")]);
  const note = (id: string, label: string) => <Field label={label} name="note"><Textarea id={id} name="note" maxLength={1000} className="!min-h-[70px]" /></Field>;
  return (
    <>
      <MarketplaceHeader admin={admin} at="/problems" />
      <Card className="mb-8">
        <CardHeader title={`Problems from buyers (${open.length})`} description="While one is open, the seller cannot withdraw that sale." />
        <ul className="divide-y divide-ink-100">
          {!open.length && <li className="px-5 pb-5 text-sm text-ink-600">No open problems.</li>}
          {open.map(({ i, o, buyer, email, opened }) => (
            <li key={i.id} className="px-5 py-4 text-sm">
              <p><strong className="text-ink-900">{ISSUE_KINDS[i.kind as IssueKind]}</strong> · <Link href={o.origin === "tutor" ? `/admin/marketplace/${o.productId}` : `/publishing/${o.productId}`} className="text-brand-600 hover:underline">{o.titleAtSale}</Link></p>
              <p className="text-xs text-ink-500">{buyer} ({email}) · {formatDateTime(i.createdAt)} · paid {formatNgn(o.grossNgn)}{o.delivery === "physical" ? " · printed order" : ` · files opened ${opened} ${opened === 1 ? "time" : "times"}`}</p>
              <p className="mt-2 whitespace-pre-line text-ink-800">{i.message}</p>
              {i.status === "refunding" ? <p className="mt-2"><Badge tone="brand">Refund waiting for finance</Badge></p> : (
                <div className="mt-3 grid gap-4 md:grid-cols-2">
                  <AdminForm action={settleIssueAction} hidden={{ id: i.id, outcome: "refund" }} submitLabel="Refund the buyer" variant="danger">{note(`a-${i.id}`, "Reason for the refund")}</AdminForm>
                  <AdminForm action={settleIssueAction} hidden={{ id: i.id, outcome: "decline" }} submitLabel="Close without a refund" variant="outline">{note(`b-${i.id}`, "Your answer to the buyer")}</AdminForm>
                </div>
              )}
            </li>
          ))}
        </ul>
      </Card>
      <Card className="mb-8">
        <CardHeader title={`Copyright reports (${claims.length})`} description="Upholding one removes the product for everyone." />
        <ul className="divide-y divide-ink-100">
          {!claims.length && <li className="px-5 pb-5 text-sm text-ink-600">No open reports.</li>}
          {claims.map(({ c, title, productStatus, seller }) => (
            <li key={c.id} className="px-5 py-4 text-sm">
              <p><Link href={`/admin/marketplace/${c.productId}`} className="font-medium text-brand-600 hover:underline">{title}</Link> by {seller ?? "TutorLink-NG"} · {PRODUCT_STATUS[productStatus].label}</p>
              <p className="text-xs text-ink-500">From {c.reporterName} ({c.reporterEmail}) · {formatDateTime(c.createdAt)}</p>
              <p className="mt-2 whitespace-pre-line text-ink-800">{c.work}</p>
              {c.evidence && <p className="mt-1 break-words text-ink-600">Proof they gave: {c.evidence}</p>}
              <div className="mt-3 grid gap-4 md:grid-cols-2">
                <AdminForm action={settleClaimAction} hidden={{ id: c.id, outcome: "uphold" }} submitLabel="Uphold and remove" variant="danger" confirm="The files close for everyone, buyers included.">{note(`c-${c.id}`, "What you found")}</AdminForm>
                <AdminForm action={settleClaimAction} hidden={{ id: c.id, outcome: "reject" }} submitLabel="Close the report" variant="outline">{note(`d-${c.id}`, "What you found")}</AdminForm>
              </div>
            </li>
          ))}
        </ul>
      </Card>
      {(closed.length > 0 || oldClaims.length > 0) && (
        <Card>
          <CardHeader title="Closed" />
          <ul className="divide-y divide-ink-100 text-sm">
            {closed.map(({ i, o, buyer }) => <li key={i.id} className="flex flex-wrap justify-between gap-2 px-5 py-3"><span>{o.titleAtSale}, {buyer}{i.note ? `: ${i.note}` : ""}</span><StatusBadge status={i.status} /></li>)}
            {oldClaims.map(({ c, title }) => <li key={c.id} className="flex flex-wrap justify-between gap-2 px-5 py-3"><span>Copyright: {title}, {c.reporterName}{c.note ? `: ${c.note}` : ""}</span><StatusBadge status={c.status} /></li>)}
          </ul>
        </Card>
      )}
    </>
  );
}
