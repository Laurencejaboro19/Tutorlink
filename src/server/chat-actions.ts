"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { assertUser } from "@/lib/auth";
import { fail, succeed, toActionError, type ActionResult } from "@/lib/result";
import { parseForm, uuidSchema } from "@/lib/validation";
import { MESSAGE_REPORT_REASONS, conversationView, makeOffer, openConversation, reportMessage, respondToOffer, sendMessage, setBlocked, setTyping } from "@/server/chat";

type R = ActionResult<{ redirectTo?: string }> | null;

export async function openConversationAction(_p: R, fd: FormData): Promise<R> {
  let id: string;
  try {
    const user = await assertUser();
    const tutorId = uuidSchema.parse(fd.get("tutorId"));
    const learnerRaw = String(fd.get("learnerId") ?? "");
    id = await openConversation(user.id, tutorId, learnerRaw ? uuidSchema.parse(learnerRaw) : null);
  } catch (e) {
    return toActionError(e);
  }
  redirect(`/messages/${id}`);
}

export type ChatView = Awaited<ReturnType<typeof conversationView>>;

export async function pollConversationAction(conversationId: string, after: string | null): Promise<ActionResult<ChatView>> {
  try {
    const user = await assertUser();
    const since = after ? new Date(after) : null;
    return succeed(await conversationView(user.id, uuidSchema.parse(conversationId), since && !Number.isNaN(since.getTime()) ? since : null));
  } catch (e) {
    return toActionError(e);
  }
}

export async function typingAction(conversationId: string): Promise<void> {
  try {
    const user = await assertUser();
    await setTyping(user.id, uuidSchema.parse(conversationId));
  } catch {
    /* typing is best effort */
  }
}

export async function sendMessageAction(fd: FormData): Promise<ActionResult> {
  try {
    const user = await assertUser();
    const file = fd.get("attachment");
    await sendMessage(user.id, uuidSchema.parse(fd.get("conversationId")), String(fd.get("body") ?? ""), file instanceof File && file.size > 0 ? file : null);
    return succeed();
  } catch (e) {
    return toActionError(e);
  }
}

export async function makeOfferAction(_p: R, fd: FormData): Promise<R> {
  try {
    const user = await assertUser();
    const parsed = parseForm(z.object({ conversationId: uuidSchema, packageId: uuidSchema, amountNgn: z.coerce.number().positive("Enter an amount").max(10_000_000), note: z.string().trim().max(300).optional().default("") }), fd);
    if ("fieldErrors" in parsed) return fail(parsed.error, parsed.fieldErrors);
    await makeOffer(user.id, parsed.data.conversationId, parsed.data);
    return succeed(undefined, "Offer sent.");
  } catch (e) {
    return toActionError(e);
  }
}

export async function respondToOfferAction(offerId: string, answer: "accept" | "reject" | "withdraw"): Promise<ActionResult> {
  try {
    const user = await assertUser();
    if (!["accept", "reject", "withdraw"].includes(answer)) return fail("Unknown answer.");
    await respondToOffer(user.id, uuidSchema.parse(offerId), answer);
    return succeed();
  } catch (e) {
    return toActionError(e);
  }
}

export async function setBlockedAction(conversationId: string, blocked: boolean): Promise<ActionResult> {
  try {
    const user = await assertUser();
    await setBlocked(user.id, uuidSchema.parse(conversationId), blocked);
    return succeed();
  } catch (e) {
    return toActionError(e);
  }
}

export async function reportMessageAction(_p: R, fd: FormData): Promise<R> {
  try {
    const user = await assertUser();
    const parsed = parseForm(z.object({ messageId: uuidSchema, reason: z.enum(MESSAGE_REPORT_REASONS), details: z.string().max(1000).optional().default("") }), fd);
    if ("fieldErrors" in parsed) return fail(parsed.error, parsed.fieldErrors);
    await reportMessage(user.id, parsed.data.messageId, parsed.data.reason, parsed.data.details);
    return succeed(undefined, "Thank you. Our safety team will look at it.");
  } catch (e) {
    return toActionError(e);
  }
}
