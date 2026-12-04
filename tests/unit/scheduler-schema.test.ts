import { describe, expect, it } from "vitest";
import {
  overrideRoomSchema,
  resolveAllClashesSchema,
} from "@/features/scheduler/schema";

describe("Phase 4 Exam Override & Clash Resolution schemas", () => {
  it("validates overrideRoomSchema defaults and rejects invalid incoming types/dates", () => {
    const parsed = overrideRoomSchema.parse({
      date: "2026-12-04",
      timeSlotId: "slot-1",
      roomId: "room-34-406",
      sectionId: "sec-1",
      courseId: "course-1",
    });
    expect(parsed.incomingType).toBe("EXAM");

    expect(
      overrideRoomSchema.safeParse({
        date: "2026-12-04",
        timeSlotId: "slot-1",
        roomId: "room-34-406",
        incomingType: "REGULAR_LECTURE",
        sectionId: "sec-1",
        courseId: "course-1",
      }).success
    ).toBe(false);
  });

  it("validates resolveAllClashesSchema dates", () => {
    expect(resolveAllClashesSchema.safeParse({ date: "2026-12-04" }).success).toBe(true);
    expect(resolveAllClashesSchema.safeParse({ date: "bad-date" }).success).toBe(false);
  });
});
