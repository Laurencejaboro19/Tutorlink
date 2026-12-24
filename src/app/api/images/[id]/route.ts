import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { openPublicImage } from "@/server/profile-images";

export const dynamic = "force-dynamic";

const NOT_FOUND_HEADERS = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };

/**
 * Public profile images (profile photos and tutors' About-section photos). Anyone may view
 * them, signed in or not. Identity and qualification files are never served here: the
 * service only returns `avatar` / `profile_photo` rows whose owner is active. The blob URL
 * is dereferenced server-side and never part of the response.
 */
export async function GET(_req: Request, ctx: RouteContext<"/api/images/[id]">) {
  const { id } = await ctx.params;
  const image = await openPublicImage(id, getCurrentUser);
  if (!image) return new NextResponse("Not found", { status: 404, headers: NOT_FOUND_HEADERS });
  return new NextResponse(new Uint8Array(image.bytes), {
    status: 200,
    headers: {
      "Content-Type": image.contentType,
      "Content-Length": String(image.bytes.length),
      "Content-Disposition": "inline",
      // Each upload gets a new id, so a short cache is safe; it also lets a removed photo
      // disappear within the hour.
      "Cache-Control": image.shared ? "public, max-age=3600" : "private, no-store",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
