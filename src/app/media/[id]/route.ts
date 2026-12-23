import { NextResponse } from "next/server";
import { openMedia } from "@/server/media";

/** Public pictures. Each upload has its own id and never changes, so browsers may keep it. */
export async function GET(_req: Request, ctx: RouteContext<"/media/[id]">) {
  const m = await openMedia((await ctx.params).id);
  if (!m) return new NextResponse("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
  return new NextResponse(new Uint8Array(m.bytes), {
    headers: { "Content-Type": m.contentType, "Content-Length": String(m.bytes.length), "Cache-Control": "public, max-age=604800, s-maxage=604800", "Content-Security-Policy": "default-src 'none'; sandbox" },
  });
}
