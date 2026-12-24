import Link from "next/link";
import { LearningSettings } from "@/components/learning-settings";
import { PageHeader } from "@/components/ui";
import { requireStudent } from "@/lib/auth";

export const metadata = { title: "Level and reminders" };
export const dynamic = "force-dynamic";

export default async function LearnSettingsPage() {
  const user = await requireStudent();
  return (
    <>
      <PageHeader
        eyebrow={
          <Link href="/dashboard/365" className="hover:underline">
            ← TutorLink 365
          </Link>
        }
        title="Level and reminders"
      />
      <LearningSettings user={user} />
    </>
  );
}
