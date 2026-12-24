import "server-only";
import { and, count, desc, eq, gt, inArray, isNull, ne, or, sql } from "drizzle-orm";
import { db, type Tx } from "@/db";
import { accountRequests, activityDays, attempts, bookings, conversations, creditEntries, documents, learners, learningProfiles, messages, newsletterSubscriptions, notifications, oneTimeTokens, packages, payments, payouts, productDeliveries, productOrders, products, pushSubscriptions, refunds, reviews, sessions, streakStates, supportMessages, supportTickets, tutorBankAccounts, tutorProfiles, users, verificationProfiles } from "@/db/schema";
import { audit } from "@/lib/audit";
import { verifyPassword, type CurrentUser } from "@/lib/auth";
import { formatNgn } from "@/lib/money";
import { notify } from "@/lib/notify";
import { rateLimit } from "@/lib/rate-limit";
import { DomainError } from "@/lib/result";
import { addDays, formatDate } from "@/lib/time";
import { assertAnotherSuperAdmin } from "./admin";
import { creditBalance } from "./credits";
import { listWards } from "./learners";
import { tutorBalances } from "./ledger";
import { getActivePlan } from "./plans";
import { markProfileImagesDeleted, removeStoredImages } from "./profile-images";

/**
 * What a person can do with their own account from Settings: see and end signed-in devices,
 * take a copy of their data, pause the account, and close it for good.
 */

/** Signing in during this time cancels a deletion. */
export const DELETION_WAIT_DAYS = 14;
const OPEN_BOOKINGS = ["hold", "pending_payment", "confirmed", "disputed"] as const;

async function confirmPassword(user: CurrentUser, password: string) {
  if (!(await rateLimit(`own-account:${user.id}`, 6, 900))) throw new DomainError("Too many attempts. Please wait 15 minutes and try again.", "rate_limited");
  if (!(await verifyPassword(user.passwordHash, password))) throw new DomainError("Your password is not correct.");
}

/* ------------------------------------------------------------------ */
/* Signed-in devices                                                   */
/* ------------------------------------------------------------------ */

/** "Chrome on Android", from what the browser says about itself. */
export function deviceName(ua: string | null) {
  if (!ua) return "Unknown device";
  const browser = /EdgA?\//.test(ua) ? "Edge" : /OPR\/|Opera/.test(ua) ? "Opera" : /SamsungBrowser/.test(ua) ? "Samsung Internet" : /Firefox|FxiOS/.test(ua) ? "Firefox" : /Chrome|CriOS/.test(ua) ? "Chrome" : /Safari/.test(ua) ? "Safari" : "A browser";
  const system = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? "Android" : /Windows/.test(ua) ? "Windows" : /Mac OS X|Macintosh/.test(ua) ? "Mac" : /CrOS/.test(ua) ? "Chromebook" : /Linux/.test(ua) ? "Linux" : null;
  return system ? `${browser} on ${system}` : browser;
}

export async function listDevices(userId: string, currentId: string) {
  const rows = await db.select({ id: sessions.id, userAgent: sessions.userAgent, ip: sessions.ip, createdAt: sessions.createdAt, lastUsedAt: sessions.lastUsedAt }).from(sessions).where(and(eq(sessions.userId, userId), gt(sessions.expiresAt, new Date()))).orderBy(desc(sql`coalesce(${sessions.lastUsedAt}, ${sessions.createdAt})`)).limit(30);
  return rows.map((r) => ({ id: r.id, name: deviceName(r.userAgent), ip: r.ip, signedInAt: r.createdAt, lastActiveAt: r.lastUsedAt ?? r.createdAt, current: r.id === currentId })).sort((a, b) => Number(b.current) - Number(a.current));
}

/** Ends one other device. Only ever a session of this same person. */
export async function endDevice(userId: string, sessionId: string, currentId: string) {
  if (sessionId === currentId) throw new DomainError("This is the device you are using. Use Sign out instead.");
  const gone = await db.delete(sessions).where(and(eq(sessions.id, sessionId), eq(sessions.userId, userId))).returning({ id: sessions.id });
  if (!gone.length) throw new DomainError("That device is already signed out.");
  await audit({ actorId: userId, action: "account.device_signed_out", targetType: "user", targetId: userId });
}

