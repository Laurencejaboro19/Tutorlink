import type { Permission } from "./permissions";

/**
 * The one description of the site's menu. The desktop bar, the phone drawer and the workspace
 * sidebars are all drawn from it, so a page can never be in one and missing from another.
 * It decides what is shown, never what is allowed: every page keeps its own server-side check.
 * src/__tests__/navigation.test.ts checks that each entry leads to a real page and that admin
 * entries ask for the same permission as the page behind them.
 */
export type NavEntry = { href: string; label: string; icon: string; exact?: boolean; section?: string };
export type NavGroup = { key: "dashboard" | "learning" | "teaching" | "communication" | "engagement" | "account" | "admin"; label: string; icon: string; items: NavEntry[] };
export type NavPerson = { isStudent: boolean; isTutor: boolean; isGuardian: boolean; adminRole: string | null; permissions: ReadonlySet<Permission>; publishing: boolean };

type AdminEntry = Omit<NavEntry, "section"> & { perm?: Permission[] };

export const ADMIN_SECTIONS: { section: string; items: AdminEntry[] }[] = [
  {
    section: "Dashboards",
    items: [
      { href: "/admin", label: "Admin dashboard", icon: "home", exact: true },
      { href: "/admin/command", label: "Command centre", icon: "compass", perm: ["admins.manage"] },
      { href: "/admin/analytics", label: "Analytics", icon: "chart", perm: ["analytics.view"] },
    ],
  },
  {
    section: "People",
    items: [
      { href: "/admin/users", label: "User management", icon: "users", perm: ["users.view"] },
      { href: "/admin/tutors", label: "Tutor management", icon: "cap", perm: ["verification.review"] },
      { href: "/admin/admins", label: "Admins & permissions", icon: "key", perm: ["admins.manage"] },
    ],
  },
  {
    section: "Verification",
    items: [
      { href: "/admin/verification", label: "Verification queue", icon: "shield", perm: ["verification.review"], exact: true },
      { href: "/admin/verification/people", label: "Verified access", icon: "check", perm: ["verification.review"] },
      { href: "/admin/requests", label: "Correction requests", icon: "pen", perm: ["verification.review"] },
      { href: "/admin/verification/rules", label: "Verification rules", icon: "sliders", perm: ["verification.configure"] },
    ],
  },
  {
    section: "Bookings & money",
    items: [
      { href: "/admin/bookings", label: "Booking management", icon: "calendar", perm: ["bookings.oversee", "bookings.notes"] },
      { href: "/admin/payments", label: "Payments & refunds", icon: "wallet", perm: ["finance.payments", "finance.refunds", "finance.payouts"] },
      { href: "/admin/subscriptions", label: "Subscription management", icon: "repeat", perm: ["subscriptions.manage", "plans.configure"] },
      { href: "/admin/premium", label: "Premium access", icon: "star", perm: ["premium.grant"] },
      { href: "/admin/referrals", label: "Referrals & credits", icon: "gift", perm: ["content.moderate", "credits.adjust"] },
      { href: "/admin/rewards", label: "Rewards", icon: "trophy", perm: ["finance.rewards"] },
    ],
  },
  {
    section: "Learning",
    items: [
      { href: "/admin/courses", label: "Courses & disciplines", icon: "book", perm: ["courses.manage"] },
      { href: "/admin/marketplace", label: "Marketplace", icon: "bag", perm: ["marketplace.review", "marketplace.manage", "marketplace.reports"] },
      { href: "/publishing", label: "TutorLink Originals", icon: "pen", perm: ["originals.manage", "originals.editorial", "originals.academic", "originals.rights", "originals.publish", "originals.reports"] },
      { href: "/admin/365", label: "TutorLink 365", icon: "flame", perm: ["engagement.manage"] },
      { href: "/admin/challenges", label: "Challenges", icon: "bolt", perm: ["content.moderate", "challenges.manage"] },
    ],
  },
  {
    section: "Support & communications",
    items: [
      { href: "/admin/support", label: "Support inbox", icon: "help", perm: ["support.handle"] },
      { href: "/admin/reports", label: "Reports from people", icon: "flag", perm: ["content.moderate"] },
      { href: "/admin/newsletters", label: "Newsletters", icon: "mail", perm: ["newsletter.view"] },
      { href: "/admin/moments", label: "Moments & themes", icon: "sparkle", perm: ["moments.manage"] },
    ],
  },
  {
    section: "Platform",
    items: [
      { href: "/admin/audit", label: "Audit log", icon: "list", perm: ["audit.view"] },
      { href: "/admin/security", label: "Security", icon: "lock", perm: ["security.monitor", "admins.manage"] },
      { href: "/admin/health", label: "Platform health", icon: "pulse", perm: ["security.monitor"] },
      { href: "/admin/emergency", label: "Emergency controls", icon: "alert", perm: ["emergency.control"] },
      { href: "/admin/services", label: "Outside services", icon: "plug", perm: ["settings.manage"] },
      { href: "/admin/settings", label: "Platform settings", icon: "gear", perm: ["settings.manage"] },
    ],
  },
];

export function adminEntries(permissions: ReadonlySet<Permission>): NavEntry[] {
  return ADMIN_SECTIONS.flatMap(({ section, items }) => items.filter((i) => !i.perm || i.perm.some((p) => permissions.has(p))).map(({ href, label, icon, exact }) => ({ href, label, icon, exact, section })));
}

