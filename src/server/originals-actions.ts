"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { PUBLISHING_ROLES } from "@/db/schema";
import { succeed } from "@/lib/result";
import { checkbox, type AdminFormResult } from "@/server/admin-form";
import { addContributor, moveWork, releaseEdition, removeContributor, RIGHTS_BASIS, saveRights, saveWork, setPublishingRole, type RightsBasis } from "@/server/originals";
import { idField, productFields } from "@/server/product-schema";
import type { ProductStatus } from "@/server/products";
import { userForm } from "@/server/user-form";

type R = Promise<AdminFormResult>;
const refresh = () => revalidatePath("/publishing", "layout");

export async function saveWorkAction(_p: AdminFormResult, fd: FormData): R {
  return userForm(z.object({ id: idField.optional(), ...productFields }), fd, async (u, d) => {
    const p = await saveWork(u, d.id ?? null, { ...d, coverAssetId: null });
    refresh();
    return d.id ? "Saved." : succeed({ redirectTo: `/publishing/${p.id}` }, "Draft saved.");
  });
}
export async function moveWorkAction(_p: AdminFormResult, fd: FormData): R {
  return userForm(z.object({ id: idField, to: z.string().max(20), note: z.string().max(1000).default("") }), fd, async (u, d) => {
    await moveWork(u, d.id, d.to as ProductStatus, d.note);
    refresh();
    return "Done.";
  });
}
export async function releaseEditionAction(_p: AdminFormResult, fd: FormData): R {
  return userForm(z.object({ id: idField, notes: z.string().max(500), checked: checkbox }), fd, async (u, d) => {
    await releaseEdition(u, d.id, d.notes, d.checked);
    refresh();
    return "The new edition is out. Earlier buyers have it too.";
  });
}
export async function saveRightsAction(_p: AdminFormResult, fd: FormData): R {
  return userForm(z.object({ id: idField, basis: z.enum(Object.keys(RIGHTS_BASIS) as [RightsBasis]), holder: z.string().max(160).default(""), note: z.string().max(3000).default(""), transferred: checkbox, expiresOn: z.union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/), z.literal("")]).default("") }), fd, async (u, d) => {
    const bad = await saveRights(u, d.id, { ...d, expiresOn: d.expiresOn || null });
    refresh();
    return bad ? `Saved. It cannot be on sale yet: ${bad}` : "Saved. The rights are in order.";
  });
}
export async function addContributorAction(_p: AdminFormResult, fd: FormData): R {
  return userForm(z.object({ id: idField, name: z.string().max(120).default(""), email: z.string().max(200).default(""), role: z.enum(PUBLISHING_ROLES), credited: checkbox, terms: z.string().max(1000).default("") }), fd, async (u, d) => {
    await addContributor(u, d.id, d);
    refresh();
    return "Added.";
  });
}
export async function removeContributorAction(_p: AdminFormResult, fd: FormData): R {
  return userForm(z.object({ id: idField, contributorId: idField }), fd, async (u, d) => {
    await removeContributor(u, d.id, d.contributorId);
    refresh();
    return "Removed.";
  });
}
export async function publishingRoleAction(_p: AdminFormResult, fd: FormData): R {
  return userForm(z.object({ email: z.string().trim().email("Enter the email of their account."), role: z.enum(PUBLISHING_ROLES), on: checkbox }), fd, async (u, d) => {
    await setPublishingRole(u, d.email, d.role, d.on);
    refresh();
    return d.on ? "Added to the team." : "Role removed.";
  });
}
