"use server";

import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { users } from "@/db/schema";
import { audit } from "@/lib/audit";
import { assertUser, getCurrentUser } from "@/lib/auth";
import { CATEGORY_KEYS, effectivePrefs, type CategoryKey } from "@/lib/notification-prefs";
import { fail, succeed, toActionError, type ActionResult } from "@/lib/result";
import { parseForm, phoneSchema } from "@/lib/validation";


type R = ActionResult<{ redirectTo?: string }> | null;

const contactSchema = z.object({ displayName: z.string().trim().min(2).max(60), phone: phoneSchema });

export async function updateContactAction(_prev: R, formData: FormData): Promise<R> {
  const user = await getCurrentUser();
  if (!user) return fail("Sign in first.");
  const parsed = parseForm(contactSchema, formData);
  if ("fieldErrors" in parsed) return fail(parsed.error, parsed.fieldErrors);
  await db.update(users).set({ displayName: parsed.data.displayName, phone: parsed.data.phone, updatedAt: new Date() }).where(eq(users.id, user.id));
  return succeed(undefined, "Saved.");
}

/**
 * Which notification categories also arrive by email. An unchecked box does not appear in
 * the FormData, so every category is parsed as "on or absent" and the whole set is written:
 * the stored object is always complete and explicit. The queue reads this server-side on
 * every send, so turning a category off here stops mail that is already queued.
 */
const onOff = z.preprocess((v) => v === "on" || v === "true" || v === true, z.boolean());
const emailPrefsShape = {
  bookings: onOff,
  payments: onOff,
  account: onOff,
  rewards: onOff,
  messages_admin: onOff,
} satisfies Record<CategoryKey, typeof onOff>;
const emailPrefsSchema = z.object(emailPrefsShape);

export async function updateEmailPrefsAction(_prev: R, formData: FormData): Promise<R> {
  try {
    const user = await assertUser();
    const parsed = parseForm(emailPrefsSchema, formData);
    if ("fieldErrors" in parsed) return fail(parsed.error, parsed.fieldErrors);
    const before = effectivePrefs(user);
    const prefs: Record<string, boolean> = {};
    for (const key of CATEGORY_KEYS) prefs[key] = parsed.data[key];
    await db.update(users).set({ emailPrefs: prefs, updatedAt: new Date() }).where(eq(users.id, user.id));
    await audit({ actorId: user.id, actorRole: "user", action: "account.email_prefs", targetType: "user", targetId: user.id, before, after: prefs });
    return succeed(undefined, "Email preferences saved.");
  } catch (e) {
    return toActionError(e);
  }
}