export async function endOtherDevices(userId: string, currentId: string) {
  const gone = await db.delete(sessions).where(and(eq(sessions.userId, userId), ne(sessions.id, currentId))).returning({ id: sessions.id });
  await audit({ actorId: userId, action: "account.other_devices_signed_out", targetType: "user", targetId: userId, after: { devices: gone.length } });
  return gone.length;
}

/** Tells the person about a change to how their account is reached. Always in the app and by email. */
export async function securityNotice(userId: string, title: string, body: string) {
  await notify({ userId, type: "account.security", title, body: `${body} If this was not you, change your password and sign out your other devices in Settings.`, href: "/settings/security" });
}

/* ------------------------------------------------------------------ */
/* Pausing and closing                                                 */
/* ------------------------------------------------------------------ */

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** What stands in the way of leaving, and what leaving means for this person. */
export async function leavingCheck(user: Pick<CurrentUser, "id" | "isTutor" | "isGuardian">, tx?: Tx) {
  const exec = tx ?? db;
  const id = user.id;
  const [[{ n: open }], [{ n: money }], [{ n: back }], [{ n: parcels }], [{ n: bought }], [{ n: selling }], credit, balance, plan, wards] = await Promise.all([
    exec.select({ n: count() }).from(bookings).where(and(or(eq(bookings.studentId, id), eq(bookings.tutorId, id)), inArray(bookings.status, [...OPEN_BOOKINGS]))),
    exec.select({ n: count() }).from(payouts).where(and(eq(payouts.tutorId, id), inArray(payouts.status, ["requested", "approved", "initiated"]))),
    exec.select({ n: count() }).from(refunds).innerJoin(payments, eq(payments.id, refunds.paymentId)).where(and(eq(payments.userId, id), inArray(refunds.status, ["requested", "approved", "processing"]))),
    exec.select({ n: count() }).from(productDeliveries).innerJoin(productOrders, eq(productOrders.id, productDeliveries.orderId)).where(and(eq(productOrders.status, "paid"), isNull(productDeliveries.arrivedAt), or(eq(productOrders.buyerId, id), eq(productOrders.sellerId, id)))),
    exec.select({ n: count() }).from(productOrders).where(and(eq(productOrders.buyerId, id), eq(productOrders.status, "paid"))),
    exec.select({ n: count() }).from(products).where(and(eq(products.sellerId, id), eq(products.status, "published"))),
    creditBalance(id, tx),
    user.isTutor ? tutorBalances(id, tx) : null,
    user.isTutor ? getActivePlan(id, tx) : null,
    user.isGuardian ? listWards(id) : [],
  ]);
  const blockers = [open && `${plural(open, "session")} still open. Finish, cancel or settle ${open === 1 ? "it" : "them"} first.`].filter(Boolean) as string[];
  const deletionBlockers = [
    ...blockers,
    money && `${plural(money, "payout")} on the way to your bank.`,
    back && `${plural(back, "refund")} being worked on.`,
    parcels && `${plural(parcels, "printed order")} not delivered yet.`,
  ].filter(Boolean) as string[];
  const losses = [
    balance && Number(balance.available) > 0 && `You have ${formatNgn(balance.available)} in earnings. Ask for a payout first: we cannot send it once the account is gone.`,
    plan?.subscription && plan.plan.code !== "free" && `Your ${plan.plan.name} plan runs until ${formatDate(plan.subscription.endsAt)}. The rest of it is not refunded.`,
    Number(credit) > 0 && `Your ${formatNgn(credit)} of credits will be lost.`,
    bought && `You will no longer be able to open the ${plural(bought, "study material")} you bought. Download what you want to keep.`,
    selling && `${plural(selling, "material")} you sell will come off the shop. People who bought them keep their copy.`,
    wards.length && `The ${wards.length === 1 ? "child" : `${wards.length} children`} you manage can no longer be booked for from this account.`,
  ].filter(Boolean) as string[];
  return { blockers, deletionBlockers, losses };
}

