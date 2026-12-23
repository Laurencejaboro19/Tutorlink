"use server";

import { z } from "zod";
import { fail, succeed } from "@/lib/result";
import { moneySchema, uuidSchema } from "@/lib/validation";
import { adminForm, checkbox, dayString, optionalInt, type AdminFormResult as R } from "./admin-form";
import { OPTION_KEYS, staffPublish, staffSaveChallenge } from "./challenges";
import * as admin from "./engagement-admin";
import { saveRewardItem, settleRedemption } from "./rewards";

const LEVEL = z.enum(["primary", "junior_secondary", "senior_secondary", "tertiary", "adult"], { error: "Choose a level" });
const DIFFICULTY = z.enum(["easy", "medium", "hard"]);
const note = z.string().trim().min(5, "Write a short note").max(500);

const questionSchema = z.object({
  prompt: z.string().trim().min(3, "Enter the question").max(2000),
  options: z.array(z.object({ key: z.enum(OPTION_KEYS), text: z.string().trim().min(1, "Option text is required").max(500) })).min(2).max(6),
  correctKey: z.enum(OPTION_KEYS),
  explanation: z.string().trim().max(2000).optional().or(z.literal("")),
  points: z.coerce.number().int().min(1).max(50),
});

export async function staffChallengeAction(_p: R, fd: FormData): Promise<R> {
  const schema = z.object({
    id: uuidSchema.optional().or(z.literal("")),
    title: z.string().trim().min(4, "Give the challenge a title (4+ characters)").max(140),
    description: z.string().trim().max(2000).optional().or(z.literal("")),
    category: z.string().trim().min(2, "Choose a category").max(60),
    subjectId: optionalInt,
    level: z.enum(["", "primary", "junior_secondary", "senior_secondary", "tertiary", "adult", "postgraduate", "professional"]).optional(),
    difficulty: DIFFICULTY,
    examId: optionalInt,
    scheduledFor: dayString,
    timeLimitSeconds: z.coerce.number().int().min(30).max(86_400),
    maxAttempts: z.coerce.number().int().min(1).max(10),
    questionsJson: z.string().min(2, "Add at least one question"),
    intent: z.enum(["save", "submit"]).optional(),
  });
  return adminForm("challenges.manage", schema, fd, async (a, d) => {
    let raw: unknown;
    try {
      raw = JSON.parse(d.questionsJson);
    } catch {
      return fail("Questions could not be read. Reload the page and try again.");
    }
    const qs = z.array(questionSchema).min(1, "Add at least one question").max(50).safeParse(raw);
    if (!qs.success) return fail(qs.error.issues[0]?.message ?? "Check your questions");
    const row = await staffSaveChallenge(a, d.id || null, { ...d, level: d.level ? d.level : null, questions: qs.data.map((q) => ({ ...q, explanation: q.explanation || null })) });
    if (d.intent === "submit") await staffPublish(a, row.id);
    return succeed({ redirectTo: `/admin/challenges/${row.id}` }, d.intent === "submit" ? "Published. It opens at midnight on its day." : "Draft saved.");
  });
}

export async function staffPublishAction(_p: R, fd: FormData): Promise<R> {
  return adminForm("challenges.manage", z.object({ id: uuidSchema }), fd, async (a, d) => {
    await staffPublish(a, d.id);
    return "Published. It opens at midnight on its day.";
  });
}

export async function milestoneAction(_p: R, fd: FormData): Promise<R> {
  return adminForm("engagement.manage", z.object({ days: z.coerce.number().int(), title: z.string().trim().min(2, "Enter a title").max(60), rewardNgn: moneySchema, protectionTokens: z.coerce.number().int().min(0).max(5), badgeKey: z.string().max(40).optional(), active: checkbox, isNew: checkbox }), fd, async (a, d) => {
    await admin.saveMilestone(a, { ...d, badgeKey: d.badgeKey || null });
    return "Milestone saved.";
  });
}

export async function badgeAction(_p: R, fd: FormData): Promise<R> {
  return adminForm("engagement.manage", z.object({ key: z.string().max(40).optional(), name: z.string().trim().min(2, "Enter a name").max(60), description: z.string().trim().min(4, "Describe the badge").max(200), icon: z.string(), tone: z.string(), active: checkbox }), fd, async (a, d) => {
    await admin.saveBadge(a, { ...d, key: d.key || null });
    return "Badge saved.";
  });
}

export async function rewardItemAction(_p: R, fd: FormData): Promise<R> {
  const schema = z.object({ id: uuidSchema.optional().or(z.literal("")), kind: z.enum(["game", "protection", "resource", "opportunity"]), name: z.string().trim().min(3, "Enter a name").max(80), description: z.string().trim().min(5, "Describe the reward").max(400), costNgn: moneySchema, game: z.string().max(30).optional(), url: z.string().trim().max(500).optional(), perUserLimit: z.coerce.number().int().min(1).max(100), stock: optionalInt, active: checkbox });
  return adminForm("engagement.manage", schema, fd, async (a, d) => {
    await saveRewardItem(a, { ...d, id: d.id || null });
    return "Reward saved.";
  });
}

