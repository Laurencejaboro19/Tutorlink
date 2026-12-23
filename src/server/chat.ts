import "server-only";
import { and, asc, desc, eq, gt, inArray, lt, or, sql } from "drizzle-orm";
import { asMember } from "@/db/member";
import { db, type Tx } from "@/db";
import { bookings, conversationReads, conversations, learners, messages, packages, priceOffers, reports, tutorProfiles, users } from "@/db/schema";
import { audit } from "@/lib/audit";
import { assertFeature } from "@/lib/features";
import { compareNgn, formatNgn, ngn, type Ngn } from "@/lib/money";
import { notify } from "@/lib/notify";
import { rateLimit } from "@/lib/rate-limit";
import { DomainError } from "@/lib/result";
import { assertCan, can, VerificationRequiredError } from "@/server/access";
import { requirePermission, type AdminActor } from "@/server/admin";
import { discardDocument, uploadDocument } from "@/server/documents";
import { assertGuardianOf } from "@/server/learners";

/**
 * Private tutor ↔ client chat with structured price offers.
 *
 * Safeguards:
 * - A conversation is always between a tutor and an adult client. For a child the client
 *   is a guardian; the child never has an account here, so a tutor cannot reach them.
 * - Only the client starts a conversation, with a listed tutor.
 * - Either side can block; a blocked conversation takes no new messages or offers.
 * - Contact details and bank numbers in a message are flagged and both sides see a
 *   reminder to keep payments on the platform. Nothing is silently removed.
 * - Admins cannot browse private chats. A conversation opens to an admin with
 *   chat.investigate only after a participant reports a message in it, and every look is audited.
 */

export const MESSAGE_MAX = 2000;
export const OFFER_TTL_HOURS = 48;
export const AGREEMENT_VALID_DAYS = 14;
const ACTIVE_BOOKING_STATUSES = ["hold", "pending_payment", "confirmed", "completed", "disputed"] as const;

type Participant = { conversation: typeof conversations.$inferSelect; side: "tutor" | "client" };

async function participant(userId: string, conversationId: string, exec: Tx | typeof db = db): Promise<Participant> {
  const [c] = await exec.select().from(conversations).where(eq(conversations.id, conversationId)).limit(1);
  if (!c || (c.tutorId !== userId && c.clientId !== userId)) throw new DomainError("Conversation not found.", "not_found");
  return { conversation: c, side: c.tutorId === userId ? "tutor" : "client" };
}

const CONTACT_RE = /(\+?234|\b0)[789][01]\d[\s-]?\d{3}[\s-]?\d{4}\b|[\w.+-]+@[\w-]+\.[\w.]+|\b\d{10}\b|wa\.me|whatsapp|telegram|t\.me\//i;
export function looksLikeContactDetails(text: string): boolean {
  return CONTACT_RE.test(text);
}

/* ------------------------------------------------------------------ */
/* Conversations                                                       */
/* ------------------------------------------------------------------ */

/** Client opens (or reopens) a thread with a tutor, optionally about one of their wards. */
export async function openConversation(clientId: string, tutorId: string, learnerId: string | null) {
  await assertFeature("messaging");
  if (clientId === tutorId) throw new DomainError("You cannot message yourself.");
  const tutor = await db.query.tutorProfiles.findFirst({ where: eq(tutorProfiles.userId, tutorId) });
  if (!tutor?.isListed) throw new DomainError("This tutor is not taking messages right now.");
  if (learnerId) await assertGuardianOf(clientId, learnerId);
  const learnerKey = learnerId ?? "self";
  const existing = await db.query.conversations.findFirst({ where: and(eq(conversations.tutorId, tutorId), eq(conversations.clientId, clientId), eq(conversations.learnerKey, learnerKey)) });
  if (existing) return existing.id;
  await assertCan(clientId, "chat.open", { counterpartyId: tutorId, learnerId });
  if (!(await rateLimit(`chat:open:${clientId}`, 20, 86_400))) throw new DomainError("You have started a lot of conversations today. Try again tomorrow.", "rate_limited");
  const [row] = await db.insert(conversations).values({ tutorId, clientId, learnerId, learnerKey }).onConflictDoNothing().returning({ id: conversations.id });
  if (row) {
    await audit({ actorId: clientId, action: "chat.opened", targetType: "conversation", targetId: row.id, after: { tutorId, forWard: !!learnerId } });
    return row.id;
  }
  const again = await db.query.conversations.findFirst({ where: and(eq(conversations.tutorId, tutorId), eq(conversations.clientId, clientId), eq(conversations.learnerKey, learnerKey)) });
  return again!.id;
}

