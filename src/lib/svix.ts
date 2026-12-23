import { createHmac, timingSafeEqual } from "node:crypto";

/** Svix signature used by Resend: HMAC-SHA256 over "id.timestamp.body" with the endpoint's secret. */
export function verifySvix(body: string, h: Headers, secret: string, now = Date.now()): boolean {
  const id = h.get("svix-id"), ts = h.get("svix-timestamp"), sigs = h.get("svix-signature");
  if (!id || !ts || !sigs || Math.abs(now / 1000 - Number(ts)) > 300) return false;
  const want = createHmac("sha256", Buffer.from(secret.replace(/^whsec_/, ""), "base64")).update(`${id}.${ts}.${body}`).digest();
  return sigs.split(" ").some((s) => {
    const got = Buffer.from(s.replace(/^v1,/, ""), "base64");
    return got.length === want.length && timingSafeEqual(got, want);
  });
}
