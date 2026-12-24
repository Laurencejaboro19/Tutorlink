"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { users } from "@/db/schema";
import { audit } from "@/lib/audit";
import { assertUser, getCurrentSession } from "@/lib/auth";
import { privacyOf } from "@/lib/privacy";
import { fail, succeed, toActionError, type ActionResult } from "@/lib/result";
import { DATE_FORMATS, isTimeZone } from "@/lib/time";
import { parseForm, uuidSchema } from "@/lib/validation";
import { askDeletion, copyOfMyData, endDevice, endOtherDevices, pauseAccount } from "./my-account";

type R = ActionResult<{ redirectTo?: string; copy?: string }> | null;

const onOff = z.preprocess((v) => v === "on", z.boolean());
const password = z.string().min(1, "Enter your password");

/** Only the person's own three choices. Everything else about who sees what stays with the app's rules. */
export async function savePrivacyAction(_p: R, fd: FormData): Promise<R> {
  try {
    const user = await assertUser();
    const parsed = parseForm(z.object({ photo: z.enum(["everyone", "contacts"]), searchEngines: onOff, shareLearning: onOff }), fd);
    if ("fieldErrors" in parsed) return fail(parsed.error, parsed.fieldErrors);
    const before = privacyOf(user);
    // A choice that was not on this person's form stays as it was.
    const privacy = { photo: parsed.data.photo, searchEngines: user.isTutor ? parsed.data.searchEngines : before.searchEngines, shareLearning: user.isStudent ? parsed.data.shareLearning : before.shareLearning };
    await db.update(users).set({ privacy, updatedAt: new Date() }).where(eq(users.id, user.id));
    await audit({ actorId: user.id, action: "account.privacy", targetType: "user", targetId: user.id, before, after: privacy });
    revalidatePath("/settings");
    return succeed(undefined, "Your privacy choices are saved.");
  } catch (e) {
    return toActionError(e);
  }
}

export async function saveRegionAction(_p: R, fd: FormData): Promise<R> {
  try {
    const user = await assertUser();
    const parsed = parseForm(z.object({ timezone: z.string().max(64).refine(isTimeZone, "Choose a time zone from the list"), dateFormat: z.enum(Object.keys(DATE_FORMATS) as [keyof typeof DATE_FORMATS]), timeFormat: z.enum(["24", "12"]) }), fd);
    if ("fieldErrors" in parsed) return fail(parsed.error, parsed.fieldErrors);
    await db.update(users).set({ ...parsed.data, updatedAt: new Date() }).where(eq(users.id, user.id));
    revalidatePath("/", "layout");
    return succeed(undefined, "Saved. Dates and times now follow this.");
  } catch (e) {
    return toActionError(e);
  }
}

async function here() {
  const user = await assertUser();
  return { user, sessionId: (await getCurrentSession())!.session.id };
}

export async function endDeviceAction(_p: R, fd: FormData): Promise<R> {
  try {
    const { user, sessionId } = await here();
    await endDevice(user.id, uuidSchema.parse(fd.get("id")), sessionId);
    revalidatePath("/settings/security");
    return succeed(undefined, "Signed out.");
  } catch (e) {
    return toActionError(e);
  }
}

export async function endOtherDevicesAction(): Promise<R> {
  try {
    const { user, sessionId } = await here();
    const n = await endOtherDevices(user.id, sessionId);
    revalidatePath("/settings/security");
    return succeed(undefined, n ? `Signed out ${n} other ${n === 1 ? "device" : "devices"}.` : "No other device is signed in.");
  } catch (e) {
    return toActionError(e);
  }
}

export async function copyDataAction(_p: R, fd: FormData): Promise<R> {
  try {
    const user = await assertUser();
    const parsed = parseForm(z.object({ password }), fd);
    if ("fieldErrors" in parsed) return fail(parsed.error, parsed.fieldErrors);
    return succeed({ copy: JSON.stringify(await copyOfMyData(user, parsed.data.password), null, 2) }, "Your copy is downloading.");
  } catch (e) {
    return toActionError(e);
  }
}

export async function pauseAccountAction(_p: R, fd: FormData): Promise<R> {
  try {
    const user = await assertUser();
    const parsed = parseForm(z.object({ password }), fd);
    if ("fieldErrors" in parsed) return fail(parsed.error, parsed.fieldErrors);
    await pauseAccount(user, parsed.data.password);
    return succeed({ redirectTo: "/login?left=paused" });
  } catch (e) {
    return toActionError(e);
  }
}

export async function deleteAccountAction(_p: R, fd: FormData): Promise<R> {
  try {
    const user = await assertUser();
    const parsed = parseForm(z.object({ password, confirm: z.string().trim(), understood: z.literal("on", { error: "Tick the box to show you have read this" }) }), fd);
    if ("fieldErrors" in parsed) return fail(parsed.error, parsed.fieldErrors);
    await askDeletion(user, parsed.data.password, parsed.data.confirm);
    return succeed({ redirectTo: "/login?left=deleted" });
  } catch (e) {
    return toActionError(e);
  }
}
