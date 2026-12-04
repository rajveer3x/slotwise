import type { Role } from "@/generated/prisma/enums";

export type ProxyDecision =
  | { action: "allow" }
  | { action: "redirect_login" }
  | { action: "redirect_dashboard"; reason: string }
  | { action: "json_error"; status: 401 | 403; code: "UNAUTHORIZED" | "FORBIDDEN"; message: string };

const STAFF_ROLES: readonly Role[] = ["ADMIN", "COORDINATOR", "HOD", "FACULTY"];
const ADMIN_OPS_ROLES: readonly Role[] = ["ADMIN", "COORDINATOR", "HOD"];

export function isApiPath(pathname: string): boolean {
  return pathname.startsWith("/api/");
}

/**
 * Pure route-level RBAC evaluator shared by Next.js `src/proxy.ts` and unit tests.
 * Keeps existing SlotWise `/admin` page-level Access Denied handling intact while
 * strictly enforcing auth & RBAC on CampusFlow routes and APIs at the proxy boundary.
 */
export function evaluateProxyAccess(
  pathname: string,
  actor: { active: boolean; role: Role } | null
): ProxyDecision {
  const api = isApiPath(pathname);

  if (!actor || !actor.active) {
    if (api) {
      return {
        action: "json_error",
        status: 401,
        code: "UNAUTHORIZED",
        message: "Authentication required.",
      };
    }
    return { action: "redirect_login" };
  }

  // Admin / Coordinator / HoD operational APIs & CampusFlow admin pages
  if (
    pathname.startsWith("/api/scheduler") ||
    pathname === "/api/ai/reallocate" ||
    pathname.startsWith("/api/ai/reallocate/")
  ) {
    if (!ADMIN_OPS_ROLES.includes(actor.role)) {
      return {
        action: "json_error",
        status: 403,
        code: "FORBIDDEN",
        message: "Administrator, Coordinator, or HoD access required.",
      };
    }
    return { action: "allow" };
  }

  if (pathname.startsWith("/dashboard/admin")) {
    if (!ADMIN_OPS_ROLES.includes(actor.role)) {
      return { action: "redirect_dashboard", reason: "admin" };
    }
    return { action: "allow" };
  }

  // Room booking / rescheduling & faculty makeup scheduling APIs: staff only (students blocked)
  if (pathname.startsWith("/api/rooms/allocate") || pathname.startsWith("/api/makeup")) {
    if (!STAFF_ROLES.includes(actor.role)) {
      return {
        action: "json_error",
        status: 403,
        code: "FORBIDDEN",
        message: "Faculty or department coordinator access is required.",
      };
    }
    return { action: "allow" };
  }

  if (pathname.startsWith("/dashboard/makeup")) {
    if (!STAFF_ROLES.includes(actor.role)) {
      return { action: "redirect_dashboard", reason: "makeup" };
    }
    return { action: "allow" };
  }

  // Section analytics & attendance/marks mutations: faculty + ops only
  if (pathname.startsWith("/api/sections")) {
    if (!STAFF_ROLES.includes(actor.role)) {
      return {
        action: "json_error",
        status: 403,
        code: "FORBIDDEN",
        message: "Staff access is required for section analytics.",
      };
    }
    return { action: "allow" };
  }

  if (pathname.startsWith("/dashboard/sections")) {
    if (!STAFF_ROLES.includes(actor.role)) {
      return { action: "redirect_dashboard", reason: "sections" };
    }
    return { action: "allow" };
  }

  return { action: "allow" };
}
