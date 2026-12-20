import "server-only";
import { and, asc, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { adminPermissionOverrides, supportMessages, supportTickets, users } from "@/db/schema";
import { audit } from "@/lib/audit";
import { effectivePermissions, type AdminRole, type Permission } from "@/lib/permissions";
import { notify } from "@/lib/notify";
import { rateLimit } from "@/lib/rate-limit";
import { DomainError } from "@/lib/result";
import { requirePermission, type AdminActor } from "@/server/admin";

/**
 * User ↔ staff support. Users see their own tickets and every non-internal message on them.
 * Staff with support.handle work the inbox; support.oversee (and Super Admin) also see
 * escalated tickets and every assignment. Internal notes are never shown to the user.
 */

export const TICKET_CATEGORIES = { account: "Account and sign-in", payment: "Payments and refunds", booking: "Bookings and sessions", verification: "Verification", safety: "Safety or abuse", technical: "Something is not working", other: "Something else" } as const;
export type TicketCategory = keyof typeof TICKET_CATEGORIES;
export const PRIORITIES = ["low", "normal", "high", "urgent"] as const;
export const TICKET_STATUSES = ["open", "awaiting_user", "resolved", "closed"] as const;
export const TICKET_STATUS_LABELS = { open: "Open", awaiting_user: "Waiting for your reply", resolved: "Resolved", closed: "Closed" } as const;

const BODY_MAX = 4000;

function cleanBody(body: string) {
  const t = body.trim();
  if (t.length < 2) throw new DomainError("Write a message first.");
  if (t.length > BODY_MAX) throw new DomainError(`Keep messages under ${BODY_MAX} characters.`);
  return t;
}

/** Staff who should hear about new tickets: anyone holding support.handle. */
async function supportStaff(): Promise<string[]> {
  const staff = await db.select({ id: users.id, role: users.adminRole }).from(users).where(and(sql`${users.adminRole} is not null`, eq(users.status, "active")));
  const overrides = staff.length ? await db.select().from(adminPermissionOverrides).where(inArray(adminPermissionOverrides.userId, staff.map((s) => s.id))) : [];
  return staff.filter((s) => effectivePermissions(s.role as AdminRole, overrides.filter((o) => o.userId === s.id)).has("support.handle")).map((s) => s.id);
}

/* ------------------------------------------------------------------ */
/* User side                                                           */
/* ------------------------------------------------------------------ */

export async function createTicket(userId: string, input: { subject: string; category: TicketCategory; body: string }) {
  const subject = input.subject.trim();
  if (subject.length < 3 || subject.length > 140) throw new DomainError("Give your request a short subject.");
  const body = cleanBody(input.body);
  if (!(await rateLimit(`support:new:${userId}`, 5, 3600))) throw new DomainError("You have opened several requests in the last hour. Add to an existing one instead.", "rate_limited");
  const priority = input.category === "safety" ? "high" : "normal";
  const staff = await supportStaff();
  return db.transaction(async (tx) => {
    const [t] = await tx.insert(supportTickets).values({ userId, subject, category: input.category, priority }).returning();
    await tx.insert(supportMessages).values({ ticketId: t.id, senderId: userId, body });
    for (const s of staff) await notify({ userId: s, type: "support.new", title: `New support request: ${subject}`, body: TICKET_CATEGORIES[input.category], href: `/admin/support/${t.id}`, dedupeKey: `support:new:${t.id}:${s}` }, tx);
    await audit({ actorId: userId, action: "support.ticket_created", targetType: "ticket", targetId: t.id, after: { category: input.category } }, tx);
    return t;
  });
}

export async function myTickets(userId: string) {
  return db.select().from(supportTickets).where(eq(supportTickets.userId, userId)).orderBy(desc(supportTickets.lastMessageAt)).limit(50);
}

export async function ticketForUser(userId: string, ticketId: string) {
  const [t] = await db.select().from(supportTickets).where(and(eq(supportTickets.id, ticketId), eq(supportTickets.userId, userId)));
  if (!t) throw new DomainError("Request not found.", "not_found");
  const msgs = await db
    .select({ id: supportMessages.id, body: supportMessages.body, fromStaff: supportMessages.fromStaff, createdAt: supportMessages.createdAt })
    .from(supportMessages)
    .where(and(eq(supportMessages.ticketId, ticketId), eq(supportMessages.internal, false)))
    .orderBy(asc(supportMessages.createdAt));
  return { ticket: t, messages: msgs };
}

export async function userReply(userId: string, ticketId: string, body: string) {
  const text = cleanBody(body);
  if (!(await rateLimit(`support:reply:${userId}`, 30, 3600))) throw new DomainError("Too many messages. Wait a little.", "rate_limited");
  await db.transaction(async (tx) => {
    const [t] = await tx.select().from(supportTickets).where(and(eq(supportTickets.id, ticketId), eq(supportTickets.userId, userId))).for("update");
    if (!t) throw new DomainError("Request not found.", "not_found");
    if (t.status === "closed") throw new DomainError("This request is closed. Open a new one if you still need help.");
    const now = new Date();
    await tx.insert(supportMessages).values({ ticketId, senderId: userId, body: text });
    await tx.update(supportTickets).set({ status: "open", lastMessageAt: now, updatedAt: now, resolvedAt: null }).where(eq(supportTickets.id, ticketId));
    if (t.assignedTo) await notify({ userId: t.assignedTo, type: "support.reply", title: `Reply on: ${t.subject}`, body: text.slice(0, 140), href: `/admin/support/${t.id}` }, tx);
  });
}

/* ------------------------------------------------------------------ */
/* Staff side                                                          */
/* ------------------------------------------------------------------ */

function canOversee(actor: AdminActor) {
  const perms = actor.permissions ?? effectivePermissions(actor.adminRole ?? null);
  return perms.has("support.oversee" as Permission);
}

export async function supportInbox(actor: AdminActor, f: { status?: string; view?: string; category?: string; priority?: string }) {
  requirePermission(actor, "support.handle");
  const conds = [];
  if (f.status && (TICKET_STATUSES as readonly string[]).includes(f.status)) conds.push(eq(supportTickets.status, f.status as (typeof TICKET_STATUSES)[number]));
  else conds.push(inArray(supportTickets.status, ["open", "awaiting_user"]));
  if (f.view === "mine") conds.push(eq(supportTickets.assignedTo, actor.id));
  if (f.view === "unassigned") conds.push(isNull(supportTickets.assignedTo));
  if (f.view === "escalated") conds.push(eq(supportTickets.escalated, true));
  if (f.category && f.category in TICKET_CATEGORIES) conds.push(eq(supportTickets.category, f.category));
  if (f.priority && (PRIORITIES as readonly string[]).includes(f.priority)) conds.push(eq(supportTickets.priority, f.priority as (typeof PRIORITIES)[number]));
  // Escalated tickets belong to overseers, plus whoever they are assigned to.
  if (!canOversee(actor)) conds.push(or(eq(supportTickets.escalated, false), eq(supportTickets.assignedTo, actor.id))!);
  const rows = await db
    .select({ ticket: supportTickets, userName: users.fullName, userEmail: users.email, assigneeName: sql<string | null>`(select full_name from users a where a.id = ${supportTickets.assignedTo})` })
    .from(supportTickets)
    .innerJoin(users, eq(users.id, supportTickets.userId))
    .where(and(...conds))
    .orderBy(sql`case ${supportTickets.priority} when 'urgent' then 0 when 'high' then 1 when 'normal' then 2 else 3 end`, asc(supportTickets.lastMessageAt))
    .limit(200);
  const [counts] = await db
    .select({
      open: sql<number>`count(*) filter (where ${supportTickets.status} = 'open')::int`,
      awaiting: sql<number>`count(*) filter (where ${supportTickets.status} = 'awaiting_user')::int`,
      unassigned: sql<number>`count(*) filter (where ${supportTickets.status} = 'open' and ${supportTickets.assignedTo} is null)::int`,
      escalated: sql<number>`count(*) filter (where ${supportTickets.escalated} and ${supportTickets.status} in ('open','awaiting_user'))::int`,
    })
    .from(supportTickets);
  return { rows, counts };
}

export async function staffTicket(actor: AdminActor, ticketId: string) {
  requirePermission(actor, "support.handle");
  const [row] = await db.select({ ticket: supportTickets, user: { id: users.id, fullName: users.fullName, email: users.email, phone: users.phone } }).from(supportTickets).innerJoin(users, eq(users.id, supportTickets.userId)).where(eq(supportTickets.id, ticketId));
  if (!row) throw new DomainError("Ticket not found.", "not_found");
  if (row.ticket.escalated && !canOversee(actor) && row.ticket.assignedTo !== actor.id) throw new DomainError("This ticket was escalated to a senior admin.", "forbidden");
  const msgs = await db
    .select({ m: supportMessages, senderName: users.fullName })
    .from(supportMessages)
    .innerJoin(users, eq(users.id, supportMessages.senderId))
    .where(eq(supportMessages.ticketId, ticketId))
    .orderBy(asc(supportMessages.createdAt));
  const agents = await supportStaff();
  const agentRows = agents.length ? await db.select({ id: users.id, fullName: users.fullName }).from(users).where(inArray(users.id, agents)) : [];
  return { ...row, messages: msgs, agents: agentRows };
}

export async function staffReply(actor: AdminActor, ticketId: string, body: string, opts: { internal: boolean; setStatus?: (typeof TICKET_STATUSES)[number] }) {
  const role = requirePermission(actor, "support.handle");
  const text = cleanBody(body);
  await staffTicket(actor, ticketId);
  await db.transaction(async (tx) => {
    const [t] = await tx.select().from(supportTickets).where(eq(supportTickets.id, ticketId)).for("update");
    const now = new Date();
    await tx.insert(supportMessages).values({ ticketId, senderId: actor.id, fromStaff: true, internal: opts.internal, body: text });
    const status = opts.internal ? t.status : (opts.setStatus ?? "awaiting_user");
    await tx
      .update(supportTickets)
      .set({ status, lastMessageAt: opts.internal ? t.lastMessageAt : now, updatedAt: now, assignedTo: t.assignedTo ?? actor.id, resolvedAt: status === "resolved" ? now : null })
      .where(eq(supportTickets.id, ticketId));
    if (!opts.internal) await notify({ userId: t.userId, type: "support.reply", title: "Support replied to your request", body: t.subject, href: `/support/${t.id}` }, tx);
    await audit({ actorId: actor.id, actorRole: role, action: opts.internal ? "support.note_added" : "support.replied", targetType: "ticket", targetId: ticketId, after: { status } }, tx);
  });
}

export async function updateTicket(actor: AdminActor, ticketId: string, change: { assignTo?: string | null; priority?: (typeof PRIORITIES)[number]; status?: (typeof TICKET_STATUSES)[number]; escalated?: boolean; category?: TicketCategory }) {
  const role = requirePermission(actor, "support.handle");
  await staffTicket(actor, ticketId);
  if (change.assignTo) {
    const agents = await supportStaff();
    if (!agents.includes(change.assignTo)) throw new DomainError("That person cannot handle support tickets.");
  }
  if (change.escalated === false && !canOversee(actor)) throw new DomainError("Only a senior admin can de-escalate a ticket.", "forbidden");
  await db.transaction(async (tx) => {
    const [before] = await tx.select().from(supportTickets).where(eq(supportTickets.id, ticketId)).for("update");
    const now = new Date();
    const set: Partial<typeof supportTickets.$inferInsert> = { updatedAt: now };
    if (change.assignTo !== undefined) set.assignedTo = change.assignTo;
    if (change.priority) set.priority = change.priority;
    if (change.category) set.category = change.category;
    if (change.status) {
      set.status = change.status;
      set.resolvedAt = change.status === "resolved" ? now : null;
    }
    if (change.escalated !== undefined) set.escalated = change.escalated;
    await tx.update(supportTickets).set(set).where(eq(supportTickets.id, ticketId));
    if (change.assignTo && change.assignTo !== actor.id) await notify({ userId: change.assignTo, type: "support.assigned", title: `Ticket assigned to you: ${before.subject}`, body: "Open it in the support inbox.", href: `/admin/support/${ticketId}` }, tx);
    await audit({ actorId: actor.id, actorRole: role, action: "support.ticket_updated", targetType: "ticket", targetId: ticketId, before: { assignedTo: before.assignedTo, priority: before.priority, status: before.status, escalated: before.escalated }, after: change }, tx);
  });
}

export async function supportStats() {
  const [r] = await db
    .select({
      open: sql<number>`count(*) filter (where ${supportTickets.status} in ('open','awaiting_user'))::int`,
      resolved7d: sql<number>`count(*) filter (where ${supportTickets.resolvedAt} > now() - interval '7 days')::int`,
      medianHoursToResolve: sql<number | null>`percentile_cont(0.5) within group (order by extract(epoch from (${supportTickets.resolvedAt} - ${supportTickets.createdAt})) / 3600) filter (where ${supportTickets.resolvedAt} is not null)`,
    })
    .from(supportTickets);
  return r;
}
