import { NextResponse, type NextRequest } from "next/server";
import { getToken } from "next-auth/jwt";
import { authConfig } from "@/server/auth/config";
import { getDb } from "@/server/db";
import { evaluateProxyAccess } from "@/server/auth/rbac-policy";

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  let actor: { active: boolean; role: "ADMIN" | "COORDINATOR" | "HOD" | "FACULTY" | "STUDENT" } | null = null;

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
        select: { active: true, role: true },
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
      { status: decision.status, headers: { "Cache-Control": "no-store" } }
    );
  }
  if (decision.action === "redirect_dashboard") {
    const url = new URL("/dashboard", request.url);
    url.searchParams.set("denied", decision.reason);
    return NextResponse.redirect(url);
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
    "/cover-requests/:path*",
    "/delivery/:path*",
    "/classes-owed/:path*",
    "/workload/:path*",
    "/reports/:path*",
    "/audit/:path*",
    "/simulation/:path*",
    "/makeup-polls/:path*",
    "/calendar-feeds/:path*",
    "/notifications/:path*",
    "/csv/:path*",
    "/api/rooms/:path*",
    "/api/makeup/:path*",
    "/api/scheduler/:path*",
    "/api/students/:path*",
    "/api/sections/:path*",
    "/api/ai/:path*",
  ],
};
