"use server";

import { updateTag } from "next/cache";
import { z } from "zod";
import type { DateRule, Interaction } from "@/lib/moments";
import { succeed } from "@/lib/result";
import { adminForm, checkbox, dayString, type AdminFormResult } from "./admin-form";
import { activateEvent, deleteEvent, MOMENTS_TAG, saveEvent, setEventArt, setEventEnabled } from "./moments";

const text = (max: number) => z.string().trim().max(max).default("");
const int = (min: number, max: number, dflt: number) => z.preprocess((v) => (v === "" || v === undefined ? dflt : v), z.coerce.number().int().min(min).max(max));
const eventSchema = z.object({
  id: z.string().uuid().optional(),
  name: z.string().trim().min(2, "Give the event a name").max(80),
  kind: z.enum(["theme", "announcement"]),
  ruleType: z.enum(["fixed", "easter", "nth", "dates"]),
  month: int(1, 12, 1), day: int(1, 31, 1), offset: int(-60, 60, 0), weekday: int(0, 6, 0), n: int(-1, 4, 1), from: text(10), to: text(10),
  leadDays: int(0, 60, 0), tailDays: int(0, 60, 0), priority: int(0, 100, 50),
  message: z.string().trim().min(3, "Write the message").max(200),
  linkLabel: text(40), linkHref: text(300),
  la: text(7), lb: text(7), lw: text(7), da: text(7), db: text(7), dw: text(7),
  motif: text(20), animation: text(20),
  iType: z.enum(["none", "fact", "quiz", "challenge"]),
  iTitle: text(100), iText: text(500), iQuestion: text(200), o0: text(100), o1: text(100), o2: text(100), o3: text(100), iAnswer: int(0, 3, 0), iExplanation: text(300),
  enabled: checkbox,
});

export async function saveEventAction(_p: AdminFormResult, fd: FormData): Promise<AdminFormResult> {
  return adminForm("moments.manage", eventSchema, fd, async (actor, d) => {
    const rule: DateRule = d.ruleType === "fixed" ? { type: "fixed", month: d.month, day: d.day } : d.ruleType === "easter" ? { type: "easter", offset: d.offset } : d.ruleType === "nth" ? { type: "nth", month: d.month, weekday: d.weekday, n: d.n } : { type: "dates", from: d.from, to: d.to };
    const interaction: Interaction = d.iType === "fact" ? { type: "fact", title: d.iTitle, text: d.iText } : d.iType === "quiz" ? { type: "quiz", question: d.iQuestion, options: [d.o0, d.o1, d.o2, d.o3].filter(Boolean), answer: d.iAnswer, explanation: d.iExplanation } : { type: d.iType };
    const id = await saveEvent(actor, d.id ?? null, { name: d.name, kind: d.kind, rule, leadDays: d.leadDays, tailDays: d.tailDays, message: d.message, linkLabel: d.linkLabel || null, linkHref: d.linkHref || null, palette: { light: { a: d.la, b: d.lb, wash: d.lw }, dark: { a: d.da, b: d.db, wash: d.dw } }, motif: d.motif, animation: d.animation, interaction, priority: d.priority, enabled: d.enabled });
    updateTag(MOMENTS_TAG);
    return succeed(d.id ? {} : { redirectTo: `/admin/moments/${id}` }, "Event saved.");
  });
}

export async function toggleEventAction(_p: AdminFormResult, fd: FormData): Promise<AdminFormResult> {
  return adminForm("moments.manage", z.object({ id: z.string().uuid(), enabled: checkbox }), fd, async (actor, d) => {
    await setEventEnabled(actor, d.id, d.enabled);
    updateTag(MOMENTS_TAG);
    return d.enabled ? "Event switched on. It shows on its dates." : "Event switched off.";
  });
}

export async function activateEventAction(_p: AdminFormResult, fd: FormData): Promise<AdminFormResult> {
  return adminForm("moments.manage", z.object({ id: z.string().uuid(), until: z.union([dayString, z.literal("")]).default("") }), fd, async (actor, d) => {
    await activateEvent(actor, d.id, d.until || null);
    updateTag(MOMENTS_TAG);
    return d.until ? "This theme is on now." : "Back to its normal dates.";
  });
}

export async function deleteEventAction(_p: AdminFormResult, fd: FormData): Promise<AdminFormResult> {
  return adminForm("moments.manage", z.object({ id: z.string().uuid() }), fd, async (actor, d) => {
    await deleteEvent(actor, d.id);
    updateTag(MOMENTS_TAG);
    return succeed({ redirectTo: "/admin/moments" }, "Event deleted.");
  });
}

export async function eventArtAction(_p: AdminFormResult, fd: FormData): Promise<AdminFormResult> {
  return adminForm("moments.manage", z.object({ id: z.string().uuid(), slot: z.enum(["doodle", "hero"]), clear: checkbox }), fd, async (actor, d) => {
    const file = fd.get("file");
    const has = file instanceof File && file.size > 0;
    if (!d.clear && !has) return "Choose a picture first.";
    await setEventArt(actor, d.id, d.slot, d.clear ? null : (file as File));
    updateTag(MOMENTS_TAG);
    return d.clear ? "Picture removed." : "Picture saved.";
  });
}
