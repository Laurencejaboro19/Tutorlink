import Link from "next/link";
import { cn, PageHeader } from "@/components/ui";
import type { AdminUser } from "@/lib/auth";

export function MarketplaceHeader({ admin, at }: { admin: AdminUser; at: string }) {
  const p = admin.permissions;
  const tabs = [
    ["", "Products", p.has("marketplace.review") || p.has("marketplace.manage")],
    ["/orders", "Sales", p.has("marketplace.manage") || p.has("marketplace.reports")],
    ["/problems", "Problems & copyright", p.has("marketplace.manage")],
    ["/shelves", "Categories", p.has("marketplace.manage")],
    ["/reports", "Reports", p.has("marketplace.reports")],
  ] as const;
  return (
    <>
      <PageHeader title="Marketplace" description="What tutors sell. The platform's own books are in TutorLink Originals." />
      <nav className="mb-6 flex gap-2 overflow-x-auto" aria-label="Marketplace">
        {tabs.filter((t) => t[2]).map(([path, label]) => (
          <Link key={path} href={`/admin/marketplace${path}`} aria-current={at === path ? "page" : undefined} className={cn("shrink-0 rounded-full border px-4 py-2 text-sm font-medium", at === path ? "border-brand-600 bg-brand-600 text-white" : "border-ink-200 text-ink-700 hover:bg-ink-50")}>{label}</Link>
        ))}
      </nav>
    </>
  );
}
