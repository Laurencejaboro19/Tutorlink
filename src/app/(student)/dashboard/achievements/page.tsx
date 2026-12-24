import Link from "next/link";
import { BadgeGrid } from "@/components/streak";
import { ButtonLink, PageHeader, Stat } from "@/components/ui";
import { requireStudent } from "@/lib/auth";
import { achievementsOf, engagementSummary, learningProfile, listMilestones } from "@/server/engagement";
import { badgeShelf } from "../365/parts";

export const metadata = { title: "Achievements" };
export const dynamic = "force-dynamic";

export default async function AchievementsPage() {
  const user = await requireStudent();
  const [profile, summary, milestones, badges] = await Promise.all([learningProfile(user.id), engagementSummary(user.id), listMilestones(), achievementsOf(user.id)]);
  const shown = profile.showAchievements && profile.visibility !== "hidden";
  return (
    <>
      <PageHeader title="Achievements" description="Badges you have earned and the milestones ahead." action={<ButtonLink href="/dashboard/365" size="sm" variant="secondary">Keep my streak going</ButtonLink>} />
      <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="Badges earned" value={badges.length} tone="brand" />
        <Stat label="Current streak" value={`${summary.streak} day${summary.streak === 1 ? "" : "s"}`} tone="teal" />
      </div>
      <BadgeGrid badges={badgeShelf(milestones, badges)} />
      <p className="mt-6 text-sm text-ink-600">
        {shown ? (
          <>
            Your badges are on <Link href={`/achievers/${profile.handle}`} className="font-semibold text-brand-600 hover:underline">your achievement page</Link>, which anyone can open.
          </>
        ) : (
          "Only you can see your badges."
        )}{" "}
        <Link href="/dashboard/365/settings" className="font-semibold text-brand-600 hover:underline">
          Change who sees them
        </Link>
      </p>
    </>
  );
}