export async function listConversations(userId: string) {
  const other = sql<string>`case when ${conversations.tutorId} = ${userId} then ${conversations.clientId} else ${conversations.tutorId} end`;
  const rows = await db
    .select({
      id: conversations.id,
      status: conversations.status,
      lastMessageAt: conversations.lastMessageAt,
      side: sql<"tutor" | "client">`case when ${conversations.tutorId} = ${userId} then 'tutor' else 'client' end`,
      otherId: other,
      otherName: sql<string>`(select coalesce(display_name, split_part(full_name, ' ', 1)) from users u where u.id = ${other})`,
      learnerName: learners.fullName,
      lastBody: sql<string | null>`(select body from messages m where m.conversation_id = ${conversations.id} order by created_at desc limit 1)`,
      unread: sql<number>`(select count(*)::int from messages m where m.conversation_id = ${conversations.id} and coalesce(m.sender_id::text, '') <> ${userId} and m.created_at > coalesce((select last_read_at from conversation_reads r where r.conversation_id = ${conversations.id} and r.user_id = ${userId}), 'epoch'))`,
    })
    .from(conversations)
    .leftJoin(learners, eq(learners.id, conversations.learnerId))
    .where(or(eq(conversations.tutorId, userId), eq(conversations.clientId, userId)))
    .orderBy(desc(conversations.lastMessageAt))
    .limit(100);
  return rows;
}

export async function unreadCount(userId: string): Promise<number> {
  const rows = await listConversations(userId);
  return rows.reduce((n, r) => n + r.unread, 0);
}

/** Messages after `after` (ISO) for polling, plus the other side's read and typing state. */
export async function conversationView(userId: string, conversationId: string, after?: Date | null) {
  const { conversation, side } = await participant(userId, conversationId);
  await expireOffers(conversationId);
  const otherId = side === "tutor" ? conversation.clientId : conversation.tutorId;
  const rows = await asMember(userId, (tx) =>
    tx
      .select()
      .from(messages)
      .where(and(eq(messages.conversationId, conversationId), after ? gt(messages.createdAt, after) : undefined))
      .orderBy(after ? asc(messages.createdAt) : desc(messages.createdAt))
      .limit(after ? 200 : 100),
  );
  const list = after ? rows : rows.reverse();
  const offers = await db.select().from(priceOffers).where(eq(priceOffers.conversationId, conversationId)).orderBy(desc(priceOffers.createdAt)).limit(50);
  const [otherRead] = await db.select().from(conversationReads).where(and(eq(conversationReads.conversationId, conversationId), eq(conversationReads.userId, otherId)));
  const [otherUser] = await db.select({ name: sql<string>`coalesce(${users.displayName}, split_part(${users.fullName}, ' ', 1))` }).from(users).where(eq(users.id, otherId));
  const learner = conversation.learnerId ? await db.query.learners.findFirst({ where: eq(learners.id, conversation.learnerId), columns: { fullName: true } }) : null;
  await db
    .insert(conversationReads)
    .values({ conversationId, userId, lastReadAt: new Date() })
    .onConflictDoUpdate({ target: [conversationReads.conversationId, conversationReads.userId], set: { lastReadAt: new Date() } });
  return {
    conversation: { id: conversation.id, status: conversation.status, blockedByMe: conversation.blockedBy === userId, tutorId: conversation.tutorId, learnerName: learner?.fullName ?? null },
    side,
    otherName: otherUser?.name ?? "Unknown",
    messages: list.map((m) => ({ id: m.id, mine: m.senderId === userId, kind: m.kind, body: m.body, offerId: m.offerId, attachmentDocId: m.attachmentDocId, flaggedContact: m.flaggedContact, createdAt: m.createdAt.toISOString() })),
    offers: offers.map((o) => ({ ...o, mine: o.proposedBy === userId })),
    otherReadAt: otherRead?.lastReadAt?.toISOString() ?? null,
    otherTyping: !!otherRead?.typingAt && Date.now() - otherRead.typingAt.getTime() < 6000,
  };
}

