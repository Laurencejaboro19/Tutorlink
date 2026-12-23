import Link from "next/link";
import { ChallengeForm } from "@/app/(tutor)/tutor/challenges/challenge-form";
import { CATEGORIES } from "@/app/(tutor)/tutor/challenges/categories";
import { PageHeader } from "@/components/ui";
import { requireAdmin } from "@/lib/auth";
import { getSetting } from "@/lib/settings";
import { addDays, platformDay } from "@/lib/time";
import { LEVELS, listExams, listSubjects } from "@/server/reference";

export const metadata = { title: "New official challenge · Admin" };
export const dynamic = "force-dynamic";

export default async function NewOfficialChallengePage() {
  await requireAdmin("challenges.manage");
  const [subjects, exams, limit, tries] = await Promise.all([listSubjects(), listExams(), getSetting("challenge.default_time_limit_seconds"), getSetting("challenge.default_max_attempts")]);
  return (
    <>
      <PageHeader eyebrow={<Link href="/admin/challenges" className="hover:underline">← Challenges</Link>} title="New official challenge" description="Shown as TutorLink-NG. A challenge that matches a student's level and interests becomes their Today's Challenge on its day." />
      <ChallengeForm
        staff="new"
        initial={{ title: "", description: "", category: CATEGORIES[0], subjectId: null, level: "senior_secondary", difficulty: "medium", examId: null, scheduledFor: platformDay(addDays(new Date(), 1)), timeLimitSeconds: limit, maxAttempts: tries, questions: [] }}
        subjects={subjects.map((s) => ({ id: s.id, name: s.name, category: s.category }))}
        exams={exams.map((e) => ({ id: e.id, name: e.name }))}
        levels={LEVELS}
        minDay={platformDay()}
      />
    </>
  );
}
