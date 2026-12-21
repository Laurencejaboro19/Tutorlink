import { NextResponse } from "next/server";
import { getCurrentSession, loadAdminPermissions, adminMfaState } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { analyticsCsv, analyticsSummary } from "@/server/analytics";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const current = await getCurrentSession();
  if (!current?.user.adminRole) return new NextResponse("Not found", { status: 404 });
  if ((await adminMfaState(current.user, current.session)) !== "ok") return new NextResponse("Two-step sign-in required", { status: 403 });
  const permissions = await loadAdminPermissions(current.user.id, current.user.adminRole);
  if (!permissions.has("analytics.view")) return new NextResponse("Not allowed", { status: 403 });
  const days = Number(new URL(req.url).searchParams.get("days") ?? 30);
  const a = await analyticsSummary({ id: current.user.id, adminRole: current.user.adminRole, permissions }, Number.isFinite(days) ? days : 30);
  await audit({ actorId: current.user.id, actorRole: current.user.adminRole, action: "analytics.exported", after: { days: a.days } });
  return new NextResponse(analyticsCsv(a, true), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="tutorlink-ng-analytics-${a.days}d.csv"`, "Cache-Control": "private, no-store" },
  });
}
