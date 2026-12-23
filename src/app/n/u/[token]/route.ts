import { NextResponse } from "next/server";
import { appBaseUrl } from "@/lib/brand";
import { unsubscribe } from "@/server/newsletter";

/** One-click unsubscribe from the mail app's own button (RFC 8058). */
export async function POST(_req: Request, ctx: RouteContext<"/n/u/[token]">) {
  const ok = await unsubscribe((await ctx.params).token, "one_click");
  return new NextResponse(ok ? "Unsubscribed" : "Not found", { status: ok ? 200 : 404, headers: { "Cache-Control": "no-store" } });
}

/** Opened as a page instead: show the button, since mail scanners open links by themselves. */
export async function GET(_req: Request, ctx: RouteContext<"/n/u/[token]">) {
  return NextResponse.redirect(`${appBaseUrl()}/unsubscribe/${encodeURIComponent((await ctx.params).token)}`, 302);
}
