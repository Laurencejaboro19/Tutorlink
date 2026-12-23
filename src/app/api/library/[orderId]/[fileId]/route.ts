import { getCurrentUser } from "@/lib/auth";
import { getDocument } from "@/lib/blob";
import { markFile, mediaTail } from "@/lib/file-marks";
import { FILE_TYPES } from "@/lib/product-files";
import { fileHeaders, piecesResponse, streamWithTail } from "@/lib/stream-response";
import { buyerMark, libraryLinkValid, ownedFile, watermarkPdf } from "@/server/product-files";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** A bought file, with the buyer's name and order number in it. Needs their own session and a link made for them that has not run out. */
export async function GET(req: Request, ctx: RouteContext<"/api/library/[orderId]/[fileId]">) {
  const { orderId, fileId } = await ctx.params;
  const q = new URL(req.url).searchParams;
  const user = await getCurrentUser();
  const how = q.get("how") === "download" ? "download" : "open";
  if (!user || !libraryLinkValid(user.id, orderId, fileId, how, Number(q.get("until")), q.get("key") ?? "")) return new Response("This link has run out. Open the file again from My Library.", { status: 403, headers: { "Cache-Control": "private, no-store" } });
  const own = await ownedFile(user.id, orderId, fileId);
  if (!own) return new Response("Not found", { status: 404 });
  const { file: f, order } = own;
  const name = `${f.title}.${FILE_TYPES[f.contentType]?.ext ?? "bin"}`;
  const mark = await buyerMark(user.id, order.reference);
  try {
    if (FILE_TYPES[f.contentType]?.group === "media") return await streamWithTail(f, mediaTail(f.contentType, mark), name, how === "download", req.headers.get("range"));
    const { bytes } = await getDocument(f.storageKey, f.downloadUrl);
    return piecesResponse(f.contentType === "application/pdf" ? await watermarkPdf(bytes, mark) : markFile(bytes, f.contentType, mark), fileHeaders(name, f.contentType, how === "download"));
  } catch (e) {
    console.error("library file", fileId, e instanceof Error ? e.message : e);
    return new Response("This file could not be opened. Please try again, or report a problem from My Library.", { status: 500 });
  }
}
