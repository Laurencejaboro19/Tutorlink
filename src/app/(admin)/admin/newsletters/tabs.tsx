import Link from "next/link";
import { cn } from "@/components/ui";

const TABS = [["", "Drafts and scheduled"], ["?view=archive", "Archive"], ["/automatic", "Automatic"], ["/delivery", "Delivery"]] as const;
export function NewsTabs({ at }: { at: (typeof TABS)[number][0] }) {
  return (
    <nav className="-mx-4 mb-6 flex gap-1 overflow-x-auto border-b border-ink-100 px-4" aria-label="Newsletters">
      {TABS.map(([p, label]) => (
        <Link key={p} href={`/admin/newsletters${p}`} aria-current={p === at ? "page" : undefined} className={cn("shrink-0 border-b-2 px-3 py-2.5 text-sm font-medium", p === at ? "border-brand-600 text-brand-600" : "border-transparent text-ink-600 hover:text-ink-900")}>
          {label}
        </Link>
      ))}
    </nav>
  );
}
export const STATUS_TONE = { draft: "neutral", in_review: "warning", approved: "brand", scheduled: "brand", sending: "warning", paused: "warning", sent: "success", cancelled: "neutral", off: "neutral", active: "success" } as const;