export async function setTyping(userId: string, conversationId: string) {
  await participant(userId, conversationId);
  await db
    .insert(conversationReads)
    .values({ conversationId, userId, typingAt: new Date() })
    .onConflictDoUpdate({ target: [conversationReads.conversationId, conversationReads.userId], set: { typingAt: new Date() } });
}

async function notifyOther(tx: Tx, c: typeof conversations.$inferSelect, senderId: string, title: string, body: string) {
  const to = c.tutorId === senderId ? c.clientId : c.tutorId;
  await notify({ userId: to, type: "chat.message", title, body: body.slice(0, 140), href: `/messages/${c.id}`, dedupeKey: `chat:${c.id}:${to}:${Math.floor(Date.now() / 600_000)}` }, tx);
}

export async function sendMessage(userId: string, conversationId: string, body: string, attachment?: File | null) {
  await assertFeature("messaging");
  const text = body.trim();
  if (!text && !attachment) throw new DomainError("Write a message first.");
  if (text.length > MESSAGE_MAX) throw new DomainError(`Keep messages under ${MESSAGE_MAX} characters.`);
  const { conversation, side } = await participant(userId, conversationId);
  if (conversation.status === "blocked") throw new DomainError("This conversation is blocked.", "blocked");
  await assertMayTalk(conversation, side, userId);
  if (!(await rateLimit(`chat:send:${userId}`, 30, 300))) throw new DomainError("You are sending messages too quickly. Wait a moment.", "rate_limited");
  const doc = attachment ? await uploadDocument({ ownerId: userId, kind: "chat_attachment", file: attachment }) : null;
  try {
    return await db.transaction(async (tx) => {
      const now = new Date();
      const [m] = await tx
        .insert(messages)
        .values({ conversationId, senderId: userId, kind: "text", body: text || (doc ? `Shared a file: ${doc.originalName}` : ""), attachmentDocId: doc?.id ?? null, flaggedContact: looksLikeContactDetails(text) })
        .returning();
      await tx.update(conversations).set({ lastMessageAt: now }).where(eq(conversations.id, conversationId));
      await tx
        .insert(conversationReads)
        .values({ conversationId, userId, lastReadAt: now, typingAt: null })
        .onConflictDoUpdate({ target: [conversationReads.conversationId, conversationReads.userId], set: { lastReadAt: now, typingAt: null } });
      await notifyOther(tx, conversation, userId, "New message", m.body);
      return m;
    });
  } catch (e) {
    if (doc) await discardDocument(doc.id).catch(() => {});
    throw e;
  }
}

/**
 * Both people must be verified to keep talking, unless they already have a session together:
 * a lapse or suspension must not stop them arranging a lesson that is booked and paid for.
 */
async function assertMayTalk(c: typeof conversations.$inferSelect, side: "tutor" | "client", userId: string) {
  const asClient = await can(c.clientId, "chat.open", { counterpartyId: c.tutorId, learnerId: c.learnerId });
  if (asClient.ok) return;
  const [live] = await db
    .select({ id: bookings.id })
    .from(bookings)
    .where(and(eq(bookings.tutorId, c.tutorId), eq(bookings.studentId, c.clientId), or(inArray(bookings.status, ["pending_payment", "confirmed", "disputed"]), and(eq(bookings.status, "completed"), gt(bookings.endsAt, sql`now() - interval '7 days'`)))))
    .limit(1);
  if (live) return;
  const mine = (asClient.who === "actor") === (side === "client") && (side === "client" ? c.clientId : c.tutorId) === userId;
  throw new VerificationRequiredError(mine ? (side === "client" ? asClient.message : "Your tutor verification is not active, so you cannot send new messages.") : "The other person's verification is not active right now, so new messages are paused.");
}

/** True when `userId` may open the document as a chat attachment. */
export async function canViewChatAttachment(userId: string, documentId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: messages.id })
    .from(messages)
    .innerJoin(conversations, eq(conversations.id, messages.conversationId))
    .where(and(eq(messages.attachmentDocId, documentId), or(eq(conversations.tutorId, userId), eq(conversations.clientId, userId))))
    .limit(1);
  return !!row;
}

