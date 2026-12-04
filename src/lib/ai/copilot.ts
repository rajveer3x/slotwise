import "server-only";
import { z } from "zod";
import { RoomKind, SessionStatus } from "@/generated/prisma/enums";
import { getDb } from "@/server/db";
import { CAMPUS_OPS_ROLES } from "@/server/auth/campus-scope";
import {
  defaultIstDateString,
  findNearestFreeRooms,
  getRoomAvailabilitySnapshot,
  parseIsoDateOnly,
} from "@/server/services/rooms";

export const aiRoomSearchSchema = z.object({
  prompt: z.string().trim().min(2, "Enter a search prompt.").max(300),
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  timeSlotId: z.string().trim().optional(),
});

export const aiReallocateSchema = z.object({
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  timeSlotId: z.string().trim().min(1, "Select a time slot."),
  sourceRoomNumber: z.string().trim().min(1, "Enter source room number."),
  reason: z.string().trim().max(240).optional(),
});

export interface ParsedRoomIntent {
  buildingCode?: string;
  floor?: number;
  minCapacity?: number;
  roomKind?: RoomKind;
  slotNumberHint?: number;
  requireProjector: boolean;
  requireSmartBoard: boolean;
  requireAC: boolean;
  requireAccessible: boolean;
}

export function parseRoomSearchPrompt(prompt: string): ParsedRoomIntent {
  const lower = prompt.toLowerCase();
  const intent: ParsedRoomIntent = {
    requireProjector: lower.includes("projector"),
    requireSmartBoard: lower.includes("smartboard") || lower.includes("smart board"),
    requireAC: /\bac\b|air\s*conditioned/.test(lower),
    requireAccessible: lower.includes("accessible") || lower.includes("wheelchair"),
  };

  const blockMatch = lower.match(/\b(?:block|building|bldg)\s*(25|26|27|28|29|33|34|37|38)\b/);
  if (blockMatch) {
    intent.buildingCode = blockMatch[1];
  } else {
    const bareBlock = lower.match(/\b(25|26|27|28|29|33|34|37|38)\b/);
    if (bareBlock) intent.buildingCode = bareBlock[1];
  }

  const floorMatch = lower.match(/\b(?:floor|fl)\s*(\d)\b|(\d)(?:st|nd|rd|th)\s*floor\b/);
  if (floorMatch) {
    intent.floor = Number(floorMatch[1] ?? floorMatch[2]);
  }

  const capMatch = lower.match(
    /(?:capacity|seats?|for|min)\s*(?:>=|of)?\s*(\d{2,3})|(\d{2,3})\s*(?:\+?\s*)?(?:seats?|students?|cap)/
  );
  if (capMatch) {
    intent.minCapacity = Number(capMatch[1] ?? capMatch[2]);
  }

  if (lower.includes("lab") || lower.includes("computer")) {
    intent.roomKind = RoomKind.COMPUTER_LAB;
  } else if (lower.includes("lecture hall") || lower.includes("hall") || lower.includes("auditorium")) {
    intent.roomKind = RoomKind.LECTURE_HALL;
  } else if (lower.includes("classroom")) {
    intent.roomKind = RoomKind.CLASSROOM;
  }

  const slotMatch = lower.match(/\bslot\s*([1-8])\b/);
  if (slotMatch) {
    intent.slotNumberHint = Number(slotMatch[1]);
  } else {
    const amPmMatch = lower.match(/\b(\d{1,2})\s*(?::\d{2})?\s*(am|pm)\b/);
    const clockMatch = lower.match(/\b(0?[9]|1[0-6]):\d{2}\b/);
    if (amPmMatch) {
      let hr = Number(amPmMatch[1]);
      if (amPmMatch[2] === "pm" && hr < 12) hr += 12;
      if (amPmMatch[2] === "am" && hr === 12) hr = 0;
      if (hr >= 9 && hr <= 16) {
        intent.slotNumberHint = hr - 8;
      }
    } else if (clockMatch) {
      const hr = Number(clockMatch[1]);
      if (hr >= 9 && hr <= 16) {
        intent.slotNumberHint = hr - 8;
      }
    }
  }

  return intent;
}

