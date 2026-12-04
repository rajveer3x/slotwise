import { z } from "zod";

export const CAMPUS_BREAK_SLOT = 5;

export function isReservedBufferRoom(roomNumber: string): boolean {
  const trimmed = roomNumber.trim();
  return trimmed.endsWith("05") || trimmed.endsWith("08");
}

export const timetableEntryUploadSchema = z.object({
  day: z.number().int().min(1).max(5),
  slot: z.number().int().min(1).max(8),
  section: z.string().trim().min(1).max(80),
  subject: z.string().trim().min(1).max(80),
  type: z.enum(["LECTURE", "LAB"]).optional().default("LECTURE"),
  teacher: z.string().trim().min(1).max(80),
  room: z.string().trim().min(1).max(80),
});

export type TimetableEntryUpload = z.infer<typeof timetableEntryUploadSchema>;

export const campusTimetableUploadSchema = z.object({
  meta: z.record(z.string(), z.unknown()).optional(),
  timetable: z.array(timetableEntryUploadSchema).min(1).max(10000),
  effectiveFromDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD format")
    .optional(),
  materializeWeeks: z.number().int().min(1).max(8).optional().default(2),
  allowBreakSlot: z.boolean().optional().default(false),
  allowReservedBufferRooms: z.boolean().optional().default(false),
  notes: z.string().trim().max(500).optional(),
});

export type CampusTimetableUpload = z.infer<typeof campusTimetableUploadSchema>;

export interface TimetableLookupSets {
  sections: Set<string>;
  subjects: Set<string>;
  teachers: Set<string>;
  rooms: Set<string>;
  slots: Set<number>;
}

export interface TimetableValidationIssue {
  kind:
    | "UNKNOWN_SECTION"
    | "UNKNOWN_SUBJECT"
    | "UNKNOWN_TEACHER"
    | "UNKNOWN_ROOM"
    | "UNKNOWN_SLOT"
    | "SECTION_CLASH"
    | "ROOM_CLASH"
    | "TEACHER_CLASH"
    | "BREAK_SLOT_VIOLATION"
    | "BUFFER_ROOM_VIOLATION";
  index: number;
  day: number;
  slot: number;
  message: string;
}

export interface TimetableAnalysisResult {
  isValid: boolean;
  summary: {
    totalSessions: number;
    lectureCount: number;
    labCount: number;
    uniqueSections: number;
    fullDaySections: number;
    afternoonSections: number;
    uniqueTeachers: number;
    uniqueRoomsUsed: number;
    breakSlotSessions: number;
    bufferRoomSessions: number;
  };
  errors: TimetableValidationIssue[];
  warnings: TimetableValidationIssue[];
}

export function classifySectionShift(
  slots: Iterable<number>
): "FULL_DAY" | "AFTERNOON" {
  let hasMorning = false;
  for (const slot of slots) {
    if (slot <= 4) {
      hasMorning = true;
      break;
    }
  }
  return hasMorning ? "FULL_DAY" : "AFTERNOON";
}

