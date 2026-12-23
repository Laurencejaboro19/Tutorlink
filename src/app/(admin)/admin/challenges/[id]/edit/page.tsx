import Link from "next/link";
import { notFound } from "next/navigation";
import { ChallengeForm } from "@/app/(tutor)/tutor/challenges/challenge-form";
import { PageHeader } from "@/components/ui";
import { requireAdmin } from "@/lib/auth";
import { platformDay } from "@/lib/time";
import { staffGetChallenge } from "@/server/challenges";
import { LEVELS, listExams, listSubjects } from "@/server/reference";

export const metadata = { title: "Edit challenge · Admin" };
export const dynamic = "force-dynamic";

export default async function StaffEditChallengePage({ params }: PageProps<"/admin/challenges/[id]/edit">) {
  await requireAdmin("challenges.manage");
  const { id } = await params;
  const d = /^[0-9a-f-]{36}$/.test(id) ? await staffGetChallenge(id) : null;
  if (!d) notFound();
  const c = d.challenge;
  const [subjects, exams] = await Promise.all([listSubjects(), listExams()]);
  return (
    <>
      <PageHeader eyebrow={<Link href={`/admin/challenges/${id}`} className="hover:underline">← {c.title}</Link>} title="Edit challenge" description="Editing stops once a student has started it." />
      <ChallengeForm
        staff={c.official ? "new" : "tutor"}
        initial={{ id: c.id, title: c.title, description: c.description ?? "", category: c.category, subjectId: c.subjectId, level: c.level ?? "", difficulty: c.difficulty, examId: c.examId, scheduledFor: c.scheduledFor, timeLimitSeconds: c.timeLimitSeconds, maxAttempts: c.maxAttempts, questions: d.questions.map((q) => ({ prompt: q.prompt, options: q.options, correctKey: q.correctKey, explanation: q.explanation ?? "", points: q.points })) }}
        subjects={subjects.map((s) => ({ id: s.id, name: s.name, category: s.category }))}
        exams={exams.map((e) => ({ id: e.id, name: e.name }))}
        levels={LEVELS}
        minDay={platformDay()}
      />
    </>
  );
}
