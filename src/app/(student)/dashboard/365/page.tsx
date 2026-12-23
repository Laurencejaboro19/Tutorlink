import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { Icon } from "@/components/badge-art";
import { Celebration } from "@/components/celebration";
import { ActivityStrip, BadgeGrid, Fact, StreakRing } from "@/components/streak";
import { Alert, Badge, ButtonLink, Card, CardHeader, Checkbox, Field, Input, PageHeader } from "@/components/ui";
import { requireStudent } from "@/lib/auth";
import { formatDate } from "@/lib/time";
import { DIFFICULTY_LABEL, userBestScores } from "@/server/challenges";
import { todaysChallenge } from "@/server/daily-challenge";
import { achievementsOf, activityStrip, engagementSummary, learningProfile, levelGroup, LEVEL_GROUP_LABEL, listMilestones, pendingCelebration, protectionHistory, recentActivity } from "@/server/engagement";
import { activityCodeAction, autoProtectAction, protectStreakAction } from "@/server/engagement-actions";
import { GAME_KEYS, GAMES, gameLocks } from "@/server/games";

export const metadata = { title: "TutorLink 365" };
export const dynamic = "force-dynamic";

const KIND = { challenge: "Challenge", game: "Game", lesson: "Lesson", approved: "Approved activity" } as const;
const TOKEN_REASON = { milestone: "Milestone reward", reward: "Bought with credits", admin: "Changed by TutorLink-NG", used_auto: "Used automatically", used_manual: "Used by you" } as const;

