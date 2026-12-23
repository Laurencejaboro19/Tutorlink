import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { DomainError } from "@/lib/result";
import { libraryLink, logDownload, ownedFile } from "@/server/product-files";

export const dynamic = "force-dynamic";

/** Checks the purchase again, notes the download and hands over a link that soon stops working. */
export async function GET(req: Request, ctx: RouteContext<"/library/[orderId]/get/[fileId]">) {
  const { orderId, fileId } = await ctx.params;
  const url = new URL(req.url);
  const user = await getCurrentUser();
  if (!user) return NextResponse.redirect(new URL(`/login?next=/library/${orderId}`, url));
  if (![orderId, fileId].every((x) => /^[0-9a-f-]{36}$/i.test(x)) || !(await ownedFile(user.id, orderId, fileId))) return new Response("Not found", { status: 404 });
  const how = url.searchParams.get("how") === "download" ? "download" : "open";
  try {
    await logDownload(user.id, orderId, fileId, how);
  } catch (e) {
    return new Response(e instanceof DomainError ? e.message : "Please try again.", { status: 429 });
  }
  return NextResponse.redirect(new URL(libraryLink(user.id, orderId, fileId, how), url), { status: 303, headers: { "Cache-Control": "no-store" } });
}
