import { NextResponse } from "next/server";
import { getCurrentUser, loadAdminPermissions } from "@/lib/auth";
import { DomainError } from "@/lib/result";
import { openDocumentForViewer } from "@/server/documents";

export const dynamic = "force-dynamic";

/** 404 for everything we will not serve, so the route never confirms that a document exists. */
function notFound() {
  return new NextResponse("Not found", { status: 404, headers: { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
}

function dispositionFor(name: string) {
  const ascii = name.replace(/[^A-Za-z0-9._ -]/g, "_") || "document";
  return `inline; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}

/**
 * Streams a private identity/qualification document to an authorised viewer: the owner,
 * or a super/moderator admin. Finance admins and signed-out visitors get 404. The blob
 * URL is dereferenced here, server-side, and is never part of the response.
 */
export async function GET(_req: Request, ctx: RouteContext<"/api/documents/[id]">) {
  const { id } = await ctx.params;
  const user = await getCurrentUser();
  if (!user) return notFound();
  try {
    const permissions = user.adminRole ? await loadAdminPermissions(user.id, user.adminRole) : undefined;
    const { meta, bytes, contentType } = await openDocumentForViewer(id, { id: user.id, adminRole: user.adminRole, permissions });
    return new NextResponse(new Uint8Array(bytes), {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Content-Length": String(bytes.length),
        "Content-Disposition": dispositionFor(meta.originalName),
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (e) {
    if (e instanceof DomainError && e.code === "document_scanning") return new NextResponse(e.message, { status: 423, headers: { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
    return notFound();
  }
}