export async function runCopilotRoomSearch(
  departmentId: string,
  rawInput: unknown
) {
  const parsed = aiRoomSearchSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false as const,
      status: 400 as const,
      code: "VALIDATION_ERROR" as const,
      message: parsed.error.issues[0]?.message ?? "Invalid room search prompt.",
    };
  }

  const intent = parseRoomSearchPrompt(parsed.data.prompt);
  const date = parsed.data.date ?? defaultIstDateString();
  const db = getDb();

  let targetSlotId = parsed.data.timeSlotId;
  if (!targetSlotId && intent.slotNumberHint) {
    const slotRow = await db.timeSlot.findFirst({
      where: { departmentId, slotNumber: intent.slotNumberHint, archived: false },
      select: { id: true },
    });
    if (slotRow) targetSlotId = slotRow.id;
  }

  let targetBuildingId: string | undefined;
  if (intent.buildingCode) {
    const bRow = await db.building.findFirst({
      where: { departmentId, code: intent.buildingCode },
      select: { id: true },
    });
    if (bRow) targetBuildingId = bRow.id;
  }

  const snapshot = await getRoomAvailabilitySnapshot(departmentId, {
    date,
    timeSlotId: targetSlotId,
    buildingId: targetBuildingId,
    floor: intent.floor,
    roomKind: intent.roomKind,
    minCapacity: intent.minCapacity,
    onlyFree: true,
  });

  const equipmentFiltered = snapshot.rooms.filter((r) => {
    if (intent.requireProjector && !r.hasProjector) return false;
    if (intent.requireSmartBoard && !r.hasSmartBoard) return false;
    if (intent.requireAC && !r.hasAC) return false;
    if (intent.requireAccessible && !r.isAccessible) return false;
    return true;
  });

  const topMatches = equipmentFiltered.slice(0, 8);
  const parts: string[] = [];
  if (intent.buildingCode) parts.push(`Block ${intent.buildingCode}`);
  if (intent.floor !== undefined) parts.push(`Floor ${intent.floor}`);
  if (intent.roomKind) parts.push(intent.roomKind.replace("_", " "));
  if (intent.minCapacity) parts.push(`capacity >= ${intent.minCapacity}`);
  if (intent.requireProjector) parts.push("Projector");
  if (intent.requireSmartBoard) parts.push("SmartBoard");
  if (intent.requireAC) parts.push("AC");
  if (intent.requireAccessible) parts.push("Accessible");

  const summary =
    topMatches.length > 0
      ? `Found ${equipmentFiltered.length} empty room(s) on ${snapshot.date} (${snapshot.timeSlotLabel})${parts.length ? ` matching ${parts.join(", ")}` : ""}. Best fit: Room ${topMatches[0].roomNumber} (Block ${topMatches[0].buildingCode}, cap ${topMatches[0].capacity}).`
      : `No empty rooms matched all filters on ${snapshot.date} (${snapshot.timeSlotLabel}). Try relaxing floor or building constraints.`;

  return {
    ok: true as const,
    status: 200 as const,
    date: snapshot.date,
    timeSlotId: snapshot.timeSlotId,
    timeSlotLabel: snapshot.timeSlotLabel,
    interpretedFilters: {
      buildingId: targetBuildingId ?? "",
      ...intent,
    },
    summary,
    totalMatches: equipmentFiltered.length,
    matches: topMatches,
  };
}

export async function runCopilotReallocateRecommendation(
  actorId: string | null,
  rawInput: unknown
) {
  if (!actorId) {
    return { ok: false as const, status: 401 as const, code: "UNAUTHORIZED" as const, message: "Authentication required." };
  }
  const db = getDb();
  const actor = await db.user.findUnique({
    where: { id: actorId },
    select: { active: true, role: true, departmentId: true },
  });
  if (!actor?.active) {
    return { ok: false as const, status: 401 as const, code: "UNAUTHORIZED" as const, message: "Authentication required." };
  }
  if (!CAMPUS_OPS_ROLES.includes(actor.role)) {
    return { ok: false as const, status: 403 as const, code: "FORBIDDEN" as const, message: "Operations role required for AI reallocation plans." };
  }

  const parsed = aiReallocateSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false as const,
      status: 400 as const,
      code: "VALIDATION_ERROR" as const,
      message: parsed.error.issues[0]?.message ?? "Invalid reallocation request.",
    };
  }

  const targetDate = parsed.data.date ?? defaultIstDateString();
  const dateObj = parseIsoDateOnly(targetDate);

  const sourceRoom = await db.room.findFirst({
    where: {
      departmentId: actor.departmentId,
      OR: [{ roomNumber: parsed.data.sourceRoomNumber }, { code: parsed.data.sourceRoomNumber }],
    },
    include: { building: { select: { code: true } } },
  });
  if (!sourceRoom) {
    return { ok: false as const, status: 404 as const, code: "NOT_FOUND" as const, message: `Room ${parsed.data.sourceRoomNumber} not found.` };
  }

  const occupant = await db.classSession.findFirst({
    where: {
      departmentId: actor.departmentId,
      roomId: sourceRoom.id,
      date: dateObj,
      timeSlotId: parsed.data.timeSlotId,
      status: { in: [SessionStatus.SCHEDULED, SessionStatus.IN_PROGRESS, SessionStatus.RESCHEDULED] },
    },
    include: {
      section: { select: { code: true, strength: true, studentCount: true } },
      course: { select: { code: true, name: true, defaultRoomKind: true } },
      activeTeacher: { select: { user: { select: { name: true } } } },
    },
  });

  const minCapacity = occupant
    ? occupant.section.studentCount ?? occupant.section.strength
    : Math.min(sourceRoom.capacity, 60);

  const candidates = await findNearestFreeRooms(db, {
    departmentId: actor.departmentId,
    date: dateObj,
    timeSlotId: parsed.data.timeSlotId,
    sourceBuildingId: sourceRoom.buildingId,
    sourceFloor: sourceRoom.floor ?? 0,
    minCapacity,
    preferredRoomKind: occupant?.course.defaultRoomKind ?? sourceRoom.roomKind ?? undefined,
    excludeRoomId: sourceRoom.id,
    limit: 5,
  });

  const reasoning = occupant
    ? `Room ${sourceRoom.roomNumber ?? sourceRoom.code} currently hosts ${occupant.course.code} (${occupant.section.code}, ${minCapacity} students) with ${occupant.activeTeacher.user.name}. Ranked ${candidates.length} conflict-free rooms by same-floor priority, BuildingDistance walking minutes, room type (${occupant.course.defaultRoomKind ?? "CLASSROOM"}), and seat capacity >= ${minCapacity}.`
    : `Room ${sourceRoom.roomNumber ?? sourceRoom.code} is already free on ${targetDate}; ranked ${candidates.length} nearby backup rooms with capacity >= ${minCapacity}.`;

  return {
    ok: true as const,
    status: 200 as const,
    date: targetDate,
    sourceRoom: sourceRoom.roomNumber ?? sourceRoom.code,
    occupant: occupant
      ? {
          sessionId: occupant.id,
          courseCode: occupant.course.code,
          sectionCode: occupant.section.code,
          teacherName: occupant.activeTeacher.user.name,
          sectionSize: minCapacity,
        }
      : null,
    reasoning,
    recommendations: candidates,
  };
}
