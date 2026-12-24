import Link from "next/link";
import { Icon } from "@/components/badge-art";
import { formatDate } from "@/lib/time";
import type { achievementsOf, listMilestones } from "@/server/engagement";
import { GAME_KEYS, GAMES, type gameLocks } from "@/server/games";

/** Every game, locked or open. Shown on TutorLink 365 and on Games & rewards. */
export function GameGrid({ locks }: { locks: Awaited<ReturnType<typeof gameLocks>> }) {
  return (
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
  );
}

/** Milestones still to reach, then badges earned. */
export function badgeShelf(milestones: Awaited<ReturnType<typeof listMilestones>>, badges: Awaited<ReturnType<typeof achievementsOf>>) {
  const got = new Map(badges.map((b) => [b.badgeKey, b]));
  return [
    ...milestones
      .filter((m) => m.active || got.has(m.badgeKey))
      .map((m) => ({
        id: `m${m.days}`,
        title: m.badgeName ?? m.title,
        icon: m.icon,
        tone: m.tone,
        achievedAt: got.get(m.badgeKey)?.achievedAt ?? null,
        note: got.has(m.badgeKey) ? formatDate(got.get(m.badgeKey)!.achievedAt) : `${m.days} days${Number(m.rewardNgn) > 0 ? ` · ${Number(m.rewardNgn).toLocaleString("en-NG")} credits` : ""}`,
      })),
    ...badges.filter((b) => b.days === null).map((b) => ({ id: b.id, title: b.title, icon: b.icon, tone: b.tone, achievedAt: b.achievedAt, note: formatDate(b.achievedAt) })),
  ];
}
