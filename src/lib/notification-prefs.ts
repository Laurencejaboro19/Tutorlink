/**
 * Which in-app notifications also go out by email.
 *
 * Every `type` string passed to `notify()` is mapped to a category here. The map is
 * deliberately exhaustive and explicit: a type that is NOT listed stays in-app only
 * (`categoryForType` returns null and `emailEnabledFor` is false), so a new event can
 * never start emailing people just because somebody added a `notify()` call.
 *
 * Per-user overrides live in `users.emailPrefs` (jsonb, `{ "<category>": boolean }`).
 * An absent key means "use the category default".
 *
 * This module is shared by the server (notify/queue) and the settings UI, so it stays
 * free of database and server-only imports.
 */

export const CATEGORY_KEYS = ["bookings", "reminders", "messages", "offers", "payments", "plans", "account", "verification", "learning", "challenges", "rewards", "opportunities", "messages_admin"] as const;
export type CategoryKey = (typeof CATEGORY_KEYS)[number];

export type CategoryMeta = {
  key: CategoryKey;
  label: string;
  description: string;
  /** Email default when the user has no stored preference for this category. */
  defaultOn: boolean;
  /** Push default, for people who have turned push on for a device. */
  pushDefault?: boolean;
  /** Money and account safety: always kept in the app and sent by email. Only push is a choice. */
  essential?: boolean;
  /** This category was split from another one, so a choice made before the split still counts. */
  from?: CategoryKey;
};

/**
 * Settings-page metadata, in display order. Categories that carry something a person needs to
 * know default ON for email. Daily learning reminders and announcements default OFF for email
 * and reach people in the app and by push instead. Newsletters are not here: they have their
 * own list and unsubscribe link (server/newsletter.ts), so leaving them never stops these.
 */
export const CATEGORIES: readonly CategoryMeta[] = [
  { key: "bookings", label: "Booking updates", description: "Requests, confirmations, cancellations, changes and reviews.", defaultOn: true },
  { key: "reminders", label: "Session reminders", description: "A note before each session starts.", defaultOn: true, from: "bookings" },
  { key: "messages", label: "Messages", description: "New chat messages. At most one every ten minutes for each conversation.", defaultOn: false },
  { key: "offers", label: "Tutor responses and price offers", description: "Offers and answers to offers in your chats.", defaultOn: false, from: "messages" },
  { key: "payments", label: "Payments, refunds and payouts", description: "Results of payments, refunds, payouts, earnings and credits.", defaultOn: true, essential: true },
  { key: "plans", label: "Subscription", description: "When a tutor plan starts, fails to renew or ends.", defaultOn: true, from: "payments" },
  { key: "account", label: "Security and account access", description: "Sign-ins on new devices, password and email changes, and changes to your access.", defaultOn: true, essential: true },
  { key: "verification", label: "Verification updates", description: "Decisions on your documents, and when a check needs something from you or is about to end.", defaultOn: true, from: "account" },
  { key: "learning", label: "TutorLink 365 reminders", description: "Morning and evening streak reminders, and news about streak protection.", defaultOn: false },
  { key: "challenges", label: "Daily challenge results", description: "Your place on the leaderboard and what it won.", defaultOn: true, from: "rewards" },
  { key: "rewards", label: "Rewards and achievements", description: "Milestones, badges, referrals and decisions about rewards.", defaultOn: true },
  { key: "opportunities", label: "Platform announcements", description: "Competitions, scholarships, new resources and updates on rewards you redeemed.", defaultOn: false },
  { key: "messages_admin", label: "Reports and moderation", description: "Outcomes of reports you sent or received, and decisions about your listing or the challenges you wrote.", defaultOn: true },
] as const;

/**
 * notification `type` → category. Keep in step with `grep -rn "notify(" src/server src/lib`.
 * Unlisted types are in-app only by design.
 */
