import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { homeHref } from "@/lib/brand";

export const dynamic = "force-dynamic";

/** Where the installed app opens: the person's own dashboard, or the public home page. */
export async function GET(req: Request) {
  const user = await getCurrentUser();
  const to = !user ? "/" : user.onboardingStep !== "complete" ? "/onboarding" : homeHref(user);
  return NextResponse.redirect(new URL(to, req.url), { status: 307, headers: { "Cache-Control": "no-store" } });
}