export async function redemptionAction(_p: R, fd: FormData): Promise<R> {
  return adminForm("engagement.manage", z.object({ id: uuidSchema, outcome: z.enum(["fulfilled", "refunded"]), note }), fd, async (a, d) => {
    await settleRedemption(a, d.id, d.outcome, d.note);
    return d.outcome === "fulfilled" ? "Marked as done. The student has been told." : "Credits returned.";
  });
}

export async function tokensAction(_p: R, fd: FormData): Promise<R> {
  return adminForm("engagement.manage", z.object({ userId: uuidSchema, change: z.coerce.number().int(), note }), fd, async (a, d) => {
    const n = await admin.adjustTokens(a, d.userId, d.change, d.note);
    return n > 0 ? `${n} token${n > 1 ? "s" : ""} added.` : `${-n} token${n < -1 ? "s" : ""} removed.`;
  });
}

export async function giveBadgeAction(_p: R, fd: FormData): Promise<R> {
  return adminForm("engagement.manage", z.object({ userId: uuidSchema, badgeKey: z.string().min(1, "Choose a badge").max(40) }), fd, async (a, d) => {
    await admin.giveBadge(a, d.userId, d.badgeKey);
    return "Badge given.";
  });
}

export async function removeDayAction(_p: R, fd: FormData): Promise<R> {
  return adminForm("engagement.manage", z.object({ userId: uuidSchema, day: dayString, note }), fd, async (a, d) => {
    await admin.removeActivityDay(a, d.userId, d.day, d.note);
    return "Day removed and the streak recounted.";
  });
}

export async function engagementSettingAction(_p: R, fd: FormData): Promise<R> {
  return adminForm("engagement.manage", z.object({ key: z.string().max(80), value: z.string().max(40).optional() }), fd, async (a, d) => {
    await admin.saveEngagementSetting(a, d.key, d.value ?? "false");
    return "Saved.";
  });
}

export async function entitlementAction(_p: R, fd: FormData): Promise<R> {
  return adminForm("plans.configure", z.object({ planCode: z.enum(["free", "premium", "premium_plus"]), feature: z.enum(["challenge.create", "marketplace.sell"]), allowed: checkbox, monthlyLimit: optionalInt }), fd, async (a, d) => {
    await admin.saveEntitlement(a, d);
    return "Plan rule saved.";
  });
}

export async function approvedActivityAction(_p: R, fd: FormData): Promise<R> {
  return adminForm("engagement.manage", z.object({ title: z.string().trim().min(4, "Enter a title").max(140), code: z.string().trim().min(6, "At least 6 characters").max(30), opensOn: dayString, closesOn: dayString }), fd, async (a, d) => {
    await admin.createApprovedActivity(a, d);
    return "Activity approved. Share the code with the people taking part.";
  });
}

export async function approvedActivityToggleAction(_p: R, fd: FormData): Promise<R> {
  return adminForm("engagement.manage", z.object({ id: uuidSchema, active: checkbox }), fd, async (a, d) => {
    await admin.setApprovedActivity(a, d.id, d.active);
    return d.active ? "Turned on." : "Turned off.";
  });
}

export async function bankQuestionAction(_p: R, fd: FormData): Promise<R> {
  const text = z.string().trim().min(1, "Fill in all four options").max(300);
  const schema = z.object({ level: LEVEL, topic: z.string().trim().min(2, "Enter a topic").max(40), difficulty: DIFFICULTY, prompt: z.string().trim().min(5, "Enter the question").max(1000), a: text, b: text, c: text, d: text, correctKey: z.enum(["A", "B", "C", "D"], { error: "Choose the right answer" }), explanation: z.string().trim().max(1000).optional() });
  return adminForm("engagement.manage", schema, fd, async (actor, v) => {
    await admin.addBankQuestion(actor, { level: v.level, topic: v.topic, difficulty: v.difficulty, question: { prompt: v.prompt, options: [v.a, v.b, v.c, v.d].map((t, i) => ({ key: "ABCD"[i], text: t })), correctKey: v.correctKey, explanation: v.explanation || null, points: 10 } });
    return "Question added.";
  });
}

export async function bankToggleAction(_p: R, fd: FormData): Promise<R> {
  return adminForm("engagement.manage", z.object({ id: uuidSchema, active: checkbox }), fd, async (a, d) => {
    await admin.setBankQuestion(a, d.id, d.active);
    return d.active ? "Back in use." : "Out of use.";
  });
}