export function analyzeTimetableEntries(
  entries: TimetableEntryUpload[],
  lookups: TimetableLookupSets,
  options?: {
    allowBreakSlot?: boolean;
    allowReservedBufferRooms?: boolean;
  }
): TimetableAnalysisResult {
  const errors: TimetableValidationIssue[] = [];
  const warnings: TimetableValidationIssue[] = [];

  const sectionDaySlotMap = new Map<string, number>();
  const roomDaySlotMap = new Map<string, number>();
  const teacherDaySlotMap = new Map<string, number>();

  const sectionSlots = new Map<string, Set<number>>();
  const uniqueTeachers = new Set<string>();
  const uniqueRooms = new Set<string>();

  let lectureCount = 0;
  let labCount = 0;
  let breakSlotSessions = 0;
  let bufferRoomSessions = 0;

  entries.forEach((entry, index) => {
    if (entry.type === "LAB") {
      labCount++;
    } else {
      lectureCount++;
    }

    if (!lookups.slots.has(entry.slot)) {
      errors.push({
        kind: "UNKNOWN_SLOT",
        index,
        day: entry.day,
        slot: entry.slot,
        message: `Row ${index + 1}: Unknown slot ${entry.slot}.`,
      });
    }
    if (!lookups.sections.has(entry.section)) {
      errors.push({
        kind: "UNKNOWN_SECTION",
        index,
        day: entry.day,
        slot: entry.slot,
        message: `Row ${index + 1}: Section "${entry.section}" does not exist in active campus directory.`,
      });
    }
    if (!lookups.subjects.has(entry.subject)) {
      errors.push({
        kind: "UNKNOWN_SUBJECT",
        index,
        day: entry.day,
        slot: entry.slot,
        message: `Row ${index + 1}: Subject "${entry.subject}" does not exist in active courses.`,
      });
    }
    if (!lookups.teachers.has(entry.teacher)) {
      errors.push({
        kind: "UNKNOWN_TEACHER",
        index,
        day: entry.day,
        slot: entry.slot,
        message: `Row ${index + 1}: Faculty code "${entry.teacher}" does not exist.`,
      });
    }
    if (!lookups.rooms.has(entry.room)) {
      errors.push({
        kind: "UNKNOWN_ROOM",
        index,
        day: entry.day,
        slot: entry.slot,
        message: `Row ${index + 1}: Room "${entry.room}" does not exist.`,
      });
    }

    const sectionKey = `${entry.day}:${entry.slot}:${entry.section}`;
    if (sectionDaySlotMap.has(sectionKey)) {
      errors.push({
        kind: "SECTION_CLASH",
        index,
        day: entry.day,
        slot: entry.slot,
        message: `Row ${index + 1}: Section ${entry.section} already has a class on Day ${entry.day}, Slot ${entry.slot} (row ${sectionDaySlotMap.get(sectionKey)! + 1}).`,
      });
    } else {
      sectionDaySlotMap.set(sectionKey, index);
    }

    const roomKey = `${entry.day}:${entry.slot}:${entry.room}`;
    if (roomDaySlotMap.has(roomKey)) {
      errors.push({
        kind: "ROOM_CLASH",
        index,
        day: entry.day,
        slot: entry.slot,
        message: `Row ${index + 1}: Room ${entry.room} double-booked on Day ${entry.day}, Slot ${entry.slot} (row ${roomDaySlotMap.get(roomKey)! + 1}).`,
      });
    } else {
      roomDaySlotMap.set(roomKey, index);
    }

    const teacherKey = `${entry.day}:${entry.slot}:${entry.teacher}`;
    if (teacherDaySlotMap.has(teacherKey)) {
      errors.push({
        kind: "TEACHER_CLASH",
        index,
        day: entry.day,
        slot: entry.slot,
        message: `Row ${index + 1}: Faculty ${entry.teacher} double-booked on Day ${entry.day}, Slot ${entry.slot} (row ${teacherDaySlotMap.get(teacherKey)! + 1}).`,
      });
    } else {
      teacherDaySlotMap.set(teacherKey, index);
    }

    if (entry.slot === CAMPUS_BREAK_SLOT) {
      breakSlotSessions++;
      const issue: TimetableValidationIssue = {
        kind: "BREAK_SLOT_VIOLATION",
        index,
        day: entry.day,
        slot: entry.slot,
        message: `Row ${index + 1}: Slot 5 (13:00-14:00) is the universal campus break (${entry.section} / ${entry.room}).`,
      };
      if (options?.allowBreakSlot) {
        warnings.push(issue);
      } else {
        errors.push(issue);
      }
    }

    if (isReservedBufferRoom(entry.room)) {
      bufferRoomSessions++;
      const issue: TimetableValidationIssue = {
        kind: "BUFFER_ROOM_VIOLATION",
        index,
        day: entry.day,
        slot: entry.slot,
        message: `Row ${index + 1}: Room ${entry.room} is a reserved empty emergency buffer room (*05/*08).`,
      };
      if (options?.allowReservedBufferRooms) {
        warnings.push(issue);
      } else {
        errors.push(issue);
      }
    }

    uniqueTeachers.add(entry.teacher);
    uniqueRooms.add(entry.room);
    const slotSet = sectionSlots.get(entry.section) ?? new Set<number>();
    slotSet.add(entry.slot);
    sectionSlots.set(entry.section, slotSet);
  });

  let fullDaySections = 0;
  let afternoonSections = 0;
  for (const slotSet of sectionSlots.values()) {
    if (classifySectionShift(slotSet) === "FULL_DAY") {
      fullDaySections++;
    } else {
      afternoonSections++;
    }
  }

  return {
    isValid: errors.length === 0,
    summary: {
      totalSessions: entries.length,
      lectureCount,
      labCount,
      uniqueSections: sectionSlots.size,
      fullDaySections,
      afternoonSections,
      uniqueTeachers: uniqueTeachers.size,
      uniqueRoomsUsed: uniqueRooms.size,
      breakSlotSessions,
      bufferRoomSessions,
    },
    errors,
    warnings,
  };
}
