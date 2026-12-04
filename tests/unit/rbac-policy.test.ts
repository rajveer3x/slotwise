import { describe, expect, it } from "vitest";
import { evaluateProxyAccess } from "@/server/auth/rbac-policy";
import { Role } from "@/generated/prisma/enums";

describe("Next.js 16 proxy RBAC policy", () => {
  it("blocks unauthenticated and inactive users on pages and APIs", () => {
    expect(evaluateProxyAccess("/dashboard", null)).toEqual({ action: "redirect_login" });
    expect(evaluateProxyAccess("/dashboard/rooms", { active: false, role: Role.ADMIN })).toEqual({
      action: "redirect_login",
    });
    expect(evaluateProxyAccess("/api/rooms/allocate", null)).toMatchObject({
      action: "json_error",
      status: 401,
      code: "UNAUTHORIZED",
    });
    expect(evaluateProxyAccess("/api/scheduler/override-room", { active: false, role: Role.ADMIN })).toMatchObject({
      action: "json_error",
      status: 401,
      code: "UNAUTHORIZED",
    });
  });

  it("blocks STUDENT from admin pages, section analytics, room booking, scheduler, and AI reallocation", () => {
    const student = { active: true, role: Role.STUDENT };
    expect(evaluateProxyAccess("/dashboard/admin/overrides", student)).toEqual({
      action: "redirect_dashboard",
      reason: "admin",
    });
    expect(evaluateProxyAccess("/dashboard/sections/K24CB", student)).toEqual({
      action: "redirect_dashboard",
      reason: "sections",
    });
    expect(evaluateProxyAccess("/api/rooms/allocate", student)).toMatchObject({
      action: "json_error",
      status: 403,
      code: "FORBIDDEN",
    });
    expect(evaluateProxyAccess("/api/scheduler/override-room", student)).toMatchObject({
      action: "json_error",
      status: 403,
      code: "FORBIDDEN",
    });
    expect(evaluateProxyAccess("/api/ai/reallocate", student)).toMatchObject({
      action: "json_error",
      status: 403,
      code: "FORBIDDEN",
    });
    expect(evaluateProxyAccess("/api/sections/K24CB/analytics", student)).toMatchObject({
      action: "json_error",
      status: 403,
      code: "FORBIDDEN",
    });
    expect(evaluateProxyAccess("/dashboard/students/12404352", student)).toEqual({ action: "allow" });
    expect(evaluateProxyAccess("/dashboard/rooms", student)).toEqual({ action: "allow" });
  });

  it("restricts FACULTY from admin overrides while allowing room allocation and sections", () => {
    const faculty = { active: true, role: Role.FACULTY };
    expect(evaluateProxyAccess("/dashboard/admin/overrides", faculty)).toEqual({
      action: "redirect_dashboard",
      reason: "admin",
    });
    expect(evaluateProxyAccess("/api/scheduler/override-room", faculty)).toMatchObject({
      action: "json_error",
      status: 403,
      code: "FORBIDDEN",
    });
    expect(evaluateProxyAccess("/api/ai/reallocate", faculty)).toMatchObject({
      action: "json_error",
      status: 403,
      code: "FORBIDDEN",
    });
    expect(evaluateProxyAccess("/api/rooms/allocate", faculty)).toEqual({ action: "allow" });
    expect(evaluateProxyAccess("/dashboard/sections/K24CB", faculty)).toEqual({ action: "allow" });
  });

  it("grants ADMIN, COORDINATOR, and HOD access to operational routes", () => {
    for (const role of [Role.ADMIN, Role.COORDINATOR, Role.HOD]) {
      const actor = { active: true, role };
      expect(evaluateProxyAccess("/dashboard/admin/overrides", actor)).toEqual({ action: "allow" });
      expect(evaluateProxyAccess("/api/scheduler/override-room", actor)).toEqual({ action: "allow" });
      expect(evaluateProxyAccess("/api/ai/reallocate", actor)).toEqual({ action: "allow" });
      expect(evaluateProxyAccess("/api/rooms/allocate", actor)).toEqual({ action: "allow" });
    }
  });
});
