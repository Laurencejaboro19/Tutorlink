"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";
import { db } from "@/db";
import { getCurrentUser, loadAdminPermissions } from "@/lib/auth";
import type { FileKind } from "@/lib/product-files";
import { fail, succeed, toActionError, type ActionResult } from "@/lib/result";
import { checkbox, type AdminFormResult } from "@/server/admin-form";
import { productForDelivery, productForFiles } from "@/server/product-access";
import { markArrived, markSent, saveDeliveryTerms } from "@/server/deliveries";
import { attachUpload, removeFile } from "@/server/product-files";
import { buyProduct, openIssue, reviewProduct, type IssueKind } from "@/server/product-orders";
import { idField, productFields } from "@/server/product-schema";
import { createProduct, deleteProduct, discardRevision, markRevision, reportCopyright, setCover, setOnSale, submitProduct, updateProduct, withdrawProduct } from "@/server/products";
import { userForm } from "@/server/user-form";

type R = Promise<AdminFormResult>;
const shop = (id: string) => (revalidatePath("/tutor/marketplace"), revalidatePath(`/tutor/marketplace/${id}`), revalidatePath(`/publishing/${id}`));

/* ---- Files: shared by the marketplace and Originals ---- */

export async function attachUploadAction(d: { productId: string; kind: FileKind; title: string; type: string; pathname: string; url: string | null }): Promise<ActionResult> {
  try {
    const u = await getCurrentUser();
    if (!u) return fail("Please sign in.");
    const parsed = z.object({ productId: idField, kind: z.enum(["main", "preview", "rights"]), title: z.string().max(200), type: z.string().max(120), pathname: z.string().max(400), url: z.string().url().max(600).nullable() }).safeParse(d);
    if (!parsed.success) return fail("The upload could not be read. Please try again.");
    const p = await productForFiles({ id: u.id, adminRole: u.adminRole, permissions: u.adminRole ? await loadAdminPermissions(u.id, u.adminRole) : undefined }, d.productId, d.kind);
    const f = await attachUpload({ product: p, userId: u.id, kind: d.kind, title: d.title, type: d.type, pathname: d.pathname, url: d.url });
    await markRevision(p);
    shop(p.id);
    return succeed(undefined, `${f.title} added.`);
  } catch (e) {
    return toActionError(e);
  }
}
export async function removeFileAction(_p: AdminFormResult, fd: FormData): R {
  return userForm(z.object({ productId: idField, fileId: idField, kind: z.enum(["main", "preview", "rights"]) }), fd, async (u, d) => {
    const p = await productForFiles(u, d.productId, d.kind);
    await removeFile(p, d.fileId);
    await markRevision(p);
    shop(p.id);
    return "File removed.";
  });
}
export async function coverAction(_p: AdminFormResult, fd: FormData): R {
  return userForm(z.object({ productId: idField }), fd, async (u, d) => {
    const file = fd.get("file");
    if (!(file instanceof File) || !file.size) return fail("Choose a picture first.");
    const p = await productForFiles(u, d.productId, "preview");
    await setCover(u.id, p, file);
    shop(p.id);
    return "Cover saved.";
  });
}

/* ---- Selling ---- */

export async function saveProductAction(_p: AdminFormResult, fd: FormData): R {
  return userForm(z.object({ id: idField.optional(), notes: z.string().trim().max(500).optional(), ...productFields }), fd, async (u, d) => {
    const input = { ...d, coverAssetId: null };
    if (!d.id) {
      const p = await createProduct(u.id, input);
      revalidatePath("/tutor/marketplace");
      return succeed({ redirectTo: `/tutor/marketplace/${p.id}` }, "Draft saved.");
    }
    const { waiting } = await updateProduct(u.id, d.id, input);
    shop(d.id);
    return waiting ? "Saved. Buyers see the new details once they are approved. The price is already updated." : "Saved.";
  });
}
const one = (fn: (userId: string, id: string) => Promise<unknown>, done: string) => (fd: FormData) =>
  userForm(z.object({ id: idField }), fd, async (u, d) => {
    await fn(u.id, d.id);
    shop(d.id);
    return done;
  });