/** Hidden from other people until the next sign-in. Nothing is erased. */
export async function pauseAccount(user: CurrentUser, password: string) {
  await confirmPassword(user, password);
  await db.transaction(async (tx) => {
    const { blockers } = await leavingCheck(user, tx);
    if (blockers.length) throw new DomainError(`You cannot do this yet: ${blockers.join(" ")}`);
    await tx.update(users).set({ deactivatedAt: new Date(), updatedAt: new Date() }).where(eq(users.id, user.id));
    await tx.insert(accountRequests).values({ userId: user.id, kind: "deactivation", status: "done", handledAt: new Date() });
    await tx.delete(sessions).where(eq(sessions.userId, user.id));
    await audit({ actorId: user.id, action: "account.deactivated", targetType: "user", targetId: user.id }, tx);
  });
}

/** The account closes now and is erased after the wait. Until then, signing in brings it back. */
export async function askDeletion(user: CurrentUser, password: string, typed: string) {
  if (typed.trim().toUpperCase() !== "DELETE") throw new DomainError("Type DELETE to confirm.");
  await confirmPassword(user, password);
  return db.transaction(async (tx) => {
    if (user.adminRole === "super") await assertAnotherSuperAdmin(tx, user.id);
    const { deletionBlockers } = await leavingCheck(user, tx);
    if (deletionBlockers.length) throw new DomainError(`You cannot do this yet: ${deletionBlockers.join(" ")}`);
    const now = new Date();
    const on = addDays(now, DELETION_WAIT_DAYS);
    await tx.update(users).set({ deactivatedAt: now, updatedAt: now }).where(eq(users.id, user.id));
    await tx.insert(accountRequests).values({ userId: user.id, kind: "deletion", details: { eraseAfter: on.toISOString() } }).onConflictDoNothing();
    await tx.delete(sessions).where(eq(sessions.userId, user.id));
    await audit({ actorId: user.id, action: "account.deletion_asked", targetType: "user", targetId: user.id, after: { eraseAfter: on.toISOString() } }, tx);
    return on;
  });
}

/** Signing in again brings a paused account back and calls off a deletion that has not happened yet. */
export async function welcomeBack(user: Pick<CurrentUser, "id" | "deactivatedAt">) {
  if (!user.deactivatedAt) return;
  await db.transaction(async (tx) => {
    await tx.update(users).set({ deactivatedAt: null, updatedAt: new Date() }).where(eq(users.id, user.id));
    const called = await tx.update(accountRequests).set({ status: "cancelled", handledAt: new Date() }).where(and(eq(accountRequests.userId, user.id), eq(accountRequests.kind, "deletion"), eq(accountRequests.status, "open"))).returning({ id: accountRequests.id });
    await audit({ actorId: user.id, action: "account.reactivated", targetType: "user", targetId: user.id, after: { deletionCancelled: called.length > 0 } }, tx);
  });
}

/**
 * Removes the person and keeps the records. Bookings, payments, payouts, refunds, credits and the
 * audit log stay, because the law asks for them; they point at an account with no name on it.
 */
async function erase(tx: Tx, userId: string) {
  const now = new Date();
  await tx
    .update(users)
    .set({ deletedAt: now, status: "deleted", email: `deleted+${userId}@tutorlink.invalid`, fullName: "Deleted user", displayName: null, phone: null, avatarUrl: null, adminRole: null, pendingEmail: null, updatedAt: now })
    .where(eq(users.id, userId));
  await tx.update(tutorProfiles).set({ isListed: false, updatedAt: now }).where(eq(tutorProfiles.userId, userId));
  await tx.update(packages).set({ status: "unpublished", updatedAt: now }).where(and(eq(packages.tutorId, userId), eq(packages.status, "published")));
  await tx.update(learners).set({ fullName: "Deleted user", dateOfBirth: null, schoolName: null, institution: null, faculty: null, department: null, courseOfStudy: null, interests: null, goals: null, updatedAt: now }).where(and(eq(learners.userId, userId), eq(learners.kind, "self")));
  await tx.delete(sessions).where(eq(sessions.userId, userId));
  await tx.delete(pushSubscriptions).where(eq(pushSubscriptions.userId, userId));
  await tx.update(oneTimeTokens).set({ usedAt: now }).where(and(eq(oneTimeTokens.userId, userId), isNull(oneTimeTokens.usedAt)));
  return markProfileImagesDeleted(userId, tx);
}

