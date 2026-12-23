import { NextResponse } from "next/server";
import { verifySvix } from "@/lib/svix";
import { recordDelivered, recordProviderEvent } from "@/server/newsletter";

export const dynamic = "force-dynamic";

/** Delivery, bounce and complaint reports from the bulk mail service. Refuses everything until its secret is set. */
export async function POST(req: Request) {
  const secret = process.env.RESEND_WEBHOOK_SECRET;
  if (!secret) return NextResponse.json({ error: "Not configured" }, { status: 503 });
  const body = await req.text();
  if (body.length > 100_000 || !verifySvix(body, req.headers, secret)) return NextResponse.json({ error: "Bad signature" }, { status: 401 });
  const e = JSON.parse(body) as { type?: string; data?: { email_id?: string; to?: string[] | string; bounce?: { type?: string; message?: string } } };
  const kind = e.type === "email.bounced" ? ("bounced" as const) : e.type === "email.complained" ? ("complained" as const) : null;
  // A temporary bounce (a full mailbox) is not a reason to stop writing to someone for good.
  if (kind && !(kind === "bounced" && /transient|soft/i.test(e.data?.bounce?.type ?? ""))) await recordProviderEvent({ type: kind, providerId: e.data?.email_id ?? null, email: [e.data?.to ?? []].flat()[0] ?? null, detail: e.data?.bounce?.message ?? kind });
  if (e.type === "email.delivered" && e.data?.email_id) await recordDelivered(e.data.email_id);
  return NextResponse.json({ ok: true });
}
