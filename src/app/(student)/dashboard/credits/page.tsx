import Link from "next/link";
import { and, count, desc, eq, gt, isNotNull, lt, sql } from "drizzle-orm";
import { db } from "@/db";
import { asMember } from "@/db/member";
import { creditEntries } from "@/db/schema";
import { Alert, Badge, ButtonLink, Card, CardHeader, EmptyState, PageHeader, Pagination, Stat, type Tone } from "@/components/ui";
import { requireStudent } from "@/lib/auth";
import { formatNgn, subNgn, toKobo } from "@/lib/money";
import { getSettings } from "@/lib/settings";
import { formatDate, formatDateTime } from "@/lib/time";
import { creditBalance, creditSummary, formatCredits } from "@/server/credits";
import { engagementSummary } from "@/server/engagement";
import { myRedemptions, rewardShelf } from "@/server/rewards";
import { RedeemForm } from "./redeem-form";
import { REWARD_STATUS_LABEL, userRewards } from "@/server/leaderboards";

export const metadata = { title: "TutorLink Credits" };
export const dynamic = "force-dynamic";

const PAGE_SIZE = 25;

const TYPE_LABEL: Record<typeof creditEntries.$inferSelect.type, string> = {
  referral: "Referral",
  challenge_reward: "Challenge reward",
  leaderboard_reward: "Leaderboard reward",
  promotional: "Promotion",
  redemption: "Applied to booking",
  reversal: "Reversal",
  adjustment: "Adjustment",
  streak_reward: "Streak milestone",
  reward_redemption: "Reward redeemed",
};

const CREDIT_STATUS_LABEL: Record<typeof creditEntries.$inferSelect.status, string> = {
  pending: "Pending",
  available: "Available",
  redeemed: "Redeemed",
  reversed: "Reversed",
  expired: "Expired",
};

function statusTone(s: typeof creditEntries.$inferSelect.status): Tone {
  return s === "available" ? "success" : s === "pending" ? "warning" : s === "reversed" || s === "expired" ? "danger" : "neutral";
}

function rewardTone(status: keyof typeof REWARD_STATUS_LABEL): Tone {
  if (status === "credited" || status === "paid") return "success";
  if (status === "rejected" || status === "failed" || status === "reversed") return "danger";
  if (status === "approved" || status === "payout_initiated") return "brand";
  return "warning";
}