export async function setBlocked(userId: string, conversationId: string, blocked: boolean) {
  const { conversation } = await participant(userId, conversationId);
  if (!blocked && conversation.blockedBy && conversation.blockedBy !== userId) throw new DomainError("Only the person who blocked this conversation can unblock it.");
  await db.transaction(async (tx) => {
    await tx.update(conversations).set({ status: blocked ? "blocked" : "open", blockedBy: blocked ? userId : null }).where(eq(conversations.id, conversationId));
    await tx.insert(messages).values({ conversationId, senderId: null, kind: "system", body: blocked ? "This conversation was blocked." : "This conversation was unblocked." });
    if (blocked) await tx.update(priceOffers).set({ status: "withdrawn", respondedAt: new Date() }).where(and(eq(priceOffers.conversationId, conversationId), eq(priceOffers.status, "pending")));
    await audit({ actorId: userId, action: blocked ? "chat.blocked" : "chat.unblocked", targetType: "conversation", targetId: conversationId }, tx);
  });
}

export const MESSAGE_REPORT_REASONS = ["harassment", "fraud", "unsafe", "inappropriate_content", "off_platform_payment", "other"] as const;

export async function reportMessage(userId: string, messageId: string, reason: (typeof MESSAGE_REPORT_REASONS)[number], details: string) {
  const [m] = await db.select().from(messages).where(eq(messages.id, messageId)).limit(1);
  if (!m) throw new DomainError("Message not found.");
  await participant(userId, m.conversationId);
  if (m.senderId === userId) throw new DomainError("You cannot report your own message.");
  if (!(await rateLimit(`chat:report:${userId}`, 10, 86_400))) throw new DomainError("You have sent a lot of reports today.", "rate_limited");
  return db.transaction(async (tx) => {
    const [row] = await tx.insert(reports).values({ reporterId: userId, targetType: "message", targetId: messageId, reason: reason === "off_platform_payment" ? "fraud" : reason, details: details.trim().slice(0, 1000) || null }).returning();
    await audit({ actorId: userId, action: "report.created", targetType: "report", targetId: row.id, after: { targetType: "message", conversationId: m.conversationId, reason } }, tx);
    const staff = await tx.select({ id: users.id }).from(users).where(and(inArray(users.adminRole, ["moderator", "super", "security"]), eq(users.status, "active")));
    for (const a of staff) await notify({ userId: a.id, type: "report.new", title: "A chat message was reported", body: reason.replaceAll("_", " "), href: `/admin/chats/${m.conversationId}`, dedupeKey: `report:${row.id}:${a.id}` }, tx);
    return row;
  });
}

/* ------------------------------------------------------------------ */
/* Price offers                                                        */
/* ------------------------------------------------------------------ */

async function expireOffers(conversationId?: string) {
  const res = await db
    .update(priceOffers)
    .set({ status: "expired" })
    .where(and(eq(priceOffers.status, "pending"), lt(priceOffers.expiresAt, new Date()), conversationId ? eq(priceOffers.conversationId, conversationId) : undefined))
    .returning({ id: priceOffers.id });
  return res.length;
}
export const expireStaleOffers = () => expireOffers();

/**
 * Propose a price for one of the tutor's packages. A new offer while the other side's offer
 * is pending is a counter-offer (the old one becomes "countered"). A party may have only one
 * pending offer at a time; to change it they withdraw it first.
 */
