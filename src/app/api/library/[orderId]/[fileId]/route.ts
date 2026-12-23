import { getCurrentUser } from "@/lib/auth";
import { getDocument } from "@/lib/blob";
import { FILE_TYPES } from "@/lib/product-files";
import { fileHeaders, streamFile } from "@/lib/stream-response";
import { buyerName, libraryLinkValid, ownedFile, watermarkPdf } from "@/server/product-files";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** A bought file. Needs the buyer's own session and a link made for them that has not run out. PDFs are stamped with their name. */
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
  if (f.contentType !== "application/pdf") return streamFile(f, name, how === "download", req.headers.get("range"));
  try {
    const { bytes } = await getDocument(f.storageKey, f.downloadUrl);
    const stamped = await watermarkPdf(bytes, await buyerName(user.id), order.reference);
    // Streamed in pieces, because a function may not return a large body in one block.
    let at = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(c) {
        if (at >= stamped.length) return c.close();
        c.enqueue(stamped.subarray(at, (at += 256 * 1024)));
      },
    });
    return new Response(body, { headers: { ...fileHeaders(name, f.contentType, how === "download"), "Content-Length": String(stamped.length) } });
  } catch (e) {
    console.error("library pdf", fileId, e instanceof Error ? e.message : e);
    return new Response("This file could not be opened. Please try again, or report a problem from My Library.", { status: 500 });
  }
}
