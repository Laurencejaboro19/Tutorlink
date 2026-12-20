"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { assertAdmin, assertUser } from "@/lib/auth";
import { fail, succeed, toActionError, type ActionResult } from "@/lib/result";
import { parseForm, uuidSchema } from "@/lib/validation";
import { PRIORITIES, TICKET_CATEGORIES, TICKET_STATUSES, createTicket, staffReply, updateTicket, userReply, type TicketCategory } from "@/server/support";

type R = ActionResult<{ redirectTo?: string }> | null;
const cats = Object.keys(TICKET_CATEGORIES) as [TicketCategory, ...TicketCategory[]];

export async function createTicketAction(_p: R, fd: FormData): Promise<R> {
  try {
    const user = await assertUser();
    const parsed = parseForm(z.object({ subject: z.string().trim().min(3, "Add a short subject").max(140), category: z.enum(cats), body: z.string().trim().min(2, "Tell us what happened").max(4000) }), fd);
    if ("fieldErrors" in parsed) return fail(parsed.error, parsed.fieldErrors);
    const t = await createTicket(user.id, parsed.data);
    return succeed({ redirectTo: `/support/${t.id}` });
  } catch (e) {
    return toActionError(e);
  }
}

export async function userReplyAction(_p: R, fd: FormData): Promise<R> {
  try {
    const user = await assertUser();
    const id = uuidSchema.parse(fd.get("ticketId"));
    await userReply(user.id, id, String(fd.get("body") ?? ""));
    revalidatePath(`/support/${id}`);
    return succeed(undefined, "Sent.");
  } catch (e) {
    return toActionError(e);
  }
}

async function agent() {
  const u = await assertAdmin("support.handle");
  return { id: u.id, adminRole: u.adminRole, permissions: u.permissions };
}

export async function staffReplyAction(_p: R, fd: FormData): Promise<R> {
  try {
    const a = await agent();
    const parsed = parseForm(z.object({ ticketId: uuidSchema, body: z.string().trim().min(2, "Write a reply").max(4000), internal: z.string().optional(), setStatus: z.union([z.literal(""), z.enum(TICKET_STATUSES)]).optional() }), fd);
    if ("fieldErrors" in parsed) return fail(parsed.error, parsed.fieldErrors);
    await staffReply(a, parsed.data.ticketId, parsed.data.body, { internal: !!parsed.data.internal, setStatus: parsed.data.setStatus || undefined });
    revalidatePath(`/admin/support/${parsed.data.ticketId}`);
    return succeed(undefined, parsed.data.internal ? "Note added." : "Reply sent.");
  } catch (e) {
    return toActionError(e);
  }
}

export async function updateTicketAction(_p: R, fd: FormData): Promise<R> {
  try {
    const a = await agent();
    const parsed = parseForm(
      z.object({
        ticketId: uuidSchema,
        assignTo: z.union([z.literal(""), z.literal("none"), uuidSchema]).optional(),
        priority: z.union([z.literal(""), z.enum(PRIORITIES)]).optional(),
        status: z.union([z.literal(""), z.enum(TICKET_STATUSES)]).optional(),
        category: z.union([z.literal(""), z.enum(cats)]).optional(),
        escalated: z.enum(["", "yes", "no"]).optional(),
      }),
      fd,
    );
    if ("fieldErrors" in parsed) return fail(parsed.error, parsed.fieldErrors);
    const d = parsed.data;
    await updateTicket(a, d.ticketId, {
      assignTo: d.assignTo === "none" ? null : d.assignTo || undefined,
      priority: d.priority || undefined,
      status: d.status || undefined,
      category: d.category || undefined,
      escalated: d.escalated === "yes" ? true : d.escalated === "no" ? false : undefined,
    });
    revalidatePath(`/admin/support/${d.ticketId}`);
    return succeed(undefined, "Ticket updated.");
  } catch (e) {
    return toActionError(e);
  }
}
