"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { adminForm, checkbox, type AdminFormResult } from "@/server/admin-form";
import { moderateReview, settleIssue, staffRefund } from "@/server/product-orders";
import { idField } from "@/server/product-schema";
import { decideProduct, moderateProduct, saveCategory, settleClaim } from "@/server/products";

type R = Promise<AdminFormResult>;
const refresh = () => revalidatePath("/admin/marketplace", "layout");
const note = z.string().trim().max(1000).default("");

export async function decideProductAction(_p: AdminFormResult, fd: FormData): R {
  return adminForm("marketplace.review", z.object({ id: idField, outcome: z.enum(["approve", "return"]), note }), fd, async (a, d) => {
    await decideProduct(a, d.id, d.outcome === "approve", d.note);
    refresh();
    return d.outcome === "approve" ? "Approved and on sale." : "Sent back to the seller.";
  });
}
export async function moderateProductAction(_p: AdminFormResult, fd: FormData): R {
  return adminForm("marketplace.manage", z.object({ id: idField, to: z.enum(["suspended", "published", "removed"]), note }), fd, async (a, d) => {
    await moderateProduct(a, d.id, d.to, d.note);
    refresh();
    return { suspended: "Suspended. It is off sale; buyers keep it for now.", published: "Back on sale.", removed: "Removed. Nobody can open its files any more." }[d.to];
  });
}
export async function settleIssueAction(_p: AdminFormResult, fd: FormData): R {
  return adminForm("marketplace.manage", z.object({ id: idField, outcome: z.enum(["refund", "decline"]), note }), fd, async (a, d) => {
    await settleIssue(a, d.id, d.outcome === "refund", d.note);
    refresh();
    return d.outcome === "refund" ? "Refund opened. Card payments now wait for finance." : "Closed. The buyer sees your note.";
  });
}
export async function staffRefundAction(_p: AdminFormResult, fd: FormData): R {
  return adminForm("marketplace.manage", z.object({ id: idField, note }), fd, async (a, d) => {
    await staffRefund(a, d.id, d.note);
    refresh();
    return "Refund opened. Card payments now wait for finance.";
  });
}
export async function settleClaimAction(_p: AdminFormResult, fd: FormData): R {
  return adminForm("marketplace.manage", z.object({ id: idField, outcome: z.enum(["uphold", "reject"]), note }), fd, async (a, d) => {
    await settleClaim(a, d.id, d.outcome === "uphold", d.note);
    refresh();
    return d.outcome === "uphold" ? "Upheld. The product is removed." : "Report closed.";
  });
}
export async function saveCategoryAction(_p: AdminFormResult, fd: FormData): R {
  return adminForm("marketplace.manage", z.object({ id: z.preprocess((v) => v || null, z.coerce.number().int().positive().nullable()), name: z.string().trim().min(3, "Give the shelf a name.").max(80), scope: z.enum(["marketplace", "originals"]), sortOrder: z.coerce.number().int().min(0).max(999).default(0), active: checkbox }), fd, async (a, d) => {
    await saveCategory(a, d);
    refresh();
    return "Saved.";
  });
}
export async function moderateReviewAction(_p: AdminFormResult, fd: FormData): R {
  return adminForm("marketplace.manage", z.object({ id: idField, hide: checkbox }), fd, async (a, d) => {
    await moderateReview(a, d.id, d.hide);
    refresh();
    return d.hide ? "Review hidden." : "Review shown again.";
  });
}
