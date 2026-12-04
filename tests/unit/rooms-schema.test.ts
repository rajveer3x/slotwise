import { describe, expect, it } from "vitest";
import {
  roomAllocateSchema,
  roomAvailabilityQuerySchema,
} from "@/features/rooms/schema";

describe("Phase 3 Room Finder & Allocation Zod schemas", () => {
  it("validates query filters cleanly", () => {
    const ok = roomAvailabilityQuerySchema.parse({
      date: "2026-12-04",
      floor: "3",
      onlyFree: "true",
      roomKind: "COMPUTER_LAB",
    });
    expect(ok).toEqual({
      date: "2026-12-04",
      floor: 3,
      onlyFree: true,
      roomKind: "COMPUTER_LAB",
    });

    expect(
      roomAvailabilityQuerySchema.safeParse({ date: "12-04-2026" }).success
    ).toBe(false);
  });

  it("enforces conditional fields for move_session and book_extra", () => {
    expect(
      roomAllocateSchema.safeParse({
        mode: "move_session",
        date: "2026-12-04",
        timeSlotId: "slot-1",
        roomId: "room-1",
      }).success
    ).toBe(false);

    expect(
      roomAllocateSchema.safeParse({
        mode: "move_session",
        date: "2026-12-04",
        timeSlotId: "slot-1",
        roomId: "room-1",
        classSessionId: "sess-1",
      }).success
    ).toBe(true);

    expect(
      roomAllocateSchema.safeParse({
        mode: "book_extra",
        date: "2026-12-04",
        timeSlotId: "slot-1",
        roomId: "room-1",
        sectionId: "sec-1",
      }).success
    ).toBe(false);

    expect(
      roomAllocateSchema.safeParse({
        mode: "book_extra",
        date: "2026-12-04",
        timeSlotId: "slot-1",
        roomId: "room-1",
        sectionId: "sec-1",
        courseId: "course-1",
      }).success
    ).toBe(true);
  });
});
