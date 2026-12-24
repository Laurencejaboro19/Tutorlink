/**
 * TutorLink domain schema (PostgreSQL via Drizzle ORM).
 *
 * Conventions
 * - Money is NGN stored as numeric(12,2) strings; use lib/money.ts helpers. Never floats.
 * - Every financial table is append-only; corrections are new rows (adjustments/reversals).
 * - Timestamps are `timestamptz`; the UI renders in the user's timezone (default Africa/Lagos).
 * - Idempotency keys are UNIQUE so webhooks, cron jobs and retries cannot double-apply.
 */
import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  serial,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
  check,
} from "drizzle-orm/pg-core";

/* ------------------------------------------------------------------ */
/* Enums                                                               */
/* ------------------------------------------------------------------ */

export const accountStatusEnum = pgEnum("account_status", ["active", "suspended", "deleted"]);
export const adminRoleEnum = pgEnum("admin_role", ["super", "moderator", "finance", "admin", "support", "security", "verification", "content", "analyst"]);
export const onboardingStepEnum = pgEnum("onboarding_step", [
  "verify_email",
  "location",
  "role",
  "profile",
  "complete",
]);
export const verificationStateEnum = pgEnum("verification_state", [
  "not_submitted",
  "pending",
  "verified",
  "rejected",
  "needs_info",
]);
export const academicLevelEnum = pgEnum("academic_level", [
  "primary",
  "junior_secondary",
  "senior_secondary",
  "tertiary",
  "adult",
  "postgraduate",
  "professional",
]);
export const teachingFormatEnum = pgEnum("teaching_format", ["physical", "online", "hybrid"]);
export const sessionFormatEnum = pgEnum("session_format", ["physical", "online"]);
export const packageStatusEnum = pgEnum("package_status", ["draft", "published", "unpublished", "archived"]);
export const planCodeEnum = pgEnum("plan_code", ["free", "premium", "premium_plus"]);
export const subscriptionStatusEnum = pgEnum("subscription_status", [
  "pending_payment",
  "active",
  "past_due",
  "cancelled",
  "expired",
]);
export const subscriptionSourceEnum = pgEnum("subscription_source", ["paid", "promotional", "admin_grant", "complimentary", "activation_code"]);
export const paymentPurposeEnum = pgEnum("payment_purpose", ["booking", "subscription", "product"]);
export const paymentStatusEnum = pgEnum("payment_status", [
  "initiated",
  "successful",
  "failed",
  "cancelled",
  "refunded",
  "partially_refunded",
]);
export const ledgerKindEnum = pgEnum("ledger_kind", [
  "payment_received",
  "processing_fee",
  "platform_commission",
  "tutor_earning",
  "refund",
  "payout",
  "adjustment",
  "originals_sale", // TutorLink Originals: the platform's own product income
]);
export const bookingStatusEnum = pgEnum("booking_status", [
  "hold",
  "pending_payment",
  "confirmed",
  "completed",
  "cancelled_by_student",
  "cancelled_by_tutor",
  "no_show_student",
  "no_show_tutor",
  "disputed",
  "refunded",
  "expired",
]);
export const reviewStatusEnum = pgEnum("review_status", ["published", "hidden"]);
export const referralKindEnum = pgEnum("referral_kind", ["student", "tutor"]);
export const referralMilestoneEnum = pgEnum("referral_milestone", [
  "student_verified",
  "student_first_session",
  "tutor_paid_upgrade",
  "tutor_five_sessions",
]);
export const creditTypeEnum = pgEnum("credit_type", [
  "referral",
  "challenge_reward",
  "leaderboard_reward",
  "promotional",
  "redemption",
  "reversal",
  "adjustment",
  "streak_reward", // TutorLink 365 milestones
  "reward_redemption", // credits spent on a reward item
]);
export const creditStatusEnum = pgEnum("credit_status", [
  "pending",
  "available",
  "redeemed",
  "reversed",
  "expired",
]);
export const challengeStatusEnum = pgEnum("challenge_status", [
  "draft",
  "in_review",
  "published",
  "rejected",
  "archived",
]);
export const attemptStatusEnum = pgEnum("attempt_status", ["in_progress", "submitted", "expired"]);
export const engagementKindEnum = pgEnum("engagement_kind", ["started", "completed", "repeat"]);
export const cycleStatusEnum = pgEnum("cycle_status", ["open", "finalized", "rewarded"]);
export const leaderboardScopeEnum = pgEnum("leaderboard_scope", ["nationwide", "state", "city", "subject"]);
export const rewardKindEnum = pgEnum("reward_kind", ["cash", "credit"]);
export const rewardStatusEnum = pgEnum("reward_status", [
  "pending_review",
  "approved",
  "rejected",
  "credited",
  "payout_initiated",
  "paid",
  "failed",
  "reversed",
]);
export const refundStatusEnum = pgEnum("refund_status", [
  "requested",
  "approved",
  "rejected",
  "processing",
  "completed",
  "failed",
]);
export const payoutStatusEnum = pgEnum("payout_status", [
  "requested",
  "approved",
  "initiated",
  "completed",
  "failed",
  "cancelled",
]);
export const reportStatusEnum = pgEnum("report_status", ["open", "investigating", "resolved", "dismissed"]);
export const notificationDeliveryEnum = pgEnum("notification_delivery", ["in_app", "email"]);
export const emailStatusEnum = pgEnum("email_status", ["queued", "sent", "failed", "skipped"]);

/* ------------------------------------------------------------------ */
/* Identity                                                            */
/* ------------------------------------------------------------------ */

export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    email: varchar("email", { length: 254 }).notNull(),
    phone: varchar("phone", { length: 20 }),
    passwordHash: text("password_hash").notNull(),
    fullName: varchar("full_name", { length: 120 }).notNull(),
    displayName: varchar("display_name", { length: 60 }),
    avatarUrl: text("avatar_url"),
    isStudent: boolean("is_student").notNull().default(false),
    isTutor: boolean("is_tutor").notNull().default(false),
    // A parent/guardian who manages learner profiles for children or wards (see guardian tables).
    isGuardian: boolean("is_guardian").notNull().default(false),
    adminRole: adminRoleEnum("admin_role"),
    status: accountStatusEnum("status").notNull().default("active"),
    onboardingStep: onboardingStepEnum("onboarding_step").notNull().default("verify_email"),
    emailVerifiedAt: timestamp("email_verified_at", { withTimezone: true }),
    phoneVerifiedAt: timestamp("phone_verified_at", { withTimezone: true }),
    stateId: integer("state_id").references(() => states.id),
    lgaId: integer("lga_id").references(() => lgas.id),
    cityId: integer("city_id").references(() => cities.id),
    timezone: varchar("timezone", { length: 64 }).notNull().default("Africa/Lagos"),
    // Which notification categories also go out by email. See lib/notification-prefs.ts
    // for the categories and defaults; an absent key means "use the default".
    emailPrefs: jsonb("email_prefs").$type<Record<string, boolean>>().notNull().default(sql`'{}'::jsonb`),
    // Same shape as emailPrefs, for push notifications on registered devices.
    pushPrefs: jsonb("push_prefs").$type<Record<string, boolean>>().notNull().default(sql`'{}'::jsonb`),
    // Appearance: "light" | "dark" | "system". Synced to the browser so it follows the user across devices.
    themePref: varchar("theme_pref", { length: 8 }).notNull().default("system"),
    // Same shape again, for the red badge in the app. The notification itself is always kept.
    inAppPrefs: jsonb("in_app_prefs").$type<Record<string, boolean>>().notNull().default(sql`'{}'::jsonb`),
    // How dates and times are written for this person: see lib/time.ts. Streak days always follow Lagos.
    dateFormat: varchar("date_format", { length: 12 }).notNull().default("medium"),
    timeFormat: varchar("time_format", { length: 4 }).notNull().default("24"),
    // See lib/privacy.ts for the choices and their defaults; an absent key means the default.
    privacy: jsonb("privacy").$type<Record<string, string | boolean>>().notNull().default(sql`'{}'::jsonb`),
    // A new address waiting for its confirmation link. `email` changes only once it is opened.
    pendingEmail: varchar("pending_email", { length: 254 }),
    // Paused by the person themselves: hidden from others until they sign in again.
    deactivatedAt: timestamp("deactivated_at", { withTimezone: true }),
    // Admin two-step sign-in (TOTP). Secret is AES-GCM encrypted (lib/crypto); recovery codes are sha256 hashes.
    mfaSecret: text("mfa_secret"),
    mfaEnabledAt: timestamp("mfa_enabled_at", { withTimezone: true }),
    mfaRecoveryHashes: jsonb("mfa_recovery_hashes").$type<string[]>(),
    // Risk management by admins (never shown to the user).
    flaggedAt: timestamp("flagged_at", { withTimezone: true }),
    flagReason: text("flag_reason"),
    referredByUserId: uuid("referred_by_user_id"),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("users_email_lower_uq").on(sql`lower(${t.email})`),
    index("users_location_idx").on(t.stateId, t.lgaId, t.cityId),
  ],
);

export const sessions = pgTable(
  "sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tokenHash: varchar("token_hash", { length: 128 }).notNull(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    userAgent: text("user_agent"),
    ip: varchar("ip", { length: 64 }),
    // Last time this session passed a TOTP check (admin step-up for sensitive actions).
    mfaVerifiedAt: timestamp("mfa_verified_at", { withTimezone: true }),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("sessions_token_hash_uq").on(t.tokenHash), index("sessions_user_idx").on(t.userId)],
);

export const tokenPurposeEnum = pgEnum("token_purpose", ["verify_email", "reset_password", "change_email"]);

export const oneTimeTokens = pgTable(
  "one_time_tokens",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    purpose: tokenPurposeEnum("purpose").notNull(),
    tokenHash: varchar("token_hash", { length: 128 }).notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("one_time_tokens_hash_uq").on(t.tokenHash), index("one_time_tokens_user_idx").on(t.userId, t.purpose)],
);

/**
 * Requests about an account that need a decision or a record: a verified person asking to correct
 * their name or date of birth, a copy of their data, deactivation, deletion. The verification
 * record itself is never touched by a request.
 */
export const accountRequests = pgTable(
  "account_requests",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    kind: varchar("kind", { length: 24 }).notNull(), // identity_change | data_copy | deactivation | deletion
    status: varchar("status", { length: 12 }).notNull().default("open"), // open | done | declined | cancelled
    details: jsonb("details").$type<Record<string, string | null>>().notNull().default(sql`'{}'::jsonb`),
    reason: text("reason"),
    decisionNote: text("decision_note"),
    handledBy: uuid("handled_by").references(() => users.id, { onDelete: "set null" }),
    handledAt: timestamp("handled_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("account_requests_one_open_uq").on(t.userId, t.kind).where(sql`status = 'open'`),
    index("account_requests_open_idx").on(t.status, t.kind, t.createdAt),
    check("account_requests_kind_ck", sql`${t.kind} in ('identity_change', 'data_copy', 'deactivation', 'deletion')`),
    check("account_requests_status_ck", sql`${t.status} in ('open', 'done', 'declined', 'cancelled')`),
  ],
);

/* ------------------------------------------------------------------ */
/* Reference data: Nigeria locations, subjects, exams                  */
/* ------------------------------------------------------------------ */

export const states = pgTable("states", {
  id: serial("id").primaryKey(),
  name: varchar("name", { length: 80 }).notNull().unique(),
  code: varchar("code", { length: 4 }).notNull().unique(),
});

export const lgas = pgTable(
  "lgas",
  {
    id: serial("id").primaryKey(),
    stateId: integer("state_id")
      .notNull()
      .references(() => states.id),
    name: varchar("name", { length: 100 }).notNull(),
  },
  (t) => [uniqueIndex("lgas_state_name_uq").on(t.stateId, t.name)],
);