export async function makeOffer(userId: string, conversationId: string, input: { packageId: string; amountNgn: number; note?: string | null }) {
  await assertFeature("messaging");
  if (!(await rateLimit(`chat:offer:${userId}`, 20, 3600))) throw new DomainError("You have made a lot of offers in the last hour.", "rate_limited");
  const amount = ngn(input.amountNgn);
  return db.transaction(async (tx) => {
    const { conversation, side } = await participant(userId, conversationId, tx);
    if (conversation.status === "blocked") throw new DomainError("This conversation is blocked.", "blocked");
    await assertCan(userId, "offer.negotiate", { counterpartyId: side === "tutor" ? conversation.clientId : conversation.tutorId, learnerId: conversation.learnerId, actorSide: side }, tx);
    const [pkg] = await tx.select().from(packages).where(eq(packages.id, input.packageId)).limit(1);
    if (!pkg || pkg.tutorId !== conversation.tutorId || pkg.status !== "published") throw new DomainError("Choose one of this tutor's published packages.");
    if (compareNgn(amount, "500.00") < 0) throw new DomainError("The lowest offer is ₦500.");
    if (compareNgn(amount, pkg.priceNgn) > 0) throw new DomainError(`An offer cannot be above the advertised price of ${formatNgn(pkg.priceNgn)}.`);
    const pending = await tx.select().from(priceOffers).where(and(eq(priceOffers.conversationId, conversationId), eq(priceOffers.status, "pending"), gt(priceOffers.expiresAt, new Date()))).for("update");
    if (pending.some((o) => o.proposedBy === userId)) throw new DomainError("You already have an offer waiting. Withdraw it first to change it.");
    const countering = pending.find((o) => o.proposedBy !== userId && o.packageId === pkg.id) ?? null;
    const now = new Date();
    for (const o of pending.filter((o) => o.proposedBy !== userId)) {
      await tx.update(priceOffers).set({ status: "countered", respondedAt: now, respondedBy: userId }).where(eq(priceOffers.id, o.id));
    }
    const [offer] = await tx
      .insert(priceOffers)
      .values({ conversationId, packageId: pkg.id, proposedBy: userId, amountNgn: amount, listPriceNgn: pkg.priceNgn, note: input.note?.trim().slice(0, 300) || null, counterOfId: countering?.id ?? null, expiresAt: new Date(now.getTime() + OFFER_TTL_HOURS * 3_600_000) })
      .returning();
    const body = `${countering ? "Counter-offer" : "Offer"}: ${formatNgn(amount)} for “${pkg.title}” (advertised ${formatNgn(pkg.priceNgn)}).`;
    await tx.insert(messages).values({ conversationId, senderId: userId, kind: "offer", body, offerId: offer.id });
    await tx.update(conversations).set({ lastMessageAt: now }).where(eq(conversations.id, conversationId));
    await notifyOther(tx, conversation, userId, countering ? "New counter-offer" : "New price offer", body);
    await audit({ actorId: userId, action: "offer.created", targetType: "offer", targetId: offer.id, after: { amount, packageId: pkg.id, counterOf: countering?.id ?? null } }, tx);
    return offer;
  });
}

export async function respondToOffer(userId: string, offerId: string, answer: "accept" | "reject" | "withdraw") {
  return db.transaction(async (tx) => {
    const [o] = await tx.select().from(priceOffers).where(eq(priceOffers.id, offerId)).for("update");
    if (!o) throw new DomainError("Offer not found.");
    const { conversation, side } = await participant(userId, o.conversationId, tx);
    if (answer === "accept") await assertCan(userId, "offer.negotiate", { counterpartyId: side === "tutor" ? conversation.clientId : conversation.tutorId, learnerId: conversation.learnerId, actorSide: side }, tx);
    if (o.status !== "pending") throw new DomainError(`This offer is already ${o.status}.`);
    const now = new Date();
    if (o.expiresAt < now) {
      await tx.update(priceOffers).set({ status: "expired" }).where(eq(priceOffers.id, o.id));
      throw new DomainError("This offer has expired.");
    }
    if (answer === "withdraw" ? o.proposedBy !== userId : o.proposedBy === userId) throw new DomainError(answer === "withdraw" ? "Only the person who made the offer can withdraw it." : "You cannot answer your own offer.");
    if (answer === "accept" && conversation.status === "blocked") throw new DomainError("This conversation is blocked.");
    const status = answer === "accept" ? "accepted" : answer === "reject" ? "rejected" : "withdrawn";
    await tx
      .update(priceOffers)
      .set({ status, respondedAt: now, respondedBy: userId, agreementValidUntil: answer === "accept" ? new Date(now.getTime() + AGREEMENT_VALID_DAYS * 86_400_000) : null })
      .where(eq(priceOffers.id, o.id));
    const body = answer === "accept" ? `Offer of ${formatNgn(o.amountNgn)} accepted. It can be used to book within ${AGREEMENT_VALID_DAYS} days.` : answer === "reject" ? `Offer of ${formatNgn(o.amountNgn)} declined.` : `Offer of ${formatNgn(o.amountNgn)} withdrawn.`;
    await tx.insert(messages).values({ conversationId: o.conversationId, senderId: null, kind: "system", body, offerId: o.id });
    await tx.update(conversations).set({ lastMessageAt: now }).where(eq(conversations.id, o.conversationId));
    if (answer !== "withdraw") await notifyOther(tx, conversation, userId, answer === "accept" ? "Your offer was accepted" : "Your offer was declined", body);
    await audit({ actorId: userId, action: `offer.${status}`, targetType: "offer", targetId: o.id, after: { amount: o.amountNgn } }, tx);
    return status;
  });
}

