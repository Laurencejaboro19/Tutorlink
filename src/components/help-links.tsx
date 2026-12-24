import Link from "next/link";
import { NavIcon } from "./nav-icon";
import { Card } from "./ui";

const LINKS = [
  { href: "/help", label: "Help Centre", note: "Short answers to common questions", icon: "book" },
  { href: "/help#questions", label: "Frequently asked questions", note: "Accounts, bookings, money, teaching, streaks", icon: "list" },
  { href: "/support", label: "Contact support", note: "Write to our team and follow the replies", icon: "chat" },
  { href: "/support?about=technical", label: "Report a problem", note: "Something is broken or looks wrong", icon: "alert" },
  { href: "/safety", label: "Safety and reporting", note: "Staying safe, and reporting a person", icon: "shield" },
  { href: "/terms", label: "Terms of service", note: "The rules of the platform", icon: "receipt" },
  { href: "/privacy", label: "Privacy notice", note: "What we keep, why, and your rights", icon: "lock" },
] as const;

export function HelpLinks({ skip = [] }: { skip?: string[] }) {
  return (
    <Card>
      <ul className="divide-y divide-ink-100">
        {LINKS.filter((l) => !skip.includes(l.href)).map((l) => (
          <li key={l.href}>
            <Link href={l.href} className="flex min-h-14 items-center gap-4 px-5 py-3 hover:bg-ink-50">
              <NavIcon name={l.icon} size={20} className="shrink-0 text-brand-600" />
              <span className="min-w-0">
                <span className="block font-semibold text-ink-900">{l.label}</span>
                <span className="block text-sm text-ink-500">{l.note}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}