export const cities = pgTable(
  "cities",
  {
    id: serial("id").primaryKey(),
    lgaId: integer("lga_id")
      .notNull()
      .references(() => lgas.id),
    name: varchar("name", { length: 100 }).notNull(),
  },
  (t) => [uniqueIndex("cities_lga_name_uq").on(t.lgaId, t.name)],
);

/**
 * Course catalogue tree: three top-level domains (Academia, Non-Academia, Technical) with
 * categories and subcategories beneath. Editable by admins (courses.manage) — nothing here
 * is hard-coded in the UI; the seed only inserts rows that do not exist yet.
 */
export const courseCategories = pgTable(
  "course_categories",
  {
    id: serial("id").primaryKey(),
    parentId: integer("parent_id"),
    slug: varchar("slug", { length: 80 }).notNull().unique(),
    name: varchar("name", { length: 100 }).notNull(),
    description: text("description"),
    icon: varchar("icon", { length: 16 }),
    sortOrder: smallint("sort_order").notNull().default(0),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("course_categories_parent_idx").on(t.parentId, t.sortOrder)],
);

/** A course (historically "subject"): what tutors teach, packages are for, and learners search. */
export const subjects = pgTable(
  "subjects",
  {
    id: serial("id").primaryKey(),
    slug: varchar("slug", { length: 80 }).notNull().unique(),
    name: varchar("name", { length: 100 }).notNull(),
    category: varchar("category", { length: 60 }).notNull(), // legacy display group, kept in sync with categoryId
    categoryId: integer("category_id").references(() => courseCategories.id),
    description: text("description"),
    icon: varchar("icon", { length: 16 }),
    imageDocId: uuid("image_doc_id"),
    tags: text("tags").array().notNull().default(sql`'{}'::text[]`),
    levels: academicLevelEnum("levels").array().notNull().default(sql`'{}'::academic_level[]`),
    prerequisites: text("prerequisites"),
    featured: boolean("featured").notNull().default(false),
    sortOrder: smallint("sort_order").notNull().default(0),
    active: boolean("active").notNull().default(true), // false = archived (hidden from new choices, history kept)
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("subjects_category_idx").on(t.categoryId, t.active)],
);

/** Fine-grained education levels (Primary 1 … Doctoral); `stage` maps to the coarse academic_level. */
export const educationLevels = pgTable("education_levels", {
  id: serial("id").primaryKey(),
  code: varchar("code", { length: 30 }).notNull().unique(),
  name: varchar("name", { length: 60 }).notNull(),
  stage: academicLevelEnum("stage").notNull(),
  sortOrder: smallint("sort_order").notNull().default(0),
  active: boolean("active").notNull().default(true),
});

export const exams = pgTable("exams", {
  id: serial("id").primaryKey(),
  slug: varchar("slug", { length: 40 }).notNull().unique(),
  name: varchar("name", { length: 80 }).notNull(),
  active: boolean("active").notNull().default(true),
});

/* ------------------------------------------------------------------ */
/* Tutors                                                              */
/* ------------------------------------------------------------------ */

