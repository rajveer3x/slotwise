import { NextResponse } from "next/server.js";
import { getToken } from "next-auth/jwt";
import { authConfig } from "#slotwise/server/auth/config.js";
import { getDb } from "#slotwise/server/db.js";
import { evaluateProxyAccess } from "#slotwise/server/auth/rbac-policy.js";
export async function proxy(request) {
  const { pathname } = request.nextUrl;
  let actor = null;
  try {
    const config = authConfig();
    const token = await getToken({
      req: request,
      secret: config.secret,
      secureCookie: config.secure,
    });
    if (token?.sub) {
      actor = await getDb().user.findUnique({
        where: { id: token.sub },
        select: { active: true },
      });
    }
  } catch {
    actor = null;
  }
  const decision = evaluateProxyAccess(pathname, actor);
  if (decision.action === "allow") {
    return NextResponse.next();
  }
  if (decision.action === "json_error") {
    return NextResponse.json(
      { ok: false, code: decision.code, message: decision.message },
      { status: decision.status, headers: { "Cache-Control": "no-store" } },
    );
  }
  return NextResponse.redirect(new URL("/login", request.url));
}
export const config = {
  matcher: [
    "/dashboard/:path*",
    "/admin/:path*",
    "/timetable/:path*",
    "/leave/:path*",
    "/resolutions/:path*",
    "/makeup/:path*",
    "/makeup-polls/:path*",
    "/calendar-feeds/:path*",
    "/cover-requests/:path*",
    "/delivery/:path*",
    "/classes-owed/:path*",
    "/workload/:path*",
    "/reports/:path*",
    "/audit/:path*",
    "/notifications/:path*",
    "/csv/:path*",
    "/api/rooms/:path*",
  ],
};
