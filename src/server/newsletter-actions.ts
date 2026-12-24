"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { assertAdmin, assertUser } from "@/lib/auth";
import type { Block } from "@/lib/newsletter-blocks";
import { fail, succeed, toActionError, type ActionResult } from "@/lib/result";
import { addDays, platformDayStart } from "@/lib/time";
import { adminForm, checkbox, type AdminFormResult } from "./admin-form";
import { saveMedia } from "./media";
import { blockAddress, cancelCampaign, copyCampaign, estimateAudience, pauseCampaign, resumeCampaign, reviewCampaign, saveCampaign, scheduleCampaign, sendTest, setNewsletterConsent, submitCampaign, unblockAddress, unsubscribe } from "./newsletter";
import { saveAutomation, setAutomationStatus } from "./newsletter-automations";
import { setSetting } from "@/lib/settings";
import { audit } from "@/lib/audit";

const blocksJson = z.string().max(300_000).transform((v, ctx) => {
  try {
    const b = JSON.parse(v);
    if (Array.isArray(b)) return b as Block[];
  } catch {}
  ctx.addIssue({ code: "custom", message: "The newsletter content could not be read." });
  return z.NEVER;
});
const content = { subject: z.string().trim().min(3, "Write a subject").max(150), preheader: z.string().trim().max(200).default(""), blocks: blocksJson, audience: z.array(z.string().max(30)).default([]) };
const id = z.string().uuid();
const refresh = () => revalidatePath("/admin/newsletters", "layout");

export async function saveCampaignAction(_p: AdminFormResult, fd: FormData): Promise<AdminFormResult> {
  const isNew = !fd.get("id");
  return adminForm(isNew ? "newsletter.create" : "newsletter.edit", z.object({ id: id.optional(), name: z.string().trim().max(120).default(""), ...content, alsoNotify: checkbox }), fd, async (actor, d) => {
    const c = await saveCampaign(actor, d.id ?? null, d);
    refresh();
    return succeed(isNew ? { redirectTo: `/admin/newsletters/${c.id}` } : {}, "Draft saved.");
  });
}

const step = (perm: Parameters<typeof adminForm>[0], fn: (actor: Parameters<typeof submitCampaign>[0], id: string) => Promise<unknown>, done: string) => (fd: FormData) =>
  adminForm(perm, z.object({ id }), fd, async (actor, d) => {
    await fn(actor, d.id);
    refresh();
    return done;
  });

export async function submitCampaignAction(_p: AdminFormResult, fd: FormData) {
  return step("newsletter.edit", submitCampaign, "Sent for approval.")(fd);
}
export async function pauseCampaignAction(_p: AdminFormResult, fd: FormData) {
  return step("newsletter.send", pauseCampaign, "Paused. Nothing more goes out until you resume.")(fd);
}
export async function resumeCampaignAction(_p: AdminFormResult, fd: FormData) {
  return step("newsletter.send", resumeCampaign, "Running again.")(fd);
}
export async function cancelCampaignAction(_p: AdminFormResult, fd: FormData) {
  return step("newsletter.send", cancelCampaign, "Cancelled.")(fd);
}
export async function testCampaignAction(_p: AdminFormResult, fd: FormData) {
  return step("newsletter.create", sendTest, "Test sent to your own email address.")(fd);
}
export async function sendNowAction(_p: AdminFormResult, fd: FormData) {
  return step("newsletter.send", (a, i) => scheduleCampaign(a, i, null), "On its way. Sending starts within 15 minutes.")(fd);
}
export async function copyCampaignAction(_p: AdminFormResult, fd: FormData): Promise<AdminFormResult> {
  return adminForm("newsletter.create", z.object({ id }), fd, async (actor, d) => {
    const c = await copyCampaign(actor, d.id);
    refresh();
    return succeed({ redirectTo: `/admin/newsletters/${c.id}` }, "Copied to a new draft.");
  });
}

export async function reviewCampaignAction(_p: AdminFormResult, fd: FormData): Promise<AdminFormResult> {
  return adminForm("newsletter.approve", z.object({ id, outcome: z.enum(["approve", "return"]), note: z.string().trim().max(300).default("") }), fd, async (actor, d) => {
    await reviewCampaign(actor, d.id, d.outcome === "approve", d.note);
    refresh();
    return d.outcome === "approve" ? "Approved." : "Returned to the writer.";
  });
}

/** The time on the form is Lagos time, whatever the staff member's own clock says. */
export async function scheduleCampaignAction(_p: AdminFormResult, fd: FormData): Promise<AdminFormResult> {
  return adminForm("newsletter.schedule", z.object({ id, at: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, "Choose a day and time") }), fd, async (actor, d) => {
    const [day, time] = d.at.split("T");
    const [h, m] = time.split(":").map(Number);
    await scheduleCampaign(actor, d.id, new Date(addDays(platformDayStart(day), 0).getTime() + (h * 60 + m) * 60_000));
    refresh();
    return "Scheduled. It goes out by itself.";
  });
}