export default async function CreditsPage({ searchParams }: PageProps<"/dashboard/credits">) {
  const user = await requireStudent();
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page ?? 1) || 1);
  const now = new Date();
  const soon = new Date(now.getTime() + 30 * 86_400_000);
  const [sum, shelf, redemptions, engagement, balance, settings, rows, [{ n: total }], expiring, rewards] = await Promise.all([
    creditSummary(user.id),
    rewardShelf(user.id),
    myRedemptions(user.id),
    engagementSummary(user.id),
    creditBalance(user.id),
    getSettings(["credits.max_redeem_pct_of_booking", "referral.credit_expiry_days", "leaderboard.reward_ngn"]),
    asMember(user.id, (tx) => tx.select().from(creditEntries).where(eq(creditEntries.userId, user.id)).orderBy(desc(creditEntries.createdAt)).limit(PAGE_SIZE).offset((page - 1) * PAGE_SIZE)),
    db.select({ n: count() }).from(creditEntries).where(eq(creditEntries.userId, user.id)),
    db
      .select({ id: creditEntries.id, amountNgn: creditEntries.amountNgn, expiresAt: creditEntries.expiresAt, reason: creditEntries.reason })
      .from(creditEntries)
      .where(and(eq(creditEntries.userId, user.id), eq(creditEntries.status, "available"), isNotNull(creditEntries.expiresAt), lt(creditEntries.expiresAt, soon), gt(creditEntries.expiresAt, now), sql`${creditEntries.amountNgn} > 0`))
      .orderBy(creditEntries.expiresAt),
    userRewards(user.id),
  ]);
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <>
      <PageHeader eyebrow="Student" title="TutorLink Credits" description="Earned by learning, referring friends and winning challenges. One credit takes ₦1 off. Credits are not cash and cannot be withdrawn." />

      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        <Stat label="Available" value={formatCredits(balance)} hint={`Covers up to ${settings["credits.max_redeem_pct_of_booking"]}% of any booking`} tone="teal" />
        <Stat label="Total earned" value={formatCredits(sum.earned)} hint="All credits you have kept" />
        <Stat label="Spent" value={formatCredits(sum.spent)} hint="Sessions and rewards" />
      </div>

      {engagement.next && (
        <Alert tone="brand" className="mb-6" title={`Next milestone: ${engagement.next.title}`}>
          {engagement.next.remaining} more learning day{engagement.next.remaining === 1 ? "" : "s"}
          {Number(engagement.next.rewardNgn) > 0 ? ` to earn ${formatCredits(engagement.next.rewardNgn)} credits` : ""}.{" "}
          <Link href="/dashboard/365" className="font-semibold underline">
            Open TutorLink 365
          </Link>
        </Alert>
      )}

      <h2 id="rewards" className="mb-3 scroll-mt-20 text-lg font-semibold text-ink-900">Use your credits</h2>
      <ul className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <li className="tl-card flex flex-col p-4">
          <p className="font-semibold text-ink-900">Money off a session</p>
          <p className="mt-1 flex-1 text-sm text-ink-600">Up to {settings["credits.max_redeem_pct_of_booking"]}% of the price. Tick “use my credits” when you book.</p>
          <ButtonLink href="/tutors" size="sm" variant="outline" className="mt-3">
            Find a tutor
          </ButtonLink>
        </li>
        {shelf.map((i) => (
          <li key={i.id} className="tl-card flex flex-col p-4">
            <p className="flex items-start justify-between gap-2 font-semibold text-ink-900">
              {i.name} <Badge tone="teal">{formatCredits(i.costNgn)}</Badge>
            </p>
            <p className="mt-1 flex-1 text-sm text-ink-600">{i.description}</p>
            <div className="mt-3">
              {i.kind === "game" && i.used > 0 ? (
                <ButtonLink href={`/dashboard/365/play/${i.payload.game}`} size="sm" variant="secondary">
                  Play
                </ButtonLink>
              ) : !i.available ? (
                <p className="text-sm text-ink-500">{i.stock === 0 ? "Run out for now" : "You have redeemed this"}</p>
              ) : toKobo(sum.available) < toKobo(i.costNgn) ? (
                <p className="text-sm text-ink-500">You need {formatCredits(subNgn(i.costNgn, sum.available))} more credits</p>
              ) : (
                <RedeemForm itemId={i.id} name={i.name} cost={formatCredits(i.costNgn)} />
              )}
            </div>
          </li>
        ))}
      </ul>
      {redemptions.length > 0 && (
        <Card className="mb-6">
          <CardHeader title="Rewards you redeemed" />
          <ul className="divide-y divide-ink-100 px-5 pb-3 text-sm">
            {redemptions.map((r) => (
              <li key={r.id} className="flex flex-wrap items-start justify-between gap-2 py-3">
                <span>
                  <span className="font-medium text-ink-900">{r.name}</span> <span className="text-ink-500">· {formatDate(r.createdAt)}</span>
                  {r.note && <span className="block text-ink-600">{r.note}</span>}
                  {r.kind === "resource" && r.status === "fulfilled" && r.payload.url && (
                    <a href={r.payload.url} className="block font-semibold text-brand-600 hover:underline" rel="noreferrer">
                      Open the resource
                    </a>
                  )}
                </span>
                <Badge tone={r.status === "fulfilled" ? "success" : r.status === "pending" ? "warning" : "neutral"}>{r.status === "fulfilled" ? "Yours" : r.status === "pending" ? "Being arranged" : "Credits returned"}</Badge>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {expiring.length > 0 && (
        <Alert tone="warning" title="Credit expiring soon" className="mb-6">
          <ul className="list-disc pl-5">
            {expiring.map((e) => (
              <li key={e.id}>
                {formatNgn(e.amountNgn)} ({e.reason}) expires on {formatDate(e.expiresAt!)}.
              </li>
            ))}
          </ul>
          <p className="mt-2">
            Use it on a booking before then —{" "}
            <Link href="/tutors" className="font-semibold underline">
              find a tutor
            </Link>
            .
          </p>
        </Alert>
      )}

      <Card className="mb-6">
        <CardHeader title="How credits work" />
        <ul className="space-y-1 px-5 pb-5 text-sm text-ink-700">
          <li>• At checkout, tick “use my credits” and up to {settings["credits.max_redeem_pct_of_booking"]}% of the session price is covered by credit; the rest is paid through Flutterwave.</li>
          <li>• Referral credits expire {settings["referral.credit_expiry_days"]} days after they are earned; leaderboard credits follow the same rule.</li>
          <li>• If a booking is cancelled or refunded, the credit you applied comes back to your balance.</li>
          <li>• Credits are not cash and cannot be transferred or withdrawn. Rewards found to be fraudulent are reversed.</li>
          <li>
            •{" "}
            <Link href="/how-rewards-work" className="font-semibold text-brand-600 hover:underline">
              Full rules
            </Link>
          </li>
        </ul>
      </Card>

      <Card className="mb-6">
        <CardHeader title="Leaderboard rewards" description={`Top finishers each cycle receive ₦${Number(settings["leaderboard.reward_ngn"]).toLocaleString()} as cash (after a paid session in the cycle) or credit.`} />
        <div className="px-5 pb-5">
          {rewards.length === 0 ? (
            <EmptyState
              title="No rewards yet"
              description="Finish in the top of the nationwide leaderboard with enough attempts to earn a reward."
              action={
                <ButtonLink href="/leaderboard" size="sm" variant="outline">
                  See the leaderboard
                </ButtonLink>
              }
            />
          ) : (
            <ul className="divide-y divide-ink-100">
              {rewards.map((r) => (
                <li key={r.id} className="flex flex-wrap items-start justify-between gap-2 py-3 text-sm">
                  <div>
                    <p className="font-medium text-ink-900">
                      Rank #{r.rank} · cycle {formatDate(r.cycleStartsAt)} – {formatDate(new Date(r.cycleEndsAt.getTime() - 1))}
                    </p>
                    <p className="text-xs text-ink-500">
                      {formatNgn(r.amountNgn)} {r.kind === "cash" ? "cash" : "credit"}
                      {r.eligibilityNote ? ` · ${r.eligibilityNote}` : ""}
                      {r.reviewNote ? ` · ${r.reviewNote}` : ""}
                    </p>
                  </div>
                  <Badge tone={rewardTone(r.status)}>{REWARD_STATUS_LABEL[r.status]}</Badge>
                </li>
              ))}
            </ul>
          )}
        </div>
      </Card>

      <Card>
        <CardHeader title="Credit ledger" description={`${total} entr${total === 1 ? "y" : "ies"}`} />
        <div className="px-5 pb-5">
          {rows.length === 0 ? (
            <EmptyState
              title="No credit activity yet"
              description="Refer a friend or climb the leaderboard to earn your first credit."
              action={
                <ButtonLink href="/dashboard/referrals" size="sm">
                  Refer a friend
                </ButtonLink>
              }
            />
          ) : (
            <div className="-mx-5 overflow-x-auto px-5">
              <table className="tl-table min-w-[640px]">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Type</th>
                    <th>Reason</th>
                    <th>Amount</th>
                    <th>Status</th>
                    <th>Expires</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const neg = toKobo(r.amountNgn) < 0n;
                    return (
                      <tr key={r.id}>
                        <td className="text-sm text-ink-700">{formatDateTime(r.createdAt)}</td>
                        <td className="text-sm text-ink-900">{TYPE_LABEL[r.type]}</td>
                        <td className="text-sm text-ink-700">{r.reason}</td>
                        <td className={`text-sm font-semibold ${neg ? "text-danger-600" : "text-success-600"}`}>
                          {neg ? "−" : "+"}
                          {formatNgn(r.amountNgn.replace("-", ""))}
                        </td>
                        <td>
                          <Badge tone={statusTone(r.status)}>{CREDIT_STATUS_LABEL[r.status]}</Badge>
                        </td>
                        <td className="text-sm text-ink-500">{r.expiresAt ? formatDate(r.expiresAt) : "—"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          <Pagination page={page} pageCount={pageCount} hrefFor={(p) => `/dashboard/credits?page=${p}`} />
        </div>
      </Card>
    </>
  );
}
