import "server-only";
import { revalidatePath, revalidateTag } from "next/cache";
import { Prisma } from "@/generated/prisma/client";
import { RoomKind, SessionStatus, SessionType } from "@/generated/prisma/enums";
import { getDb } from "@/server/db";
import { AccessError, requireSession } from "@/server/auth/session";
import {
  assertTeacherSessionOwnership,
  CAMPUS_OPS_ROLES,
  requireCampusRole,
} from "@/server/auth/campus-scope";
import {
  roomAllocateSchema,
  type RoomAllocateInput,
} from "@/features/rooms/schema";

const ACTIVE_SESSION_STATUSES: SessionStatus[] = [
  SessionStatus.SCHEDULED,
  SessionStatus.IN_PROGRESS,
  SessionStatus.RESCHEDULED,
];

export interface NearbyFreeRoom {
  roomId: string;
  roomNumber: string;
  buildingId: string | null;
  buildingCode: string;
  buildingName: string;
  floor: number;
  roomKind: RoomKind;
  capacity: number;
  walkingMinutes: number;
  sameBuilding: boolean;
  sameFloor: boolean;
  hasProjector: boolean;
  hasSmartBoard: boolean;
  hasAC: boolean;
  isAccessible: boolean;
}

export interface RoomFinderBuildingSummary {
  id: string;
  code: string;
  name: string;
  campusZone: string;
  floors: number;
  totalRooms: number;
  freeRooms: number;
  floorSummaries: Array<{
    floor: number;
    totalRooms: number;
    freeRooms: number;
  }>;
}

export interface RoomAvailabilityCard {
  id: string;
  roomNumber: string;
  name: string;
  buildingId: string | null;
  buildingCode: string;
  buildingName: string;
  floor: number;
  roomKind: RoomKind;
  capacity: number;
  hasProjector: boolean;
  hasSmartBoard: boolean;
  hasAC: boolean;
  isAccessible: boolean;
  isActive: boolean;
  isFree: boolean;
  occupiedBy: {
    sessionId: string;
    sectionCode: string;
    courseCode: string;
    courseName: string;
    teacherName: string;
    teacherCode: string | null;
    sessionType: SessionType;
    status: SessionStatus;
  } | null;
}

export interface RoomAvailabilitySnapshot {
  date: string;
  timeSlotId: string;
  timeSlotLabel: string;
  generatedAt: string;
  totals: {
    totalRooms: number;
    freeRooms: number;
    occupiedRooms: number;
  };
  buildings: RoomFinderBuildingSummary[];
  rooms: RoomAvailabilityCard[];
}

export type AllocateRoomResult =
  | {
      ok: true;
      sessionId: string;
      roomNumber: string;
      date: string;
      timeSlotLabel: string;
      message: string;
    }
  | {
      ok: false;
      status: 400 | 401 | 403 | 404 | 409;
      code:
        | "UNAUTHORIZED"
        | "FORBIDDEN"
        | "VALIDATION_ERROR"
        | "NOT_FOUND"
        | "ROOM_INACTIVE"
        | "CAPACITY_EXCEEDED"
        | "CLASH_CONFLICT";
      message: string;
      conflictTarget?: "room" | "section" | "teacher";
      alternatives?: NearbyFreeRoom[];
    };

