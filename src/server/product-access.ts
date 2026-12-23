import "server-only";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { products } from "@/db/schema";
import type { FileKind } from "@/lib/product-files";
import { DomainError } from "@/lib/result";
import type { AdminActor } from "./admin";
import { workForFiles } from "./originals";
import { assertFilesOpen, type Product } from "./products";

/** One gate for changing a product's files, whichever shelf it is on. */
export async function productForFiles(actor: AdminActor, productId: string, kind: FileKind): Promise<Product> {
  const p = /^[0-9a-f-]{36}$/i.test(productId) ? await db.query.products.findFirst({ where: eq(products.id, productId), columns: { origin: true } }) : null;
  if (!p) throw new DomainError("Product not found.");
  return p.origin === "original" ? workForFiles(actor, productId, kind) : assertFilesOpen(actor.id, productId);
}