/**
 * The agreed price for a booking, or throws. Valid only for the client of the conversation,
 * that package, while unexpired, and only once (a cancelled or expired booking frees it).
 */
export async function agreementPrice(agreementId: string, clientId: string, packageId: string, exec: Tx | typeof db = db): Promise<{ id: string; amountNgn: Ngn; learnerId: string | null }> {
  const [row] = await exec
    .select({ offer: priceOffers, clientId: conversations.clientId, learnerId: conversations.learnerId })
    .from(priceOffers)
    .innerJoin(conversations, eq(conversations.id, priceOffers.conversationId))
    .where(eq(priceOffers.id, agreementId))
    .limit(1);
  if (!row || row.clientId !== clientId || row.offer.packageId !== packageId || row.offer.status !== "accepted") throw new DomainError("That agreed price cannot be used for this booking.");
  if (!row.offer.agreementValidUntil || row.offer.agreementValidUntil < new Date()) throw new DomainError("That agreed price has expired. Ask the tutor for a new offer.");
  const [used] = await exec
    .select({ id: bookings.id })
    .from(bookings)
    .where(and(eq(bookings.agreementId, agreementId), inArray(bookings.status, [...ACTIVE_BOOKING_STATUSES])))
    .limit(1);
  if (used) throw new DomainError("That agreed price has already been used for a booking.");
  return { id: row.offer.id, amountNgn: row.offer.amountNgn, learnerId: row.learnerId };
}

/* ------------------------------------------------------------------ */
/* Admin investigation                                                 */
/* ------------------------------------------------------------------ */

/** Open a reported conversation. Refused unless a message in it was reported; always audited. */
export async function investigateConversation(actor: AdminActor, conversationId: string) {
  const role = requirePermission(actor, "chat.investigate");
  const msgIds = db.select({ id: messages.id }).from(messages).where(eq(messages.conversationId, conversationId));
  const reported = await db.select().from(reports).where(and(eq(reports.targetType, "message"), inArray(reports.targetId, msgIds))).orderBy(desc(reports.createdAt));
  if (!reported.length) throw new DomainError("Private conversations can only be opened after a participant reports a message in them.", "forbidden");
  const [c] = await db.select().from(conversations).where(eq(conversations.id, conversationId));
  if (!c) throw new DomainError("Conversation not found.", "not_found");
  const people = await db.select({ id: users.id, fullName: users.fullName, email: users.email }).from(users).where(inArray(users.id, [c.tutorId, c.clientId]));
  const list = await db.select().from(messages).where(eq(messages.conversationId, conversationId)).orderBy(asc(messages.createdAt)).limit(500);
  const offers = await db.select().from(priceOffers).where(eq(priceOffers.conversationId, conversationId)).orderBy(asc(priceOffers.createdAt));
  await audit({ actorId: actor.id, actorRole: role, action: "chat.investigated", targetType: "conversation", targetId: conversationId, after: { reports: reported.map((r) => r.id) } });
  return { conversation: c, people, messages: list, offers, reports: reported, reportedIds: new Set(reported.map((r) => r.targetId)) };
}

export async function chatStats() {
  const [r] = await db
    .select({
      conversations: sql<number>`(select count(*)::int from conversations)`,
      messages7d: sql<number>`(select count(*)::int from messages where created_at > now() - interval '7 days')`,
      offers7d: sql<number>`(select count(*)::int from price_offers where created_at > now() - interval '7 days')`,
      accepted7d: sql<number>`(select count(*)::int from price_offers where status = 'accepted' and responded_at > now() - interval '7 days')`,
    })
    .from(sql`(select 1) x`);
  return r;
}

