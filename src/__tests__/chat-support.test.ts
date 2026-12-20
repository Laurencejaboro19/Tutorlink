import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { createUser, firstSubjects, futureAt, truncateAll } from "./setup";

const { db } = await import("@/db");
const schema = await import("@/db/schema");
const chat = await import("@/server/chat");
const support = await import("@/server/support");
const { createBooking, quoteBooking } = await import("@/server/bookings");
const { addWard } = await import("@/server/learners");

async function tutorWithPackage(price = "10000.00") {
  const tutor = await createUser({ roles: ["tutor"] });
  const [subjectId] = await firstSubjects(1);
  await db.insert(schema.tutorAvailability).values([0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ tutorId: tutor.id, weekday, startMinute: 0, endMinute: 1440, format: "hybrid" as const })));
  const [pkg] = await db
    .insert(schema.packages)
    .values({ tutorId: tutor.id, title: "WAEC Maths", description: "Four focused sessions on past questions and exam technique for senior students.", subjectId, level: "senior_secondary", format: "online", priceNgn: price, durationMinutes: 60, sessionsCount: 1, status: "published", publishedAt: new Date() })
    .returning();
  return { tutor, pkg };
}

beforeEach(truncateAll);

describe("chat", () => {
  it("only the two participants can read a conversation; contact details are flagged", async () => {
    const { tutor } = await tutorWithPackage();
    const student = await createUser({ roles: ["student"] });
    const stranger = await createUser({ roles: ["student"] });
    const id = await chat.openConversation(student.id, tutor.id, null);
    expect(await chat.openConversation(student.id, tutor.id, null)).toBe(id);
    await chat.sendMessage(student.id, id, "Hello, are you free on Saturdays?");
    const m = await chat.sendMessage(tutor.id, id, "Yes. Call me on 0803 123 4567");
    expect(m.flaggedContact).toBe(true);
    await expect(chat.conversationView(stranger.id, id)).rejects.toThrow(/not found/);
    await expect(chat.sendMessage(stranger.id, id, "hi")).rejects.toThrow(/not found/);
    expect((await chat.listConversations(student.id))[0].unread).toBe(1);
    expect((await chat.listConversations(tutor.id))[0].unread).toBe(0);
    const v = await chat.conversationView(student.id, id);
    expect(v.messages.map((x) => x.body)).toHaveLength(2);
    expect((await chat.listConversations(student.id))[0].unread).toBe(0);
  });

  it("a guardian talks to the tutor about a ward; nobody can open a thread for someone else's ward", async () => {
    const { tutor } = await tutorWithPackage();
    const parent = await createUser({ roles: ["student"] });
    const other = await createUser({ roles: ["student"] });
    const ward = await addWard(parent.id, { fullName: "Kid One", relationship: "parent" });
    const id = await chat.openConversation(parent.id, tutor.id, ward);
    expect((await chat.conversationView(tutor.id, id)).conversation.learnerName).toBe("Kid One");
    await expect(chat.openConversation(other.id, tutor.id, ward)).rejects.toThrow(/not a guardian/);
  });

  it("blocking stops messages and withdraws pending offers", async () => {
    const { tutor, pkg } = await tutorWithPackage();
    const student = await createUser({ roles: ["student"] });
    const id = await chat.openConversation(student.id, tutor.id, null);
    const o = await chat.makeOffer(student.id, id, { packageId: pkg.id, amountNgn: 8000 });
    await chat.setBlocked(tutor.id, id, true);
    await expect(chat.sendMessage(student.id, id, "hello?")).rejects.toThrow(/blocked/);
    await expect(chat.setBlocked(student.id, id, false)).rejects.toThrow(/Only the person/);
    const [row] = await db.select().from(schema.priceOffers).where(eq(schema.priceOffers.id, o.id));
    expect(row.status).toBe("withdrawn");
  });

  it("offer state machine: counter, accept, then book once at the agreed price", async () => {
    const { tutor, pkg } = await tutorWithPackage("10000.00");
    const student = await createUser({ roles: ["student"] });
    const id = await chat.openConversation(student.id, tutor.id, null);
    await expect(chat.makeOffer(student.id, id, { packageId: pkg.id, amountNgn: 12000 })).rejects.toThrow(/above the advertised/);
    const first = await chat.makeOffer(student.id, id, { packageId: pkg.id, amountNgn: 7000 });
    await expect(chat.makeOffer(student.id, id, { packageId: pkg.id, amountNgn: 7500 })).rejects.toThrow(/already have an offer/);
    await expect(chat.respondToOffer(student.id, first.id, "accept")).rejects.toThrow(/own offer/);
    const counter = await chat.makeOffer(tutor.id, id, { packageId: pkg.id, amountNgn: 8500, note: "Lowest I can go" });
    const [old] = await db.select().from(schema.priceOffers).where(eq(schema.priceOffers.id, first.id));
    expect(old.status).toBe("countered");
    expect(counter.counterOfId).toBe(first.id);
    await chat.respondToOffer(student.id, counter.id, "accept");
    await expect(chat.respondToOffer(tutor.id, counter.id, "withdraw")).rejects.toThrow(/already accepted/);

    // The advertised price is untouched; the agreement applies only to this client.
    const [p] = await db.select().from(schema.packages).where(eq(schema.packages.id, pkg.id));
    expect(p.priceNgn).toBe("10000.00");
    const stranger = await createUser({ roles: ["student"] });
    await expect(quoteBooking({ packageId: pkg.id, studentId: stranger.id, useCredits: false, agreementId: counter.id })).rejects.toThrow(/cannot be used/);

    const q = await quoteBooking({ packageId: pkg.id, studentId: student.id, useCredits: false, agreementId: counter.id });
    expect(q.price).toBe("8500.00");
    const { booking } = await createBooking({ studentId: student.id, packageId: pkg.id, startsAt: futureAt(10, 3), format: "online", useCredits: false, agreementId: counter.id });
    expect(booking.priceNgn).toBe("8500.00");
    expect(booking.agreementId).toBe(counter.id);
    await expect(createBooking({ studentId: student.id, packageId: pkg.id, startsAt: futureAt(14, 3), format: "online", useCredits: false, agreementId: counter.id })).rejects.toThrow(/already been used/);
  });

  it("offers expire, and admins can only open a conversation after a report", async () => {
    const { tutor, pkg } = await tutorWithPackage();
    const student = await createUser({ roles: ["student"] });
    const mod = await createUser({ adminRole: "moderator" });
    const support = await createUser({ adminRole: "support" });
    const id = await chat.openConversation(student.id, tutor.id, null);
    const o = await chat.makeOffer(student.id, id, { packageId: pkg.id, amountNgn: 9000 });
    await db.update(schema.priceOffers).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(schema.priceOffers.id, o.id));
    expect(await chat.expireStaleOffers()).toBe(1);
    await expect(chat.respondToOffer(tutor.id, o.id, "accept")).rejects.toThrow(/already expired/);

    const msg = await chat.sendMessage(tutor.id, id, "Pay into my account 0123456789 instead");
    await expect(chat.investigateConversation({ id: mod.id, adminRole: "moderator" }, id)).rejects.toThrow(/after a participant reports/);
    await chat.reportMessage(student.id, msg.id, "off_platform_payment", "asked me to pay outside");
    await expect(chat.investigateConversation({ id: support.id, adminRole: "support" }, id)).rejects.toThrow();
    const inv = await chat.investigateConversation({ id: mod.id, adminRole: "moderator" }, id);
    expect(inv.reportedIds.has(msg.id)).toBe(true);
    const audits = await db.select().from(schema.auditLogs).where(eq(schema.auditLogs.action, "chat.investigated"));
    expect(audits).toHaveLength(1);
  });
});

