import { adminMfaState, getCurrentSession, loadAdminPermissions } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { exportOrders } from "@/server/product-orders";
import { reportRange } from "@/server/report-range";

export const dynamic = "force-dynamic";

// A leading = + - @ would run as a formula when the file is opened in a spreadsheet.
const cell = (v: unknown) => {
  const s = String(v ?? "");
  return `"${(/^[=+\-@\t\r]/.test(s) ? `'${s}` : s).replaceAll('"', '""')}"`;
};

export async function GET(req: Request) {
  const current = await getCurrentSession();
  if (!current?.user.adminRole) return new Response("Not found", { status: 404 });
  if ((await adminMfaState(current.user, current.session)) !== "ok") return new Response("Two-step sign-in required", { status: 403 });
  const permissions = await loadAdminPermissions(current.user.id, current.user.adminRole);
  const q = new URL(req.url).searchParams;
  const origin = q.get("origin") === "original" ? "original" : "tutor";
  if (!permissions.has(origin === "original" ? "originals.reports" : "marketplace.reports") && !permissions.has("marketplace.reports")) return new Response("Not allowed", { status: 403 });
  const r = reportRange(q.get("from"), q.get("to"));
  const rows = await exportOrders(origin, r.start, r.end);
  await audit({ actorId: current.user.id, actorRole: current.user.adminRole, action: "marketplace.exported", after: { origin, from: r.from, to: r.to, rows: rows.length } });
  const head = ["Paid at", "Order", "Payment", "Product", "Status", "Price", "Credits", "Commission %", "Commission", "Processing fee", "Seller earning", "Net to seller", "Refunded at"];
  const body = rows.map(({ o, payment }) => [o.paidAt?.toISOString(), o.reference, payment, o.titleAtSale, o.status, o.grossNgn, o.creditNgn, o.commissionPct, o.commissionNgn, o.processingFeeNgn, o.sellerEarningNgn, o.netPayableNgn, o.refundedAt?.toISOString()].map(cell).join(","));
  return new Response([head.map(cell).join(","), ...body].join("\r\n"), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="tutorlink-${origin === "original" ? "originals" : "marketplace"}-${r.from}-to-${r.to}.csv"`, "Cache-Control": "private, no-store" } });
}
