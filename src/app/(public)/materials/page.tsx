import { ButtonLink, PageHeader } from "@/components/ui";
import { Shelf } from "@/components/shelf";
import { getCurrentUser } from "@/lib/auth";

export const metadata = { title: "Study materials", description: "Past questions, notes, revision guides and video lessons from verified tutors and TutorLink-NG." };
export const dynamic = "force-dynamic";

export default async function MaterialsPage({ searchParams }: PageProps<"/materials">) {
  const [sp, user] = await Promise.all([searchParams, getCurrentUser()]);
  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-8 sm:px-6">
      <PageHeader title="Study materials" description="Checked by our team before they go on sale. Buy once, and open them any time from your library." action={user ? <ButtonLink href="/library" variant="outline" size="sm">My Library</ButtonLink> : undefined} />
      <Shelf base="/materials" sp={sp} />
    </div>
  );
}