/** Everything this person can use, in menu order. Empty groups are left out. */
export function navGroups(p: NavPerson): NavGroup[] {
  const groups: NavGroup[] = [
    {
      key: "dashboard",
      label: "Dashboard",
      icon: "home",
      items: [
        ...(p.isStudent ? [{ href: "/dashboard", label: p.isGuardian ? "Family overview" : p.isTutor || p.adminRole ? "Learning overview" : "Overview", icon: "home", exact: true }] : []),
        ...(p.isTutor ? [{ href: "/tutor", label: p.isStudent || p.adminRole ? "Teaching overview" : "Overview", icon: "cap", exact: true }] : []),
        ...(p.adminRole ? [{ href: p.adminRole === "super" ? "/admin/command" : "/admin", label: p.adminRole === "super" ? "Command centre" : "Admin dashboard", icon: "compass", exact: true }] : []),
        ...(p.publishing && !p.adminRole ? [{ href: "/publishing", label: "Publishing", icon: "pen" }] : []),
      ],
    },
    {
      key: "learning",
      label: "Learning",
      icon: "book",
      items: [
        { href: "/tutors", label: "Find tutors", icon: "search" },
        ...(p.isStudent ? [{ href: "/dashboard/bookings", label: "My sessions", icon: "calendar" }] : []),
        { href: "/materials", label: "Study materials", icon: "book" },
        { href: "/library", label: "My library", icon: "bookmark" },
        { href: "/challenges", label: "Daily challenges", icon: "bolt" },
        ...(p.isStudent ? [{ href: "/dashboard/challenges", label: "My results", icon: "chart" }] : []),
        { href: "/courses", label: "Courses & skills", icon: "layers" },
        { href: "/originals", label: "TutorLink Originals", icon: "sparkle" },
      ],
    },
    {
      key: "teaching",
      label: "Teaching",
      icon: "cap",
      items: p.isTutor
        ? [
            { href: "/tutor/bookings", label: "Bookings", icon: "calendar" },
            { href: "/tutor/packages", label: "Packages", icon: "layers" },
            { href: "/tutor/availability", label: "Availability & areas", icon: "clock" },
            { href: "/tutor/profile", label: "Teaching profile & documents", icon: "user" },
            { href: "/tutor/marketplace", label: "My marketplace", icon: "bag" },
            { href: "/tutor/earnings", label: "Earnings", icon: "wallet" },
            { href: "/tutor/subscription", label: "Subscription", icon: "repeat" },
            { href: "/tutor/challenges", label: "Challenges I wrote", icon: "pen" },
          ]
        : [],
    },
    {
      key: "communication",
      label: "Communication",
      icon: "chat",
      items: [
        ...(p.isStudent || p.isTutor ? [{ href: "/messages", label: "Messages", icon: "chat" }] : []),
        ...(p.isStudent ? [{ href: "/dashboard/learners", label: "Learners & wards", icon: "users" }] : []),
        { href: "/notifications", label: "Notifications", icon: "bell" },
        { href: "/help", label: "Help centre", icon: "book" },
        { href: "/support", label: "Contact support", icon: "help" },
      ],
    },
    {
      key: "engagement",
      label: "Engagement",
      icon: "flame",
      items: [
        ...(p.isStudent
          ? [
              { href: "/dashboard/365", label: "TutorLink 365", icon: "flame" },
              { href: "/dashboard/credits", label: "Credits", icon: "wallet" },
              { href: "/dashboard/achievements", label: "Achievements", icon: "medal" },
            ]
          : []),
        { href: "/leaderboard", label: "Leaderboard", icon: "trophy" },
        ...(p.isStudent ? [{ href: "/dashboard/games", label: "Games & rewards", icon: "game" }] : []),
        ...(p.isStudent ? [{ href: "/dashboard/referrals", label: "Refer & earn", icon: "gift" }] : p.isTutor ? [{ href: "/tutor/referrals", label: "Refer & earn", icon: "gift" }] : []),
      ],
    },
    { key: "admin", label: "Administration", icon: "shield", items: p.adminRole ? adminEntries(p.permissions) : [] },
    {
      key: "account",
      label: "Account",
      icon: "user",
      items: [
        { href: "/profile", label: "My profile", icon: "user" },
        { href: "/settings", label: "Settings", icon: "gear" },
        ...(p.isStudent || p.isTutor ? [{ href: "/verify", label: "Verification", icon: "shield" }] : []),
        ...(p.isStudent ? [{ href: "/dashboard/payments", label: "Payments & receipts", icon: "receipt" }] : []),
        ...(p.isStudent && !p.isTutor ? [{ href: "/pricing", label: "Teach on TutorLink", icon: "cap" }] : []),
      ],
    },
  ];
  return groups.filter((g) => g.items.length > 0);
}

/** For visitors who have not signed in. */
export const PUBLIC_NAV: NavEntry[] = [
  { href: "/tutors", label: "Find tutors", icon: "search" },
  { href: "/courses", label: "Courses", icon: "layers" },
  { href: "/materials", label: "Study materials", icon: "book" },
  { href: "/originals", label: "Originals", icon: "sparkle" },
  { href: "/challenges", label: "Challenges", icon: "bolt" },
  { href: "/leaderboard", label: "Leaderboard", icon: "trophy" },
  { href: "/pricing", label: "For tutors", icon: "cap" },
];
