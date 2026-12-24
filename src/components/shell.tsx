import Link from "next/link";
import type { ReactNode } from "react";
import { and, count, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import { notifications, publishingStaff } from "@/db/schema";
import { getCurrentUser, loadAdminPermissions, type CurrentUser } from "@/lib/auth";
import { APP_NAME, homeHref } from "@/lib/brand";
import { maintenanceState } from "@/lib/features";
import { ADMIN_ROLE_LABELS, type Permission } from "@/lib/permissions";
import { logoutAction } from "@/server/auth-actions";
import { currentMoments } from "@/server/moments";
import { MomentLines } from "./moment";
import { Motif } from "./moment-art";
import { NavLink } from "./nav-client";
import { DrawerSignIn, NavDrawer, type DrawerGroup } from "./nav-drawer";
import { ThemeSelector, ThemeSync, type ThemePref } from "./theme";
import { Avatar, HomeLogo, buttonClass } from "./ui";

export type NavItem = { href: string; label: string; icon?: ReactNode; exact?: boolean; perm?: Permission | Permission[] };

export const studentNav: NavItem[] = [
  { href: "/dashboard", label: "Overview", exact: true },
  { href: "/tutors", label: "Find tutors" },
  { href: "/dashboard/bookings", label: "My sessions" },
  { href: "/materials", label: "Study materials" },
  { href: "/library", label: "My Library" },
  { href: "/messages", label: "Messages" },
  { href: "/dashboard/learners", label: "Learners & wards" },
  { href: "/verify", label: "Verification" },
  { href: "/dashboard/365", label: "TutorLink 365" },
  { href: "/challenges", label: "Daily challenges" },
  { href: "/leaderboard", label: "Leaderboard" },
  { href: "/dashboard/credits", label: "Credits wallet" },
  { href: "/dashboard/payments", label: "Payments" },
  { href: "/dashboard/referrals", label: "Refer & earn" },
];

export const tutorNav: NavItem[] = [
  { href: "/tutor", label: "Overview", exact: true },
  { href: "/tutor/bookings", label: "Bookings" },
  { href: "/tutor/packages", label: "Packages" },
  { href: "/messages", label: "Messages" },
  { href: "/tutor/availability", label: "Availability & areas" },
  { href: "/tutor/profile", label: "Profile & documents" },
  { href: "/verify", label: "Verification" },
  { href: "/tutor/marketplace", label: "My Marketplace" },
  { href: "/tutor/earnings", label: "Earnings" },
  { href: "/tutor/subscription", label: "Subscription" },
  { href: "/tutor/challenges", label: "My challenges" },
  { href: "/tutor/referrals", label: "Refer & earn" },
];

export const adminNav: NavItem[] = [
  { href: "/admin", label: "Overview", exact: true },
  { href: "/admin/command", label: "Command centre", perm: "admins.manage" },
  { href: "/admin/users", label: "Users", perm: "users.view" },
  { href: "/admin/verification", label: "Verification queue", perm: "verification.review", exact: true },
  { href: "/admin/verification/people", label: "Verified access", perm: "verification.review" },
  { href: "/admin/verification/rules", label: "Verification rules", perm: "verification.configure" },
  { href: "/admin/tutors", label: "Tutor documents", perm: "verification.review" },
  { href: "/admin/support", label: "Support inbox", perm: "support.handle" },
  { href: "/admin/bookings", label: "Bookings", perm: ["bookings.oversee", "bookings.notes"] },
  { href: "/admin/payments", label: "Payments & refunds", perm: ["finance.payments", "finance.refunds", "finance.payouts"] },
  { href: "/admin/subscriptions", label: "Subscriptions", perm: ["subscriptions.manage", "plans.configure"] },
  { href: "/admin/premium", label: "Premium access", perm: "premium.grant" },
  { href: "/admin/courses", label: "Courses & disciplines", perm: "courses.manage" },
  { href: "/admin/marketplace", label: "Marketplace", perm: ["marketplace.review", "marketplace.manage", "marketplace.reports"] },
  { href: "/publishing", label: "TutorLink Originals", perm: ["originals.manage", "originals.editorial", "originals.academic", "originals.rights", "originals.publish", "originals.reports"] },
  { href: "/admin/365", label: "TutorLink 365", perm: "engagement.manage" },
  { href: "/admin/moments", label: "Moments & themes", perm: "moments.manage" },
  { href: "/admin/newsletters", label: "Newsletters", perm: "newsletter.view" },
  { href: "/admin/challenges", label: "Challenges", perm: ["content.moderate", "challenges.manage"] },
  { href: "/admin/referrals", label: "Referrals & credits", perm: ["content.moderate", "credits.adjust"] },
  { href: "/admin/rewards", label: "Rewards", perm: "finance.rewards" },
  { href: "/admin/reports", label: "Reports", perm: "content.moderate" },
  { href: "/admin/admins", label: "Admins & permissions", perm: "admins.manage" },
  { href: "/admin/analytics", label: "Analytics", perm: "analytics.view" },
  { href: "/admin/health", label: "Platform health", perm: "security.monitor" },
  { href: "/admin/security", label: "Security", perm: ["security.monitor", "admins.manage"] },
  { href: "/admin/emergency", label: "Emergency controls", perm: "emergency.control" },
  { href: "/admin/services", label: "Outside services", perm: "settings.manage" },
  { href: "/admin/settings", label: "Platform settings", perm: "settings.manage" },
  { href: "/admin/audit", label: "Audit log", perm: "audit.view" },
];

/** Admin nav entries this set of permissions can open. */
export function adminNavFor(perms: Set<Permission>): NavItem[] {
  return adminNav.filter((i) => !i.perm || (Array.isArray(i.perm) ? i.perm : [i.perm]).some((p) => perms.has(p)));
}

/** "Guardian · Tutor · Super Admin": the roles this account really holds. */
export function roleSummary(user: Pick<CurrentUser, "isStudent" | "isTutor" | "isGuardian" | "adminRole">) {
  return [user.isGuardian ? "Guardian" : user.isStudent && "Student", user.isTutor && "Tutor", user.adminRole && ADMIN_ROLE_LABELS[user.adminRole]].filter(Boolean).join(" · ") || "Member";
}

/** The menu for phones and tablets. Only what this person's roles and permissions can open. */
function drawerGroups(user: CurrentUser | null, perms: Set<Permission>, publishing: boolean): DrawerGroup[] {
  const items = (nav: NavItem[]) => nav.map(({ href, label, exact }) => ({ href, label, exact }));
  return [
    ...(user?.adminRole ? [{ label: "Admin", items: items(adminNavFor(perms)) }] : []),
    ...(user?.isStudent ? [{ label: user.isGuardian ? "Family & learning" : "Learning", items: items(studentNav) }] : []),
    ...(user?.isTutor ? [{ label: "Teaching", items: items(tutorNav) }] : []),
    {
      label: "Explore",
      items: [
        { href: "/tutors", label: "Find tutors" },
        { href: "/courses", label: "Courses & skills" },
        { href: "/materials", label: "Study materials" },
        { href: "/originals", label: "TutorLink Originals" },
        { href: "/challenges", label: "Daily challenges" },
        { href: "/leaderboard", label: "Leaderboard" },
        { href: "/pricing", label: "For tutors" },
      ],
    },
    ...(user ? [{ label: "Account", items: [{ href: "/account", label: "Account settings" }, { href: "/notifications", label: "Notifications" }, { href: "/support", label: "Help & support" }, ...(publishing && !user.adminRole ? [{ href: "/publishing", label: "Publishing" }] : [])] }] : []),
  ];
}

async function unreadCount(userId: string) {
  const [{ n }] = await db
    .select({ n: count() })
    .from(notifications)
    .where(and(eq(notifications.userId, userId), isNull(notifications.readAt)));
  return n;
}

export async function AppHeader({ user }: { user: CurrentUser | null }) {
  const [unread, maint, { primary: moment }, publishing, perms] = await Promise.all([user ? unreadCount(user.id) : 0, maintenanceState(), currentMoments(), user ? db.$count(publishingStaff, eq(publishingStaff.userId, user.id)) : 0, user?.adminRole ? loadAdminPermissions(user.id, user.adminRole) : new Set<Permission>()]);
  const workspaces = user
    ? [
        ...(user.isStudent ? [{ href: "/dashboard", label: "Student" }] : []),
        ...(user.isTutor ? [{ href: "/tutor", label: "Tutor" }] : []),
        ...(user.adminRole ? [{ href: homeHref(user), label: "Admin" }] : []),
        ...(publishing && !user.adminRole ? [{ href: "/publishing", label: "Publishing" }] : []),
      ]
    : [];
  return (
    <>
    {user && <ThemeSync serverPref={user.themePref as ThemePref} />}
    {maint.on && (
      <div role="status" className="bg-warning-100 px-4 py-2 text-center text-sm font-medium text-warning-600">
        {maint.message || `${APP_NAME} is undergoing maintenance. Browsing works; bookings, payments and sign-ups are paused for a short while.`}
      </div>
    )}
    <MomentLines />
    <header className="sticky top-0 z-40 border-b border-ink-100 bg-surface/95 backdrop-blur supports-[backdrop-filter]:bg-surface/80">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
        <span className="relative inline-flex">
          <HomeLogo href={homeHref(user)} size={34} />
          {moment && <Motif name={moment.motif} size={22} className="pointer-events-none absolute -top-2 left-8 rotate-12" />}
        </span>
        <nav className="hidden items-center gap-1 xl:flex" aria-label="Primary">
          <NavLink href="/tutors">Find tutors</NavLink>
          <NavLink href="/courses">Courses</NavLink>
          <NavLink href="/materials">Materials</NavLink>
          <NavLink href="/challenges">Challenges</NavLink>
          <NavLink href="/leaderboard">Leaderboard</NavLink>
          <NavLink href="/pricing">For tutors</NavLink>
        </nav>
        <div className="flex items-center gap-2">
          {user ? (
            <>
              <Link href="/notifications" className="relative rounded-full p-2 text-ink-600 hover:bg-ink-100" aria-label={`Notifications${unread ? `, ${unread} unread` : ""}`}>
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
                  <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
                </svg>
                {unread > 0 && <span className="tl-bell-count absolute right-1 top-1 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-danger-600 px-1 text-[10px] font-bold text-white">{unread > 9 ? "9+" : unread}</span>}
              </Link>
              <div className="hidden items-center gap-2 xl:flex">
                {workspaces.length > 1 &&
                  workspaces.map((w) => (
                    <NavLink key={w.href} href={w.href} under={w.label === "Admin" ? "/admin" : undefined}>
                      {w.label}
                    </NavLink>
                  ))}
                <Link href="/account" className="flex items-center gap-2 rounded-full py-1 pl-1 pr-3 hover:bg-ink-100">
                  <Avatar name={user.fullName} src={user.avatarUrl} size={32} />
                  <span className="max-w-[120px] truncate text-sm font-medium">{user.displayName ?? user.fullName.split(" ")[0]}</span>
                </Link>
                <form action={logoutAction}>
                  <button className={buttonClass("ghost", "sm")}>Sign out</button>
                </form>
              </div>
            </>
          ) : (
            <div className="hidden items-center gap-2 xl:flex">
              <Link href="/login" className={buttonClass("ghost", "sm")}>
                Sign in
              </Link>
              <Link href="/register" className={buttonClass("primary", "sm")}>
                Get started
              </Link>
            </div>
          )}
          {user?.adminRole && (
            <Link href={homeHref(user)} className="inline-flex h-9 items-center rounded-full bg-brand-600 px-3 text-sm font-semibold text-white hover:bg-brand-800 xl:hidden">
              Admin
            </Link>
          )}
          {user ? (
            <Link href="/account" aria-label="Your account" className="hidden rounded-full sm:block xl:hidden">
              <Avatar name={user.fullName} src={user.avatarUrl} size={36} />
            </Link>
          ) : (
            <Link href="/login" className={buttonClass("outline", "sm", "xl:hidden")}>
              Sign in
            </Link>
          )}
          <NavDrawer
            className="xl:hidden"
            user={user && { name: user.displayName ?? user.fullName, email: user.email, avatarUrl: user.avatarUrl, roles: roleSummary(user) }}
            groups={drawerGroups(user, perms, !!publishing)}
            footer={
              user ? (
                <form action={logoutAction}>
                  <button className={buttonClass("outline", "md", "w-full")}>Sign out</button>
                </form>
              ) : (
                <DrawerSignIn />
              )
            }
          />
        </div>
      </div>
    </header>
    </>
  );
}

export async function SiteFooter() {
  const user = await getCurrentUser();
  return (
    <footer className="mt-auto border-t border-ink-100 bg-ink-50">
      <div className="mx-auto grid max-w-7xl gap-8 px-4 py-10 sm:px-6 md:grid-cols-4">
        <div className="md:col-span-2">
          <HomeLogo href={homeHref(user)} size={30} />
          <p className="mt-3 max-w-sm text-sm text-ink-500">
            Trusted tutors near you, and online. {APP_NAME} is built in Nigeria for students, parents and tutors who take learning seriously.
          </p>
        </div>
        <div>
          <h3 className="text-sm font-semibold text-ink-900">Students</h3>
          <ul className="mt-3 space-y-2 text-sm text-ink-600">
            <li><Link href="/tutors" className="hover:text-brand-600">Find a tutor</Link></li>
            <li><Link href="/courses" className="hover:text-brand-600">Courses &amp; skills</Link></li>
            <li><Link href="/materials" className="hover:text-brand-600">Study materials</Link></li>
            <li><Link href="/originals" className="hover:text-brand-600">TutorLink Originals</Link></li>
            <li><Link href="/register?as=guardian" className="hover:text-brand-600">For parents &amp; guardians</Link></li>
            <li><Link href="/challenges" className="hover:text-brand-600">Daily challenges</Link></li>
            <li><Link href="/leaderboard" className="hover:text-brand-600">Leaderboard &amp; rewards</Link></li>
            <li><Link href="/how-rewards-work" className="hover:text-brand-600">How rewards work</Link></li>
          </ul>
        </div>
        <div>
          <h3 className="text-sm font-semibold text-ink-900">Tutors &amp; legal</h3>
          <ul className="mt-3 space-y-2 text-sm text-ink-600">
            <li><Link href="/pricing" className="hover:text-brand-600">Plans &amp; commissions</Link></li>
            <li><Link href="/register?as=tutor" className="hover:text-brand-600">Become a tutor</Link></li>
            <li><Link href="/terms" className="hover:text-brand-600">Terms of service</Link></li>
            <li><Link href="/privacy" className="hover:text-brand-600">Privacy notice (NDPA)</Link></li>
            <li><Link href="/safety" className="hover:text-brand-600">Safety &amp; reporting</Link></li>
            <li><Link href="/support" className="hover:text-brand-600">Help &amp; support</Link></li>
          </ul>
        </div>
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

/** Two-column workspace layout with a role sidebar (collapses to a scrollable tab bar on mobile). */
export function Workspace({ nav, children, title }: { nav: NavItem[]; children: ReactNode; title: string }) {
  return (
    <div className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-6 px-4 py-6 sm:px-6 lg:flex-row">
      <aside className="lg:w-60 lg:shrink-0" aria-label={`${title} navigation`}>
        <p className="mb-2 hidden text-xs font-semibold uppercase tracking-wide text-ink-400 lg:block">{title}</p>
        <nav className="-mx-4 flex gap-1 overflow-x-auto px-4 pb-2 lg:mx-0 lg:flex-col lg:px-0 lg:pb-0">
          {nav.map((item) => (
            <NavLink key={item.href} href={item.href} exact={item.exact} className="shrink-0">
              {item.label}
            </NavLink>
          ))}
        </nav>
      </aside>
      <main id="main" className="min-w-0 flex-1">{children}</main>
    </div>
  );
}