export const TYPE_CATEGORIES: Readonly<Record<string, CategoryKey>> = {
  // bookings — the session itself
  "booking.confirmed": "bookings",
  "booking.cancelled": "bookings",
  "booking.completed": "bookings",
  "booking.dispute_resolved": "bookings",
  "booking.reminder": "reminders",
  "booking.rescheduled": "bookings",
  "review.new": "bookings",

  // messages: chat and offers
  "chat.message": "messages",
  "chat.offer": "offers",

  // learning: TutorLink 365
  "streak.morning": "learning",
  "streak.evening": "learning",
  "streak.protected": "learning",
  "achievement.milestone": "rewards",
  "achievement.badge": "rewards",
  "opportunity.new": "opportunities",
  "opportunity.update": "opportunities",

  // learning materials
  "product.bought": "payments",
  "product.sold": "payments",
  "product.payment_failed": "payments",
  "product.refunded": "payments",
  "product.delivery": "payments",
  "product.review": "account",
  "product.issue": "payments",

  // payments — money in, money out, plans
  "booking.payment_failed": "payments", // payment outcome, not a schedule change
  "refund.completed": "payments",
  "refund.rejected": "payments",
  "payout.requested": "payments",
  "payout.approved": "payments",
  "payout.rejected": "payments",
  "payout.completed": "payments",
  "payout.failed": "payments",
  "credit.adjustment": "payments",
  "subscription.active": "plans",
  "subscription.failed": "plans",
  "subscription.cancelled": "plans",
  "subscription.expired": "plans",
  "subscription.promo": "plans",

  // account — access, identity, security
  "account.reinstated": "account",
  "account.admin": "account",
  "account.identity_change": "verification",
  "account.security": "account",
  "file.infected": "account",
  "payout.bank_changed": "payments",
  "verification.identity": "verification",
  "verification.qualification": "verification",
  "verification.decided": "verification",
  "verification.approved": "verification",
  "verification.needs_info": "verification",
  "verification.suspended": "verification",
  "verification.expired": "verification",
  "verification.expiring": "verification",

  // rewards — referrals, leaderboards, reward decisions
  "referral.milestone": "rewards",
  "reward.leaderboard": "challenges",
  "reward.paid": "rewards",
  "reward.rejected": "rewards",
  "reward.tutor_engagement": "rewards",
  "reward.tutor_rejected": "rewards",

  // moderation — reports and decisions about your content or listing
  "report.new": "messages_admin",
  "report.closed": "messages_admin",
  "listing.removed": "messages_admin",
  "challenge.reviewed": "messages_admin",
  "challenge.archived": "messages_admin",
};

const META_BY_KEY = new Map<CategoryKey, CategoryMeta>(CATEGORIES.map((c) => [c.key, c]));

export function categoryMeta(key: CategoryKey): CategoryMeta {
  const meta = META_BY_KEY.get(key);
  if (!meta) throw new Error(`Unknown notification category: ${key}`);
  return meta;
}

/** The category for a notification type, or null when the type is in-app only. */
export function categoryForType(type: string): CategoryKey | null {
  return TYPE_CATEGORIES[type] ?? null;
}

export function isCategoryKey(value: unknown): value is CategoryKey {
  return typeof value === "string" && (CATEGORY_KEYS as readonly string[]).includes(value);
}

/** Does this user want email for this category? Stored preference, else the default. */
export function categoryEnabledFor(user: { emailPrefs?: Record<string, boolean> | null }, key: CategoryKey): boolean {
  const m = categoryMeta(key);
  return m.essential || (choice(user.emailPrefs, m) ?? m.defaultOn);
}

const choice = (prefs: Record<string, boolean> | null | undefined, m: CategoryMeta): boolean | undefined => {
  const stored = prefs?.[m.key] ?? (m.from ? prefs?.[m.from] : undefined);
  return typeof stored === "boolean" ? stored : undefined;
};

/** Should this notification type be emailed to this user? Uncategorised ⇒ never. */
export function emailEnabledFor(user: { emailPrefs?: Record<string, boolean> | null }, type: string): boolean {
  const key = categoryForType(type);
  return key ? categoryEnabledFor(user, key) : false;
}

/** Push goes to devices the person registered, for categories they have not switched off. */
export function pushCategoryOn(user: { pushPrefs?: Record<string, boolean> | null }, key: CategoryKey): boolean {
  const m = categoryMeta(key);
  return choice(user.pushPrefs, m) ?? m.pushDefault ?? true;
}
export function pushEnabledFor(user: { pushPrefs?: Record<string, boolean> | null }, type: string): boolean {
  const key = categoryForType(type);
  return key ? pushCategoryOn(user, key) : false;
}
export function effectivePushPrefs(user: { pushPrefs?: Record<string, boolean> | null }): Record<CategoryKey, boolean> {
  const out = {} as Record<CategoryKey, boolean>;
  for (const c of CATEGORIES) out[c.key] = pushCategoryOn(user, c.key);
  return out;
}

/**
 * In the app a notice is always kept, so nothing is lost. Switching a category off means it
 * arrives already read, with no red number. Types outside the categories always count.
 */
export function inAppCategoryOn(user: { inAppPrefs?: Record<string, boolean> | null }, key: CategoryKey): boolean {
  const m = categoryMeta(key);
  return m.essential || (choice(user.inAppPrefs, m) ?? true);
}
export function inAppAlertFor(user: { inAppPrefs?: Record<string, boolean> | null }, type: string): boolean {
  const key = categoryForType(type);
  return key ? inAppCategoryOn(user, key) : true;
}
export function effectiveInAppPrefs(user: { inAppPrefs?: Record<string, boolean> | null }): Record<CategoryKey, boolean> {
  const out = {} as Record<CategoryKey, boolean>;
  for (const c of CATEGORIES) out[c.key] = inAppCategoryOn(user, c.key);
  return out;
}

/** Current effective settings for the preferences UI. */
export function effectivePrefs(user: { emailPrefs?: Record<string, boolean> | null }): Record<CategoryKey, boolean> {
  const out = {} as Record<CategoryKey, boolean>;
  for (const c of CATEGORIES) out[c.key] = categoryEnabledFor(user, c.key);
  return out;
}
