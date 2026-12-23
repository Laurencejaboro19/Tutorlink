import "server-only";
import { openStored } from "./blob";

const disposition = (name: string, download: boolean) => `${download ? "attachment" : "inline"}; filename="${name.replace(/[^A-Za-z0-9._ -]/g, "_") || "file"}"; filename*=UTF-8''${encodeURIComponent(name)}`;
/** Only inert types are ever stored (see lib/product-files.ts), and the browser is told not to guess another. */
export const fileHeaders = (name: string, type: string, download: boolean): Record<string, string> => ({ "Content-Type": type, "Content-Disposition": disposition(name, download), "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "X-Robots-Tag": "noindex" });

export async function streamFile(f: { storageKey: string; downloadUrl: string | null; contentType: string }, name: string, download: boolean, range: string | null): Promise<Response> {
  const s = await openStored(f.storageKey, f.downloadUrl, range);
  return new Response(s.stream, { status: s.partial ? 206 : 200, headers: { ...fileHeaders(name, f.contentType, download), "Accept-Ranges": "bytes", ...(s.size ? { "Content-Length": String(s.size) } : {}), ...(s.contentRange ? { "Content-Range": s.contentRange } : {}) } });
}

/** Bytes in memory, sent in pieces, because a function may not return a large body in one block. */
export function piecesResponse(bytes: Uint8Array, headers: Record<string, string>): Response {
  let at = 0;
  const body = new ReadableStream<Uint8Array>({
    pull(c) {
      if (at >= bytes.length) return c.close();
      c.enqueue(bytes.subarray(at, (at += 256 * 1024)));
    },
  });
  return new Response(body, { headers: { ...headers, "Content-Length": String(bytes.length) } });
}

/** One byte range of a file that is `total` long. Null when the header is not one simple range; "bad" when it is past the end. */
export function parseRange(range: string | null, total: number): { start: number; end: number } | null | "bad" {
  const m = /^bytes=(\d*)-(\d*)$/.exec(range ?? "");
  if (!m || (!m[1] && !m[2])) return null;
  const start = m[1] ? Number(m[1]) : Math.max(0, total - Number(m[2]));
  const end = m[1] && m[2] ? Math.min(Number(m[2]), total - 1) : total - 1;
  return start > end || start >= total ? "bad" : { start, end };
}

/** A stored file with a few bytes added at its end. Ranges work across the join, so a slow phone can still resume. */
export async function streamWithTail(f: { storageKey: string; downloadUrl: string | null; contentType: string; sizeBytes: number }, tail: Buffer, name: string, download: boolean, range: string | null): Promise<Response> {
  const total = f.sizeBytes + tail.length;
  const headers: Record<string, string> = { ...fileHeaders(name, f.contentType, download), "Accept-Ranges": "bytes" };
  const r = parseRange(range, total);
  if (r === "bad") return new Response(null, { status: 416, headers: { ...headers, "Content-Range": `bytes */${total}` } });
  const { start, end } = r ?? { start: 0, end: total - 1 };
  const stored = start < f.sizeBytes ? (await openStored(f.storageKey, f.downloadUrl, r ? `bytes=${start}-${Math.min(end, f.sizeBytes - 1)}` : null)).stream.getReader() : null;
  const rest = end >= f.sizeBytes ? tail.subarray(Math.max(0, start - f.sizeBytes), end - f.sizeBytes + 1) : null;
  const body = new ReadableStream<Uint8Array>({
    async pull(c) {
      if (stored) {
        const { done, value } = await stored.read();
        if (!done) return c.enqueue(value);
      }
      if (rest?.length) c.enqueue(new Uint8Array(rest));
      c.close();
    },
    cancel: (why) => stored?.cancel(why),
  });
  return new Response(body, { status: r ? 206 : 200, headers: { ...headers, "Content-Length": String(end - start + 1), ...(r ? { "Content-Range": `bytes ${start}-${end}/${total}` } : {}) } });
}