/** Daily: erase the accounts whose wait is over. One that has something open again waits another day. */
export async function finishDeletions(now = new Date()) {
  const due = await db.select({ id: accountRequests.id, userId: accountRequests.userId }).from(accountRequests).where(and(eq(accountRequests.kind, "deletion"), eq(accountRequests.status, "open"), sql`${accountRequests.createdAt} <= ${addDays(now, -DELETION_WAIT_DAYS).toISOString()}`)).limit(100);
  let done = 0;
  for (const r of due) {
    try {
      const images = await db.transaction(async (tx) => {
        const [u] = await tx.select().from(users).where(eq(users.id, r.userId)).for("update");
        const [still] = await tx.select({ id: accountRequests.id }).from(accountRequests).where(and(eq(accountRequests.id, r.id), eq(accountRequests.status, "open"))).for("update");
        if (!u || !still || !u.deactivatedAt) return null; // They came back in the meantime.
        if (!u.deletedAt) {
          if (u.adminRole === "super") await assertAnotherSuperAdmin(tx, u.id);
          if ((await leavingCheck(u, tx)).deletionBlockers.length) return null;
        }
        const gone = u.deletedAt ? [] : await erase(tx, u.id);
        await tx.update(accountRequests).set({ status: "done", handledAt: now }).where(eq(accountRequests.id, r.id));
        await audit({ actorId: u.id, action: "account.deleted", targetType: "user", targetId: u.id }, tx);
        return gone;
      });
      if (!images) continue;
      await removeStoredImages(images);
      done++;
    } catch (e) {
      console.error("account deletion failed", r.id, e instanceof Error ? e.message : e);
    }
  }
  return done;
}

/* ------------------------------------------------------------------ */
/* A copy of my data                                                   */
/* ------------------------------------------------------------------ */

/**
 * Everything we hold that is about this person, in one file. Left out on purpose: the password
 * and two-step secrets, document and bank numbers, and what other people wrote or are called.
 */