export function defaultIstDateString(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

export function parseIsoDateOnly(dateStr: string): Date {
  const [yStr, mStr, dStr] = dateStr.split("-");
  const y = Number(yStr);
  const m = Number(mStr);
  const d = Number(dStr);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (
    Number.isNaN(dt.getTime()) ||
    dt.getUTCFullYear() !== y ||
    dt.getUTCMonth() !== m - 1 ||
    dt.getUTCDate() !== d
  ) {
    throw new Error(`Invalid calendar date: ${dateStr}`);
  }
  return dt;
}

export function formatUtcDateOnly(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function safeRevalidateOccupancy() {
  try {
    revalidateTag("occupancy", "max");
    revalidatePath("/dashboard/rooms");
  } catch {
    // Revalidation APIs require an active Next.js request context; skip in isolated unit/integration runs.
  }
}

export async function findNearestFreeRooms(
  dbClient: Pick<ReturnType<typeof getDb>, "$queryRaw">,
  params: {
    departmentId: string;
    date: Date;
    timeSlotId: string;
    sourceBuildingId: string | null;
    sourceFloor: number;
    minCapacity: number;
    preferredRoomKind?: RoomKind;
    excludeRoomId?: string;
    limit?: number;
  }
): Promise<NearbyFreeRoom[]> {
  const limit = params.limit ?? 3;
  const preferredKind = params.preferredRoomKind ?? null;
  const excludeRoomId = params.excludeRoomId ?? "";
  const sourceBuildingId = params.sourceBuildingId ?? "";

  type RawNearbyRow = {
    roomId: string;
    roomNumber: string;
    buildingId: string | null;
    buildingCode: string | null;
    buildingName: string | null;
    floor: number;
    roomKind: RoomKind;
    capacity: number;
    walkingMinutes: number;
    sameBuilding: boolean;
    sameFloor: boolean;
    hasProjector: boolean;
    hasSmartBoard: boolean;
    hasAC: boolean;
    isAccessible: boolean;
  };

  const rows = await dbClient.$queryRaw<RawNearbyRow[]>`
    SELECT
      r.id AS "roomId",
      COALESCE(r."roomNumber", r.code) AS "roomNumber",
      r."buildingId" AS "buildingId",
      COALESCE(b.code, 'DEPT') AS "buildingCode",
      COALESCE(b.name, 'Department Room') AS "buildingName",
      r.floor AS floor,
      r."roomKind" AS "roomKind",
      r.capacity AS capacity,
      CASE
        WHEN r."buildingId" = ${sourceBuildingId} THEN 0
        ELSE COALESCE(bd."walkingMinutes", 15)
      END AS "walkingMinutes",
      (r."buildingId" IS NOT NULL AND r."buildingId" = ${sourceBuildingId}) AS "sameBuilding",
      (r."buildingId" IS NOT NULL AND r."buildingId" = ${sourceBuildingId} AND r.floor = ${params.sourceFloor}) AS "sameFloor",
      r."hasProjector" AS "hasProjector",
      r."hasSmartBoard" AS "hasSmartBoard",
      r."hasAC" AS "hasAC",
      r."isAccessible" AS "isAccessible"
    FROM "Room" r
    LEFT JOIN "Building" b ON b.id = r."buildingId"
    LEFT JOIN "BuildingDistance" bd
      ON bd."departmentId" = ${params.departmentId}
     AND bd."fromBuildingId" = ${sourceBuildingId}
     AND bd."toBuildingId" = r."buildingId"
    WHERE r."departmentId" = ${params.departmentId}
      AND r."isActive" = true
      AND r.archived = false
      AND r.capacity >= ${params.minCapacity}
      AND r.id <> ${excludeRoomId}
      AND NOT EXISTS (
        SELECT 1
        FROM "ClassSession" cs
        WHERE cs."roomId" = r.id
          AND cs.date = ${params.date}::date
          AND cs."timeSlotId" = ${params.timeSlotId}
          AND cs.status IN ('SCHEDULED'::"SessionStatus", 'IN_PROGRESS'::"SessionStatus", 'RESCHEDULED'::"SessionStatus")
      )
    ORDER BY
      CASE WHEN ${preferredKind}::text IS NOT NULL AND r."roomKind"::text = ${preferredKind}::text THEN 0 ELSE 1 END,
      CASE
        WHEN r."buildingId" = ${sourceBuildingId} AND r.floor = ${params.sourceFloor} THEN 0
        WHEN r."buildingId" = ${sourceBuildingId} THEN 1
        ELSE 2
      END,
      CASE WHEN r."buildingId" = ${sourceBuildingId} THEN ABS(r.floor - ${params.sourceFloor}) ELSE 0 END,
      CASE WHEN r."buildingId" = ${sourceBuildingId} THEN 0 ELSE COALESCE(bd."walkingMinutes", 99) END,
      r.capacity ASC,
      COALESCE(r."roomNumber", r.code) ASC
    LIMIT ${limit}
  `;

  return rows.map((row) => ({
    roomId: row.roomId,
    roomNumber: row.roomNumber,
    buildingId: row.buildingId,
    buildingCode: row.buildingCode ?? "DEPT",
    buildingName: row.buildingName ?? "Department Room",
    floor: row.floor,
    roomKind: row.roomKind,
    capacity: row.capacity,
    walkingMinutes: Number(row.walkingMinutes),
    sameBuilding: Boolean(row.sameBuilding),
    sameFloor: Boolean(row.sameFloor),
    hasProjector: row.hasProjector,
    hasSmartBoard: row.hasSmartBoard,
    hasAC: row.hasAC,
    isAccessible: row.isAccessible,
  }));
}

export async function getRoomFinderMetadata(actorId?: string) {
  const actor = actorId
    ? await getDb().user.findUnique({
        where: { id: actorId },
        select: { id: true, name: true, role: true, active: true, departmentId: true, department: { select: { name: true, timezone: true } } },
      })
    : await requireSession();
  if (!actor?.active) throw new AccessError("UNAUTHORIZED");

  const db = getDb();
  const [buildings, timeSlots, facultyRecord, sections, courses] = await Promise.all([
    db.building.findMany({
      where: { departmentId: actor.departmentId },
      orderBy: { code: "asc" },
      select: { id: true, code: true, name: true, campusZone: true, floors: true, totalRooms: true },
    }),
    db.timeSlot.findMany({
      where: { departmentId: actor.departmentId, archived: false },
      orderBy: [{ slotNumber: "asc" }, { startMinute: "asc" }],
      select: { id: true, label: true, slotNumber: true, startMinute: true, endMinute: true },
    }),
    actor.role === "FACULTY"
      ? db.faculty.findUnique({
          where: { userId: actor.id },
          select: { id: true, employeeCode: true, homeBlock: true },
        })
      : Promise.resolve(null),
    db.section.findMany({
      where: { departmentId: actor.departmentId, archived: false },
      orderBy: { code: "asc" },
      select: { id: true, code: true, name: true, strength: true, studentCount: true, homeBuildingCode: true },
    }),
    db.course.findMany({
      where: { departmentId: actor.departmentId, archived: false },
      orderBy: { code: "asc" },
      select: { id: true, code: true, name: true, defaultRoomKind: true },
    }),
  ]);

  // Deduplicate timeSlots if non-CSE departments have weekday rows at same startMinute
  const uniqueSlots = timeSlots.filter((slot, idx, arr) => {
    if (slot.slotNumber != null) {
      return arr.findIndex((s) => s.slotNumber === slot.slotNumber) === idx;
    }
    return arr.findIndex((s) => s.startMinute === slot.startMinute) === idx;
  });

  const canModifyRooms = actor.role !== "STUDENT";
  const todayStr = defaultIstDateString();
  const todayDate = parseIsoDateOnly(todayStr);

  const schedulableSessions = canModifyRooms
    ? await db.classSession.findMany({
        where: {
          departmentId: actor.departmentId,
          status: { in: ACTIVE_SESSION_STATUSES },
          date: { gte: todayDate },
          ...(actor.role === "FACULTY"
            ? {
                OR: [
                  { scheduledTeacherId: facultyRecord?.id ?? "__none__" },
                  { activeTeacherId: facultyRecord?.id ?? "__none__" },
                ],
              }
            : {}),
        },
        orderBy: [{ date: "asc" }, { timeSlot: { slotNumber: "asc" } }],
        take: 150,
        select: {
          id: true,
          date: true,
          timeSlotId: true,
          timeSlot: { select: { label: true, slotNumber: true } },
          sectionId: true,
          section: { select: { code: true, strength: true, studentCount: true } },
          course: { select: { code: true, name: true } },
          room: { select: { id: true, roomNumber: true, code: true } },
          activeTeacher: {
            select: { id: true, employeeCode: true, user: { select: { name: true } } },
          },
        },
      })
    : [];

  return {
    actor,
    buildings,
    timeSlots: uniqueSlots,
    myFaculty: facultyRecord,
    sections,
    courses,
    schedulableSessions: schedulableSessions.map((s) => ({
      id: s.id,
      date: formatUtcDateOnly(s.date),
      timeSlotId: s.timeSlotId,
      timeSlotLabel: s.timeSlot.label,
      sectionId: s.sectionId,
      sectionCode: s.section.code,
      sectionSize: s.section.studentCount ?? s.section.strength,
      courseCode: s.course.code,
      courseName: s.course.name,
      currentRoomId: s.room.id,
      currentRoomNumber: s.room.roomNumber ?? s.room.code,
      teacherName: s.activeTeacher.user.name,
    })),
  };
}

export async function getRoomAvailabilitySnapshot(
  actorDepartmentId: string,
  params: {
    date: string;
    timeSlotId?: string;
    buildingId?: string;
    floor?: number;
    roomKind?: RoomKind;
    minCapacity?: number;
    onlyFree?: boolean;
  }
): Promise<RoomAvailabilitySnapshot> {
  const db = getDb();
  const dateObj = parseIsoDateOnly(params.date);

  const slots = await db.timeSlot.findMany({
    where: { departmentId: actorDepartmentId, archived: false },
    orderBy: [{ slotNumber: "asc" }, { startMinute: "asc" }],
    select: { id: true, label: true, slotNumber: true },
  });
  const selectedSlot =
    (params.timeSlotId && slots.find((s) => s.id === params.timeSlotId)) ?? slots[0];
  if (!selectedSlot) {
    return {
      date: params.date,
      timeSlotId: "",
      timeSlotLabel: "No slots",
      generatedAt: new Date().toISOString(),
      totals: { totalRooms: 0, freeRooms: 0, occupiedRooms: 0 },
      buildings: [],
      rooms: [],
    };
  }

  const [buildings, rooms, activeSessions] = await Promise.all([
    db.building.findMany({
      where: { departmentId: actorDepartmentId },
      orderBy: { code: "asc" },
      select: { id: true, code: true, name: true, campusZone: true, floors: true },
    }),
    db.room.findMany({
      where: { departmentId: actorDepartmentId, isActive: true, archived: false },
      orderBy: [{ floor: "asc" }, { roomNumber: "asc" }, { code: "asc" }],
      select: {
        id: true,
        code: true,
        name: true,
        roomNumber: true,
        buildingId: true,
        building: { select: { code: true, name: true } },
        floor: true,
        type: true,
        roomKind: true,
        capacity: true,
        hasProjector: true,
        hasSmartBoard: true,
        hasAC: true,
        isAccessible: true,
        isActive: true,
      },
    }),
    db.classSession.findMany({
      where: {
        departmentId: actorDepartmentId,
        date: dateObj,
        timeSlotId: selectedSlot.id,
        status: { in: ACTIVE_SESSION_STATUSES },
      },
      select: {
        id: true,
        roomId: true,
        sessionType: true,
        status: true,
        section: { select: { code: true } },
        course: { select: { code: true, name: true } },
        activeTeacher: {
          select: { employeeCode: true, user: { select: { name: true } } },
        },
      },
    }),
  ]);

  const sessionByRoomId = new Map(activeSessions.map((s) => [s.roomId, s]));
  const buildingFloorMap = new Map<string, Map<number, { totalRooms: number; freeRooms: number }>>();
  for (const b of buildings) {
    buildingFloorMap.set(b.id, new Map());
  }

  let freeRoomsTotal = 0;
  const allCards: RoomAvailabilityCard[] = rooms.map((r) => {
    const occ = sessionByRoomId.get(r.id);
    const isFree = !occ;
    const floorNum = r.floor ?? 0;
    const resolvedKind =
      r.roomKind ?? (r.type === "LAB" ? RoomKind.COMPUTER_LAB : RoomKind.CLASSROOM);
    if (isFree) freeRoomsTotal++;

    if (r.buildingId) {
      const fMap = buildingFloorMap.get(r.buildingId);
      if (fMap) {
        const prev = fMap.get(floorNum) ?? { totalRooms: 0, freeRooms: 0 };
        prev.totalRooms += 1;
        if (isFree) prev.freeRooms += 1;
        fMap.set(floorNum, prev);
      }
    }

    return {
      id: r.id,
      roomNumber: r.roomNumber ?? r.code,
      name: r.name,
      buildingId: r.buildingId,
      buildingCode: r.building?.code ?? "DEPT",
      buildingName: r.building?.name ?? "Department Room",
      floor: floorNum,
      roomKind: resolvedKind,
      capacity: r.capacity,
      hasProjector: r.hasProjector,
      hasSmartBoard: r.hasSmartBoard,
      hasAC: r.hasAC,
      isAccessible: r.isAccessible,
      isActive: r.isActive,
      isFree,
      occupiedBy: occ
        ? {
            sessionId: occ.id,
            sectionCode: occ.section.code,
            courseCode: occ.course.code,
            courseName: occ.course.name,
            teacherName: occ.activeTeacher.user.name,
            teacherCode: occ.activeTeacher.employeeCode,
            sessionType: occ.sessionType,
            status: occ.status,
          }
        : null,
    };
  });

  const buildingSummaries: RoomFinderBuildingSummary[] = buildings.map((b) => {
    const fMap = buildingFloorMap.get(b.id) ?? new Map();
    const floorSummaries = Array.from(fMap.entries())
      .sort((a, c) => a[0] - c[0])
      .map(([floor, stats]) => ({ floor, ...stats }));
    const totalRooms = floorSummaries.reduce((acc, f) => acc + f.totalRooms, 0);
    const freeRooms = floorSummaries.reduce((acc, f) => acc + f.freeRooms, 0);
    return {
      id: b.id,
      code: b.code,
      name: b.name,
      campusZone: b.campusZone,
      floors: b.floors,
      totalRooms,
      freeRooms,
      floorSummaries,
    };
  });

  const filteredRooms = allCards.filter((card) => {
    if (params.buildingId && card.buildingId !== params.buildingId) return false;
    if (params.floor !== undefined && card.floor !== params.floor) return false;
    if (params.roomKind && card.roomKind !== params.roomKind) return false;
    if (params.minCapacity !== undefined && card.capacity < params.minCapacity) return false;
    if (params.onlyFree && !card.isFree) return false;
    return true;
  });

  return {
    date: params.date,
    timeSlotId: selectedSlot.id,
    timeSlotLabel: selectedSlot.label,
    generatedAt: new Date().toISOString(),
    totals: {
      totalRooms: rooms.length,
      freeRooms: freeRoomsTotal,
      occupiedRooms: rooms.length - freeRoomsTotal,
    },
    buildings: buildingSummaries,
    rooms: filteredRooms,
  };
}

export async function getRoomDetail(
  departmentId: string,
  roomNumberOrCode: string,
  dateStr?: string
) {
  const db = getDb();
  const decoded = decodeURIComponent(roomNumberOrCode).trim();
  const room = await db.room.findFirst({
    where: {
      departmentId,
      OR: [{ roomNumber: decoded }, { code: decoded }],
    },
    include: {
      building: { select: { id: true, code: true, name: true, campusZone: true, floors: true } },
    },
  });

  if (!room) return null;

  const targetDate = dateStr && /^\d{4}-\d{2}-\d{2}$/.test(dateStr) ? dateStr : defaultIstDateString();
  const dateObj = parseIsoDateOnly(targetDate);

  const [timeSlots, sessions] = await Promise.all([
    db.timeSlot.findMany({
      where: { departmentId, archived: false },
      orderBy: [{ slotNumber: "asc" }, { startMinute: "asc" }],
      select: { id: true, label: true, slotNumber: true, startMinute: true },
    }),
    db.classSession.findMany({
      where: {
        departmentId,
        roomId: room.id,
        date: dateObj,
        status: { in: ACTIVE_SESSION_STATUSES },
      },
      select: {
        id: true,
        timeSlotId: true,
        sessionType: true,
        status: true,
        section: { select: { id: true, code: true } },
        course: { select: { id: true, code: true, name: true } },
        activeTeacher: { select: { id: true, employeeCode: true, user: { select: { name: true } } } },
      },
    }),
  ]);

  const uniqueSlots = timeSlots.filter((slot, idx, arr) => {
    if (slot.slotNumber != null) {
      return arr.findIndex((s) => s.slotNumber === slot.slotNumber) === idx;
    }
    return arr.findIndex((s) => s.startMinute === slot.startMinute) === idx;
  });

  const sessionBySlot = new Map(sessions.map((s) => [s.timeSlotId, s]));

  return {
    date: targetDate,
    room: {
      id: room.id,
      roomNumber: room.roomNumber ?? room.code,
      name: room.name,
      buildingId: room.buildingId,
      buildingCode: room.building?.code ?? "DEPT",
      buildingName: room.building?.name ?? "Department Room",
      campusZone: room.building?.campusZone ?? "Campus",
      floor: room.floor ?? 0,
      roomKind:
        room.roomKind ??
        (room.type === "LAB" ? RoomKind.COMPUTER_LAB : RoomKind.CLASSROOM),
      capacity: room.capacity,
      hasProjector: room.hasProjector,
      hasSmartBoard: room.hasSmartBoard,
      hasAC: room.hasAC,
      isAccessible: room.isAccessible,
      isActive: room.isActive,
    },
    slots: uniqueSlots.map((slot) => {
      const s = sessionBySlot.get(slot.id);
      return {
        timeSlotId: slot.id,
        label: slot.label,
        slotNumber: slot.slotNumber,
        isFree: !s,
        session: s
          ? {
              id: s.id,
              sectionCode: s.section.code,
              courseCode: s.course.code,
              courseName: s.course.name,
              teacherName: s.activeTeacher.user.name,
              teacherCode: s.activeTeacher.employeeCode,
              sessionType: s.sessionType,
              status: s.status,
            }
          : null,
      };
    }),
  };
}

function classifyP2002Target(error: Prisma.PrismaClientKnownRequestError): "room" | "section" | "teacher" {
  const rawTarget = String(error.meta?.target ?? error.message ?? "");
  if (rawTarget.includes("section")) return "section";
  if (rawTarget.includes("teacher") || rawTarget.includes("activeTeacherId")) return "teacher";
  return "room";
}

export async function allocateOrRescheduleRoom(
  actorId: string | null,
  rawInput: unknown
): Promise<AllocateRoomResult> {
  if (!actorId) {
    return {
      ok: false,
      status: 401,
      code: "UNAUTHORIZED",
      message: "Authentication required.",
    };
  }

  let actor;
  try {
    // Load actor from DB and verify staff/ops role cleanly
    const dbUser = await getDb().user.findUnique({
      where: { id: actorId },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        active: true,
        departmentId: true,
        department: { select: { name: true, timezone: true } },
      },
    });
    if (!dbUser?.active) {
      return { ok: false, status: 401, code: "UNAUTHORIZED", message: "Authentication required." };
    }
    if (!["ADMIN", "COORDINATOR", "HOD", "FACULTY"].includes(dbUser.role)) {
      return {
        ok: false,
        status: 403,
        code: "FORBIDDEN",
        message: "Only faculty or coordinators can allocate or reschedule rooms.",
      };
    }
    actor = dbUser;
  } catch (err) {
    if (err instanceof AccessError && err.code === "UNAUTHORIZED") {
      return { ok: false, status: 401, code: "UNAUTHORIZED", message: "Authentication required." };
    }
    return { ok: false, status: 403, code: "FORBIDDEN", message: "Permission denied." };
  }

  const parsed = roomAllocateSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      status: 400,
      code: "VALIDATION_ERROR",
      message: parsed.error.issues[0]?.message ?? "Invalid allocation input.",
    };
  }
  const input: RoomAllocateInput = parsed.data;

  let dateObj: Date;
  try {
    dateObj = parseIsoDateOnly(input.date);
  } catch {
    return {
      ok: false,
      status: 400,
      code: "VALIDATION_ERROR",
      message: "Invalid calendar date.",
    };
  }

  const db = getDb();

  // Pre-fetch room & slot for alternative suggestions cleanly even if tx rolls back
  const targetRoom = await db.room.findFirst({
    where: { id: input.roomId, departmentId: actor.departmentId },
    select: {
      id: true,
      roomNumber: true,
      code: true,
      buildingId: true,
      floor: true,
      capacity: true,
      roomKind: true,
      isActive: true,
      archived: true,
    },
  });
  if (!targetRoom) {
    return { ok: false, status: 404, code: "NOT_FOUND", message: "Selected room does not exist in your department." };
  }
  if (!targetRoom.isActive || targetRoom.archived) {
    return { ok: false, status: 400, code: "ROOM_INACTIVE", message: "Selected room is inactive or archived." };
  }

  const timeSlot = await db.timeSlot.findFirst({
    where: { id: input.timeSlotId, departmentId: actor.departmentId, archived: false },
    select: { id: true, label: true },
  });
  if (!timeSlot) {
    return { ok: false, status: 404, code: "NOT_FOUND", message: "Selected time slot does not exist." };
  }

  let requiredCapacity = 1;
  let preferredRoomKind: RoomKind | undefined = targetRoom.roomKind ?? undefined;

  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const txOutcome = await db.$transaction(
      async (tx) => {
        // Lock target room row to serialize concurrent bookings targeting the same room
        await tx.$queryRaw`SELECT id FROM "Room" WHERE id = ${targetRoom.id} FOR UPDATE`;

        if (input.mode === "move_session") {
          const existing = await tx.classSession.findFirst({
            where: {
              id: input.classSessionId!,
              departmentId: actor.departmentId,
              status: { in: ACTIVE_SESSION_STATUSES },
            },
            include: {
              section: { select: { id: true, code: true, strength: true, studentCount: true } },
              course: { select: { id: true, code: true, name: true, defaultRoomKind: true } },
            },
          });
          if (!existing) {
            return {
              kind: "error" as const,
              status: 404 as const,
              code: "NOT_FOUND" as const,
              message: "Class session was not found or is no longer active.",
            };
          }

          await assertTeacherSessionOwnership(actor, existing);

          requiredCapacity = existing.section.studentCount ?? existing.section.strength;
          preferredRoomKind = existing.course.defaultRoomKind ?? targetRoom.roomKind ?? undefined;
          if (targetRoom.capacity < requiredCapacity) {
            return {
              kind: "error" as const,
              status: 400 as const,
              code: "CAPACITY_EXCEEDED" as const,
              message: `Room ${targetRoom.roomNumber ?? targetRoom.code} capacity (${targetRoom.capacity}) is smaller than section ${existing.section.code} (${requiredCapacity}).`,
            };
          }

          const updated = await tx.classSession.update({
            where: { id: existing.id },
            data: {
              roomId: targetRoom.id,
              date: dateObj,
              timeSlotId: timeSlot.id,
              status: SessionStatus.RESCHEDULED,
            },
          });

          await tx.reallocationLog.create({
            data: {
              departmentId: actor.departmentId,
              classSessionId: updated.id,
              action: "MANUAL_ROOM_RESCHEDULE",
              triggerSource: "MANUAL_RESCHEDULE",
              originalRoomId: existing.roomId,
              newRoomId: targetRoom.id,
              originalTeacherId: existing.activeTeacherId,
              newTeacherId: existing.activeTeacherId,
              aiReasoning: input.reason ?? `Relocated to ${targetRoom.roomNumber ?? targetRoom.code} (${timeSlot.label})`,
              isApproved: true,
            },
          });

          const recipients = await tx.sectionMembership.findMany({
            where: { departmentId: actor.departmentId, sectionId: existing.sectionId },
            select: { userId: true },
          });
          if (recipients.length > 0) {
            const changeId = `room-resched:${updated.id}:${Date.now()}`;
            await tx.notification.createMany({
              data: recipients.map((r) => ({
                departmentId: actor.departmentId,
                recipientId: r.userId,
                changeId,
                message: `Room updated (${existing.course.code}): Section ${existing.section.code} moved to Room ${targetRoom.roomNumber ?? targetRoom.code} on ${input.date} (${timeSlot.label}).`,
              })),
            });
          }

          return {
            kind: "ok" as const,
            sessionId: updated.id,
            message: `Relocated ${existing.course.code} (${existing.section.code}) to Room ${targetRoom.roomNumber ?? targetRoom.code} on ${input.date} (${timeSlot.label}).`,
          };
        }

        // mode === "book_extra"
        const section = await tx.section.findFirst({
          where: { id: input.sectionId!, departmentId: actor.departmentId, archived: false },
          select: { id: true, code: true, strength: true, studentCount: true },
        });
        const course = await tx.course.findFirst({
          where: { id: input.courseId!, departmentId: actor.departmentId, archived: false },
          select: { id: true, code: true, name: true, defaultRoomKind: true },
        });
        if (!section || !course) {
          return {
            kind: "error" as const,
            status: 404 as const,
            code: "NOT_FOUND" as const,
            message: "Section or subject not found in your department.",
          };
        }

        requiredCapacity = section.studentCount ?? section.strength;
        preferredRoomKind = course.defaultRoomKind ?? targetRoom.roomKind ?? undefined;
        if (targetRoom.capacity < requiredCapacity) {
          return {
            kind: "error" as const,
            status: 400 as const,
            code: "CAPACITY_EXCEEDED" as const,
            message: `Room ${targetRoom.roomNumber ?? targetRoom.code} capacity (${targetRoom.capacity}) is smaller than section ${section.code} (${requiredCapacity}).`,
          };
        }

        let teacherId: string;
        if (actor.role === "FACULTY") {
          const ownFaculty = await tx.faculty.findUnique({
            where: { userId: actor.id },
            select: { id: true, departmentId: true },
          });
          if (!ownFaculty || ownFaculty.departmentId !== actor.departmentId) {
            throw new AccessError("FORBIDDEN");
          }
          if (input.teacherId && input.teacherId !== ownFaculty.id) {
            throw new AccessError("FORBIDDEN");
          }
          teacherId = ownFaculty.id;
        } else {
          if (input.teacherId) {
            const picked = await tx.faculty.findFirst({
              where: { id: input.teacherId, departmentId: actor.departmentId, archived: false },
              select: { id: true },
            });
            if (!picked) {
              return {
                kind: "error" as const,
                status: 404 as const,
                code: "NOT_FOUND" as const,
                message: "Selected faculty member was not found.",
              };
            }
            teacherId = picked.id;
          } else {
            const fallbackFaculty = await tx.faculty.findFirst({
              where: { departmentId: actor.departmentId, archived: false },
              orderBy: { id: "asc" },
              select: { id: true },
            });
            if (!fallbackFaculty) {
              return {
                kind: "error" as const,
                status: 404 as const,
                code: "NOT_FOUND" as const,
                message: "No active faculty found to assign.",
              };
            }
            teacherId = fallbackFaculty.id;
          }
        }

        const created = await tx.classSession.create({
          data: {
            departmentId: actor.departmentId,
            date: dateObj,
            timeSlotId: timeSlot.id,
            sectionId: section.id,
            courseId: course.id,
            scheduledTeacherId: teacherId,
            activeTeacherId: teacherId,
            roomId: targetRoom.id,
            sessionType: SessionType.REGULAR_LECTURE,
            priority: 1,
            status: SessionStatus.SCHEDULED,
          },
        });

        await tx.reallocationLog.create({
          data: {
            departmentId: actor.departmentId,
            classSessionId: created.id,
            action: "MANUAL_EXTRA_CLASS_BOOKED",
            triggerSource: "MANUAL_RESCHEDULE",
            newRoomId: targetRoom.id,
            newTeacherId: teacherId,
            aiReasoning: input.reason ?? `Scheduled extra class in ${targetRoom.roomNumber ?? targetRoom.code} (${timeSlot.label})`,
            isApproved: true,
          },
        });

        return {
          kind: "ok" as const,
          sessionId: created.id,
          message: `Scheduled ${course.code} (${section.code}) in Room ${targetRoom.roomNumber ?? targetRoom.code} on ${input.date} (${timeSlot.label}).`,
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
    );

    if (txOutcome.kind === "error") {
      return {
        ok: false,
        status: txOutcome.status,
        code: txOutcome.code,
        message: txOutcome.message,
      };
    }

    safeRevalidateOccupancy();
    return {
      ok: true,
      sessionId: txOutcome.sessionId,
      roomNumber: targetRoom.roomNumber ?? targetRoom.code,
      date: input.date,
      timeSlotLabel: timeSlot.label,
      message: txOutcome.message,
    };
  } catch (err) {
    if (err instanceof AccessError) {
      return {
        ok: false,
        status: err.code === "UNAUTHORIZED" ? 401 : 403,
        code: err.code,
        message:
          err.code === "UNAUTHORIZED"
            ? "Authentication required."
            : "You do not have permission to modify this class session.",
      };
    }

    const errObj = err as {
      code?: string;
      message?: string;
      cause?: { originalCode?: string; kind?: string };
    } | null;
    const isSerialization = Boolean(
      (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2034") ||
        errObj?.cause?.originalCode === "40001" ||
        errObj?.cause?.kind === "TransactionWriteConflict" ||
        errObj?.message?.includes("TransactionWriteConflict") ||
        errObj?.message?.includes("could not serialize access")
    );
    if (isSerialization && attempt < 2) {
      continue;
    }

    const isUniqueClash =
      (err instanceof Prisma.PrismaClientKnownRequestError &&
        (err.code === "P2002" || err.code === "P2034")) ||
      isSerialization;

    if (isUniqueClash) {
      const conflictTarget =
        err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002"
          ? classifyP2002Target(err)
          : "room";
      const alternatives = await findNearestFreeRooms(db, {
        departmentId: actor.departmentId,
        date: dateObj,
        timeSlotId: timeSlot.id,
        sourceBuildingId: targetRoom.buildingId,
        sourceFloor: targetRoom.floor ?? 0,
        minCapacity: requiredCapacity,
        preferredRoomKind,
        excludeRoomId: targetRoom.id,
        limit: 3,
      });

      const clashDesc =
        conflictTarget === "room"
          ? `Room ${targetRoom.roomNumber ?? targetRoom.code} is already booked at ${timeSlot.label} on ${input.date}.`
          : conflictTarget === "section"
          ? `This section already has another scheduled class at ${timeSlot.label} on ${input.date}.`
          : `The assigned teacher already has another class at ${timeSlot.label} on ${input.date}.`;

      return {
        ok: false,
        status: 409,
        code: "CLASH_CONFLICT",
        conflictTarget,
        message: `${clashDesc} Zero-clash constraint blocked double booking.`,
        alternatives,
      };
    }

    throw err;
  }
  }
  return {
    ok: false,
    status: 409,
    code: "CLASH_CONFLICT",
    conflictTarget: "room",
    message: "Concurrent room transaction conflict. Please try again.",
  };
}

// Re-export helper for tests or external callers that verify role boundaries cleanly
export { requireCampusRole, CAMPUS_OPS_ROLES };
