import { strFromU8 } from "fflate";
import { markLine } from "@/lib/file-marks";
import { packagePart, preparePage } from "@/lib/web-package";
import { buyerMark } from "@/server/product-files";
import { packageBytes, packageForPass } from "@/server/web-packages";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const none = (status = 404) => new Response(status === 403 ? "This page has run out. Open it again from My Library." : "Not found", { status, headers: { "Cache-Control": "private, no-store", "Content-Security-Policy": "sandbox; default-src 'none'", "X-Content-Type-Options": "nosniff" } });

/**
 * One part of an interactive package. The answer always carries a policy that seals it: it is
 * treated as a stranger's site (no cookies, no access to ours), and can load only its own parts.
 */
export async function GET(req: Request, ctx: RouteContext<"/api/library/app/[token]/[[...path]]">) {
  // Only inside our own page: opened alone, a stranger's page would look like one of ours.
  if (req.headers.get("sec-fetch-dest") === "document") return none();
  const { token, path = [] } = await ctx.params;
  const pass = await packageForPass(decodeURIComponent(token));
  if (!pass) return none(403);
  const part = packagePart(await packageBytes(pass.file).catch(() => Buffer.alloc(0)), path.map((p) => decodeURIComponent(p)).join("/"));
  if (!part) return none();
  // The address the visitor really used, because the site answers on more than one name.
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? "";
  if (!/^[a-z0-9.-]+(:\d+)?$/i.test(host) || !/^[0-9a-z~-]+$/i.test(token)) return none();
  const own = `${host.startsWith("localhost") ? "http" : "https"}://${host}/api/library/app/${token}/`;
  const policy = ["sandbox allow-scripts allow-modals allow-pointer-lock", "default-src 'none'", `script-src ${own} 'unsafe-inline' 'unsafe-eval' blob:`, `style-src ${own} 'unsafe-inline'`, `img-src ${own} data: blob:`, `media-src ${own} data: blob:`, `font-src ${own} data:`, `connect-src ${own} data: blob:`, `frame-src ${own}`, "worker-src blob:", "form-action 'none'", "base-uri 'none'", "frame-ancestors 'self'"].join("; ");
  const html = part.type.startsWith("text/html");
  const body = html ? preparePage(strFromU8(part.bytes), markLine(await buyerMark(pass.userId, pass.reference))) : part.bytes;
  return new Response(body as BodyInit, {
    headers: { "Content-Type": part.type, "Content-Security-Policy": policy, "Access-Control-Allow-Origin": "*", "Cross-Origin-Resource-Policy": "cross-origin", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer", "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=()", "Cache-Control": html ? "private, no-store" : "private, max-age=600", "X-Robots-Tag": "noindex" },
  });
}
