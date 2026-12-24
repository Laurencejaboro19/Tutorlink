import Link from "next/link";
import { cache, type ReactNode } from "react";
import { and, count, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import { notifications, publishingStaff } from "@/db/schema";
import { getCurrentUser, loadAdminPermissions, type CurrentUser } from "@/lib/auth";
import { APP_NAME, homeHref } from "@/lib/brand";
import { maintenanceState } from "@/lib/features";
import { PUBLIC_NAV, navGroups, type NavEntry, type NavGroup } from "@/lib/navigation";
import { ADMIN_ROLE_LABELS } from "@/lib/permissions";
import { currentMoments } from "@/server/moments";
import { MomentLines } from "./moment";
import { Motif } from "./moment-art";
import { NavLink } from "./nav-client";
import { AccountMenu, NavBar, SideNav } from "./nav-bar";
import { DrawerSignIn, NavDrawer } from "./nav-drawer";
import { SignedInWatch, SignOutButton } from "./sign-out";
import { ThemeSelector, ThemeSync, type ThemePref } from "./theme";
import { Avatar, HomeLogo, buttonClass } from "./ui";

/** "Guardian · Tutor · Super Admin": the roles this account really holds. */
export function roleSummary(user: Pick<CurrentUser, "isStudent" | "isTutor" | "isGuardian" | "adminRole">) {
  return [user.isGuardian ? "Guardian" : user.isStudent && "Student", user.isTutor && "Tutor", user.adminRole && ADMIN_ROLE_LABELS[user.adminRole]].filter(Boolean).join(" · ") || "Member";
}

/** This person's menu groups, from their real roles, permissions and publishing seat. */
export const menuFor = cache(async (user: CurrentUser): Promise<NavGroup[]> => {
  const [permissions, publishing] = await Promise.all([loadAdminPermissions(user.id, user.adminRole), db.$count(publishingStaff, eq(publishingStaff.userId, user.id))]);
  return navGroups({ ...user, permissions, publishing: publishing > 0 });
});

const VISITOR_GROUPS: NavGroup[] = [{ key: "learning", label: "Explore", icon: "compass", items: PUBLIC_NAV }];

async function unreadCount(userId: string) {
  const [{ n }] = await db
    .select({ n: count() })
    .from(notifications)
    .where(and(eq(notifications.userId, userId), isNull(notifications.readAt)));
  return n;
}

export async function AppHeader({ user }: { user: CurrentUser | null }) {
  const [unread, maint, { primary: moment }, groups] = await Promise.all([user ? unreadCount(user.id) : 0, maintenanceState(), currentMoments(), user ? menuFor(user) : VISITOR_GROUPS]);
  const person = user && { name: user.displayName ?? user.fullName, email: user.email, avatarUrl: user.avatarUrl, roles: roleSummary(user) };
  return (
    <>
    {user && <ThemeSync serverPref={user.themePref as ThemePref} />}
    {user && <SignedInWatch />}
    {maint.on && (
      <div role="status" className="bg-warning-100 px-4 py-2 text-center text-sm font-medium text-warning-600">
        {maint.message || `${APP_NAME} is undergoing maintenance. Browsing works; bookings, payments and sign-ups are paused for a short while.`}
      </div>
    )}
    <MomentLines />
    <header className="sticky top-0 z-40 border-b border-ink-100 bg-surface/95 backdrop-blur supports-[backdrop-filter]:bg-surface/80">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-2 px-3 min-[360px]:px-4 sm:gap-4 sm:px-6">
        <span className="relative inline-flex">
          <HomeLogo href={homeHref(user)} size={34} />
          {moment && <Motif name={moment.motif} size={22} className="pointer-events-none absolute -top-2 left-8 rotate-12" />}
        </span>
        {user ? (
          <NavBar groups={groups} />
        ) : (
          <nav className="hidden items-center gap-1 lg:flex" aria-label="Main">
            {PUBLIC_NAV.map((i) => (
              <NavLink key={i.href} href={i.href}>
                {i.label}
              </NavLink>
            ))}
          </nav>
        )}
        <div className="flex items-center gap-1 min-[360px]:gap-2">
          {user ? (
            <>
              <Link href="/notifications" className="relative rounded-full p-2 text-ink-600 hover:bg-ink-100" aria-label={`Notifications${unread ? `, ${unread} unread` : ""}`}>
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
                  <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
                </svg>
                {unread > 0 && <span className="tl-bell-count absolute right-1 top-1 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-danger-600 px-1 text-[10px] font-bold text-white">{unread > 9 ? "9+" : unread}</span>}
              </Link>
            </>
          ) : (
            <div className="hidden items-center gap-2 lg:flex">
              <Link href="/login" className={buttonClass("ghost", "sm")}>
                Sign in
              </Link>
              <Link href="/register" className={buttonClass("primary", "sm")}>
                Get started
              </Link>
            </div>
          )}
          {user?.adminRole && (
            <Link href={homeHref(user)} className="inline-flex h-9 items-center rounded-full bg-brand-600 px-2.5 text-sm min-[360px]:px-3 font-semibold text-white hover:bg-brand-800 lg:hidden">
              Admin
            </Link>
          )}
          {user ? (
            <Link href="/profile" aria-label="Your profile" className="hidden rounded-full sm:block lg:hidden">
              <Avatar name={user.fullName} src={user.avatarUrl} size={36} />
            </Link>
          ) : (
            <Link href="/login" className={buttonClass("outline", "sm", "lg:hidden")}>
              Sign in
            </Link>
          )}
          {person && <AccountMenu user={person} items={groups.find((g) => g.key === "account")?.items ?? []} theme={<ThemeSelector signedIn compact />} />}
          <NavDrawer className="lg:hidden" user={person} groups={groups} footer={user ? <SignOutButton className={buttonClass("outline", "md", "w-full")}>Sign out</SignOutButton> : <DrawerSignIn />} />
        </div>
      </div>
    </header>
    </>
  );
}

const FOOTER: { title: string; links: [href: string, label: string][] }[] = [
  { title: "Learn", links: [["/tutors", "Find a tutor"], ["/courses", "Courses & skills"], ["/materials", "Study materials"], ["/originals", "TutorLink Originals"], ["/register?as=guardian", "For parents & guardians"]] },
  { title: "Take part", links: [["/challenges", "Daily challenges"], ["/leaderboard", "Leaderboard & rewards"], ["/how-rewards-work", "How rewards work"]] },
  { title: "Teach", links: [["/register?as=tutor", "Become a tutor"], ["/pricing", "Plans & commissions"]] },
  { title: "Help & legal", links: [["/help", "Help centre"], ["/support", "Contact support"], ["/safety", "Safety & reporting"], ["/terms", "Terms of service"], ["/privacy", "Privacy notice (NDPA)"]] },
];

export async function SiteFooter() {
  const user = await getCurrentUser();
  return (
    <footer className="mt-auto border-t border-ink-100 bg-ink-50">
      <div className="mx-auto grid max-w-7xl gap-8 px-4 py-10 sm:grid-cols-2 sm:px-6 lg:grid-cols-6">
        <div className="sm:col-span-2">
          <HomeLogo href={homeHref(user)} size={30} />
          <p className="mt-3 max-w-sm text-sm text-ink-500">
            Trusted tutors near you, and online. {APP_NAME} is built in Nigeria for students, parents and tutors who take learning seriously.
          </p>
        </div>
        {FOOTER.map((col) => (
          <nav key={col.title} aria-label={`Footer: ${col.title}`}>
            <h3 className="text-sm font-semibold text-ink-900">{col.title}</h3>
            <ul className="mt-2 text-sm text-ink-600">
              {col.links.map(([href, label]) => (
                <li key={href}>
                  <Link href={href} className="inline-flex min-h-9 items-center hover:text-brand-600">
                    {label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        ))}
      </div>
      <div className="border-t border-ink-100">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-3 px-4 py-4 sm:flex-row sm:px-6">
          <p className="text-xs text-ink-400">© {new Date().getFullYear()} {APP_NAME}. All rights reserved.</p>
          <ThemeSelector signedIn={!!user} compact />
        </div>
      </div>
    </footer>
  );
}

/** A workspace page: its menu beside it on wide screens. Phones and tablets use the drawer. */
export async function Workspace({ user, area, children, title }: { user: CurrentUser; area: "student" | "tutor" | "admin" | NavEntry[]; children: ReactNode; title: string }) {
  let groups: NavGroup[];
  if (Array.isArray(area)) groups = [{ key: "dashboard", label: title, icon: "home", items: area }];
  else {
    const all = await menuFor(user);
    const keep = { student: ["dashboard", "learning", "communication", "engagement", "account"], tutor: ["dashboard", "teaching", "communication", "engagement", "account"], admin: ["admin"] }[area];
    groups = all.filter((g) => keep.includes(g.key));
  }
  return (
    <div className="mx-auto flex w-full max-w-7xl flex-1 gap-6 px-4 py-6 sm:px-6">
      <SideNav groups={groups} title={title} />
      <main id="main" className="min-w-0 flex-1">{children}</main>
    </div>
  );
}
