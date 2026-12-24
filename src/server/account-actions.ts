"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { users } from "@/db/schema";
import { audit } from "@/lib/audit";
import { assertUser, getCurrentUser } from "@/lib/auth";
import { CATEGORY_KEYS, effectivePrefs, type CategoryKey } from "@/lib/notification-prefs";
import { fail, succeed, toActionError, type ActionResult } from "@/lib/result";
import { parseForm, phoneSchema } from "@/lib/validation";
import { syncVerification } from "@/server/access";
import { removeAvatar, setAvatar } from "@/server/profile-images";
import { assertFeature } from "@/lib/features";


type R = ActionResult<{ redirectTo?: string }> | null;

const contactSchema = z.object({ displayName: z.string().trim().min(2).max(60), phone: phoneSchema });

export async function updateContactAction(_prev: R, formData: FormData): Promise<R> {
  const user = await getCurrentUser();
  if (!user) return fail("Sign in first.");
  const parsed = parseForm(contactSchema, formData);
  if ("fieldErrors" in parsed) return fail(parsed.error, parsed.fieldErrors);
  await db.transaction(async (tx) => {
    // A new number has to be confirmed again: the database clears the old confirmation itself.
    await tx.update(users).set({ displayName: parsed.data.displayName, phone: parsed.data.phone, updatedAt: new Date() }).where(eq(users.id, user.id));
    if (parsed.data.phone !== user.phone) await syncVerification(tx, user.id, { actorId: user.id });
  });
  return succeed(undefined, "Saved.");
}

export async function updatePhoneAction(_prev: R, formData: FormData): Promise<R> {
  try {
    const user = await assertUser();
    const parsed = parseForm(contactSchema.pick({ phone: true }), formData);
    if ("fieldErrors" in parsed) return fail(parsed.error, parsed.fieldErrors);
    const phone = parsed.data.phone;
    if (phone !== user.phone) {
      await db.transaction(async (tx) => {
        await tx.update(users).set({ phone, updatedAt: new Date() }).where(eq(users.id, user.id));
        await syncVerification(tx, user.id, { actorId: user.id });
        await audit({ actorId: user.id, action: "profile.phone_updated", targetType: "user", targetId: user.id }, tx);
      });
    }
    revalidatePath("/profile");
    return succeed(undefined, "Your phone number is saved.");
  } catch (e) {
    return toActionError(e);
  }
}

/**
 * Which notification categories also arrive by email. An unchecked box does not appear in
 * the FormData, so every category is parsed as "on or absent" and the whole set is written:
 * the stored object is always complete and explicit. The queue reads this server-side on
 * every send, so turning a category off here stops mail that is already queued.
 */
const onOff = z.preprocess((v) => v === "on" || v === "true" || v === true, z.boolean());
const emailPrefsSchema = z.object(Object.fromEntries(CATEGORY_KEYS.flatMap((k) => [[k, onOff], [`push_${k}`, onOff]])) as Record<CategoryKey | `push_${CategoryKey}`, typeof onOff>);

export async function updateEmailPrefsAction(_prev: R, formData: FormData): Promise<R> {
  try {
    const user = await assertUser();
    const parsed = parseForm(emailPrefsSchema, formData);
    if ("fieldErrors" in parsed) return fail(parsed.error, parsed.fieldErrors);
    const before = effectivePrefs(user);
    const prefs: Record<string, boolean> = {};
    const push: Record<string, boolean> = {};
    for (const key of CATEGORY_KEYS) {
      prefs[key] = parsed.data[key];
      push[key] = parsed.data[`push_${key}`];
    }
    await db.update(users).set({ emailPrefs: prefs, pushPrefs: push, updatedAt: new Date() }).where(eq(users.id, user.id));
    await audit({ actorId: user.id, actorRole: "user", action: "account.email_prefs", targetType: "user", targetId: user.id, before, after: { email: prefs, push } });
    return succeed(undefined, "Notification preferences saved.");
  } catch (e) {
    return toActionError(e);
  }
}

/** The photo input on these forms. An untouched file input posts a zero-byte File. */
function pickPhoto(formData: FormData): File | null {
  const value = formData.get("photo");
  return value instanceof File && value.size > 0 ? value : null;
}

export async function uploadAvatarAction(_prev: R, formData: FormData): Promise<R> {
  try {
    await assertFeature("uploads");
  } catch (e) {
    return toActionError(e);
  }
  try {
    const user = await assertUser();
    const file = pickPhoto(formData);
    if (!file) return fail("Choose a photo to upload.", { photo: ["Choose a photo"] });
    await setAvatar(user.id, file);
    return succeed(undefined, "Profile photo updated.");
  } catch (e) {
    return toActionError(e);
  }
}

export async function removeAvatarAction(): Promise<R> {
  try {
    const user = await assertUser();
    await removeAvatar(user.id);
    return succeed(undefined, "Profile photo removed.");
  } catch (e) {
    return toActionError(e);
  }
}

const themeSchema = z.enum(["light", "dark", "system"]);

/** Saves the appearance choice to the account so other devices follow it. */
export async function saveThemePreferenceAction(pref: string): Promise<R> {
  try {
    const user = await assertUser();
    const parsed = themeSchema.safeParse(pref);
    if (!parsed.success) return fail("Unknown theme.");
    if (user.themePref !== parsed.data) await db.update(users).set({ themePref: parsed.data, updatedAt: new Date() }).where(eq(users.id, user.id));
    return succeed(undefined);
  } catch (e) {
    return toActionError(e);
  }
}