describe("support inbox", () => {
  it("users see replies but never internal notes; escalation limits who can see a ticket", async () => {
    const user = await createUser({ roles: ["student"] });
    const agent = await createUser({ adminRole: "support" });
    const agent2 = await createUser({ adminRole: "support" });
    const boss = await createUser({ adminRole: "super" });
    const t = await support.createTicket(user.id, { subject: "Charged twice", category: "payment", body: "I was charged twice for one booking." });
    const A = { id: agent.id, adminRole: "support" as const };
    await support.staffReply(A, t.id, "Checking with finance", { internal: true });
    await support.staffReply(A, t.id, "We are looking into it.", { internal: false });
    const mine = await support.ticketForUser(user.id, t.id);
    expect(mine.messages.map((m) => m.body)).toEqual(["I was charged twice for one booking.", "We are looking into it."]);
    expect(mine.ticket.status).toBe("awaiting_user");
    expect(mine.ticket.assignedTo).toBe(agent.id);
    await support.userReply(user.id, t.id, "Thanks, still waiting");
    expect((await support.ticketForUser(user.id, t.id)).ticket.status).toBe("open");

    await support.updateTicket(A, t.id, { escalated: true, assignTo: boss.id });
    await expect(support.staffTicket({ id: agent2.id, adminRole: "support" }, t.id)).rejects.toThrow(/escalated/);
    await expect(support.updateTicket(A, t.id, { escalated: false })).rejects.toThrow(/senior admin/);
    await expect(support.staffTicket({ id: boss.id, adminRole: "super" }, t.id)).resolves.toBeTruthy();
    const other = await createUser({ roles: ["student"] });
    await expect(support.ticketForUser(other.id, t.id)).rejects.toThrow(/not found/);
    await expect(support.supportInbox({ id: user.id, adminRole: "finance" }, {})).rejects.toThrow();
  });
});
