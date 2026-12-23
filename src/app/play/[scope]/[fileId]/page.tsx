import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { DomainError } from "@/lib/result";
import { logDownload } from "@/server/product-files";
import { packageFor, packagePass, REVIEW } from "@/server/web-packages";

export const metadata = { title: "Interactive material", robots: { index: false } };
export const dynamic = "force-dynamic";

/** Runs a package in a sealed frame that fills the page. */
export default async function PlayPage({ params }: PageProps<"/play/[scope]/[fileId]">) {
  const user = await requireUser();
  const { scope, fileId } = await params;
  const p = await packageFor(scope, fileId, user.id);
  if (!p) notFound();
  // Counting too many openings in an hour stops here with a plain message instead of the package.
  const blocked = scope === REVIEW ? null : await logDownload(user.id, scope, fileId, "open").then(() => null, (e) => (e instanceof DomainError ? e.message : "Please try again."));
  return (
    <main id="main" className="flex h-dvh flex-col">
      <div className="flex items-center justify-between gap-3 border-b border-ink-100 bg-surface px-4 py-2 text-sm">
        <h1 className="min-w-0 truncate font-semibold text-ink-900">{p.file.title}</h1>
        <Link href={scope === REVIEW ? "/dashboard" : `/library/${scope}`} className="shrink-0 font-semibold text-brand-600 hover:underline">
          Close
        </Link>
      </div>
      {blocked ? <p className="p-6 text-ink-700">{blocked}</p> : <iframe src={`/api/library/app/${packagePass(scope, fileId, user.id)}/index.html`} sandbox="allow-scripts allow-modals allow-pointer-lock" allow="fullscreen" title={p.file.title} className="w-full flex-1 border-0 bg-white" />}
    </main>
  );
}
