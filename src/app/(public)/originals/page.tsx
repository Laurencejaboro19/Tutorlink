import { Shelf } from "@/components/shelf";
import { Logo } from "@/components/ui";
import { getSetting } from "@/lib/settings";

export const metadata = { title: "TutorLink Originals", description: "Textbooks, exam preparation and courses written, reviewed and published by TutorLink-NG." };
export const dynamic = "force-dynamic";

export default async function OriginalsPage({ searchParams }: PageProps<"/originals">) {
  const [sp, imprint] = await Promise.all([searchParams, getSetting("originals.imprint")]);
  return (
    <>
      <section className="bg-[#013a7a] text-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-6 px-4 py-10 sm:px-6">
          <span className="rounded-[var(--radius-lg)] bg-white p-3"><Logo size={48} withWordmark={false} /></span>
          <div className="min-w-0 flex-1 basis-72">
            <h1 className="text-3xl font-bold">TutorLink Originals</h1>
            <p className="mt-2 max-w-2xl text-white/85">Written, edited and checked by our own team, and published by {imprint}. These are separate from the materials that tutors sell.</p>
          </div>
        </div>
      </section>
      <div className="mx-auto w-full max-w-7xl px-4 py-8 sm:px-6">
        <Shelf base="/originals" sp={sp} origin="original" />
      </div>
    </>
  );
}
