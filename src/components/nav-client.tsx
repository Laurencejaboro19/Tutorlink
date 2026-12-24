"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { cn } from "./ui";

export function NavLink({ href, children, exact, under, className }: { href: string; children: ReactNode; exact?: boolean; under?: string; className?: string }) {
  const pathname = usePathname();
  const root = under ?? href;
  const active = exact ? pathname === href : pathname === root || pathname.startsWith(root + "/");
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "whitespace-nowrap rounded-[var(--radius-md)] px-2 py-2 text-sm font-medium transition-colors xl:px-3",
        active ? "bg-brand-50 text-brand-700" : "text-ink-600 hover:bg-ink-100 hover:text-ink-900",
        className,
      )}
    >
      {children}
    </Link>
  );
}
