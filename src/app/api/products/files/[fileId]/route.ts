import { getCurrentUser, loadAdminPermissions } from "@/lib/auth";
import { FILE_TYPES } from "@/lib/product-files";
import { streamFile } from "@/lib/stream-response";
import { openableFile } from "@/server/products";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const none = () => new Response("Not found", { status: 404, headers: { "Cache-Control": "private, no-store" } });

/** Previews for everyone, and any file for its owner or a reviewer. Buyers use the library instead. */
export async function GET(req: Request, ctx: RouteContext<"/api/products/files/[fileId]">) {
  const { fileId } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(fileId)) return none();
  const user = await getCurrentUser();
  const viewer = user ? { id: user.id, adminRole: user.adminRole, permissions: user.adminRole ? await loadAdminPermissions(user.id, user.adminRole) : undefined } : null;
  try {
    const f = await openableFile(fileId, viewer);
    return f ? await streamFile(f, `${f.title}.${FILE_TYPES[f.contentType]?.ext ?? "bin"}`, false, req.headers.get("range")) : none();
  } catch {
    return none();
  }
}
