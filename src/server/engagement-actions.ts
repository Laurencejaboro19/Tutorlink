"use server";

import { z } from "zod";
import { assertRole } from "@/lib/auth";
import { assertFeature } from "@/lib/features";
import { fail, succeed, toActionError, type ActionResult } from "@/lib/result";
import { parseForm, uuidSchema } from "@/lib/validation";
import { confirmApprovedActivity, INTERESTS, learningProfile, markCelebrated, saveLearningProfile, saveReminders, setAutoProtect, useProtection as applyProtection } from "./engagement";
import { finishGame, startGame, type DealtRound, type RoundResult } from "./games";
import { subscribePush, unsubscribePush } from "./push";
import { redeemReward } from "./rewards";

type R = ActionResult<{ redirectTo?: string }> | null;
const checkbox = z.preprocess((v) => v === "on" || v === "true" || v === true, z.boolean());

/* Every action here is for the signed-in student only; the id always comes from the session. */

export async function startGameAction(game: string): Promise<ActionResult<DealtRound>> {
  try {
    const user = await assertRole("student");
    await assertFeature("challenges", { isAdmin: !!user.adminRole });
    const p = await learningProfile(user.id);
    return succeed(await startGame(user.id, z.string().max(30).parse(game), p.level));
  } catch (e) {
    return toActionError(e);
  }
}

export async function finishGameAction(sessionId: string, answers: string[]): Promise<ActionResult<RoundResult>> {
  try {
    const user = await assertRole("student");
    const given = z.array(z.string().max(60)).max(50).parse(answers);
    return succeed(await finishGame(user.id, uuidSchema.parse(sessionId), given));
  } catch (e) {
    return toActionError(e);
  }
}

export async function protectStreakAction(_p: R, _fd: FormData): Promise<R> {
  void _fd;
  try {
    const user = await assertRole("student");
    const r = await applyProtection(user.id);
    return succeed(undefined, `Done. Your streak is ${r.streak} days.`);
  } catch (e) {
    return toActionError(e);
  }
}

export async function autoProtectAction(_p: R, fd: FormData): Promise<R> {
  try {
    const user = await assertRole("student");
    const on = fd.get("auto") === "on";
    await setAutoProtect(user.id, on);
    return succeed(undefined, on ? "Tokens will be used by themselves." : "You will use tokens yourself.");
  } catch (e) {
    return toActionError(e);
  }
}

export async function learningProfileAction(_p: R, fd: FormData): Promise<R> {
  try {
    const user = await assertRole("student");
    const parsed = parseForm(
      z.object({
        level: z.enum(["primary", "junior_secondary", "senior_secondary", "tertiary", "adult"], { error: "Choose your level" }),
        interests: z.array(z.enum(INTERESTS)).optional(),
        visibility: z.enum(["name", "alias", "hidden"]),
        alias: z.string().trim().min(3, "At least 3 characters").max(24),
        showAchievements: checkbox,
      }),
      fd,
    );
    if ("fieldErrors" in parsed) return fail(parsed.error, parsed.fieldErrors);
    await saveLearningProfile(user.id, { ...parsed.data, interests: parsed.data.interests ?? [] });
    return succeed(undefined, "Saved.");
  } catch (e) {
    return toActionError(e);
  }
}

export async function remindersAction(_p: R, fd: FormData): Promise<R> {
  try {
    const user = await assertRole("student");
    const parsed = parseForm(z.object({ morning: checkbox, evening: checkbox, morningHour: z.coerce.number().int(), eveningHour: z.coerce.number().int() }), fd);
    if ("fieldErrors" in parsed) return fail(parsed.error, parsed.fieldErrors);
    await saveReminders(user.id, parsed.data);
    return succeed(undefined, "Reminder times saved.");
  } catch (e) {
    return toActionError(e);
  }
}

export async function activityCodeAction(_p: R, fd: FormData): Promise<R> {
  try {
    const user = await assertRole("student");
    const parsed = parseForm(z.object({ code: z.string().trim().min(4, "Enter the code").max(40) }), fd);
    if ("fieldErrors" in parsed) return fail(parsed.error, parsed.fieldErrors);
    const r = await confirmApprovedActivity(user.id, parsed.data.code);
    return succeed(undefined, `“${r.title}” counted. Your streak is ${r.streak}.`);
  } catch (e) {
    return toActionError(e);
  }
}

export async function redeemRewardAction(_p: R, fd: FormData): Promise<R> {
  try {
    const user = await assertRole("student");
    const parsed = parseForm(z.object({ itemId: uuidSchema, key: z.string().min(8).max(40) }), fd);
    if ("fieldErrors" in parsed) return fail(parsed.error, parsed.fieldErrors);
    const r = await redeemReward(user.id, parsed.data.itemId, parsed.data.key);
    return succeed(undefined, r.status === "pending" ? `${r.name}: request sent. Our team will reply here.` : `${r.name} is yours.`);
  } catch (e) {
    return toActionError(e);
  }
}

export async function celebratedAction(): Promise<void> {
  try {
    const user = await assertRole("student");
    await markCelebrated(user.id);
  } catch {
    // Only the animation's "seen" mark. It will simply show once more.
  }
}

/* Push devices belong to any signed-in person, not only students. */
export async function pushSubscribeAction(sub: { endpoint: string; p256dh: string; auth: string; device?: string }): Promise<ActionResult> {
  try {
    const { assertUser } = await import("@/lib/auth");
    const user = await assertUser();
    await subscribePush(user.id, z.object({ endpoint: z.string().max(1000), p256dh: z.string().max(130), auth: z.string().max(70), device: z.string().max(200).optional() }).parse(sub));
    return succeed(undefined, "Notifications are on for this device.");
  } catch (e) {
    return toActionError(e);
  }
}

export async function pushUnsubscribeAction(endpoint: string): Promise<ActionResult> {
  try {
    const { assertUser } = await import("@/lib/auth");
    const user = await assertUser();
    await unsubscribePush(user.id, z.string().max(1000).parse(endpoint));
    return succeed(undefined, "Notifications are off for this device.");
  } catch (e) {
    return toActionError(e);
  }
}
