import { describe, expect, it } from "vitest";
import {
  isFutureSlotWindow,
  isPastOrMissedSession,
  makeupActionSchema,
} from "@/features/scheduler/makeup-schema";
import { evaluateProxyAccess } from "@/server/auth/rbac-policy";

describe("Faculty Makeup Scheduler schema & RBAC helpers", () => {
  it("validates discriminated mark_missed and schedule_makeup payloads", () => {
    const miss = makeupActionSchema.parse({
      action: "mark_missed",
      sessionId: "sess-1",
      reason: "Medical leave",
    });
    expect(miss.action).toBe("mark_missed");

    const sched = makeupActionSchema.parse({
      action: "schedule_makeup",
      missedSessionId: "sess-1",
      date: "2099-01-12",
      timeSlotId: "slot-6",
      roomId: "room-34-101",
    });
    expect(sched.action).toBe("schedule_makeup");

    expect(
      makeupActionSchema.safeParse({
        action: "schedule_makeup",
        missedSessionId: "sess-1",
        date: "12-01-2099",
        timeSlotId: "slot-6",
        roomId: "room-1",
      }).success
    ).toBe(false);
  });

  it("enforces past-source and future-target date/slot boundaries", () => {
    // Source past/missed
    expect(isPastOrMissedSession("2026-12-03", 540, "2026-12-04", 600, "SCHEDULED")).toBe(true);
    expect(isPastOrMissedSession("2026-12-04", 540, "2026-12-04", 600, "SCHEDULED")).toBe(true);
    expect(isPastOrMissedSession("2026-12-06", 540, "2026-12-04", 600, "SCHEDULED")).toBe(false);
    expect(isPastOrMissedSession("2026-12-06", 540, "2026-12-04", 600, "CANCELLED")).toBe(true);

    // Target strictly future
    expect(isFutureSlotWindow("2026-12-05", 600, "2026-12-04", 1000)).toBe(true);
    expect(isFutureSlotWindow("2026-12-03", 1000, "2026-12-04", 600)).toBe(false);
    expect(isFutureSlotWindow("2026-12-04", 900, "2026-12-04", 840)).toBe(true);
    expect(isFutureSlotWindow("2026-12-04", 840, "2026-12-04", 840)).toBe(false);
  });

  it("allows FACULTY on /api/makeup and /dashboard/makeup while blocking STUDENT", () => {
    expect(evaluateProxyAccess("/api/makeup", { active: true, role: "FACULTY" })).toEqual({
      action: "allow",
    });
    expect(evaluateProxyAccess("/dashboard/makeup", { active: true, role: "FACULTY" })).toEqual({
      action: "allow",
    });
    expect(evaluateProxyAccess("/api/makeup", { active: true, role: "STUDENT" })).toMatchObject({
      action: "json_error",
      status: 403,
    });
    expect(evaluateProxyAccess("/dashboard/makeup", { active: true, role: "STUDENT" })).toMatchObject({
      action: "redirect_dashboard",
    });
  });
});

