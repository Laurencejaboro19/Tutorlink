import "server-only";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { products } from "@/db/schema";
import type { FileKind } from "@/lib/product-files";
import { DomainError } from "@/lib/result";
import type { AdminActor } from "./admin";
import { canEditWork, capabilities, workForFiles } from "./originals";
import { assertFilesOpen, sellerState, type Product } from "./products";

/** Who may change copies, delivery cost and how it is sent. Works while it is on sale, without a new review. */
export async function productForDelivery(actor: AdminActor, id: string): Promise<Product> {
  const p = /^[0-9a-f-]{36}$/i.test(id) ? await db.query.products.findFirst({ where: eq(products.id, id) }) : null;
  if (!p || p.status === "removed" || p.status === "archived") throw new DomainError("Product not found.");
  if (p.origin === "tutor") {
    if (p.sellerId !== actor.id) throw new DomainError("Product not found.");
    const s = await sellerState(actor.id);
    if (!s.canSell) throw new DomainError(s.reason!, "seller_locked");
    return p;
  }
  const c = await capabilities(actor);
  if (!c.manage && (p.liveVersion || !(await canEditWork(actor, p, c)))) throw new DomainError("This work is not open for you to change right now.");
  return p;
}

/** One gate for changing a product's files, whichever shelf it is on. */
export async function productForFiles(actor: AdminActor, productId: string, kind: FileKind): Promise<Product> {
  const p = /^[0-9a-f-]{36}$/i.test(productId) ? await db.query.products.findFirst({ where: eq(products.id, productId), columns: { origin: true } }) : null;
  if (!p) throw new DomainError("Product not found.");
  return p.origin === "original" ? workForFiles(actor, productId, kind) : assertFilesOpen(actor.id, productId);
}
