import { NextResponse } from "next/server";
import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { getCurrentUser, loadAdminPermissions } from "@/lib/auth";
import { blobConfigured } from "@/lib/blob";
import { uploadProblem, type FileKind } from "@/lib/product-files";
import { rateLimit } from "@/lib/rate-limit";
import { DomainError } from "@/lib/result";
import { productForFiles } from "@/server/product-access";
import { storeLocally, uploadLimits, uploadPrefix } from "@/server/product-files";

export const dynamic = "force-dynamic";

const KINDS: FileKind[] = ["main", "preview", "rights"];

/**
 * In production: hands the browser a token that can write one file of one type and size under
 * this product's own folder. Without Blob storage (development) the file itself comes here.
 * Nothing is attached to the product by this route; see attachUpload.
 */
export async function POST(req: Request) {
  try {
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
    const actor = { id: user.id, adminRole: user.adminRole, permissions: user.adminRole ? await loadAdminPermissions(user.id, user.adminRole) : undefined };
    const allow = async (productId: string, kind: string, type: string, size: number) => {
      if (!KINDS.includes(kind as FileKind)) throw new DomainError("Unknown kind of file.");
      const problem = uploadProblem(kind as FileKind, type, size);
      if (problem) throw new DomainError(problem);
      await productForFiles(actor, productId, kind as FileKind);
      if (!(await rateLimit(`product:upload:${user.id}`, 80, 3600))) throw new DomainError("That is a lot of uploads. Please wait an hour.");
    };
    if (blobConfigured()) {
      const body = (await req.json()) as HandleUploadBody;
      return NextResponse.json(
        await handleUpload({
          body,
          request: req,
          onBeforeGenerateToken: async (pathname, payload) => {
            const d = JSON.parse(payload ?? "{}") as { productId?: string; kind?: string; type?: string; size?: number };
            await allow(String(d.productId), String(d.kind), String(d.type), Number(d.size));
            if (!pathname.startsWith(uploadPrefix(String(d.productId))) || pathname.includes("..") || pathname.length > 300) throw new DomainError("That upload does not belong to this product.");
            return uploadLimits(d.kind as FileKind, String(d.type));
          },
        }),
      );
    }
    const q = new URL(req.url).searchParams;
    const [productId, kind, type, name] = ["productId", "kind", "type", "name"].map((k) => q.get(k) ?? "");
    const bytes = Buffer.from(await req.arrayBuffer());
    await allow(productId, kind, type, bytes.length);
    const s = await storeLocally(productId, name, type, bytes);
    return NextResponse.json({ pathname: s.storageKey, url: null });
  } catch (e) {
    if (e instanceof DomainError) return NextResponse.json({ error: e.message }, { status: 400 });
    console.error("product upload", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "The upload could not start. Please try again." }, { status: 400 });
  }
}
