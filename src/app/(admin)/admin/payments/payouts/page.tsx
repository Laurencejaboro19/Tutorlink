import Link from "next/link";
import { Alert, EmptyState, PageHeader } from "@/components/ui";
import { payoutStatusEnum } from "@/db/schema";
import { requireAdmin } from "@/lib/auth";
import { formatNgn } from "@/lib/money";
import { payoutsEnabled } from "@/server/flutterwave";
import { listPayouts, type PayoutStatus } from "@/server/payouts";
import { AdminPagination, enumOptions, FilterBar, FilterField, FilterSelect, pageNum, ResultCount, StatusBadge, str, TableWrap, When } from "../../_components/table";
import { PaymentsNav } from "../nav";
import { PayoutActions } from "../payment-actions";

export const metadata = { title: "Payouts · Admin" };
export const dynamic = "force-dynamic";

export default async function AdminPayoutsPage({ searchParams }: PageProps<"/admin/payments/payouts">) {
  const viewer = await requireAdmin(["finance.payments", "finance.refunds", "finance.payouts"]);
  const sp = await searchParams;
  const status = str(sp, "status");
  const valid = status && (payoutStatusEnum.enumValues as readonly string[]).includes(status) ? (status as PayoutStatus) : undefined;
  const data = await listPayouts({ status: valid, page: pageNum(sp) });
  const canFinance = viewer.permissions.has("finance.payouts");
  const enabled = payoutsEnabled();
  return (
    <>
      <PageHeader title="Payouts" description="Approving takes the amount out of the tutor's balance. Then send it with Flutterwave, or pay from your bank and record the reference." />
      <PaymentsNav active="payouts" />
      {!enabled && (
        <Alert tone="info" title="Flutterwave transfers are off" className="mb-4">
          Approve a payout, pay it from your company bank, then record the bank&apos;s reference here. To send from the Flutterwave balance instead, see Outside services.
        </Alert>
      )}
      <FilterBar action="/admin/payments/payouts">
        <FilterField label="Status" name="status">
          <FilterSelect name="status" value={status} options={enumOptions(payoutStatusEnum.enumValues)} />
        </FilterField>
      </FilterBar>
      <ResultCount total={data.total} page={data.page} pageCount={data.pageCount} />
      {data.rows.length === 0 ? (
        <EmptyState title="No payouts" description="Nothing in this state." />
      ) : (
        <TableWrap>
          <thead>
            <tr>
              <th>Requested</th>
              <th>Status</th>
              <th>Reference</th>
              <th>Tutor</th>
              <th className="text-right">Amount</th>
              <th>Provider / reason</th>
              {canFinance && <th>Actions</th>}
            </tr>
          </thead>
          <tbody>
            {data.rows.map(({ payout: p, tutorEmail, tutorName, nameChecked, bankChangedAt }) => (
              <tr key={p.id}>
                <td>
                  <When d={p.createdAt} />
                </td>
                <td>
                  <StatusBadge status={p.status} />
                </td>
                <td className="font-mono text-xs">{p.reference}</td>
                <td>
                  <Link href={`/admin/users/${p.tutorId}`} className="font-semibold text-brand-600 hover:underline">
                    {tutorName}
                  </Link>
                  <div className="text-xs text-ink-500">{tutorEmail}</div>
                </td>
                <td className="text-right tabular-nums">{formatNgn(p.amountNgn)}</td>
                <td className="max-w-[260px] whitespace-normal text-xs text-ink-600">
                  {p.providerRef && <div>Provider ref {p.providerRef}</div>}
                  {p.manualRef && <div>Paid by hand, bank reference {p.manualRef}</div>}
                  {["requested", "approved"].includes(p.status) && <div>{nameChecked ? "The bank confirmed the account name" : "Account name not confirmed by the bank"}</div>}
                  {["requested", "approved"].includes(p.status) && bankChangedAt && bankChangedAt > p.createdAt && <div className="text-danger-600">Bank details changed after this request. Ask the tutor before paying.</div>}
                  {p.failureReason && <div className="text-danger-600">{p.failureReason}</div>}
                </td>
                {canFinance && (
                  <td>
                    {p.tutorId === viewer.id ? <span className="text-xs text-ink-500">Yours: someone else handles it</span> : <PayoutActions payoutId={p.id} status={p.status} transfers={enabled} />}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </TableWrap>
      )}
      <AdminPagination base="/admin/payments/payouts" params={{ status }} page={data.page} pageCount={data.pageCount} />
    </>
  );
}
