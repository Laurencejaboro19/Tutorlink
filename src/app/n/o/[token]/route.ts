import { recordOpen } from "@/server/newsletter";

const PIXEL = Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64");

/** Open counter. Always answers with the picture, so a bad address tells nobody anything. */
export async function GET(_req: Request, ctx: RouteContext<"/n/o/[token]">) {
  await recordOpen((await ctx.params).token).catch(() => undefined);
  return new Response(new Uint8Array(PIXEL), { headers: { "Content-Type": "image/gif", "Cache-Control": "no-store, private", "Cross-Origin-Resource-Policy": "cross-origin" } });
}
