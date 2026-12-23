import Link from "next/link";
import { cn } from "@/components/ui";

const TABS = [
  ["", "Overview"],
  ["/setup", "Milestones and rules"],
  ["/rewards", "Rewards"],
  ["/questions", "Question bank"],
  ["/students", "Students"],
  ["/ledger", "Credit transactions"],
] as const;

export function Tabs365({ at }: { at: (typeof TABS)[number][0] }) {
  return (
    <nav className="-mx-4 mb-6 flex gap-1 overflow-x-auto border-b border-ink-100 px-4" aria-label="TutorLink 365">
      {TABS.map(([p, label]) => (
        <Link key={p} href={`/admin/365${p}`} aria-current={p === at ? "page" : undefined} className={cn("shrink-0 border-b-2 px-3 py-2.5 text-sm font-medium", p === at ? "border-brand-600 text-brand-600" : "border-transparent text-ink-600 hover:text-ink-900")}>
          {label}
        </Link>
      ))}
    </nav>
  );
}
