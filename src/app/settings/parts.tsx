import Link from "next/link";
import { PageHeader } from "@/components/ui";

export function SettingsHeader({ title, description }: { title: string; description?: string }) {
  return (
    <PageHeader
      eyebrow={
        <Link href="/settings" className="inline-flex min-h-9 items-center hover:underline lg:hidden">
          ← Settings
        </Link>
      }
      title={title}
      description={description}
    />
  );
}

/** One fact on a line: what it is, and what it is now. */
export function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-ink-100 py-3 text-sm first:border-0">
      <dt className="text-ink-500">{label}</dt>
      <dd className="min-w-0 break-words font-medium text-ink-900">{children}</dd>
    </div>
  );
}
