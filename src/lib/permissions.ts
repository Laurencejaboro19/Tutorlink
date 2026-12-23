/**
 * Administrative roles and permissions.
 *
 * Every admin action is authorised by a PERMISSION, never by a role name. Each role has a
 * default permission set; a super admin may grant or revoke individual permissions per
 * admin (admin_permission_overrides). The super admin always has every permission —
 * overrides never apply to them — so nothing a lower role can do is ever closed to them.
 * Nobody can change their own role or permissions (enforced in server/admin-roles.ts).
 */

export const ADMIN_ROLES = ["super", "admin", "moderator", "finance", "support", "security", "verification", "content", "analyst"] as const;
export type AdminRole = (typeof ADMIN_ROLES)[number];

export const ADMIN_ROLE_LABELS: Record<AdminRole, string> = {
  super: "Super Admin",
  admin: "Admin",
  moderator: "Moderator",
  finance: "Finance Administrator",
  support: "Customer Support Administrator",
  security: "Security Administrator",
  verification: "Verification Administrator",
  content: "Content Manager",
  analyst: "Analyst",
};

export const PERMISSIONS = {
  "users.view": "View users, profiles and account activity",
  "users.moderate": "Suspend, reactivate, restrict, remove users and unlist tutors",
  "users.notes": "Add internal notes and flag suspicious accounts",
  "users.roles": "Add student or tutor roles to accounts",
  "verification.review": "Review identity and qualification verification",
  "verification.suspend": "Suspend and reinstate a person's verification",
  "verification.configure": "Change which checks and features need verification",
  "documents.view": "Open private identity and qualification documents",
  "bookings.oversee": "Resolve disputes and cancel bookings",
  "bookings.notes": "Add notes to bookings",
  "content.moderate": "Moderate challenges, reviews, reports and referrals",
  "engagement.manage": "Run TutorLink 365: milestones, badges, rewards, protection, games and reminders",
  "challenges.manage": "Create, edit, schedule and publish official challenges",
  "moments.manage": "Create and run TutorLink Moments themes, doodles and event messages",
  "newsletter.view": "View newsletters and the archive",
  "newsletter.create": "Create newsletters",
  "newsletter.edit": "Edit newsletter drafts and automatic newsletters",
  "newsletter.audience": "Choose audiences and manage blocked addresses",
  "newsletter.schedule": "Schedule approved newsletters",
  "newsletter.approve": "Approve newsletters and switch automatic ones on",
  "newsletter.send": "Send approved newsletters",
  "newsletter.analytics": "View newsletter delivery results",
  "marketplace.review": "Review tutors' learning materials before they go on sale",
  "marketplace.manage": "Suspend or remove products, manage shelves, settle buyers' problems and copyright reports",
  "marketplace.reports": "View marketplace orders, sellers and financial reports",
  "originals.manage": "Create and edit TutorLink Originals and the publishing team",
  "originals.editorial": "Carry out editorial review of Originals",
  "originals.academic": "Carry out academic review of Originals",
  "originals.rights": "Record ownership, licences and commissioning agreements",
  "originals.publish": "Publish, unpublish and archive Originals",
  "originals.reports": "View Originals sales and results",
  "courses.manage": "Manage the course and discipline catalogue",
  "finance.payments": "Reconcile payments and retry webhooks",
  "finance.refunds": "Approve, reject and execute refunds",
  "finance.payouts": "Approve and execute tutor payouts",
  "finance.rewards": "Approve rewards and set reward budgets",
  "credits.adjust": "Adjust platform credit balances",
  "subscriptions.manage": "Cancel, extend and renew subscriptions",
  "premium.grant": "Grant, extend and revoke premium access; issue activation codes",
  "plans.configure": "Configure subscription plans and pricing",
  "support.handle": "Answer support conversations assigned to them or unassigned",
  "support.oversee": "See and reassign every support conversation",
  "chat.investigate": "Read reported tutor/student conversations",
  "analytics.view": "View analytics and download reports",
  "audit.view": "View the audit log",
  "security.monitor": "View security events and system health",
  "security.sessions": "Revoke user sessions",
  "settings.manage": "Change platform settings",
  "admins.manage": "Create admins, assign roles and change permissions",
  "emergency.control": "Use emergency controls (payments, registrations, maintenance, lockdown)",
} as const;

export type Permission = keyof typeof PERMISSIONS;
export const ALL_PERMISSIONS = Object.keys(PERMISSIONS) as Permission[];

/** Permissions that also require a fresh two-step (TOTP) confirmation in this session. */
export const STEP_UP_PERMISSIONS: Permission[] = ["admins.manage", "emergency.control", "settings.manage", "plans.configure", "verification.configure"];

const ROLE_PERMISSIONS: Record<Exclude<AdminRole, "super">, Permission[]> = {
  admin: [
    "users.view",
    "users.moderate",
    "users.notes",
    "users.roles",
    "verification.review",
    "verification.suspend",
    "documents.view",
    "bookings.oversee",
    "bookings.notes",
    "content.moderate",
    "courses.manage",
    "subscriptions.manage",
    "premium.grant",
    "support.handle",
    "chat.investigate",
    "analytics.view",
    "audit.view",
    "security.sessions",
  ],
  moderator: ["users.view", "users.moderate", "users.notes", "verification.review", "documents.view", "bookings.oversee", "bookings.notes", "content.moderate", "chat.investigate", "audit.view", "security.sessions"],
  finance: ["users.view", "users.notes", "bookings.notes", "finance.payments", "finance.refunds", "finance.payouts", "finance.rewards", "credits.adjust", "subscriptions.manage", "premium.grant", "marketplace.reports", "originals.reports", "analytics.view", "audit.view"],
  support: ["users.view", "users.notes", "bookings.notes", "support.handle"],
  security: ["users.view", "users.notes", "users.moderate", "security.monitor", "security.sessions", "audit.view"],
  verification: ["users.view", "users.notes", "verification.review", "verification.suspend", "documents.view"],
  content: ["users.view", "courses.manage", "content.moderate", "marketplace.review"],
  analyst: ["users.view", "analytics.view"],
};

export type PermissionOverride = { permission: string; granted: boolean };

export function isAdminRole(v: unknown): v is AdminRole {
  return typeof v === "string" && (ADMIN_ROLES as readonly string[]).includes(v);
}

export function roleDefaults(role: AdminRole): Permission[] {
  return role === "super" ? [...ALL_PERMISSIONS] : [...ROLE_PERMISSIONS[role]];
}

/** Effective permissions = role defaults + grants − revocations (super: always everything). */
export function effectivePermissions(role: AdminRole | null | undefined, overrides: PermissionOverride[] = []): Set<Permission> {
  if (!role) return new Set();
  if (role === "super") return new Set(ALL_PERMISSIONS);
  const set = new Set<Permission>(ROLE_PERMISSIONS[role]);
  for (const o of overrides) {
    if (!(o.permission in PERMISSIONS)) continue;
    const p = o.permission as Permission;
    // admins.manage can never be delegated: only the super admin manages admins.
    if (p === "admins.manage") continue;
    if (o.granted) set.add(p);
    else set.delete(p);
  }
  return set;
}

export function roleHas(role: AdminRole | null | undefined, permission: Permission) {
  return effectivePermissions(role).has(permission);
}
