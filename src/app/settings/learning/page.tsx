import { LearningSettings } from "@/components/learning-settings";
import { ButtonLink, EmptyState } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { SettingsHeader } from "../parts";

export const metadata = { title: "Learning & reminders" };
export const dynamic = "force-dynamic";

export default async function LearningSettingsPage() {
  const user = await requireUser({ allowIncompleteOnboarding: true });
  return (
    <>
      <SettingsHeader title="Learning & reminders" description={user.isStudent ? "Streaks, badges and credits you have earned stay exactly as they are, whatever you choose here." : undefined} />
      {user.isStudent ? <LearningSettings user={user} /> : <EmptyState title="These settings are for learners" description="Daily challenges, streaks and reminders open when you add learning to your account." action={<ButtonLink href="/settings/account#roles">Add learning</ButtonLink>} />}
    </>
  );
}