export async function submitProductAction(_p: AdminFormResult, fd: FormData): R {
  return userForm(z.object({ id: idField, rights: checkbox }), fd, async (u, d) => {
    await submitProduct(u.id, d.id, d.rights);
    shop(d.id);
    return "Sent for review. We will tell you when it is approved.";
  });
}
export async function withdrawProductAction(_p: AdminFormResult, fd: FormData): R {
  return one(withdrawProduct, "Taken back. You can edit it again.")(fd);
}
export async function takeOffSaleAction(_p: AdminFormResult, fd: FormData): R {
  return one((u, id) => setOnSale(u, id, false), "Off sale. People who bought it keep it.")(fd);
}
export async function putOnSaleAction(_p: AdminFormResult, fd: FormData): R {
  return one((u, id) => setOnSale(u, id, true), "On sale again.")(fd);
}
export async function discardRevisionAction(_p: AdminFormResult, fd: FormData): R {
  return one(discardRevision, "Changes dropped.")(fd);
}
export async function deleteProductAction(_p: AdminFormResult, fd: FormData): R {
  return userForm(z.object({ id: idField }), fd, async (u, d) => {
    const how = await deleteProduct(u.id, d.id);
    revalidatePath("/tutor/marketplace");
    return succeed({ redirectTo: "/tutor/marketplace" }, how === "archived" ? "Closed. People who bought it keep it." : "Draft deleted.");
  });
}

/* ---- Buying ---- */

export async function buyAction(_p: AdminFormResult, fd: FormData): R {
  return userForm(z.object({ productId: idField, useCredits: checkbox, terms: checkbox, quantity: z.coerce.number().int().default(1), name: z.string().max(200).default(""), phone: z.string().max(40).default(""), address: z.string().max(600).default(""), state: z.string().max(60).default(""), note: z.string().max(400).default("") }), fd, async (u, d) => {
    if (!d.terms) return fail("Please accept the buying terms first.");
    const { order, payment } = await buyProduct(u.id, d.productId, { useCredits: d.useCredits, quantity: d.quantity, address: { name: d.name, phone: d.phone, address: d.address, state: d.state, note: d.note } });
    return succeed({ redirectTo: payment ? `/pay/${payment.id}` : `/library/${order.id}` });
  });
}
/* ---- Printed orders ---- */

export async function deliveryTermsAction(_p: AdminFormResult, fd: FormData): R {
  return userForm(z.object({ id: idField, stock: z.coerce.number({ message: "Enter how many copies you have." }).int("Enter a whole number."), was: z.preprocess((v) => (v === "" || v === undefined ? null : v), z.coerce.number().int().nullable()), deliveryFeeNgn: z.string().trim().regex(/^\d{0,6}(\.\d{1,2})?$/, "Enter the delivery cost in naira, or 0."), deliveryNote: z.string().max(400).default("") }), fd, async (u, d) => {
    const p = await productForDelivery(u, d.id);
    await db.transaction((tx) => saveDeliveryTerms(tx, p, d));
    shop(p.id);
    return "Saved. Buyers see it now.";
  });
}
export async function markSentAction(_p: AdminFormResult, fd: FormData): R {
  return userForm(z.object({ orderId: idField, courier: z.string().max(400).default("") }), fd, async (u, d) => {
    await markSent(u, d.orderId, d.courier);
    revalidatePath("/tutor/marketplace", "layout");
    revalidatePath("/admin/marketplace", "layout");
    return "Saved. The buyer has been told.";
  });
}
export async function markArrivedAction(_p: AdminFormResult, fd: FormData): R {
  return userForm(z.object({ orderId: idField }), fd, async (u, d) => {
    await markArrived(u.id, d.orderId);
    revalidatePath(`/library/${d.orderId}`);
    return "Thank you. You can write a review now.";
  });
}
export async function reviewProductAction(_p: AdminFormResult, fd: FormData): R {
  return userForm(z.object({ orderId: idField, rating: z.coerce.number().int().min(1, "Choose from 1 to 5 stars.").max(5), comment: z.string().max(1500).default("") }), fd, async (u, d) => {
    await reviewProduct(u.id, d.orderId, d.rating, d.comment);
    revalidatePath(`/library/${d.orderId}`);
    return "Thank you. Your review is on the product page.";
  });
}
export async function openIssueAction(_p: AdminFormResult, fd: FormData): R {
  return userForm(z.object({ orderId: idField, kind: z.string().max(20), message: z.string().max(2000) }), fd, async (u, d) => {
    await openIssue(u.id, d.orderId, d.kind as IssueKind, d.message);
    revalidatePath(`/library/${d.orderId}`);
    return "Sent. We will look at it and reply here.";
  });
}

/** Open to everyone, because the owner of a book may not have an account. */
export async function reportCopyrightAction(_p: AdminFormResult, fd: FormData): R {
  try {
    const u = await getCurrentUser();
    const g = (k: string) => String(fd.get(k) ?? "");
    if (!z.string().uuid().safeParse(g("productId")).success) return fail("Product not found.");
    if (g("truth") !== "on") return fail("Confirm that you own the work or speak for its owner.");
    await reportCopyright(u?.id ?? null, { productId: g("productId"), name: g("name"), email: g("email"), work: g("work"), evidence: g("evidence") }, u?.id ?? (await headers()).get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown");
    return succeed(undefined, "Report received. We will look at it and reply by email.");
  } catch (e) {
    return toActionError(e);
  }
}