export async function audienceCountAction(segments: string[]): Promise<ActionResult<{ matching: number; willReceive: number; optIn: boolean }>> {
  try {
    await assertAdmin("newsletter.view");
    return succeed(await estimateAudience(segments.slice(0, 10)));
  } catch (e) {
    return toActionError(e);
  }
}

export async function newsletterImageAction(fd: FormData): Promise<ActionResult<{ id: string; url: string }>> {
  try {
    const user = await assertAdmin(["newsletter.create", "newsletter.edit"]);
    const file = fd.get("file");
    if (!(file instanceof File)) return fail("Choose a picture.");
    return succeed(await saveMedia(user.id, "newsletter", file, String(fd.get("alt") ?? "")));
  } catch (e) {
    return toActionError(e);
  }
}

export async function saveAutomationAction(_p: AdminFormResult, fd: FormData): Promise<AdminFormResult> {
  const n = z.preprocess((v) => (v === "" || v === undefined ? undefined : v), z.coerce.number().int().optional());
  return adminForm("newsletter.edit", z.object({ key: z.string().max(30), ...content, hour: n, weekday: n, day: n }), fd, async (actor, d) => {
    const r = await saveAutomation(actor, d.key, { subject: d.subject, preheader: d.preheader, blocks: d.blocks, audience: d.audience, config: { ...(d.hour !== undefined ? { hour: d.hour } : {}), ...(d.weekday !== undefined ? { weekday: d.weekday } : {}), ...(d.day !== undefined ? { day: d.day } : {}) } });
    refresh();
    return r.paused ? "Saved. It is paused until someone approves the new version." : "Saved.";
  });
}

export async function automationStatusAction(_p: AdminFormResult, fd: FormData): Promise<AdminFormResult> {
  return adminForm("newsletter.approve", z.object({ key: z.string().max(30), status: z.enum(["off", "active", "paused"]) }), fd, async (actor, d) => {
    await setAutomationStatus(actor, d.key, d.status);
    refresh();
    return { off: "Switched off.", active: "Switched on.", paused: "Paused." }[d.status];
  });
}

export async function blockAddressAction(_p: AdminFormResult, fd: FormData): Promise<AdminFormResult> {
  return adminForm("newsletter.audience", z.object({ email: z.string().trim().email("Enter an email address").max(254), note: z.string().trim().max(200).default("Added by staff") }), fd, async (actor, d) => {
    await blockAddress(actor, d.email, d.note || "Added by staff");
    refresh();
    return "No newsletter will go to that address.";
  });
}
export async function unblockAddressAction(_p: AdminFormResult, fd: FormData): Promise<AdminFormResult> {
  return adminForm("newsletter.audience", z.object({ email: z.string().max(254) }), fd, async (actor, d) => {
    await unblockAddress(actor, d.email);
    refresh();
    return "Removed from the list.";
  });
}

const RULES = { "newsletter.require_opt_in": checkbox, "newsletter.require_approval": checkbox, "newsletter.daily_cap": z.coerce.number().int().min(1).max(100_000), "newsletter.per_run": z.coerce.number().int().min(1).max(200) } as const;
/** Sending rules are the Super Admin's: they decide who may be written to and who must approve. */
export async function newsletterRulesAction(_p: AdminFormResult, fd: FormData): Promise<AdminFormResult> {
  return adminForm("settings.manage", z.object({ optIn: RULES["newsletter.require_opt_in"], approval: RULES["newsletter.require_approval"], cap: RULES["newsletter.daily_cap"], perRun: RULES["newsletter.per_run"] }), fd, async (actor, d) => {
    const next = { "newsletter.require_opt_in": d.optIn, "newsletter.require_approval": d.approval, "newsletter.daily_cap": d.cap, "newsletter.per_run": d.perRun } as const;
    for (const [k, v] of Object.entries(next)) await setSetting(k as keyof typeof next, v, actor.id);
    await audit({ actorId: actor.id, actorRole: actor.adminRole ?? undefined, action: "newsletter.rules", targetType: "setting", after: next });
    refresh();
    return "Sending rules saved.";
  });
}

/* ---- Readers ---- */

type Reply = ActionResult<{ redirectTo?: string }> | null;

export async function newsletterChoiceAction(_p: Reply, fd: FormData): Promise<Reply> {
  try {
    const user = await assertUser();
    const on = fd.get("newsletter") === "on";
    await setNewsletterConsent(user.id, on, "account");
    revalidatePath("/settings");
    return succeed(undefined, on ? "You will get our newsletter." : "Newsletter switched off.");
  } catch (e) {
    return toActionError(e);
  }
}

export async function unsubscribeAction(_p: Reply, fd: FormData): Promise<Reply> {
  try {
    return (await unsubscribe(String(fd.get("token") ?? ""), "email_link")) ? succeed(undefined, "Done. You will not get newsletters any more.") : fail("This link is not valid any more. You can switch newsletters off in your account.");
  } catch (e) {
    return toActionError(e);
  }
}