export default async function Learn365Page() {
  const user = await requireStudent();
  const profile = await learningProfile(user.id);
  const [s, strip, history, tokens, milestones, badges, today, locks, party] = await Promise.all([engagementSummary(user.id), activityStrip(user.id), recentActivity(user.id, 12), protectionHistory(user.id, 10), listMilestones(), achievementsOf(user.id), todaysChallenge(user, profile), gameLocks(user.id), pendingCelebration(user.id)]);
  const scores = await userBestScores(user.id, [today.main, ...today.more].filter((c) => c !== null).map((c) => c.id));
  const mainDone = today.main ? scores.get(today.main.id) : undefined;
  const got = new Map(badges.map((b) => [b.badgeKey, b]));
  const shelf = [
    ...milestones.filter((m) => m.active || got.has(m.badgeKey)).map((m) => ({ id: `m${m.days}`, title: m.badgeName ?? m.title, icon: m.icon, tone: m.tone, achievedAt: got.get(m.badgeKey)?.achievedAt ?? null, note: got.has(m.badgeKey) ? formatDate(got.get(m.badgeKey)!.achievedAt) : `${m.days} days${Number(m.rewardNgn) > 0 ? ` · ${Number(m.rewardNgn).toLocaleString("en-NG")} credits` : ""}` })),
    ...badges.filter((b) => b.days === null).map((b) => ({ id: b.id, title: b.title, icon: b.icon, tone: b.tone, achievedAt: b.achievedAt, note: formatDate(b.achievedAt) })),
  ];

  return (
    <>
      {party && <Celebration title={party.title} days={party.days} credits={Number(party.rewardNgn)} tokens={party.tokens} icon={party.icon} tone={party.tone} />}
      <PageHeader
        title="TutorLink 365"
        description="Learn a little every day. One finished activity keeps your streak alive."
        action={
          <div className="flex flex-wrap gap-2">
            <ButtonLink href="/dashboard/365/boards" size="sm" variant="outline">
              Leaderboards
            </ButtonLink>
            <ButtonLink href="/dashboard/365/settings" size="sm" variant="outline">
              Level and reminders
            </ButtonLink>
          </div>
        }
      />

      {!profile.level && (
        <Alert tone="brand" title="What level are you learning at?" className="mb-6">
          Challenges and games are set for {LEVEL_GROUP_LABEL[levelGroup(null)].toLowerCase()} until you choose.{" "}
          <Link href="/dashboard/365/settings" className="font-semibold underline">
            Choose your level
          </Link>
        </Alert>
      )}

      <Card className="mb-6">
        <div className="flex flex-col items-center gap-6 p-5 sm:flex-row">
          <StreakRing streak={s.streak} goal={s.next?.days ?? Math.max(1, s.streak)} />
          <div className="w-full min-w-0 flex-1">
            <h2 className="text-center text-xl font-bold text-ink-900 sm:text-left">{s.doneToday ? "Done for today" : s.streak > 0 ? "Today is still open" : "Start your streak today"}</h2>
            <p className="mt-1 text-center text-sm text-ink-600 sm:text-left">
              {s.next ? `${s.next.remaining} more day${s.next.remaining === 1 ? "" : "s"} to ${s.next.title}${Number(s.next.rewardNgn) > 0 ? ` (${Number(s.next.rewardNgn).toLocaleString("en-NG")} credits)` : ""}.` : "You have reached every milestone."}
            </p>
            <dl className="mt-4 grid grid-cols-3 gap-4 text-center text-sm sm:text-left">
              <Fact label="Longest streak" value={`${s.longest} days`} />
              <Fact label="Learning days" value={String(s.totalDays)} />
              <Fact label="Protection" value={`${s.tokens} token${s.tokens === 1 ? "" : "s"}`} />
            </dl>
          </div>
        </div>
        <div className="border-t border-ink-100 p-5">
          <ActivityStrip days={strip} />
        </div>
      </Card>

      {s.repair && (
        <Alert tone="warning" title="You missed yesterday" className="mb-6">
          <p className="mb-3">One protection token brings back your streak of {s.repair.streak} days. You can only do this today.</p>
          <ActionForm action={protectStreakAction} submitLabel="Protect my streak" submitVariant="secondary">
            {null}
          </ActionForm>
        </Alert>
      )}

      <h2 className="mb-3 text-lg font-semibold text-ink-900">Today&apos;s Challenge</h2>
      {today.main ? (
        <Card className="mb-3">
          <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-lg font-semibold text-ink-900">{today.main.title}</p>
              <p className="mt-1 text-sm text-ink-600">{today.main.description}</p>
              <p className="mt-2 flex flex-wrap gap-2">
                <Badge tone="brand">{DIFFICULTY_LABEL[today.main.difficulty]}</Badge>
                <Badge tone="neutral">{today.main.questionCount} questions</Badge>
                <Badge tone="neutral">{Math.ceil(today.main.timeLimitSeconds / 60)} min</Badge>
              </p>
            </div>
            <ButtonLink href={`/challenges/${today.main.id}`} variant={mainDone && !mainDone.inProgressId ? "outline" : "secondary"} className="shrink-0">
              {mainDone?.inProgressId ? "Continue" : mainDone ? `Your score: ${mainDone.score}/${mainDone.maxScore}` : "Start"}
            </ButtonLink>
          </div>
        </Card>
      ) : (
        <Card className="mb-3 p-5 text-sm text-ink-600">No challenge at your level yet today. A game counts just as well.</Card>
      )}
      {today.more.length > 0 && (
        <ul className="mb-6 grid gap-3 sm:grid-cols-2">
          {today.more.map((c) => (
            <li key={c.id}>
              <Link href={`/challenges/${c.id}`} className="tl-card tl-card-hover block p-4">
                <span className="block font-semibold text-ink-900">{c.title}</span>
                <span className="text-xs text-ink-500">
                  {DIFFICULTY_LABEL[c.difficulty]} · {c.questionCount} questions · by {c.creatorName}
                  {scores.has(c.id) ? " · done" : ""}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}

      <h2 className="mb-3 mt-8 text-lg font-semibold text-ink-900">Games</h2>
      <ul className="mb-8 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {GAME_KEYS.map((k) => {
          const g = GAMES[k];
          const lock = locks.get(k);
          const locked = lock && !lock.unlocked;
          return (
            <li key={k}>
              <Link href={locked ? "/dashboard/credits#rewards" : `/dashboard/365/play/${k}`} className="tl-card tl-card-hover flex h-full items-start gap-3 p-4">
                <span className={`mt-0.5 rounded-[var(--radius-md)] p-2 ${locked ? "bg-ink-100 text-ink-500" : "bg-brand-50 text-brand-600"}`}>
                  <Icon name={g.icon} size={24} />
                </span>
                <span>
                  <span className="block font-semibold text-ink-900">{g.name}</span>
                  <span className="block text-sm text-ink-600">{g.description}</span>
                  {locked && <span className="mt-1 block text-xs font-semibold text-teal-600">Unlock for {Number(lock.costNgn).toLocaleString("en-NG")} credits</span>}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>

      <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
        <h2 className="text-lg font-semibold text-ink-900">Badges and milestones</h2>
        {profile.showAchievements && profile.visibility !== "hidden" && (
          <Link href={`/achievers/${profile.handle}`} className="text-sm font-semibold text-brand-600 hover:underline">
            My achievement page
          </Link>
        )}
      </div>
      <div className="mb-8">
        <BadgeGrid badges={shelf} />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Streak protection" description="A token covers one missed day. It cannot cover two days in a row." />
          <div className="space-y-4 px-5 pb-5">
            <ActionForm action={autoProtectAction} submitLabel="Save" submitVariant="outline">
              <Checkbox name="auto" defaultChecked={s.autoProtect} label="Use a token by itself when I miss a day" />
            </ActionForm>
            {tokens.length > 0 && (
              <ul className="divide-y divide-ink-100 border-t border-ink-100 text-sm">
                {tokens.map((t) => (
                  <li key={t.id} className="flex justify-between gap-3 py-2">
                    <span className="text-ink-700">
                      {TOKEN_REASON[t.reason]}
                      {t.day ? ` for ${formatDate(t.day)}` : ""}
                    </span>
                    <span className="font-semibold tabular-nums text-ink-900">{t.delta > 0 ? `+${t.delta}` : t.delta}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Card>
        <Card>
          <CardHeader title="Activity history" />
          <div className="px-5 pb-5">
            {history.length === 0 ? (
              <p className="text-sm text-ink-600">Your finished challenges, games and lessons will show here.</p>
            ) : (
              <ul className="divide-y divide-ink-100 text-sm">
                {history.map((h) => (
                  <li key={h.id} className="flex justify-between gap-3 py-2">
                    <span className="min-w-0 truncate text-ink-900">
                      {h.label} <span className="text-ink-500">· {KIND[h.kind]}</span>
                    </span>
                    <span className="shrink-0 text-ink-500">{formatDate(h.day)}</span>
                  </li>
                ))}
              </ul>
            )}
            <details className="mt-4 border-t border-ink-100 pt-4">
              <summary className="cursor-pointer text-sm font-semibold text-brand-600">I have a code from a TutorLink-NG event</summary>
              <ActionForm action={activityCodeAction} submitLabel="Confirm" submitVariant="outline" className="mt-3" resetOnSuccess>
                <Field label="Event code" name="code">
                  <Input id="code" name="code" autoComplete="off" autoCapitalize="characters" maxLength={40} />
                </Field>
              </ActionForm>
            </details>
          </div>
        </Card>
      </div>
    </>
  );
}
