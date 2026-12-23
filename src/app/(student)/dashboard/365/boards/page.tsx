import Link from "next/link";
import { Card, EmptyState, PageHeader, cn } from "@/components/ui";
import { requireStudent } from "@/lib/auth";
import { board, BOARDS, type BoardKey } from "@/server/boards";
import { learningProfile, LEVEL_GROUP_LABEL, LEVEL_GROUPS, type LevelGroup } from "@/server/engagement";

export const metadata = { title: "TutorLink 365 leaderboards" };
export const dynamic = "force-dynamic";

export default async function BoardsPage({ searchParams }: PageProps<"/dashboard/365/boards">) {
  const user = await requireStudent();
  const sp = await searchParams;
  const key: BoardKey = typeof sp.board === "string" && sp.board in BOARDS ? (sp.board as BoardKey) : "streak";
  const level = typeof sp.level === "string" && (LEVEL_GROUPS as readonly string[]).includes(sp.level) ? (sp.level as LevelGroup) : null;
  const [rows, me] = await Promise.all([board(key, level), learningProfile(user.id)]);
  const href = (b: string, l: string | null) => `/dashboard/365/boards?board=${b}${l ? `&level=${l}` : ""}`;
  const pill = (on: boolean) => cn("shrink-0 rounded-full border px-3 py-1.5 text-sm font-medium", on ? "border-brand-600 bg-brand-600 text-white" : "border-ink-200 text-ink-700 hover:bg-ink-50");
  return (
    <>
      <PageHeader
        eyebrow={
          <Link href="/dashboard/365" className="hover:underline">
            ← TutorLink 365
          </Link>
        }
        title="Leaderboards"
        description={me.visibility === "hidden" ? "You are hidden from these boards." : me.visibility === "alias" ? `Others see you as ${me.alias}.` : "Others see your display name. Learners under 18 always appear under a nickname."}
        action={
          <Link href="/dashboard/365/settings#privacy" className="text-sm font-semibold text-brand-600 hover:underline">
            Change what others see
          </Link>
        }
      />
      <nav className="-mx-4 mb-3 flex gap-2 overflow-x-auto px-4 pb-1" aria-label="Boards">
        {(Object.keys(BOARDS) as BoardKey[]).map((b) => (
          <Link key={b} href={href(b, level)} className={pill(b === key)} aria-current={b === key ? "page" : undefined}>
            {BOARDS[b].label}
          </Link>
        ))}
      </nav>
      <nav className="-mx-4 mb-5 flex gap-2 overflow-x-auto px-4 pb-1" aria-label="Levels">
        <Link href={href(key, null)} className={pill(!level)}>
          All levels
        </Link>
        {LEVEL_GROUPS.map((l) => (
          <Link key={l} href={href(key, l)} className={pill(l === level)}>
            {LEVEL_GROUP_LABEL[l]}
          </Link>
        ))}
      </nav>
      {rows.length === 0 ? (
        <EmptyState title="Nobody here yet" description="Finish a challenge or a game to be the first." />
      ) : (
        <Card>
          <ol className="divide-y divide-ink-100">
            {rows.map((r) => (
              <li key={r.userId} className={cn("flex items-center gap-4 px-5 py-3", r.userId === user.id && "bg-brand-50")}>
                <span className="w-8 text-right text-sm font-bold tabular-nums text-ink-500">{r.rank}</span>
                <span className="min-w-0 flex-1 truncate font-medium text-ink-900">
                  {r.handle ? (
                    <Link href={`/achievers/${r.handle}`} className="hover:underline">
                      {r.name}
                    </Link>
                  ) : (
                    r.name
                  )}
                  {r.userId === user.id && <span className="ml-2 text-xs font-semibold text-brand-600">You</span>}
                </span>
                <span className="shrink-0 text-sm font-semibold tabular-nums text-ink-900">
                  {r.value.toLocaleString("en-NG")} <span className="font-normal text-ink-500">{BOARDS[key].unit}</span>
                </span>
              </li>
            ))}
          </ol>
        </Card>
      )}
    </>
  );
}
