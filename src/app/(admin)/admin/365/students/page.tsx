import Link from "next/link";
import { EmptyState, PageHeader } from "@/components/ui";
import { requireAdmin } from "@/lib/auth";
import { formatDate } from "@/lib/time";
import { findStudents } from "@/server/engagement-admin";
import { FilterBar, FilterField, FilterInput, str, TableWrap } from "../../_components/table";
import { Tabs365 } from "../nav";

export const metadata = { title: "Students · TutorLink 365 · Admin" };
export const dynamic = "force-dynamic";

export default async function Students365Page({ searchParams }: PageProps<"/admin/365/students">) {
  await requireAdmin("engagement.manage");
  const q = str(await searchParams, "q") ?? "";
  const rows = await findStudents(q);
  return (
    <>
      <PageHeader title="Student streaks" description="Open a student to see their history, give a badge or change their protection tokens." />
      <Tabs365 at="/students" />
      <FilterBar action="/admin/365/students">
        <FilterField label="Name or email" name="q">
          <FilterInput name="q" value={q} />
        </FilterField>
      </FilterBar>
      {rows.length === 0 ? (
        <EmptyState title="No students found" />
      ) : (
        <TableWrap>
          <thead>
            <tr>
              <th>Student</th>
              <th className="text-right">Streak</th>
              <th className="text-right">Longest</th>
              <th className="text-right">Days</th>
              <th className="text-right">Tokens</th>
              <th>Last active</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td>
                  <Link href={`/admin/365/students/${r.id}`} className="font-semibold text-brand-600 hover:underline">
                    {r.name}
                  </Link>
                  <div className="text-xs text-ink-500">{r.email}</div>
                </td>
                <td className="text-right font-semibold tabular-nums">{r.streak}</td>
                <td className="text-right tabular-nums">{r.longest ?? 0}</td>
                <td className="text-right tabular-nums">{r.totalDays ?? 0}</td>
                <td className="text-right tabular-nums">{r.tokens ?? 0}</td>
                <td>{r.lastDay ? formatDate(r.lastDay) : "Never"}</td>
              </tr>
            ))}
          </tbody>
        </TableWrap>
      )}
    </>
  );
}