export const tutorProfiles = pgTable(
  "tutor_profiles",
  {
    userId: uuid("user_id")
      .primaryKey()
      .references(() => users.id, { onDelete: "cascade" }),
    headline: varchar("headline", { length: 120 }),
    bio: text("bio"),
    yearsExperience: smallint("years_experience").notNull().default(0),
    teachingMethods: text("teaching_methods").array().notNull().default(sql`'{}'::text[]`),
    skills: text("skills"),
    baseRateNgn: numeric("base_rate_ngn", { precision: 12, scale: 2 }), // advertised starting price per session (packages hold exact prices)
    offersPhysical: boolean("offers_physical").notNull().default(false),
    offersOnline: boolean("offers_online").notNull().default(true),
    identityStatus: verificationStateEnum("identity_status").notNull().default("not_submitted"),
    identityDocumentType: varchar("identity_document_type", { length: 40 }),
    identityDocumentRef: text("identity_document_ref"), // private storage key, never public
    identityReviewNote: text("identity_review_note"),
    qualificationStatus: verificationStateEnum("qualification_status").notNull().default("not_submitted"),
    qualificationReviewNote: text("qualification_review_note"),
    isListed: boolean("is_listed").notNull().default(false),
    // Aggregates maintained by trusted server code (see lib/ranking.ts)
    ratingAvg: numeric("rating_avg", { precision: 4, scale: 2 }).notNull().default("0"),
    ratingCount: integer("rating_count").notNull().default(0),
    completedSessions: integer("completed_sessions").notNull().default(0),
    cancelledByTutor: integer("cancelled_by_tutor").notNull().default(0),
    repeatStudents: integer("repeat_students").notNull().default(0),
    avgResponseSeconds: integer("avg_response_seconds"),
    rankScore: numeric("rank_score", { precision: 8, scale: 4 }).notNull().default("0"),
    rankUpdatedAt: timestamp("rank_updated_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("tutor_profiles_listed_rank_idx").on(t.isListed, t.rankScore)],
);

export const tutorSubjects = pgTable(
  "tutor_subjects",
  {
    tutorId: uuid("tutor_id")
      .notNull()
      .references(() => tutorProfiles.userId, { onDelete: "cascade" }),
    subjectId: integer("subject_id")
      .notNull()
      .references(() => subjects.id),
    levels: academicLevelEnum("levels").array().notNull(),
  },
  (t) => [primaryKey({ columns: [t.tutorId, t.subjectId] }), index("tutor_subjects_subject_idx").on(t.subjectId)],
);

export const tutorExams = pgTable(
  "tutor_exams",
  {
    tutorId: uuid("tutor_id")
      .notNull()
      .references(() => tutorProfiles.userId, { onDelete: "cascade" }),
    examId: integer("exam_id")
      .notNull()
      .references(() => exams.id),
  },
  (t) => [primaryKey({ columns: [t.tutorId, t.examId] })],
);

export const tutorQualifications = pgTable("tutor_qualifications", {
  id: uuid("id").primaryKey().defaultRandom(),
  tutorId: uuid("tutor_id")
    .notNull()
    .references(() => tutorProfiles.userId, { onDelete: "cascade" }),
  title: varchar("title", { length: 160 }).notNull(),
  institution: varchar("institution", { length: 160 }).notNull(),
  yearObtained: smallint("year_obtained"),
  documentRef: text("document_ref"), // private storage key
  status: verificationStateEnum("status").notNull().default("pending"),
  reviewNote: text("review_note"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const tutorServiceAreas = pgTable(
  "tutor_service_areas",
  {
    id: serial("id").primaryKey(),
    tutorId: uuid("tutor_id")
      .notNull()
      .references(() => tutorProfiles.userId, { onDelete: "cascade" }),
    stateId: integer("state_id")
      .notNull()
      .references(() => states.id),
    lgaId: integer("lga_id")
      .notNull()
      .references(() => lgas.id),
    cityId: integer("city_id").references(() => cities.id), // null = whole LGA
  },
  (t) => [uniqueIndex("tutor_service_areas_uq").on(t.tutorId, t.lgaId, t.cityId), index("tutor_service_areas_lga_idx").on(t.lgaId)],
);

/** Weekly recurring availability window, minutes from midnight in the tutor's timezone. */
export const tutorAvailability = pgTable(
  "tutor_availability",
  {
    id: serial("id").primaryKey(),
    tutorId: uuid("tutor_id")
      .notNull()
      .references(() => tutorProfiles.userId, { onDelete: "cascade" }),
    weekday: smallint("weekday").notNull(), // 0 = Sunday … 6 = Saturday
    startMinute: smallint("start_minute").notNull(),
    endMinute: smallint("end_minute").notNull(),
    format: teachingFormatEnum("format").notNull().default("hybrid"),
  },
  (t) => [index("tutor_availability_tutor_idx").on(t.tutorId, t.weekday)],
);

export const packages = pgTable(
  "packages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tutorId: uuid("tutor_id")
      .notNull()
      .references(() => tutorProfiles.userId, { onDelete: "cascade" }),
    title: varchar("title", { length: 120 }).notNull(),
    description: text("description").notNull(),
    subjectId: integer("subject_id")
      .notNull()
      .references(() => subjects.id),
    level: academicLevelEnum("level").notNull(),
    examId: integer("exam_id").references(() => exams.id),
    format: teachingFormatEnum("format").notNull(),
    priceNgn: numeric("price_ngn", { precision: 12, scale: 2 }).notNull(),
    durationMinutes: smallint("duration_minutes").notNull(),
    sessionsCount: smallint("sessions_count").notNull().default(1),
    outcomes: text("outcomes").array().notNull().default(sql`'{}'::text[]`),
    requirements: text("requirements"),
    status: packageStatusEnum("status").notNull().default("draft"),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("packages_tutor_idx").on(t.tutorId, t.status),
    index("packages_search_idx").on(t.status, t.subjectId, t.level, t.format, t.priceNgn),
    // Search shows a "from ₦x" per tutor and can sort by it, which is a min() per
    // candidate row; this lets that run index-only. Measured with scripts/bench.ts.
    index("packages_tutor_price_idx").on(t.tutorId, t.status, t.priceNgn),
  ],
);

/* ------------------------------------------------------------------ */
/* Subscriptions & plans                                               */
/* ------------------------------------------------------------------ */

export const subscriptionPlans = pgTable("subscription_plans", {
  code: planCodeEnum("code").primaryKey(),
  name: varchar("name", { length: 40 }).notNull(),
  monthlyFeeNgn: numeric("monthly_fee_ngn", { precision: 12, scale: 2 }).notNull(),
  commissionPct: numeric("commission_pct", { precision: 5, scale: 2 }).notNull(),
  maxPublishedPackages: integer("max_published_packages"), // null = unlimited
  visibilityBoost: numeric("visibility_boost", { precision: 4, scale: 2 }).notNull().default("0"),
  profileBoostEligible: boolean("profile_boost_eligible").notNull().default(false),
  analyticsTools: boolean("analytics_tools").notNull().default(false),
  sortOrder: smallint("sort_order").notNull().default(0),
  active: boolean("active").notNull().default(true),
});

export const subscriptions = pgTable(
  "subscriptions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tutorId: uuid("tutor_id")
      .notNull()
      .references(() => tutorProfiles.userId, { onDelete: "cascade" }),
    planCode: planCodeEnum("plan_code").notNull(),
    status: subscriptionStatusEnum("status").notNull().default("pending_payment"),
    source: subscriptionSourceEnum("source").notNull().default("paid"),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
    cancelAtPeriodEnd: boolean("cancel_at_period_end").notNull().default(false),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    paymentId: uuid("payment_id"),
    grantReason: text("grant_reason"),
    grantedBy: uuid("granted_by"),
    lifetime: boolean("lifetime").notNull().default(false),
    idempotencyKey: varchar("idempotency_key", { length: 160 }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("subscriptions_tutor_idx").on(t.tutorId, t.status, t.endsAt),
    uniqueIndex("subscriptions_idem_uq").on(t.idempotencyKey),
  ],
);

/* ------------------------------------------------------------------ */
/* Bookings                                                            */
/* ------------------------------------------------------------------ */

export const bookings = pgTable(
  "bookings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    studentId: uuid("student_id")
      .notNull()
      .references(() => users.id),
    tutorId: uuid("tutor_id")
      .notNull()
      .references(() => tutorProfiles.userId),
    packageId: uuid("package_id")
      .notNull()
      .references(() => packages.id),
    format: sessionFormatEnum("format").notNull(),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
    status: bookingStatusEnum("status").notNull().default("hold"),
    holdExpiresAt: timestamp("hold_expires_at", { withTimezone: true }),
    // Price snapshot (server computed, never from client)
    priceNgn: numeric("price_ngn", { precision: 12, scale: 2 }).notNull(),
    creditAppliedNgn: numeric("credit_applied_ngn", { precision: 12, scale: 2 }).notNull().default("0"),
    amountDueNgn: numeric("amount_due_ngn", { precision: 12, scale: 2 }).notNull(),
    planCodeAtBooking: planCodeEnum("plan_code_at_booking").notNull(),
    commissionPct: numeric("commission_pct", { precision: 5, scale: 2 }).notNull(),
    commissionNgn: numeric("commission_ngn", { precision: 12, scale: 2 }).notNull(),
    tutorEarningNgn: numeric("tutor_earning_ngn", { precision: 12, scale: 2 }).notNull(),
    paymentId: uuid("payment_id"),
    // Physical session location
    lgaId: integer("lga_id").references(() => lgas.id),
    cityId: integer("city_id").references(() => cities.id),
    addressNote: text("address_note"),
    meetingLink: text("meeting_link"),
    studentNote: text("student_note"),
    confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    completedBy: uuid("completed_by"),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    cancellationReason: text("cancellation_reason"),
    rescheduledFromId: uuid("rescheduled_from_id"),
    // Who the session is for when a guardian books on behalf of a learner (null = the booker).
    learnerId: uuid("learner_id"),
    // Agreed price from an accepted chat offer (the package price is kept in priceNgn's history via the offer).
    agreementId: uuid("agreement_id"),
    tutorFirstResponseAt: timestamp("tutor_first_response_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("bookings_student_idx").on(t.studentId, t.startsAt),
    index("bookings_tutor_idx").on(t.tutorId, t.startsAt),
    index("bookings_status_idx").on(t.status, t.holdExpiresAt),
    // An EXCLUDE constraint preventing overlapping active bookings per tutor is added in
    // drizzle/0001_constraints.sql (btree_gist). Drizzle cannot express it declaratively.
  ],
);

export const reviews = pgTable(
  "reviews",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    bookingId: uuid("booking_id")
      .notNull()
      .references(() => bookings.id),
    studentId: uuid("student_id")
      .notNull()
      .references(() => users.id),
    tutorId: uuid("tutor_id")
      .notNull()
      .references(() => tutorProfiles.userId),
    rating: smallint("rating").notNull(),
    comment: text("comment"),
    status: reviewStatusEnum("status").notNull().default("published"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("reviews_booking_uq").on(t.bookingId), index("reviews_tutor_idx").on(t.tutorId, t.status)],
);

/* ------------------------------------------------------------------ */
/* Payments & financial ledger                                         */
/* ------------------------------------------------------------------ */

export const payments = pgTable(
  "payments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    reference: varchar("reference", { length: 80 }).notNull(), // tx_ref sent to Flutterwave
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id),
    purpose: paymentPurposeEnum("purpose").notNull(),
    bookingId: uuid("booking_id"),
    subscriptionId: uuid("subscription_id"),
    productOrderId: uuid("product_order_id"),
    amountNgn: numeric("amount_ngn", { precision: 12, scale: 2 }).notNull(),
    currency: varchar("currency", { length: 3 }).notNull().default("NGN"),
    status: paymentStatusEnum("status").notNull().default("initiated"),
    provider: varchar("provider", { length: 20 }).notNull().default("flutterwave"),
    providerTxId: varchar("provider_tx_id", { length: 40 }),
    providerRef: varchar("provider_ref", { length: 80 }),
    providerFeeNgn: numeric("provider_fee_ngn", { precision: 12, scale: 2 }),
    checkoutUrl: text("checkout_url"),
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    verificationPayload: jsonb("verification_payload"),
    failureReason: text("failure_reason"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("payments_reference_uq").on(t.reference),
    uniqueIndex("payments_provider_tx_uq").on(t.providerTxId),
    index("payments_user_idx").on(t.userId, t.createdAt),
  ],
);

export const webhookEvents = pgTable(
  "webhook_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    provider: varchar("provider", { length: 20 }).notNull(),
    eventKey: varchar("event_key", { length: 160 }).notNull(), // e.g. charge.completed:12345:successful
    eventType: varchar("event_type", { length: 60 }).notNull(),
    payload: jsonb("payload").notNull(),
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
    processedAt: timestamp("processed_at", { withTimezone: true }),
    outcome: varchar("outcome", { length: 40 }),
    error: text("error"),
  },
  (t) => [uniqueIndex("webhook_events_key_uq").on(t.provider, t.eventKey)],
);

/** Append-only double-entry style ledger. Positive = money into the named bucket. */
export const ledgerEntries = pgTable(
  "ledger_entries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    kind: ledgerKindEnum("kind").notNull(),
    amountNgn: numeric("amount_ngn", { precision: 12, scale: 2 }).notNull(),
    currency: varchar("currency", { length: 3 }).notNull().default("NGN"),
    paymentId: uuid("payment_id").references(() => payments.id),
    bookingId: uuid("booking_id").references(() => bookings.id),
    subscriptionId: uuid("subscription_id"),
    productOrderId: uuid("product_order_id"),
    tutorId: uuid("tutor_id"), // beneficiary tutor for earnings/payouts
    userId: uuid("user_id"), // payer / refunded user
    refundId: uuid("refund_id"),
    payoutId: uuid("payout_id"),
    memo: text("memo"),
    idempotencyKey: varchar("idempotency_key", { length: 160 }).notNull(),
    createdBy: uuid("created_by"), // admin for adjustments
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("ledger_idem_uq").on(t.idempotencyKey),
    index("ledger_tutor_idx").on(t.tutorId, t.kind),
    index("ledger_payment_idx").on(t.paymentId),
  ],
);

export const refunds = pgTable("refunds", {
  id: uuid("id").primaryKey().defaultRandom(),
  paymentId: uuid("payment_id")
    .notNull()
    .references(() => payments.id),
  bookingId: uuid("booking_id").references(() => bookings.id),
  productOrderId: uuid("product_order_id"),
  requestedBy: uuid("requested_by")
    .notNull()
    .references(() => users.id),
  amountNgn: numeric("amount_ngn", { precision: 12, scale: 2 }).notNull(),
  reason: text("reason").notNull(),
  status: refundStatusEnum("status").notNull().default("requested"),
  reviewedBy: uuid("reviewed_by"),
  reviewNote: text("review_note"),
  providerRef: varchar("provider_ref", { length: 80 }),
  providerPayload: jsonb("provider_payload"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const tutorBankAccounts = pgTable("tutor_bank_accounts", {
  tutorId: uuid("tutor_id")
    .primaryKey()
    .references(() => tutorProfiles.userId, { onDelete: "cascade" }),
  bankCode: varchar("bank_code", { length: 10 }).notNull(),
  bankName: varchar("bank_name", { length: 80 }).notNull(),
  accountNumberEnc: text("account_number_enc").notNull(), // AES-GCM encrypted
  accountLast4: varchar("account_last4", { length: 4 }).notNull(),
  accountName: varchar("account_name", { length: 120 }).notNull(),
  nameCheckedAt: timestamp("name_checked_at", { withTimezone: true }), // the bank itself gave this name for this number
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const payouts = pgTable("payouts", {
  id: uuid("id").primaryKey().defaultRandom(),
  tutorId: uuid("tutor_id")
    .notNull()
    .references(() => tutorProfiles.userId),
  amountNgn: numeric("amount_ngn", { precision: 12, scale: 2 }).notNull(),
  status: payoutStatusEnum("status").notNull().default("requested"),
  reference: varchar("reference", { length: 80 }).notNull().unique(),
  approvedBy: uuid("approved_by"),
  providerRef: varchar("provider_ref", { length: 80 }),
  providerPayload: jsonb("provider_payload"),
  failureReason: text("failure_reason"),
  method: varchar("method", { length: 8 }).$type<"transfer" | "manual">().notNull().default("transfer"),
  manualRef: varchar("manual_ref", { length: 80 }), // the bank's own reference when staff paid it by hand
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/* ------------------------------------------------------------------ */
/* Referrals & credits                                                 */
/* ------------------------------------------------------------------ */

export const referralCodes = pgTable("referral_codes", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  code: varchar("code", { length: 16 }).notNull().unique(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const referrals = pgTable(
  "referrals",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    referrerId: uuid("referrer_id")
      .notNull()
      .references(() => users.id),
    referredUserId: uuid("referred_user_id")
      .notNull()
      .references(() => users.id),
    kind: referralKindEnum("kind").notNull(),
    signupIp: varchar("signup_ip", { length: 64 }),
    flagged: boolean("flagged").notNull().default(false),
    flagReason: text("flag_reason"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("referrals_referred_uq").on(t.referredUserId), index("referrals_referrer_idx").on(t.referrerId)],
);

export const referralEvents = pgTable(
  "referral_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    referralId: uuid("referral_id")
      .notNull()
      .references(() => referrals.id),
    milestone: referralMilestoneEnum("milestone").notNull(),
    creditEntryId: uuid("credit_entry_id"),
    amountNgn: numeric("amount_ngn", { precision: 12, scale: 2 }).notNull(),
    triggerType: varchar("trigger_type", { length: 40 }),
    triggerId: uuid("trigger_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("referral_events_uq").on(t.referralId, t.milestone)],
);

export const creditEntries = pgTable(
  "credit_entries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id),
    amountNgn: numeric("amount_ngn", { precision: 12, scale: 2 }).notNull(), // signed
    type: creditTypeEnum("type").notNull(),
    status: creditStatusEnum("status").notNull().default("available"),
    source: varchar("source", { length: 60 }).notNull(),
    reason: text("reason").notNull(),
    referenceType: varchar("reference_type", { length: 40 }),
    referenceId: uuid("reference_id"),
    idempotencyKey: varchar("idempotency_key", { length: 160 }).notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    createdBy: uuid("created_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("credit_entries_idem_uq").on(t.idempotencyKey), index("credit_entries_user_idx").on(t.userId, t.status)],
);

/* ------------------------------------------------------------------ */
/* Challenges                                                          */
/* ------------------------------------------------------------------ */

export const challenges = pgTable(
  "challenges",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    // Null for the daily challenge the platform builds from the reviewed question bank.
    creatorId: uuid("creator_id").references(() => users.id),
    // Set by TutorLink-NG staff (or built automatically), as opposed to a tutor's challenge.
    official: boolean("official").notNull().default(false),
    difficulty: varchar("difficulty", { length: 10 }).$type<"easy" | "medium" | "hard">().notNull().default("medium"),
    title: varchar("title", { length: 140 }).notNull(),
    description: text("description"),
    subjectId: integer("subject_id").references(() => subjects.id),
    category: varchar("category", { length: 60 }).notNull(),
    level: academicLevelEnum("level"),
    examId: integer("exam_id").references(() => exams.id),
    scheduledFor: date("scheduled_for", { mode: "string" }).notNull(), // platform day (Africa/Lagos)
    timeLimitSeconds: integer("time_limit_seconds").notNull().default(600),
    maxAttempts: smallint("max_attempts").notNull().default(1),
    status: challengeStatusEnum("status").notNull().default("draft"),
    reviewedBy: uuid("reviewed_by"),
    reviewNote: text("review_note"),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("challenges_day_idx").on(t.scheduledFor, t.status),
    index("challenges_creator_idx").on(t.creatorId),
    // one published challenge per creator per category per day
    uniqueIndex("challenges_daily_uq")
      .on(t.creatorId, t.category, t.scheduledFor)
      .where(sql`status = 'published'`),
    // one automatic daily challenge per level per day
    uniqueIndex("challenges_auto_uq")
      .on(t.level, t.scheduledFor)
      .where(sql`creator_id is null`),
  ],
);

export const questions = pgTable(
  "questions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    challengeId: uuid("challenge_id")
      .notNull()
      .references(() => challenges.id, { onDelete: "cascade" }),
    position: smallint("position").notNull(),
    type: varchar("type", { length: 20 }).notNull().default("multiple_choice"),
    prompt: text("prompt").notNull(),
    options: jsonb("options").$type<{ key: string; text: string }[]>().notNull(),
    correctKey: varchar("correct_key", { length: 8 }).notNull(), // NEVER selected into client responses
    explanation: text("explanation"),
    points: smallint("points").notNull().default(10),
  },
  (t) => [uniqueIndex("questions_position_uq").on(t.challengeId, t.position)],
);

export const attempts = pgTable(
  "attempts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    challengeId: uuid("challenge_id")
      .notNull()
      .references(() => challenges.id),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id),
    attemptNo: smallint("attempt_no").notNull().default(1),
    status: attemptStatusEnum("status").notNull().default("in_progress"),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    deadlineAt: timestamp("deadline_at", { withTimezone: true }).notNull(),
    submittedAt: timestamp("submitted_at", { withTimezone: true }),
    answers: jsonb("answers").$type<Record<string, string>>().notNull().default(sql`'{}'::jsonb`),
    score: integer("score").notNull().default(0),
    maxScore: integer("max_score").notNull().default(0),
    correctCount: smallint("correct_count").notNull().default(0),
    durationSeconds: integer("duration_seconds"),
  },
  (t) => [
    uniqueIndex("attempts_uq").on(t.challengeId, t.userId, t.attemptNo),
    index("attempts_user_idx").on(t.userId, t.submittedAt),
  ],
);

export const engagementEvents = pgTable(
  "engagement_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    challengeId: uuid("challenge_id")
      .notNull()
      .references(() => challenges.id),
    creatorId: uuid("creator_id").notNull(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id),
    kind: engagementKindEnum("kind").notNull(),
    attemptId: uuid("attempt_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("engagement_creator_idx").on(t.creatorId, t.createdAt), uniqueIndex("engagement_attempt_kind_uq").on(t.attemptId, t.kind)],
);

/* ------------------------------------------------------------------ */
/* Leaderboards & rewards                                              */
/* ------------------------------------------------------------------ */

export const leaderboardCycles = pgTable(
  "leaderboard_cycles",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
    durationDays: smallint("duration_days").notNull().default(30),
    status: cycleStatusEnum("status").notNull().default("open"),
    finalizedAt: timestamp("finalized_at", { withTimezone: true }),
    rewardedAt: timestamp("rewarded_at", { withTimezone: true }),
    budgetNgn: numeric("budget_ngn", { precision: 12, scale: 2 }).notNull().default("50000"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("leaderboard_cycles_start_uq").on(t.startsAt)],
);

export const leaderboardResults = pgTable(
  "leaderboard_results",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    cycleId: uuid("cycle_id")
      .notNull()
      .references(() => leaderboardCycles.id),
    scope: leaderboardScopeEnum("scope").notNull(),
    scopeKey: varchar("scope_key", { length: 40 }).notNull().default("all"), // stateId / cityId / subjectId / "all"
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id),
    rank: integer("rank").notNull(),
    points: integer("points").notNull(),
    correctCount: integer("correct_count").notNull(),
    attemptsCount: integer("attempts_count").notNull(),
    totalDurationSeconds: integer("total_duration_seconds").notNull(),
    firstSubmissionAt: timestamp("first_submission_at", { withTimezone: true }),
  },
  (t) => [uniqueIndex("leaderboard_results_uq").on(t.cycleId, t.scope, t.scopeKey, t.userId), index("leaderboard_results_rank_idx").on(t.cycleId, t.scope, t.scopeKey, t.rank)],
);

export const studentRewards = pgTable(
  "student_rewards",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    cycleId: uuid("cycle_id")
      .notNull()
      .references(() => leaderboardCycles.id),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id),
    rank: integer("rank").notNull(),
    kind: rewardKindEnum("kind").notNull(),
    amountNgn: numeric("amount_ngn", { precision: 12, scale: 2 }).notNull(),
    eligibilityNote: text("eligibility_note"),
    status: rewardStatusEnum("status").notNull().default("pending_review"),
    reviewedBy: uuid("reviewed_by"),
    reviewNote: text("review_note"),
    creditEntryId: uuid("credit_entry_id"),
    payoutId: uuid("payout_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("student_rewards_uq").on(t.cycleId, t.userId)],
);

export const tutorRewards = pgTable(
  "tutor_rewards",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    cycleId: uuid("cycle_id")
      .notNull()
      .references(() => leaderboardCycles.id),
    tutorId: uuid("tutor_id")
      .notNull()
      .references(() => tutorProfiles.userId),
    fromPlan: planCodeEnum("from_plan").notNull(),
    grantedPlan: planCodeEnum("granted_plan").notNull(),
    engagementScore: numeric("engagement_score", { precision: 10, scale: 2 }).notNull(),
    status: rewardStatusEnum("status").notNull().default("pending_review"),
    reviewedBy: uuid("reviewed_by"),
    reviewNote: text("review_note"),
    subscriptionId: uuid("subscription_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("tutor_rewards_uq").on(t.cycleId, t.fromPlan)],
);

/* ------------------------------------------------------------------ */
/* Notifications, reports, audit, settings                             */
/* ------------------------------------------------------------------ */

export const documentKindEnum = pgEnum("document_kind", ["identity", "qualification", "avatar", "profile_photo", "course_image", "verification_document", "verification_frame", "guardianship_evidence", "age_evidence", "chat_attachment"]);

/**
 * Uploads. The bytes live in blob storage; only the key is stored here, and the key is
 * never exposed to the client.
 * - identity / qualification: private evidence, served only through /api/documents/[id],
 *   which re-checks who is asking.
 * - avatar / profile_photo: images the user chose to show publicly, served through
 *   /api/images/[id] while the owner's account is active. See server/profile-images.ts.
 */
/** What the virus scanner said. "off" means no scanner was connected when the file came in. */
export type ScanStatus = "off" | "waiting" | "clean" | "infected" | "too_big" | "failed";

export const documents = pgTable(
  "documents",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    kind: documentKindEnum("kind").notNull(),
    storageKey: text("storage_key").notNull(),
    downloadUrl: text("download_url"),
    originalName: varchar("original_name", { length: 200 }).notNull(),
    contentType: varchar("content_type", { length: 100 }).notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    checksumSha256: varchar("checksum_sha256", { length: 64 }),
    scanStatus: varchar("scan_status", { length: 8 }).$type<ScanStatus>().notNull().default("off"),
    scanAttempts: integer("scan_attempts").notNull().default(0),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("documents_owner_idx").on(t.ownerId, t.kind)],
);

export const notifications = pgTable(
  "notifications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    type: varchar("type", { length: 60 }).notNull(),
    title: varchar("title", { length: 160 }).notNull(),
    body: text("body").notNull(),
    href: varchar("href", { length: 300 }),
    dedupeKey: varchar("dedupe_key", { length: 160 }),
    delivery: notificationDeliveryEnum("delivery").notNull().default("in_app"),
    deliveredAt: timestamp("delivered_at", { withTimezone: true }),
    readAt: timestamp("read_at", { withTimezone: true }),
    // Email fan-out (see lib/notify.ts). emailStatus stays null for in-app-only events.
    emailStatus: emailStatusEnum("email_status"),
    emailQueuedAt: timestamp("email_queued_at", { withTimezone: true }),
    emailSentAt: timestamp("email_sent_at", { withTimezone: true }),
    emailAttempts: smallint("email_attempts").notNull().default(0),
    emailError: text("email_error"),
    // Push fan-out: null when the person has no device registered or switched the category off.
    pushStatus: emailStatusEnum("push_status"),
    pushAttempts: smallint("push_attempts").notNull().default(0),
    pushedAt: timestamp("pushed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("notifications_dedupe_uq").on(t.dedupeKey),
    index("notifications_user_idx").on(t.userId, t.readAt, t.createdAt),
    index("notifications_email_queue_idx").on(t.emailStatus, t.emailQueuedAt),
    index("notifications_push_queue_idx").on(t.createdAt).where(sql`push_status = 'queued'`),
  ],
);

export const reports = pgTable("reports", {
  id: uuid("id").primaryKey().defaultRandom(),
  reporterId: uuid("reporter_id")
    .notNull()
    .references(() => users.id),
  targetType: varchar("target_type", { length: 30 }).notNull(), // user | booking | challenge | review
  targetId: uuid("target_id").notNull(),
  reason: varchar("reason", { length: 60 }).notNull(),
  details: text("details"),
  status: reportStatusEnum("status").notNull().default("open"),
  handledBy: uuid("handled_by"),
  resolutionNote: text("resolution_note"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const auditLogs = pgTable(
  "audit_logs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    actorId: uuid("actor_id"),
    actorRole: varchar("actor_role", { length: 20 }),
    action: varchar("action", { length: 80 }).notNull(),
    targetType: varchar("target_type", { length: 40 }),
    targetId: varchar("target_id", { length: 64 }),
    before: jsonb("before"),
    after: jsonb("after"),
    ip: varchar("ip", { length: 64 }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("audit_logs_target_idx").on(t.targetType, t.targetId), index("audit_logs_actor_idx").on(t.actorId, t.createdAt)],
);

export const platformSettings = pgTable("platform_settings", {
  key: varchar("key", { length: 80 }).primaryKey(),
  value: jsonb("value").notNull(),
  description: text("description"),
  updatedBy: uuid("updated_by"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const rateLimits = pgTable(
  "rate_limits",
  {
    key: varchar("key", { length: 160 }).primaryKey(),
    count: integer("count").notNull().default(0),
    windowStartedAt: timestamp("window_started_at", { withTimezone: true }).notNull().defaultNow(),
  },
);

export const cronRuns = pgTable(
  "cron_runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    job: varchar("job", { length: 60 }).notNull(),
    runKey: varchar("run_key", { length: 120 }).notNull(), // job + period, prevents double runs
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    outcome: jsonb("outcome"),
    error: text("error"),
  },
  (t) => [uniqueIndex("cron_runs_key_uq").on(t.runKey)],
);

/* ------------------------------------------------------------------ */
/* Administration: permissions, notes, premium codes                   */
/* ------------------------------------------------------------------ */

/** Per-admin permission grants (granted=true) or revocations (granted=false) on top of the role. */
export const adminPermissionOverrides = pgTable(
  "admin_permission_overrides",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    permission: varchar("permission", { length: 40 }).notNull(),
    granted: boolean("granted").notNull(),
    setBy: uuid("set_by").notNull(),
    setAt: timestamp("set_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.permission] })],
);

/**
 * Admin access promised to an email that may not have an account yet. It takes effect once,
 * when somebody signs up with that email and confirms it. `source` "setup" means the owner put
 * it in the deployment settings; otherwise a Super Admin made it in the console.
 */
export const adminInvites = pgTable(
  "admin_invites",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    email: varchar("email", { length: 254 }).notNull(), // lower case
    role: adminRoleEnum("role").notNull(),
    source: varchar("source", { length: 10 }).notNull().default("console"),
    invitedBy: uuid("invited_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    acceptedBy: uuid("accepted_by").references(() => users.id, { onDelete: "set null" }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
  },
  (t) => [uniqueIndex("admin_invites_open_idx").on(t.email).where(sql`${t.acceptedAt} is null and ${t.revokedAt} is null`), index("admin_invites_email_idx").on(t.email)],
);

/** One line per call to an outside service: enough to see whether it works, never what was sent. */
export const serviceCalls = pgTable(
  "service_calls",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    service: varchar("service", { length: 16 }).notNull(),
    provider: varchar("provider", { length: 20 }).notNull(),
    what: varchar("what", { length: 30 }).notNull(),
    ok: boolean("ok").notNull(),
    note: varchar("note", { length: 160 }), // the reason it failed, in plain words
    ms: integer("ms").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("service_calls_idx").on(t.service, t.createdAt)],
);

/** Codes sent by text message to confirm a phone number. Only a keyed hash of the code is kept. */
export const phoneCodes = pgTable(
  "phone_codes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    phone: varchar("phone", { length: 20 }).notNull(),
    codeHash: varchar("code_hash", { length: 64 }).notNull(),
    provider: varchar("provider", { length: 20 }).notNull(),
    attempts: integer("attempts").notNull().default(0),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("phone_codes_user_idx").on(t.userId, t.createdAt)],
);

/** Internal admin notes on a user. Append-only; never shown to the user. */
export const adminNotes = pgTable(
  "admin_notes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    subjectUserId: uuid("subject_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    authorId: uuid("author_id").notNull(),
    body: text("body").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("admin_notes_subject_idx").on(t.subjectUserId, t.createdAt)],
);

/** Premium activation codes. Only a sha256 hash is stored; the plaintext is shown once at creation. */
export const premiumCodes = pgTable(
  "premium_codes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    codeHash: varchar("code_hash", { length: 64 }).notNull(),
    hint: varchar("hint", { length: 12 }).notNull(), // last 4 characters, for admins to recognise a code
    planCode: planCodeEnum("plan_code").notNull(),
    durationDays: integer("duration_days"), // null = lifetime
    maxRedemptions: integer("max_redemptions").notNull().default(1),
    redeemedCount: integer("redeemed_count").notNull().default(0),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    label: varchar("label", { length: 120 }),
    createdBy: uuid("created_by").notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("premium_codes_hash_uq").on(t.codeHash)],
);

export const premiumCodeRedemptions = pgTable(
  "premium_code_redemptions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    codeId: uuid("code_id")
      .notNull()
      .references(() => premiumCodes.id),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id),
    subscriptionId: uuid("subscription_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("premium_code_redemptions_uq").on(t.codeId, t.userId)],
);

/* ------------------------------------------------------------------ */
/* Learners and guardians                                              */
/* ------------------------------------------------------------------ */

export const learnerKindEnum = pgEnum("learner_kind", ["self", "ward"]);
export const guardianAuthorityEnum = pgEnum("guardian_authority", ["pending", "verified", "rejected"]);
export const ageEvidenceEnum = pgEnum("age_evidence", ["declared", "document_submitted", "document_verified"]);

/**
 * A learner profile. kind=self: an adult student's own academic profile (userId = them).
 * kind=ward: a child or ward managed by guardians (no login of their own, so a minor is
 * never contacted directly and never asked for biometrics).
 */
export const learners = pgTable(
  "learners",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    kind: learnerKindEnum("kind").notNull(),
    userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }), // set for kind=self
    createdBy: uuid("created_by")
      .notNull()
      .references(() => users.id),
    fullName: varchar("full_name", { length: 120 }).notNull(),
    dateOfBirth: date("date_of_birth"),
    educationLevelId: integer("education_level_id").references(() => educationLevels.id),
    schoolName: varchar("school_name", { length: 160 }),
    institution: varchar("institution", { length: 160 }),
    faculty: varchar("faculty", { length: 120 }),
    department: varchar("department", { length: 120 }),
    courseOfStudy: varchar("course_of_study", { length: 160 }),
    interests: text("interests"),
    goals: text("goals"),
    preferredSubjectIds: integer("preferred_subject_ids").array().notNull().default(sql`'{}'::integer[]`),
    ageEvidence: ageEvidenceEnum("age_evidence").notNull().default("declared"),
    ageEvidenceDocId: uuid("age_evidence_doc_id"),
    // Communication safeguard for wards: tutors reach the guardian, never the child.
    allowTutorContact: boolean("allow_tutor_contact").notNull().default(true),
    status: varchar("status", { length: 20 }).notNull().default("active"), // active | closure_requested | closed
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("learners_self_uq").on(t.userId), index("learners_created_by_idx").on(t.createdBy)],
);

export const learnerGuardians = pgTable(
  "learner_guardians",
  {
    learnerId: uuid("learner_id")
      .notNull()
      .references(() => learners.id, { onDelete: "cascade" }),
    guardianId: uuid("guardian_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    relationship: varchar("relationship", { length: 30 }).notNull(), // parent, legal_guardian, relative, other
    isPrimary: boolean("is_primary").notNull().default(false),
    authority: guardianAuthorityEnum("authority").notNull().default("pending"),
    evidenceDocId: uuid("evidence_doc_id"),
    invitedBy: uuid("invited_by"),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.learnerId, t.guardianId] }), index("learner_guardians_guardian_idx").on(t.guardianId)],
);

/* ------------------------------------------------------------------ */
/* Identity verification                                               */
/* ------------------------------------------------------------------ */

export const verificationStatusEnum = pgEnum("verification_status", [
  "not_started",
  "pending",
  "processing",
  "under_review",
  "needs_info",
  "verified",
  "rejected",
  "expired",
  "suspended",
]);
export const verificationKindEnum = pgEnum("verification_kind", ["identity", "guardianship", "learner_age"]);

/**
 * One verification case. Evidence (document scans, liveness frames) lives in `documents`
 * as private files; identity numbers are AES-GCM encrypted. Provider fields are filled when
 * a biometric/NIN provider is configured; otherwise every case is decided by a human reviewer.
 */
export const verificationRequests = pgTable(
  "verification_requests",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    learnerId: uuid("learner_id").references(() => learners.id, { onDelete: "cascade" }),
    kind: verificationKindEnum("kind").notNull(),
    roleContext: varchar("role_context", { length: 12 }).notNull(), // tutor | student | guardian
    status: verificationStatusEnum("status").notNull().default("pending"),
    documentType: varchar("document_type", { length: 30 }),
    documentNumberEnc: text("document_number_enc"),
    documentNumberLast4: varchar("document_number_last4", { length: 4 }),
    documentNumberHash: varchar("document_number_hash", { length: 64 }), // keyed hash, only to spot one document on two accounts
    documentDocId: uuid("document_doc_id"),
    challengeNonce: varchar("challenge_nonce", { length: 64 }),
    challengeSteps: text("challenge_steps").array(),
    challengeIssuedAt: timestamp("challenge_issued_at", { withTimezone: true }),
    frameDocIds: uuid("frame_doc_ids").array().notNull().default(sql`'{}'::uuid[]`),
    captureChecks: jsonb("capture_checks"),
    provider: varchar("provider", { length: 30 }),
    providerRef: varchar("provider_ref", { length: 120 }),
    providerResult: jsonb("provider_result"),
    reviewerId: uuid("reviewer_id"),
    reviewNote: text("review_note"),
    submittedAt: timestamp("submitted_at", { withTimezone: true }),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    evidencePurgedAt: timestamp("evidence_purged_at", { withTimezone: true }),
    // Liveness is recorded apart from identity: a passed camera check never verifies anyone by itself.
    livenessStatus: varchar("liveness_status", { length: 12 }).notNull().default("not_run"), // not_run | captured | passed | failed
    livenessMethod: varchar("liveness_method", { length: 30 }), // manual_frames | mediapipe_active | a provider name
    livenessEvidence: jsonb("liveness_evidence"), // step timeline and capture signals (no biometric template)
    faceMatchStatus: varchar("face_match_status", { length: 20 }).notNull().default("not_run"), // not_run | reviewer_match | reviewer_mismatch | provider_match | provider_mismatch
    faceMatchScore: numeric("face_match_score", { precision: 5, scale: 2 }),
    checkAttempts: integer("check_attempts").notNull().default(0), // tries at the outside identity service
    checkDueAt: timestamp("check_due_at", { withTimezone: true }), // when to try next; null when there is nothing to run
    consentVersion: varchar("consent_version", { length: 20 }),
    consentAt: timestamp("consent_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("verification_requests_status_idx").on(t.status, t.createdAt), index("verification_requests_user_idx").on(t.userId, t.kind)],
);

/* ------------------------------------------------------------------ */
/* Central verification: who may use which privileged feature          */
/* ------------------------------------------------------------------ */

export const verifyRoleEnum = pgEnum("verify_role", ["tutor", "student", "guardian"]);
export const accessStatusEnum = pgEnum("access_status", ["not_started", "pending", "under_review", "needs_info", "approved", "rejected", "suspended", "expired"]);

/**
 * One row per person per role: the single answer to "is this tutor / student / guardian
 * verified?". server/access.ts reads it before every privileged operation and database
 * triggers (drizzle/0010) read the same row, so an API call that skips the app code is
 * refused too. Rows are written only by server/access.ts.
 */
export const verificationProfiles = pgTable(
  "verification_profiles",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: verifyRoleEnum("role").notNull(),
    status: accessStatusEnum("status").notNull().default("not_started"),
    reason: text("reason"), // shown to the person when something needs doing
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    approvedBy: uuid("approved_by"), // null = approved by rule (no admin approval required)
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    suspendedAt: timestamp("suspended_at", { withTimezone: true }),
    suspendedBy: uuid("suspended_by"),
    // A reviewer decided this role by hand; it stands until the person sends something newer.
    heldAt: timestamp("held_at", { withTimezone: true }),
    // The system unlisted this tutor on suspension/expiry and should relist them on reinstatement.
    relistOnReinstate: boolean("relist_on_reinstate").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("verification_profiles_uq").on(t.userId, t.role), index("verification_profiles_status_idx").on(t.status, t.updatedAt)],
);

/** Append-only history of every verification status change. */
export const verificationEvents = pgTable(
  "verification_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: verifyRoleEnum("role").notNull(),
    fromStatus: accessStatusEnum("from_status"),
    toStatus: accessStatusEnum("to_status").notNull(),
    actorId: uuid("actor_id"),
    note: text("note"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("verification_events_user_idx").on(t.userId, t.createdAt)],
);

/** Which checks each role must pass. Seeded by migration, edited by the Super Admin. */
export const verificationRoleRequirements = pgTable(
  "verification_role_requirements",
  {
    role: verifyRoleEnum("role").notNull(),
    component: varchar("component", { length: 20 }).notNull(), // email | phone | identity | liveness | qualification | admin_approval
    required: boolean("required").notNull(),
    updatedBy: uuid("updated_by"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.role, t.component] })],
);

/** Which features need verification: none | actor (the person acting) | both (both parties). */
export const verificationFeatureRules = pgTable("verification_feature_rules", {
  feature: varchar("feature", { length: 40 }).primaryKey(),
  requirement: varchar("requirement", { length: 10 }).notNull(),
  updatedBy: uuid("updated_by"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** A guardian's consent for a ward to be taught through the platform. Withdrawal keeps the row. */
export const guardianConsents = pgTable(
  "guardian_consents",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    learnerId: uuid("learner_id")
      .notNull()
      .references(() => learners.id, { onDelete: "cascade" }),
    guardianId: uuid("guardian_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    version: varchar("version", { length: 20 }).notNull(),
    grantedAt: timestamp("granted_at", { withTimezone: true }).notNull().defaultNow(),
    withdrawnAt: timestamp("withdrawn_at", { withTimezone: true }),
  },
  (t) => [uniqueIndex("guardian_consents_active_uq").on(t.learnerId, t.guardianId).where(sql`withdrawn_at is null`)],
);

/* ------------------------------------------------------------------ */
/* Chat and price offers                                               */
/* ------------------------------------------------------------------ */

/**
 * A private conversation between a tutor and a client (an adult student, or a guardian
 * speaking for a ward). A child never takes part: for a ward the client is the guardian and
 * `learnerId` says who the lessons are for. `learnerKey` makes one thread per tutor, client
 * and learner.
 */
export const conversations = pgTable(
  "conversations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tutorId: uuid("tutor_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    clientId: uuid("client_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    learnerId: uuid("learner_id").references(() => learners.id, { onDelete: "set null" }),
    learnerKey: varchar("learner_key", { length: 40 }).notNull().default("self"),
    status: varchar("status", { length: 12 }).notNull().default("open"), // open | blocked
    blockedBy: uuid("blocked_by"),
    lastMessageAt: timestamp("last_message_at", { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("conversations_pair_uq").on(t.tutorId, t.clientId, t.learnerKey), index("conversations_client_idx").on(t.clientId, t.lastMessageAt), index("conversations_tutor_idx").on(t.tutorId, t.lastMessageAt)],
);

export const offerStatusEnum = pgEnum("offer_status", ["pending", "accepted", "rejected", "countered", "expired", "withdrawn"]);

/**
 * A structured price proposal for one package inside a conversation. Only an offer that
 * the other party accepted is binding, and only for bookings of that package by that client.
 * The tutor's advertised package price never changes.
 */
export const priceOffers = pgTable(
  "price_offers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    packageId: uuid("package_id")
      .notNull()
      .references(() => packages.id),
    proposedBy: uuid("proposed_by").notNull(),
    amountNgn: numeric("amount_ngn", { precision: 12, scale: 2 }).notNull(),
    listPriceNgn: numeric("list_price_ngn", { precision: 12, scale: 2 }).notNull(),
    note: varchar("note", { length: 300 }),
    status: offerStatusEnum("status").notNull().default("pending"),
    counterOfId: uuid("counter_of_id"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    respondedAt: timestamp("responded_at", { withTimezone: true }),
    respondedBy: uuid("responded_by"),
    agreementValidUntil: timestamp("agreement_valid_until", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("price_offers_conversation_idx").on(t.conversationId, t.createdAt)],
);

export const messages = pgTable(
  "messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    senderId: uuid("sender_id"), // null for system messages
    kind: varchar("kind", { length: 10 }).notNull().default("text"), // text | offer | system
    body: text("body").notNull(),
    offerId: uuid("offer_id"),
    attachmentDocId: uuid("attachment_doc_id"),
    flaggedContact: boolean("flagged_contact").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("messages_conversation_idx").on(t.conversationId, t.createdAt)],
);

export const conversationReads = pgTable(
  "conversation_reads",
  {
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    lastReadAt: timestamp("last_read_at", { withTimezone: true }).notNull().defaultNow(),
    typingAt: timestamp("typing_at", { withTimezone: true }),
  },
  (t) => [primaryKey({ columns: [t.conversationId, t.userId] })],
);

/* ------------------------------------------------------------------ */
/* Support inbox                                                       */
/* ------------------------------------------------------------------ */

export const ticketStatusEnum = pgEnum("ticket_status", ["open", "awaiting_user", "resolved", "closed"]);
export const ticketPriorityEnum = pgEnum("ticket_priority", ["low", "normal", "high", "urgent"]);

export const supportTickets = pgTable(
  "support_tickets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    subject: varchar("subject", { length: 140 }).notNull(),
    category: varchar("category", { length: 20 }).notNull(), // account | payment | booking | verification | safety | technical | other
    priority: ticketPriorityEnum("priority").notNull().default("normal"),
    status: ticketStatusEnum("status").notNull().default("open"),
    assignedTo: uuid("assigned_to"),
    escalated: boolean("escalated").notNull().default(false),
    lastMessageAt: timestamp("last_message_at", { withTimezone: true }).notNull().defaultNow(),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("support_tickets_status_idx").on(t.status, t.lastMessageAt), index("support_tickets_user_idx").on(t.userId, t.createdAt)],
);

export const supportMessages = pgTable(
  "support_messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ticketId: uuid("ticket_id")
      .notNull()
      .references(() => supportTickets.id, { onDelete: "cascade" }),
    senderId: uuid("sender_id").notNull(),
    fromStaff: boolean("from_staff").notNull().default(false),
    internal: boolean("internal").notNull().default(false), // staff-only note, never shown to the user
    body: text("body").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("support_messages_ticket_idx").on(t.ticketId, t.createdAt)],
);

/* ------------------------------------------------------------------ */
/* TutorLink 365: activity, streaks, protection, achievements, rewards  */
/* ------------------------------------------------------------------ */

/** One row per finished learning activity. The unique key means the same activity never counts twice. */
export const activityEvents = pgTable(
  "activity_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    day: date("day", { mode: "string" }).notNull(), // platform day (Africa/Lagos)
    kind: varchar("kind", { length: 12 }).$type<"challenge" | "game" | "lesson" | "approved">().notNull(),
    refId: uuid("ref_id").notNull(),
    label: varchar("label", { length: 160 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("activity_events_uq").on(t.userId, t.kind, t.refId), index("activity_events_day_idx").on(t.day, t.userId)],
);

/** Days that count for a streak: earned by an activity, or covered by a protection token. */
export const activityDays = pgTable(
  "activity_days",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    day: date("day", { mode: "string" }).notNull(),
    kind: varchar("kind", { length: 10 }).$type<"active" | "protected">().notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.day] }), index("activity_days_day_idx").on(t.day)],
);

export const streakStates = pgTable("streak_states", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  current: integer("current").notNull().default(0), // active days in the running streak (protected days keep it alive but add nothing)
  longest: integer("longest").notNull().default(0),
  totalDays: integer("total_days").notNull().default(0),
  lastDay: date("last_day", { mode: "string" }), // last covered day, active or protected
  protectionTokens: integer("protection_tokens").notNull().default(0),
  autoProtect: boolean("auto_protect").notNull().default(true),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const streakProtectionEntries = pgTable(
  "streak_protection_entries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    delta: smallint("delta").notNull(), // +earned/given, −used/removed
    reason: varchar("reason", { length: 20 }).$type<"milestone" | "reward" | "admin" | "used_auto" | "used_manual">().notNull(),
    day: date("day", { mode: "string" }), // the day that was protected
    note: varchar("note", { length: 200 }),
    idempotencyKey: varchar("idempotency_key", { length: 120 }).notNull(),
    createdBy: uuid("created_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("streak_protection_idem_uq").on(t.idempotencyKey), index("streak_protection_user_idx").on(t.userId, t.createdAt)],
);

export const achievementBadges = pgTable("achievement_badges", {
  key: varchar("key", { length: 40 }).primaryKey(),
  name: varchar("name", { length: 60 }).notNull(),
  description: varchar("description", { length: 200 }).notNull(),
  icon: varchar("icon", { length: 20 }).notNull().default("star"), // see components/badge-art.tsx
  tone: varchar("tone", { length: 12 }).notNull().default("brand"),
  active: boolean("active").notNull().default(true),
  updatedBy: uuid("updated_by"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const engagementMilestones = pgTable("engagement_milestones", {
  days: integer("days").primaryKey(),
  title: varchar("title", { length: 60 }).notNull(),
  rewardNgn: numeric("reward_ngn", { precision: 12, scale: 2 }).notNull().default("0"), // 1 credit = ₦1 of platform value
  protectionTokens: smallint("protection_tokens").notNull().default(0),
  badgeKey: varchar("badge_key", { length: 40 }).references(() => achievementBadges.key),
  active: boolean("active").notNull().default(true),
  updatedBy: uuid("updated_by"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** A milestone reached (once per person per milestone) or a badge given by staff. */
export const userAchievements = pgTable(
  "user_achievements",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    milestoneDays: integer("milestone_days"), // null for a badge given by staff
    badgeKey: varchar("badge_key", { length: 40 }).references(() => achievementBadges.key),
    title: varchar("title", { length: 60 }).notNull(),
    rewardNgn: numeric("reward_ngn", { precision: 12, scale: 2 }).notNull().default("0"),
    tokens: smallint("tokens").notNull().default(0),
    awardedBy: uuid("awarded_by"),
    achievedAt: timestamp("achieved_at", { withTimezone: true }).notNull().defaultNow(),
    celebratedAt: timestamp("celebrated_at", { withTimezone: true }), // the animation was shown
  },
  (t) => [uniqueIndex("user_achievements_milestone_uq").on(t.userId, t.milestoneDays), uniqueIndex("user_achievements_badge_uq").on(t.userId, t.badgeKey)],
);

export const rewardItems = pgTable("reward_items", {
  id: uuid("id").primaryKey().defaultRandom(),
  key: varchar("key", { length: 40 }).notNull().unique(),
  kind: varchar("kind", { length: 14 }).$type<"game" | "protection" | "resource" | "opportunity">().notNull(),
  name: varchar("name", { length: 80 }).notNull(),
  description: varchar("description", { length: 400 }).notNull(),
  costNgn: numeric("cost_ngn", { precision: 12, scale: 2 }).notNull(),
  payload: jsonb("payload").$type<{ game?: string; url?: string }>().notNull().default(sql`'{}'::jsonb`),
  perUserLimit: smallint("per_user_limit").notNull().default(1),
  stock: integer("stock"), // null = no limit
  active: boolean("active").notNull().default(true),
  updatedBy: uuid("updated_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const rewardRedemptions = pgTable(
  "reward_redemptions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    itemId: uuid("item_id")
      .notNull()
      .references(() => rewardItems.id),
    costNgn: numeric("cost_ngn", { precision: 12, scale: 2 }).notNull(),
    status: varchar("status", { length: 10 }).$type<"fulfilled" | "pending" | "refunded">().notNull(),
    idempotencyKey: varchar("idempotency_key", { length: 80 }).notNull(),
    note: varchar("note", { length: 300 }),
    handledBy: uuid("handled_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("reward_redemptions_idem_uq").on(t.idempotencyKey), index("reward_redemptions_user_idx").on(t.userId, t.itemId), index("reward_redemptions_status_idx").on(t.status)],
);

/** Reviewed questions the daily challenge and games draw from. */
export const questionBank = pgTable(
  "question_bank",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    key: varchar("key", { length: 40 }).notNull().unique(),
    level: academicLevelEnum("level").notNull(),
    topic: varchar("topic", { length: 40 }).notNull(),
    difficulty: varchar("difficulty", { length: 10 }).$type<"easy" | "medium" | "hard">().notNull().default("medium"),
    prompt: text("prompt").notNull(),
    options: jsonb("options").$type<{ key: string; text: string }[]>().notNull(),
    correctKey: varchar("correct_key", { length: 8 }).notNull(),
    explanation: text("explanation"),
    active: boolean("active").notNull().default(true),
    lastUsedOn: date("last_used_on", { mode: "string" }),
    createdBy: uuid("created_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("question_bank_pick_idx").on(t.level, t.active, t.lastUsedOn)],
);

/** A server-dealt round of an educational game. Answers stay here and never reach the browser before submission. */
export const gameSessions = pgTable(
  "game_sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    game: varchar("game", { length: 30 }).notNull(),
    level: varchar("level", { length: 20 }).notNull(),
    items: jsonb("items").$type<{ prompt: string; options: string[] | null; answer: string }[]>().notNull(),
    day: date("day", { mode: "string" }).notNull(),
    score: smallint("score"),
    maxScore: smallint("max_score").notNull(),
    qualified: boolean("qualified").notNull().default(false),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    deadlineAt: timestamp("deadline_at", { withTimezone: true }).notNull(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (t) => [index("game_sessions_user_idx").on(t.userId, t.day, t.game)],
);

/** Learning events approved by staff (a webinar, a school programme). People confirm with a code given there. */
export const approvedActivities = pgTable("approved_activities", {
  id: uuid("id").primaryKey().defaultRandom(),
  title: varchar("title", { length: 140 }).notNull(),
  codeHash: varchar("code_hash", { length: 64 }).notNull().unique(),
  opensOn: date("opens_on", { mode: "string" }).notNull(),
  closesOn: date("closes_on", { mode: "string" }).notNull(),
  active: boolean("active").notNull().default(true),
  createdBy: uuid("created_by").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Which subscription plan may use which tutor feature. Read by the app and by database triggers. */
export const planEntitlements = pgTable(
  "plan_entitlements",
  {
    planCode: planCodeEnum("plan_code").notNull(),
    feature: varchar("feature", { length: 40 }).notNull(), // challenge.create | marketplace.sell
    allowed: boolean("allowed").notNull().default(false),
    monthlyLimit: integer("monthly_limit"), // null = no limit
    updatedBy: uuid("updated_by"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.planCode, t.feature] })],
);

/** Learning preferences, reminder times and leaderboard privacy. */
export const learningProfiles = pgTable("learning_profiles", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  level: academicLevelEnum("level"),
  interests: jsonb("interests").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  // name = display name; alias = the name below; hidden = not on public boards at all
  visibility: varchar("visibility", { length: 6 }).$type<"name" | "alias" | "hidden">().notNull().default("name"),
  alias: varchar("alias", { length: 24 }).notNull(),
  showAchievements: boolean("show_achievements").notNull().default(true),
  handle: varchar("handle", { length: 24 }).notNull().unique(), // public achievement page address
  morningReminder: boolean("morning_reminder").notNull().default(true),
  eveningReminder: boolean("evening_reminder").notNull().default(true),
  morningHour: smallint("morning_hour"), // null = the platform default hour
  eveningHour: smallint("evening_hour"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const pushSubscriptions = pgTable(
  "push_subscriptions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    endpoint: text("endpoint").notNull().unique(),
    p256dh: varchar("p256dh", { length: 120 }).notNull(),
    auth: varchar("auth", { length: 60 }).notNull(),
    device: varchar("device", { length: 120 }),
    failures: smallint("failures").notNull().default(0),
    lastOkAt: timestamp("last_ok_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("push_subscriptions_user_idx").on(t.userId)],
);

/* ------------------------------------------------------------------ */
/* TutorLink Moments, media library and newsletters                    */
/* ------------------------------------------------------------------ */

/** Images staff upload for themes, newsletters and product covers. Served publicly from /media/[id]. */
export const mediaAssets = pgTable("media_assets", {
  id: uuid("id").primaryKey().defaultRandom(),
  purpose: varchar("purpose", { length: 12 }).$type<"theme" | "newsletter" | "cover" | "preview">().notNull(),
  storageKey: text("storage_key").notNull(),
  downloadUrl: text("download_url"),
  contentType: varchar("content_type", { length: 40 }).notNull(),
  sizeBytes: integer("size_bytes").notNull(),
  alt: varchar("alt", { length: 200 }).notNull().default(""),
  ownerId: uuid("owner_id").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
});

export const themeEvents = pgTable(
  "theme_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    key: varchar("key", { length: 40 }).unique(), // built-in events only
    name: varchar("name", { length: 80 }).notNull(),
    kind: varchar("kind", { length: 12 }).$type<"theme" | "announcement">().notNull().default("theme"),
    rule: jsonb("rule").$type<import("@/lib/moments").DateRule>().notNull(),
    leadDays: smallint("lead_days").notNull().default(0),
    tailDays: smallint("tail_days").notNull().default(0),
    message: varchar("message", { length: 200 }).notNull(),
    linkLabel: varchar("link_label", { length: 40 }),
    linkHref: varchar("link_href", { length: 300 }),
    palette: jsonb("palette").$type<import("@/lib/moments").Palette>().notNull(),
    motif: varchar("motif", { length: 20 }).notNull().default("star"),
    animation: varchar("animation", { length: 20 }).notNull().default("none"),
    doodleAssetId: uuid("doodle_asset_id").references(() => mediaAssets.id, { onDelete: "set null" }),
    heroAssetId: uuid("hero_asset_id").references(() => mediaAssets.id, { onDelete: "set null" }),
    interaction: jsonb("interaction").$type<import("@/lib/moments").Interaction>().notNull().default(sql`'{"type":"none"}'::jsonb`),
    priority: smallint("priority").notNull().default(50),
    enabled: boolean("enabled").notNull().default(true),
    forcedUntil: timestamp("forced_until", { withTimezone: true }), // switched on by hand until this moment
    createdBy: uuid("created_by"),
    updatedBy: uuid("updated_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("theme_events_enabled_idx").on(t.enabled)],
);

/** Who has said yes to promotional email. No row means they were never asked. */
export const newsletterSubscriptions = pgTable("newsletter_subscriptions", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  subscribed: boolean("subscribed").notNull(),
  source: varchar("source", { length: 20 }).notNull(), // signup | account | email_link | one_click | complaint
  changedAt: timestamp("changed_at", { withTimezone: true }).notNull().defaultNow(),
});

export const newsletterCampaigns = pgTable(
  "newsletter_campaigns",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: varchar("name", { length: 120 }).notNull(),
    subject: varchar("subject", { length: 150 }).notNull(),
    preheader: varchar("preheader", { length: 200 }).notNull().default(""),
    blocks: jsonb("blocks").$type<import("@/lib/newsletter-blocks").Block[]>().notNull(),
    audience: jsonb("audience").$type<string[]>().notNull(),
    alsoNotify: boolean("also_notify").notNull().default(false), // also an in-app and push notice
    status: varchar("status", { length: 12 }).$type<"draft" | "in_review" | "approved" | "scheduled" | "sending" | "paused" | "sent" | "cancelled">().notNull().default("draft"),
    scheduledAt: timestamp("scheduled_at", { withTimezone: true }),
    automationKey: varchar("automation_key", { length: 30 }),
    runKey: varchar("run_key", { length: 80 }).unique(), // one campaign per automation run
    recipientCount: integer("recipient_count").notNull().default(0),
    reviewNote: varchar("review_note", { length: 300 }),
    createdBy: uuid("created_by"),
    updatedBy: uuid("updated_by"),
    submittedBy: uuid("submitted_by"),
    approvedBy: uuid("approved_by"),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    startedAt: timestamp("started_at", { withTimezone: true }),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("newsletter_campaigns_status_idx").on(t.status, t.scheduledAt)],
);

export const newsletterRecipients = pgTable(
  "newsletter_recipients",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    campaignId: uuid("campaign_id")
      .notNull()
      .references(() => newsletterCampaigns.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    email: varchar("email", { length: 254 }).notNull(),
    status: varchar("status", { length: 12 }).$type<"queued" | "sending" | "sent" | "failed" | "skipped" | "bounced" | "complained">().notNull().default("queued"),
    attempts: smallint("attempts").notNull().default(0),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }).notNull().defaultNow(),
    error: varchar("error", { length: 300 }),
    providerId: varchar("provider_id", { length: 120 }),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    deliveredAt: timestamp("delivered_at", { withTimezone: true }), // the receiving mail server took it (bulk mail service only)
    openedAt: timestamp("opened_at", { withTimezone: true }),
    clickedAt: timestamp("clicked_at", { withTimezone: true }),
    unsubscribedAt: timestamp("unsubscribed_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("newsletter_recipients_person_uq").on(t.campaignId, t.userId),
    uniqueIndex("newsletter_recipients_email_uq").on(t.campaignId, sql`lower(${t.email})`),
    index("newsletter_recipients_queue_idx").on(t.nextAttemptAt).where(sql`status in ('queued', 'sending')`),
    index("newsletter_recipients_provider_idx").on(t.providerId),
  ],
);

/** The only addresses a tracked link can lead to: a click is looked up here, never read from the URL. */
export const newsletterLinks = pgTable(
  "newsletter_links",
  {
    id: serial("id").primaryKey(),
    campaignId: uuid("campaign_id")
      .notNull()
      .references(() => newsletterCampaigns.id, { onDelete: "cascade" }),
    url: varchar("url", { length: 600 }).notNull(),
    clicks: integer("clicks").notNull().default(0),
  },
  (t) => [uniqueIndex("newsletter_links_uq").on(t.campaignId, t.url)],
);

/** Addresses that bounced or complained. No newsletter goes there again until staff remove the row. */
export const emailSuppressions = pgTable("email_suppressions", {
  email: varchar("email", { length: 254 }).primaryKey(), // lower case
  reason: varchar("reason", { length: 12 }).$type<"bounce" | "complaint" | "manual">().notNull(),
  detail: varchar("detail", { length: 300 }),
  createdBy: uuid("created_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const newsletterAutomations = pgTable("newsletter_automations", {
  key: varchar("key", { length: 30 }).primaryKey(),
  name: varchar("name", { length: 80 }).notNull(),
  description: varchar("description", { length: 240 }).notNull(),
  trigger: varchar("trigger", { length: 12 }).$type<"signup" | "weekly" | "monthly" | "moment" | "new_content">().notNull(),
  config: jsonb("config").$type<{ weekday?: number; day?: number; hour?: number; events?: string[] }>().notNull().default(sql`'{}'::jsonb`),
  subject: varchar("subject", { length: 150 }).notNull(),
  preheader: varchar("preheader", { length: 200 }).notNull().default(""),
  blocks: jsonb("blocks").$type<import("@/lib/newsletter-blocks").Block[]>().notNull(),
  audience: jsonb("audience").$type<string[]>().notNull(),
  status: varchar("status", { length: 8 }).$type<"off" | "active" | "paused">().notNull().default("off"),
  activatedAt: timestamp("activated_at", { withTimezone: true }),
  lastRunAt: timestamp("last_run_at", { withTimezone: true }),
  lastRunNote: varchar("last_run_note", { length: 200 }),
  updatedBy: uuid("updated_by"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/* ------------------------------------------------------------------ */
/* Educational marketplace and TutorLink Originals                     */
/* ------------------------------------------------------------------ */

const when = (name: string) => timestamp(name, { withTimezone: true });
const money = (name: string) => numeric(name, { precision: 12, scale: 2 });

/** Kinds of material. `scope` says which shelf a kind belongs to; staff can add more. */
export const productCategories = pgTable("product_categories", {
  id: serial("id").primaryKey(),
  slug: varchar("slug", { length: 60 }).notNull().unique(),
  name: varchar("name", { length: 80 }).notNull(),
  scope: varchar("scope", { length: 12 }).$type<"marketplace" | "originals">().notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
  active: boolean("active").notNull().default(true),
});

export const productStatusEnum = pgEnum("product_status", ["draft", "in_development", "submitted", "editorial_review", "academic_review", "rejected", "approved", "published", "suspended", "removed", "archived"]);
export const productOrderStatusEnum = pgEnum("product_order_status", ["pending", "paid", "cancelled", "refunded"]);

export type ProductDetails = { title: string; description: string; categoryId: number; subjectId: number | null; level: string | null; examId: number | null; coverAssetId: string | null; length: string };

export const products = pgTable(
  "products",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** tutor = sold by a Premium+ tutor; original = owned or licensed by TutorLink-NG itself. */
    origin: varchar("origin", { length: 8 }).$type<"tutor" | "original">().notNull(),
    sellerId: uuid("seller_id").references(() => users.id),
    createdBy: uuid("created_by").notNull(),
    status: productStatusEnum("status").notNull().default("draft"),
    title: varchar("title", { length: 160 }).notNull(),
    description: text("description").notNull().default(""),
    categoryId: integer("category_id").notNull().references(() => productCategories.id),
    subjectId: integer("subject_id").references(() => subjects.id),
    level: academicLevelEnum("level"),
    examId: integer("exam_id").references(() => exams.id),
    coverAssetId: uuid("cover_asset_id").references(() => mediaAssets.id, { onDelete: "set null" }),
    length: varchar("length", { length: 80 }).notNull().default(""), // "120 pages", "14 lessons"
    priceNgn: money("price_ngn").notNull(),
    delivery: varchar("delivery", { length: 8 }).$type<"digital" | "physical">().notNull().default("digital"),
    // Printed goods: copies ready to send, what sending one order costs the buyer, and how the seller sends it
    stock: integer("stock"),
    deliveryFeeNgn: money("delivery_fee_ngn").notNull().default("0"),
    deliveryNote: varchar("delivery_note", { length: 200 }).notNull().default(""),
    liveVersion: integer("live_version").notNull().default(0),
    /** A new edition of something already on sale: details waiting for review while the current one stays available. */
    revision: jsonb("revision").$type<ProductDetails & { notes: string }>(),
    revisionStatus: varchar("revision_status", { length: 10 }).$type<"draft" | "submitted" | "rejected">(),
    // The seller's confirmation that they may sell this
    rightsStatement: text("rights_statement"),
    rightsConfirmedAt: when("rights_confirmed_at"),
    // TutorLink Originals: on what basis the platform sells it
    rightsBasis: varchar("rights_basis", { length: 14 }).$type<"owned" | "licensed" | "commissioned">(),
    rightsHolder: varchar("rights_holder", { length: 160 }),
    rightsNote: text("rights_note"),
    rightsTransferred: boolean("rights_transferred"), // commissioned work: true only with a signed assignment on file
    rightsExpiresOn: date("rights_expires_on"),
    reviewNote: text("review_note"),
    reviewedBy: uuid("reviewed_by"),
    reviewedAt: when("reviewed_at"),
    submittedAt: when("submitted_at"),
    publishedAt: when("published_at"),
    createdAt: when("created_at").notNull().defaultNow(),
    updatedAt: when("updated_at").notNull().defaultNow(),
  },
  (t) => [index("products_shelf_idx").on(t.status, t.origin, t.publishedAt), index("products_seller_idx").on(t.sellerId, t.status)],
);

/** Files of a product. A file belongs to versions addedIn … removedIn − 1, so buyers of a live version never see drafts. */
export const productFiles = pgTable(
  "product_files",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    productId: uuid("product_id").notNull().references(() => products.id, { onDelete: "cascade" }),
    kind: varchar("kind", { length: 8 }).$type<"main" | "preview" | "rights">().notNull(),
    title: varchar("title", { length: 160 }).notNull(),
    contentType: varchar("content_type", { length: 120 }).notNull(),
    sizeBytes: bigint("size_bytes", { mode: "number" }).notNull(),
    storageKey: text("storage_key").notNull(),
    downloadUrl: text("download_url"),
    sha256: varchar("sha256", { length: 64 }),
    pages: integer("pages"),
    warnings: jsonb("warnings").$type<string[]>().notNull().default([]),
    addedIn: integer("added_in").notNull(),
    removedIn: integer("removed_in"),
    sortOrder: integer("sort_order").notNull().default(0),
    scanStatus: varchar("scan_status", { length: 8 }).$type<ScanStatus>().notNull().default("off"),
    scanAttempts: integer("scan_attempts").notNull().default(0),
    scannedAt: when("scanned_at"),
    uploadedBy: uuid("uploaded_by").notNull(),
    createdAt: when("created_at").notNull().defaultNow(),
  },
  (t) => [index("product_files_idx").on(t.productId, t.kind), index("product_files_sha_idx").on(t.sha256)],
);

export const productVersions = pgTable(
  "product_versions",
  {
    productId: uuid("product_id").notNull().references(() => products.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    notes: text("notes").notNull().default(""),
    publishedBy: uuid("published_by"),
    publishedAt: when("published_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.productId, t.version] })],
);

/** One purchase of one product. Money figures are fixed at the moment of sale. */
export const productOrders = pgTable(
  "product_orders",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    reference: varchar("reference", { length: 30 }).notNull().unique(),
    productId: uuid("product_id").notNull().references(() => products.id),
    origin: varchar("origin", { length: 8 }).$type<"tutor" | "original">().notNull(),
    buyerId: uuid("buyer_id").notNull().references(() => users.id),
    sellerId: uuid("seller_id").references(() => users.id),
    status: productOrderStatusEnum("status").notNull().default("pending"),
    titleAtSale: varchar("title_at_sale", { length: 160 }).notNull(),
    versionAtSale: integer("version_at_sale").notNull(),
    delivery: varchar("delivery", { length: 8 }).$type<"digital" | "physical">().notNull().default("digital"),
    quantity: smallint("quantity").notNull().default(1),
    deliveryFeeNgn: money("delivery_fee_ngn").notNull().default("0"), // part of gross; no commission is taken on it
    grossNgn: money("gross_ngn").notNull(),
    creditNgn: money("credit_ngn").notNull().default("0"),
    amountDueNgn: money("amount_due_ngn").notNull(),
    planCodeAtSale: planCodeEnum("plan_code_at_sale"),
    commissionPct: numeric("commission_pct", { precision: 5, scale: 2 }).notNull(),
    commissionNgn: money("commission_ngn").notNull(),
    feeBearer: varchar("fee_bearer", { length: 8 }).$type<"platform" | "seller">().notNull().default("platform"),
    processingFeeNgn: money("processing_fee_ngn").notNull().default("0"),
    sellerEarningNgn: money("seller_earning_ngn").notNull(), // gross − commission
    netPayableNgn: money("net_payable_ngn").notNull(), // seller earning − the fee, where the seller bears it
    paymentId: uuid("payment_id"),
    payableFrom: when("payable_from"), // when the seller's share can be withdrawn
    paidAt: when("paid_at"),
    refundedAt: when("refunded_at"),
    expiresAt: when("expires_at"),
    createdAt: when("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("product_orders_owned_uq").on(t.buyerId, t.productId).where(sql`status = 'paid' and delivery = 'digital'`),
    index("product_orders_buyer_idx").on(t.buyerId, t.createdAt),
    index("product_orders_seller_idx").on(t.sellerId, t.paidAt),
    index("product_orders_product_idx").on(t.productId, t.status),
  ],
);

export type DeliveryStatus = "waiting" | "to_send" | "sent" | "arrived" | "cancelled";
/** Where a printed order goes and how far it is. Kept apart from the order so the address can be erased later. */
export const productDeliveries = pgTable(
  "product_deliveries",
  {
    orderId: uuid("order_id").primaryKey().references(() => productOrders.id),
    status: varchar("status", { length: 9 }).$type<DeliveryStatus>().notNull().default("waiting"),
    name: varchar("name", { length: 120 }).notNull(),
    phone: varchar("phone", { length: 20 }).notNull(),
    address: varchar("address", { length: 300 }).notNull(),
    state: varchar("state", { length: 60 }).notNull(),
    note: varchar("note", { length: 200 }).notNull().default(""),
    courier: varchar("courier", { length: 200 }).notNull().default(""), // "GIG, tracking 123"
    sentAt: when("sent_at"),
    arrivedAt: when("arrived_at"),
    arrivedHow: varchar("arrived_how", { length: 6 }).$type<"buyer" | "time" | "staff">(),
    lateToldAt: when("late_told_at"),
    erasedAt: when("erased_at"),
    createdAt: when("created_at").notNull().defaultNow(),
  },
  (t) => [index("product_deliveries_status_idx").on(t.status, t.createdAt)],
);

export const productReviews = pgTable(
  "product_reviews",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    productId: uuid("product_id").notNull().references(() => products.id, { onDelete: "cascade" }),
    orderId: uuid("order_id").notNull().unique().references(() => productOrders.id),
    buyerId: uuid("buyer_id").notNull().references(() => users.id),
    rating: smallint("rating").notNull(),
    comment: text("comment").notNull().default(""),
    status: reviewStatusEnum("status").notNull().default("published"),
    createdAt: when("created_at").notNull().defaultNow(),
    updatedAt: when("updated_at").notNull().defaultNow(),
  },
  (t) => [index("product_reviews_idx").on(t.productId, t.status)],
);

export const productDownloads = pgTable(
  "product_downloads",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orderId: uuid("order_id").notNull().references(() => productOrders.id),
    fileId: uuid("file_id").notNull().references(() => productFiles.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull().references(() => users.id),
    how: varchar("how", { length: 8 }).$type<"download" | "open">().notNull(),
    at: when("at").notNull().defaultNow(),
  },
  (t) => [index("product_downloads_idx").on(t.userId, t.at), index("product_downloads_order_idx").on(t.orderId)],
);

/** A buyer's problem with a purchase. Staff settle it with a refund or an explanation. */
export const productIssues = pgTable(
  "product_issues",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orderId: uuid("order_id").notNull().references(() => productOrders.id),
    openedBy: uuid("opened_by").notNull().references(() => users.id),
    kind: varchar("kind", { length: 20 }).notNull(),
    message: text("message").notNull(),
    status: varchar("status", { length: 10 }).$type<"open" | "refunding" | "refunded" | "declined">().notNull().default("open"),
    note: text("note"),
    refundId: uuid("refund_id"),
    handledBy: uuid("handled_by"),
    createdAt: when("created_at").notNull().defaultNow(),
    closedAt: when("closed_at"),
  },
  (t) => [uniqueIndex("product_issues_open_uq").on(t.orderId).where(sql`status in ('open', 'refunding')`), index("product_issues_idx").on(t.status, t.createdAt)],
);

export const copyrightClaims = pgTable("copyright_claims", {
  id: uuid("id").primaryKey().defaultRandom(),
  productId: uuid("product_id").notNull().references(() => products.id),
  reporterId: uuid("reporter_id").references(() => users.id),
  reporterName: varchar("reporter_name", { length: 120 }).notNull(),
  reporterEmail: varchar("reporter_email", { length: 200 }).notNull(),
  work: text("work").notNull(),
  evidence: text("evidence").notNull().default(""),
  status: varchar("status", { length: 10 }).$type<"open" | "upheld" | "rejected">().notNull().default("open"),
  note: text("note"),
  handledBy: uuid("handled_by"),
  createdAt: when("created_at").notNull().defaultNow(),
  closedAt: when("closed_at"),
});

/** People who work on TutorLink Originals. Not an admin role: it opens only the publishing workspace. */
export const PUBLISHING_ROLES = ["author", "content_developer", "editor", "academic_reviewer"] as const;
export const publishingStaff = pgTable(
  "publishing_staff",
  {
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    role: varchar("role", { length: 20 }).$type<(typeof PUBLISHING_ROLES)[number]>().notNull(),
    addedBy: uuid("added_by"),
    createdAt: when("created_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.role] })],
);

/** Who made an Original, and on what terms. People need not have an account. */
export const productContributors = pgTable(
  "product_contributors",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    productId: uuid("product_id").notNull().references(() => products.id, { onDelete: "cascade" }),
    userId: uuid("user_id").references(() => users.id),
    name: varchar("name", { length: 120 }).notNull(),
    role: varchar("role", { length: 20 }).$type<(typeof PUBLISHING_ROLES)[number]>().notNull(),
    credited: boolean("credited").notNull().default(true), // shown on the product page
    terms: text("terms").notNull().default(""),
    createdAt: when("created_at").notNull().defaultNow(),
  },
  (t) => [index("product_contributors_idx").on(t.productId), index("product_contributors_user_idx").on(t.userId)],
);

/** Editorial history: every move between statuses, with who and why. */
export const productEvents = pgTable(
  "product_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    productId: uuid("product_id").notNull().references(() => products.id, { onDelete: "cascade" }),
    actorId: uuid("actor_id"),
    fromStatus: varchar("from_status", { length: 20 }),
    toStatus: varchar("to_status", { length: 20 }).notNull(),
    note: text("note"),
    createdAt: when("created_at").notNull().defaultNow(),
  },
  (t) => [index("product_events_idx").on(t.productId, t.createdAt)],
);