export async function copyOfMyData(user: CurrentUser, password: string) {
  await confirmPassword(user, password);
  if (!(await rateLimit(`data-copy:${user.id}`, 3, 86_400))) throw new DomainError("You have taken three copies today. Try again tomorrow.", "rate_limited");
  const id = user.id;
  const day = { createdAt: true } as const;
  const [self, wards, teaching, verification, files, booked, paid, orders, ledger, wrote, chats, tickets, learning, streak, days, tries, notes, news, devices, asked, bank] = await Promise.all([
    db.query.learners.findFirst({ where: and(eq(learners.userId, id), eq(learners.kind, "self")), columns: { id: false, userId: false, createdBy: false, ageEvidenceDocId: false } }),
    user.isGuardian ? listWards(id) : [],
    db.query.tutorProfiles.findFirst({ where: eq(tutorProfiles.userId, id) }),
    db.query.verificationProfiles.findMany({ where: eq(verificationProfiles.userId, id) }),
    db.select({ kind: documents.kind, type: documents.contentType, bytes: documents.sizeBytes, uploadedAt: documents.createdAt }).from(documents).where(and(eq(documents.ownerId, id), isNull(documents.deletedAt))),
    db.query.bookings.findMany({ where: or(eq(bookings.studentId, id), eq(bookings.tutorId, id)), columns: { id: true, studentId: true, status: true, format: true, startsAt: true, endsAt: true, priceNgn: true, ...day } }),
    db.query.payments.findMany({ where: eq(payments.userId, id), columns: { id: true, purpose: true, status: true, amountNgn: true, ...day } }),
    db.query.productOrders.findMany({ where: eq(productOrders.buyerId, id), columns: { id: true, titleAtSale: true, status: true, quantity: true, ...day } }),
    db.query.creditEntries.findMany({ where: eq(creditEntries.userId, id), columns: { type: true, status: true, amountNgn: true, reason: true, ...day } }),
    db.query.reviews.findMany({ where: eq(reviews.studentId, id), columns: { rating: true, comment: true, status: true, ...day } }),
    db.select({ conversation: messages.conversationId, text: messages.body, sentAt: messages.createdAt }).from(messages).innerJoin(conversations, eq(conversations.id, messages.conversationId)).where(eq(messages.senderId, id)).orderBy(desc(messages.createdAt)).limit(5000),
    db.select({ request: supportTickets.subject, status: supportTickets.status, text: supportMessages.body, sentAt: supportMessages.createdAt }).from(supportMessages).innerJoin(supportTickets, eq(supportTickets.id, supportMessages.ticketId)).where(and(eq(supportTickets.userId, id), eq(supportMessages.internal, false))),
    db.query.learningProfiles.findFirst({ where: eq(learningProfiles.userId, id) }),
    db.query.streakStates.findFirst({ where: eq(streakStates.userId, id) }),
    db.query.activityDays.findMany({ where: eq(activityDays.userId, id) }),
    db.query.attempts.findMany({ where: eq(attempts.userId, id), columns: { answers: false } }),
    db.query.notifications.findMany({ where: eq(notifications.userId, id), columns: { type: true, title: true, body: true, readAt: true, ...day }, orderBy: desc(notifications.createdAt), limit: 2000 }),
    db.query.newsletterSubscriptions.findFirst({ where: eq(newsletterSubscriptions.userId, id) }),
    db.select({ device: sessions.userAgent, ip: sessions.ip, signedInAt: sessions.createdAt }).from(sessions).where(eq(sessions.userId, id)),
    db.query.accountRequests.findMany({ where: eq(accountRequests.userId, id), columns: { kind: true, status: true, details: true, reason: true, ...day } }),
    db.$count(tutorBankAccounts, eq(tutorBankAccounts.tutorId, id)),
  ]);
  await db.transaction(async (tx) => {
    await tx.insert(accountRequests).values({ userId: id, kind: "data_copy", status: "done", handledAt: new Date() });
    await audit({ actorId: id, action: "account.data_copied", targetType: "user", targetId: id }, tx);
  });
  await securityNotice(id, "A copy of your data was downloaded", "Someone signed in to your account downloaded a copy of your data.");
  return {
    about: "A copy of the personal data TutorLink-NG holds about you. Your password, security codes, document numbers and bank account number are not in it, and nor is anything other people wrote.",
    madeAt: new Date().toISOString(),
    account: { email: user.email, fullName: user.fullName, displayName: user.displayName, phone: user.phone, roles: { student: user.isStudent, guardian: user.isGuardian, tutor: user.isTutor, admin: user.adminRole }, emailConfirmedAt: user.emailVerifiedAt, phoneConfirmedAt: user.phoneVerifiedAt, joinedAt: user.createdAt, lastSignInAt: user.lastSeenAt },
    settings: { theme: user.themePref, timeZone: user.timezone, dateFormat: user.dateFormat, timeFormat: user.timeFormat, privacy: user.privacy, email: user.emailPrefs, push: user.pushPrefs, inApp: user.inAppPrefs, newsletter: news ?? null },
    learner: self ?? null,
    children: wards.map((w) => ({ fullName: w.fullName, dateOfBirth: w.dateOfBirth, school: w.schoolName, level: w.levelLabel, interests: w.interests, goals: w.goals, relationship: w.relationship })),
    teaching: teaching ? { headline: teaching.headline, bio: teaching.bio, listed: teaching.isListed, online: teaching.offersOnline, inPerson: teaching.offersPhysical, rating: teaching.ratingAvg, reviews: teaching.ratingCount, completedSessions: teaching.completedSessions } : null,
    bankAccountOnFile: bank > 0,
    verification: verification.map((v) => ({ role: v.role, status: v.status, reason: v.reason, approvedAt: v.approvedAt, expiresAt: v.expiresAt })),
    files,
    sessions: booked.map(({ studentId, ...b }) => ({ ...b, as: studentId === id ? "learner" : "tutor" })),
    payments: paid,
    materialsBought: orders,
    credits: ledger,
    reviewsWritten: wrote,
    messagesSent: chats,
    support: tickets,
    learning: { profile: learning ?? null, streak: streak ?? null, days, challenges: tries },
    notifications: notes,
    signedInDevices: devices,
    requests: asked,
  };
}
