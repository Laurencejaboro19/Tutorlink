import "server-only";
import { openStored } from "./blob";

const disposition = (name: string, download: boolean) => `${download ? "attachment" : "inline"}; filename="${name.replace(/[^A-Za-z0-9._ -]/g, "_") || "file"}"; filename*=UTF-8''${encodeURIComponent(name)}`;
/** Only inert types are ever stored (see lib/product-files.ts), and the browser is told not to guess another. */
export const fileHeaders = (name: string, type: string, download: boolean): Record<string, string> => ({ "Content-Type": type, "Content-Disposition": disposition(name, download), "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "X-Robots-Tag": "noindex" });

export async function streamFile(f: { storageKey: string; downloadUrl: string | null; contentType: string }, name: string, download: boolean, range: string | null): Promise<Response> {
  const s = await openStored(f.storageKey, f.downloadUrl, range);
  return new Response(s.stream, { status: s.partial ? 206 : 200, headers: { ...fileHeaders(name, f.contentType, download), "Accept-Ranges": "bytes", ...(s.size ? { "Content-Length": String(s.size) } : {}), ...(s.contentRange ? { "Content-Range": s.contentRange } : {}) } });
}
