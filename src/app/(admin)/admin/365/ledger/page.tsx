import Link from "next/link";
import { PageHeader } from "@/components/ui";
import { creditTypeEnum } from "@/db/schema";
import { requireAdmin } from "@/lib/auth";
import { creditLedger } from "@/server/engagement-admin";
import { AdminPagination, enumOptions, FilterBar, FilterField, FilterSelect, pageNum, ResultCount, StatusBadge, str, TableWrap, When } from "../../_components/table";
import { humanize } from "../../_components/labels";
import { Tabs365 } from "../nav";

export const metadata = { title: "Credit transactions · Admin" };
export const dynamic = "force-dynamic";

export default async function CreditLedgerPage({ searchParams }: PageProps<"/admin/365/ledger">) {
  await requireAdmin(["engagement.manage", "credits.adjust"]);
  const sp = await searchParams;
  const type = str(sp, "type");
  const d = await creditLedger({ type, page: pageNum(sp) });
  return (
    <>
      <PageHeader title="Credit transactions" description="Every credit given, spent or taken back. Rows are never edited or deleted; a correction is a new row." action={<Link href="/admin/referrals" className="text-sm font-semibold text-brand-600 hover:underline">Adjust or reverse credits</Link>} />
      <Tabs365 at="/ledger" />
      <FilterBar action="/admin/365/ledger">
        <FilterField label="Type" name="type">
          <FilterSelect name="type" value={type} options={enumOptions(creditTypeEnum.enumValues)} />
        </FilterField>
      </FilterBar>
      <ResultCount total={d.total} page={d.page} pageCount={d.pageCount} />
      <TableWrap>
        <thead>
          <tr>
            <th>When</th>
            <th>Student</th>
            <th>Type</th>
            <th>Reason</th>
            <th className="text-right">Credits</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          {d.rows.map(({ e, name, email }) => (
            <tr key={e.id}>
              <td>
                <When d={e.createdAt} />
              </td>
              <td>
                {name}
                <div className="text-xs text-ink-500">{email}</div>
              </td>
              <td>{humanize(e.type)}</td>
              <td className="max-w-[280px] truncate">{e.reason}</td>
              <td className={`text-right font-semibold tabular-nums ${Number(e.amountNgn) < 0 ? "text-danger-600" : "text-success-600"}`}>{Number(e.amountNgn).toLocaleString("en-NG", { signDisplay: "always" })}</td>
              <td>
                <StatusBadge status={e.status} />
              </td>
            </tr>
          ))}
        </tbody>
      </TableWrap>
      <AdminPagination base="/admin/365/ledger" params={{ type }} page={d.page} pageCount={d.pageCount} />
    </>
  );
}
