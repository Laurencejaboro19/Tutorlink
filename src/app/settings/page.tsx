import Link from "next/link";
import { NavIcon } from "@/components/nav-icon";
import { Card, PageHeader } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { privacyOf } from "@/lib/privacy";
import { SETTINGS_NAV } from "@/lib/settings-nav";
import { formatDateTime } from "@/lib/time";
import { OldLinks } from "./old-links";

export const metadata = { title: "Settings" };

export default async function SettingsPage() {
  const user = await requireUser({ allowIncompleteOnboarding: true });
  const p = privacyOf(user);
  const now: Record<string, string> = {
    "/settings/appearance": { light: "Light", dark: "Dark", system: "Same as your device" }[user.themePref] ?? "Same as your device",
    "/settings/notifications": "What reaches you in the app, by email and by push",
    "/settings/privacy": p.photo === "everyone" ? "Who sees your photo and details" : "Photo shown only to people you deal with",
    "/settings/security": user.mfaEnabledAt ? "Two-step sign-in is on" : "Password, devices and two-step sign-in",
    "/settings/region": `English · ${formatDateTime(new Date())}`,
    "/settings/learning": user.isStudent ? "Level, interests, reminder times and leaderboards" : "For learners",
    "/settings/account": "Your plan, a copy of your data, pausing and closing",
    "/settings/help": "Answers, contact, safety and terms",
  };
  return (
    <>
      <OldLinks />
      <PageHeader title="Settings" description="Your name, photo and contact details are on your profile." action={<Link href="/profile" className="text-sm font-semibold text-brand-600 hover:underline">Open my profile</Link>} />
      <Card>
        <ul className="divide-y divide-ink-100">
          {SETTINGS_NAV.map((s) => (
            <li key={s.href}>
              <Link href={s.href} className="flex min-h-16 items-center gap-4 px-5 py-3 hover:bg-ink-50">
                <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-50 text-brand-600">
                  <NavIcon name={s.icon} size={20} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold text-ink-900">{s.label}</span>
                  <span className="block text-sm text-ink-500">{now[s.href]}</span>
                </span>
                <span aria-hidden="true" className="text-ink-400">›</span>
              </Link>
            </li>
          ))}
        </ul>
      </Card>
    </>
  );
}
