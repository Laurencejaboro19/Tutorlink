import { NextResponse } from "next/server";
import { appBaseUrl } from "@/lib/brand";
import { recordClick } from "@/server/newsletter";

/** Click counter. The destination is read from the database, never from the address. */
export async function GET(_req: Request, ctx: RouteContext<"/n/c/[token]/[link]">) {
  const { token, link } = await ctx.params;
  const url = await recordClick(token, Number(link)).catch(() => null);
  return NextResponse.redirect(url ?? appBaseUrl(), { status: 302, headers: { "Cache-Control": "no-store, private", "Referrer-Policy": "no-referrer" } });
}
