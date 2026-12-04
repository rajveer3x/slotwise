import { describe, expect, it } from "vitest";
import {
  analyzeTimetableEntries,
  campusTimetableUploadSchema,
  classifySectionShift,
  isReservedBufferRoom,
  type TimetableLookupSets,
} from "@/features/scheduler/timetable-upload-schema";

const lookups: TimetableLookupSets = {
  sections: new Set(["K24AN", "K24BM"]),
  subjects: new Set(["CSE306", "CSE310"]),
  teachers: new Set(["CSE-T001", "CSE-T002"]),
  rooms: new Set(["25-101", "25-102", "25-105", "25-107", "25-108"]),
  slots: new Set([1, 2, 3, 4, 5, 6, 7, 8]),
};

describe("Timetable JSON upload schema & policy rules", () => {
  it("accepts full normalized-compact-v3 envelope or minimal timetable object", () => {
    const parsed = campusTimetableUploadSchema.parse({
      meta: { format: "normalized-compact-v3" },
      extraUntypedField: [{ ignored: true }],
      timetable: [
        {
          day: 1,
          slot: 1,
          section: "K24AN",
          subject: "CSE306",
          type: "LECTURE",
          teacher: "CSE-T001",
          room: "25-101",
        },
        {
          day: 1,
          slot: 6,
          section: "K24BM",
          subject: "CSE310",
          type: "LAB",
          teacher: "CSE-T002",
          room: "25-107",
        },
      ],
    });
    expect(parsed.timetable).toHaveLength(2);
    expect(parsed.materializeWeeks).toBe(2);
    expect(parsed.allowBreakSlot).toBe(false);
    expect(parsed.allowReservedBufferRooms).toBe(false);
  });

  it("identifies reserved buffer rooms (*05 classroom and *08 lab) and section shifts", () => {
    expect(isReservedBufferRoom("25-105")).toBe(true);
    expect(isReservedBufferRoom("34-408")).toBe(true);
    expect(isReservedBufferRoom("25-101")).toBe(false);
    expect(classifySectionShift([1, 2, 6])).toBe("FULL_DAY");
    expect(classifySectionShift([6, 7, 8])).toBe("AFTERNOON");
  });

  it("rejects room/teacher/section clashes, Slot 5 break, and *05/*08 buffer rooms by default", () => {
    const result = analyzeTimetableEntries(
      [
        {
          day: 1,
          slot: 1,
          section: "K24AN",
          subject: "CSE306",
          type: "LECTURE",
          teacher: "CSE-T001",
          room: "25-101",
        },
        // Clashes on room 25-101 & teacher CSE-T001
        {
          day: 1,
          slot: 1,
          section: "K24BM",
          subject: "CSE310",
          type: "LAB",
          teacher: "CSE-T001",
          room: "25-101",
        },
        // Break slot 5 & reserved buffer room 25-105
        {
          day: 2,
          slot: 5,
          section: "K24AN",
          subject: "CSE306",
          type: "LECTURE",
          teacher: "CSE-T002",
          room: "25-105",
        },
      ],
      lookups
    );

    expect(result.isValid).toBe(false);
    expect(result.errors.some((e) => e.kind === "ROOM_CLASH")).toBe(true);
    expect(result.errors.some((e) => e.kind === "TEACHER_CLASH")).toBe(true);
    expect(result.errors.some((e) => e.kind === "BREAK_SLOT_VIOLATION")).toBe(true);
    expect(result.errors.some((e) => e.kind === "BUFFER_ROOM_VIOLATION")).toBe(true);
  });

  it("allows Slot 5 or buffer rooms only as warnings when explicitly opted in", () => {
    const result = analyzeTimetableEntries(
      [
        {
          day: 1,
          slot: 5,
          section: "K24BM",
          subject: "CSE310",
          type: "LAB",
          teacher: "CSE-T002",
          room: "25-108",
        },
      ],
      lookups,
      { allowBreakSlot: true, allowReservedBufferRooms: true }
    );

    expect(result.isValid).toBe(true);
    expect(result.errors).toHaveLength(0);
    expect(result.warnings).toHaveLength(2);
    expect(result.summary.labCount).toBe(1);
    expect(result.summary.afternoonSections).toBe(1);
  });
});
