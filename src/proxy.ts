import { NextResponse, type NextRequest } from "next/server";
import { PATH_HEADER } from "@/lib/request-path";

/**
 * Tells the server which page was asked for, and nothing else. No access decision is made here:
 * every page, action and route handler keeps its own check (src/lib/auth.ts).
 */
export function proxy(request: NextRequest) {
  const headers = new Headers(request.headers);
  headers.set(PATH_HEADER, request.nextUrl.pathname + request.nextUrl.search);
  return NextResponse.next({ request: { headers } });
}

export const config = {
  matcher: ["/admin/:path*", "/account/:path*", "/book/:path*", "/dashboard/:path*", "/library/:path*", "/messages/:path*", "/notifications/:path*", "/payments/:path*", "/play/:path*", "/profile/:path*", "/publishing/:path*", "/receipts/:path*", "/report/:path*", "/security/:path*", "/settings/:path*", "/support/:path*", "/tutor/:path*", "/verify/:path*"],
};
