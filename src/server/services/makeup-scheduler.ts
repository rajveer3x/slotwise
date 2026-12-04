import "server-only";
import { revalidatePath, revalidateTag } from "next/cache";
import { Prisma } from "@/generated/prisma/client";
import { RoomKind, SessionStatus, SessionType } from "@/generated/prisma/enums";
import { getDb } from "@/server/db";
import { AccessError } from "@/server/auth/session";
import {
  assertTeacherSessionOwnership,
  CAMPUS_OPS_ROLES,
  CAMPUS_STAFF_ROLES,
} from "@/server/auth/campus-scope";
import {
  defaultIstDateString,
  findNearestFreeRooms,
  formatUtcDateOnly,
  parseIsoDateOnly,
  type NearbyFreeRoom,
} from "@/server/services/rooms";
import {
  CAMPUS_BREAK_SLOT,
  isReservedBufferRoom,
} from "@/features/scheduler/timetable-upload-schema";
import {
  isFutureSlotWindow,
  isPastOrMissedSession,
  makeupActionSchema,
} from "@/features/scheduler/makeup-schema";

const ACTIVE_SESSION_STATUSES: SessionStatus[] = [
  SessionStatus.SCHEDULED,
  SessionStatus.IN_PROGRESS,
  SessionStatus.RESCHEDULED,
];

function addDaysUtc(date: Date, days: number): Date {
  const next = new Date(date.getTime());
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

export function getIstClockSnapshot(): { dateStr: string; minutes: number } {
  const now = new Date();
  const dateStr = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  })
    .format(now)
    .split(":")
    .map(Number);
  return {
    dateStr,
    minutes: (parts[0] ?? 0) * 60 + (parts[1] ?? 0),
  };
}

function isSerializationFailure(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const code = (err as { code?: unknown }).code;
  if (code === "P2034") return true;
  const message =
    err instanceof Error ? err.message : String((err as { message?: unknown }).message ?? "");
  return (
    message.includes("40001") ||
    message.toLowerCase().includes("could not serialize access")
  );
}

function safeRevalidateMakeupPaths() {
  try {
    revalidateTag("occupancy", "max");
    revalidatePath("/dashboard");
    revalidatePath("/timetable");
    revalidatePath("/dashboard/makeup");
    revalidatePath("/dashboard/rooms");
    revalidatePath("/notifications");
    revalidatePath("/calendar-feeds");
  } catch {
    // Non-request context (e.g. integration test runner)
  }
}

export interface PastClassItem {
  id: string;
  date: string;
  slotNumber: number;
  slotLabel: string;
  startMinute: number;
  endMinute: number;
  sectionId: string;
  sectionCode: string;
  sectionStrength: number;
  courseId: string;
  courseCode: string;
  courseName: string;
  isLab: boolean;
  teacherId: string;
  teacherName: string;
  roomId: string;
  roomNumber: string;
  status: SessionStatus;
  explicitlyMarkedMissed: boolean;
  alreadyMadeUp: boolean;
  makeupInfo: string | null;
}

export interface ScheduledMakeupItem {
  id: string;
  date: string;
  slotLabel: string;
  sectionCode: string;
  courseCode: string;
  courseName: string;
  teacherName: string;
  roomNumber: string;
  reasoning: string;
}

export interface MakeupSlotOption {
  timeSlotId: string;
  slotNumber: number;
  label: string;
  startMinute: number;
  endMinute: number;
  isFuture: boolean;
  isBreakSlot: boolean;
  sectionFree: boolean;
  teacherFree: boolean;
  mutuallyFree: boolean;
  conflictReason: string | null;
  recommendedRooms: NearbyFreeRoom[];
}

export type MakeupActionError = {
  ok: false;
  status: 400 | 401 | 403 | 404 | 409;
  code:
    | "UNAUTHORIZED"
    | "FORBIDDEN"
    | "VALIDATION_ERROR"
    | "NOT_FOUND"
    | "FUTURE_SLOT_REQUIRED"
    | "PAST_CLASS_REQUIRED"
    | "ALREADY_MADE_UP"
    | "BREAK_SLOT_BLOCKED"
    | "ROOM_INACTIVE"
    | "BUFFER_ROOM_RESERVED"
    | "CAPACITY_EXCEEDED"
    | "CLASH_CONFLICT";
  message: string;
};

export type MakeupActionResult =
  | {
      ok: true;
      action: "mark_missed";
      sessionId: string;
      message: string;
    }
  | {
      ok: true;
      action: "schedule_makeup";
      missedSessionId: string;
      makeupSessionId: string;
      date: string;
      slotLabel: string;
      roomNumber: string;
      sectionCode: string;
      courseCode: string;
      notifiedStudents: number;
      message: string;
    }
  | MakeupActionError;

export async function getMakeupWorkspaceData(
  actorId: string,
  options?: { facultyIdFilter?: string }
) {
  const db = getDb();
  const actor = await db.user.findUnique({
    where: { id: actorId },
    select: { id: true, name: true, active: true, role: true, departmentId: true },
  });
  if (!actor || !actor.active) throw new AccessError("UNAUTHORIZED");
  if (!CAMPUS_STAFF_ROLES.includes(actor.role)) throw new AccessError("FORBIDDEN");

  const isOps = CAMPUS_OPS_ROLES.includes(actor.role);
  const istNow = getIstClockSnapshot();
  const todayObj = parseIsoDateOnly(istNow.dateStr);
  const windowStart = addDaysUtc(todayObj, -21);

  let selectedFacultyId: string | null = null;
  let facultyList: Array<{ id: string; name: string; employeeCode: string | null }> = [];

  if (!isOps) {
    const ownFac = await db.faculty.findFirst({
      where: { departmentId: actor.departmentId, userId: actor.id, archived: false },
      select: { id: true, employeeCode: true, user: { select: { name: true } } },
    });
    if (!ownFac) {
      return {
        isOps: false,
        todayStr: istNow.dateStr,
        defaultFutureDate: formatUtcDateOnly(addDaysUtc(todayObj, 1)),
        facultyList: [],
        selectedFacultyId: null,
        pastClasses: [] as PastClassItem[],
        scheduledMakeups: [] as ScheduledMakeupItem[],
      };
    }
    selectedFacultyId = ownFac.id;
    facultyList = [
      { id: ownFac.id, name: ownFac.user.name, employeeCode: ownFac.employeeCode },
    ];
  } else {
    const allFac = await db.faculty.findMany({
      where: { departmentId: actor.departmentId, archived: false },
      orderBy: [{ employeeCode: "asc" }, { user: { name: "asc" } }],
      select: { id: true, employeeCode: true, user: { select: { name: true } } },
    });
    facultyList = allFac.map((f) => ({
      id: f.id,
      name: f.user.name,
      employeeCode: f.employeeCode,
    }));
    selectedFacultyId =
      options?.facultyIdFilter &&
      facultyList.some((f) => f.id === options.facultyIdFilter)
        ? options.facultyIdFilter
        : facultyList[0]?.id ?? null;
  }

  const teacherFilter = selectedFacultyId
    ? {
        OR: [
          { activeTeacherId: selectedFacultyId },
          { scheduledTeacherId: selectedFacultyId },
        ],
      }
    : undefined;

  const [sessions, makeupLogs, missedLogs] = await Promise.all([
    db.classSession.findMany({
      where: {
        departmentId: actor.departmentId,
        date: { gte: windowStart, lte: todayObj },
        ...(teacherFilter ?? {}),
      },
      orderBy: [{ date: "desc" }, { timeSlot: { startMinute: "desc" } }],
      include: {
        timeSlot: { select: { label: true, slotNumber: true, startMinute: true, endMinute: true } },
        section: { select: { id: true, code: true, strength: true } },
        course: { select: { id: true, code: true, name: true, defaultRoomKind: true } },
        activeTeacher: { select: { id: true, user: { select: { name: true } } } },
        room: { select: { id: true, roomNumber: true, code: true } },
      },
    }),
    db.reallocationLog.findMany({
      where: {
        departmentId: actor.departmentId,
        action: "MAKEUP_CLASS_SCHEDULED",
      },
      orderBy: { createdAt: "desc" },
      take: 100,
      include: {
        classSession: {
          include: {
            timeSlot: { select: { label: true } },
            section: { select: { code: true } },
            course: { select: { code: true, name: true } },
            activeTeacher: { select: { id: true, user: { select: { name: true } } } },
            room: { select: { roomNumber: true, code: true } },
          },
        },
      },
    }),
    db.reallocationLog.findMany({
      where: {
        departmentId: actor.departmentId,
        action: "FACULTY_MISSED_CLASS_MARKED",
      },
      select: { classSessionId: true },
    }),
  ]);

  const explicitlyMissedIds = new Set(
    missedLogs.map((l) => l.classSessionId).filter((id): id is string => Boolean(id))
  );

  // Extract [MAKEUP_FOR:<sessionId>] map
  const makeupForSourceMap = new Map<string, string>();
  for (const log of makeupLogs) {
    const match = log.aiReasoning?.match(/\[MAKEUP_FOR:([^\]]+)\]/);
    if (match?.[1]) {
      const target = log.classSession;
      const summary = target
        ? `${formatUtcDateOnly(target.date)} · ${target.timeSlot.label} · Room ${target.room.roomNumber ?? target.room.code}`
        : log.aiReasoning ?? "Scheduled";
      makeupForSourceMap.set(match[1], summary);
    }
  }

  const activeSlotKeys = new Set(
    sessions
      .filter((s) => s.status !== SessionStatus.CANCELLED)
      .map((s) => `${formatUtcDateOnly(s.date)}:${s.sectionId}:${s.timeSlotId}`)
  );

  const seenKeys = new Set<string>();
  const pastClasses: PastClassItem[] = [];
  for (const s of sessions) {
    const dateStr = formatUtcDateOnly(s.date);
    if (
      !isPastOrMissedSession(
        dateStr,
        s.timeSlot.startMinute,
        istNow.dateStr,
        istNow.minutes,
        s.status
      )
    ) {
      continue;
    }

    const slotKey = `${dateStr}:${s.sectionId}:${s.timeSlotId}`;
    // Ignore historical timetable-swap cancelled placeholders that were replaced in that exact slot
    if (
      s.status === SessionStatus.CANCELLED &&
      !explicitlyMissedIds.has(s.id) &&
      activeSlotKeys.has(slotKey)
    ) {
      continue;
    }
    // Deduplicate repeated cancelled placeholders on the same (date, section, slot) unless explicitly marked missed
    if (!explicitlyMissedIds.has(s.id) && seenKeys.has(slotKey)) {
      continue;
    }
    seenKeys.add(slotKey);

    const makeupInfo = makeupForSourceMap.get(s.id) ?? null;
    pastClasses.push({
      id: s.id,
      date: dateStr,
      slotNumber: s.timeSlot.slotNumber ?? 0,
      slotLabel: s.timeSlot.label,
      startMinute: s.timeSlot.startMinute,
      endMinute: s.timeSlot.endMinute,
      sectionId: s.sectionId,
      sectionCode: s.section.code,
      sectionStrength: s.section.strength,
      courseId: s.courseId,
      courseCode: s.course.code,
      courseName: s.course.name,
      isLab:
        s.sessionType === SessionType.PRACTICE_SESSION ||
        s.course.defaultRoomKind === RoomKind.COMPUTER_LAB,
      teacherId: s.activeTeacherId,
      teacherName: s.activeTeacher.user.name,
      roomId: s.roomId,
      roomNumber: s.room.roomNumber ?? s.room.code,
      status: s.status,
      explicitlyMarkedMissed: explicitlyMissedIds.has(s.id),
      alreadyMadeUp: Boolean(makeupInfo),
      makeupInfo,
    });
  }

  // Show un-made-up missed/explicit classes first, then newest past classes
  pastClasses.sort((a, b) => {
    if (a.alreadyMadeUp !== b.alreadyMadeUp) return Number(a.alreadyMadeUp) - Number(b.alreadyMadeUp);
    if (a.explicitlyMarkedMissed !== b.explicitlyMarkedMissed) {
      return Number(b.explicitlyMarkedMissed) - Number(a.explicitlyMarkedMissed);
    }
    return b.date.localeCompare(a.date) || b.startMinute - a.startMinute;
  });

  const scheduledMakeups: ScheduledMakeupItem[] = makeupLogs
    .filter((l) => {
      if (!l.classSession) return false;
      if (!isOps && selectedFacultyId) {
        return l.classSession.activeTeacher.id === selectedFacultyId;
      }
      if (isOps && options?.facultyIdFilter) {
        return l.classSession.activeTeacher.id === options.facultyIdFilter;
      }
      return true;
    })
    .map((l) => ({
      id: l.classSession!.id,
      date: formatUtcDateOnly(l.classSession!.date),
      slotLabel: l.classSession!.timeSlot.label,
      sectionCode: l.classSession!.section.code,
      courseCode: l.classSession!.course.code,
      courseName: l.classSession!.course.name,
      teacherName: l.classSession!.activeTeacher.user.name,
      roomNumber: l.classSession!.room.roomNumber ?? l.classSession!.room.code,
      reasoning: (l.aiReasoning ?? "").replace(/\[MAKEUP_FOR:[^\]]+\]\s*/, ""),
    }));

  // Default future date: tomorrow in IST (unless today still has slots; tomorrow is safest for students)
  const tomorrowStr = formatUtcDateOnly(addDaysUtc(todayObj, 1));

  return {
    isOps,
    todayStr: istNow.dateStr,
    defaultFutureDate: tomorrowStr,
    facultyList,
    selectedFacultyId,
    pastClasses: pastClasses.slice(0, 80),
    scheduledMakeups,
  };
}

export async function findFreeMakeupOptions(
  actorId: string | null,
  missedSessionId: string,
  targetDateStr?: string
): Promise<
  | {
      ok: true;
      date: string;
      missedSessionId: string;
      sectionCode: string;
      courseCode: string;
      slots: MakeupSlotOption[];
    }
  | MakeupActionError
> {
  if (!actorId) {
    return {
      ok: false,
      status: 401,
      code: "UNAUTHORIZED",
      message: "Authentication required.",
    };
  }

  const db = getDb();
  const actor = await db.user.findUnique({
    where: { id: actorId },
    select: { id: true, active: true, role: true, departmentId: true },
  });
  if (!actor || !actor.active) {
    return {
      ok: false,
      status: 401,
      code: "UNAUTHORIZED",
      message: "Authentication required.",
    };
  }

  const missed = await db.classSession.findUnique({
    where: { id: missedSessionId },
    include: {
      section: { select: { id: true, code: true, strength: true } },
      course: { select: { id: true, code: true, defaultRoomKind: true } },
      room: { select: { buildingId: true, floor: true } },
    },
  });
  if (!missed) {
    return {
      ok: false,
      status: 404,
      code: "NOT_FOUND",
      message: "Selected past/missed class was not found.",
    };
  }

  try {
    await assertTeacherSessionOwnership(actor, missed);
  } catch (err) {
    if (err instanceof AccessError) {
      return {
        ok: false,
        status: err.code === "UNAUTHORIZED" ? 401 : 403,
        code: err.code === "UNAUTHORIZED" ? "UNAUTHORIZED" : "FORBIDDEN",
        message: "You can only schedule make-ups for your own classes.",
      };
    }
    throw err;
  }

  const istNow = getIstClockSnapshot();
  const resolvedDateStr =
    targetDateStr && /^\d{4}-\d{2}-\d{2}$/.test(targetDateStr)
      ? targetDateStr
      : defaultIstDateString();
  if (resolvedDateStr < istNow.dateStr) {
    return {
      ok: false,
      status: 400,
      code: "FUTURE_SLOT_REQUIRED",
      message: "Choose today or a future date to schedule a make-up class.",
    };
  }

  const targetDateObj = parseIsoDateOnly(resolvedDateStr);
  const [timeSlots, busySessions] = await Promise.all([
    db.timeSlot.findMany({
      where: { departmentId: missed.departmentId, archived: false },
      orderBy: [{ slotNumber: "asc" }, { startMinute: "asc" }],
      select: { id: true, slotNumber: true, label: true, startMinute: true, endMinute: true },
    }),
    db.classSession.findMany({
      where: {
        departmentId: missed.departmentId,
        date: targetDateObj,
        status: { in: ACTIVE_SESSION_STATUSES },
        OR: [
          { sectionId: missed.sectionId },
          { activeTeacherId: missed.activeTeacherId },
        ],
      },
      select: {
        timeSlotId: true,
        sectionId: true,
        activeTeacherId: true,
        course: { select: { code: true } },
        section: { select: { code: true } },
      },
    }),
  ]);

  const uniqueSlots = timeSlots.filter((slot, idx, arr) => {
    if (slot.slotNumber != null) {
      return arr.findIndex((s) => s.slotNumber === slot.slotNumber) === idx;
    }
    return arr.findIndex((s) => s.startMinute === slot.startMinute) === idx;
  });

  const preferredKind =
    missed.sessionType === SessionType.PRACTICE_SESSION ||
    missed.course.defaultRoomKind === RoomKind.COMPUTER_LAB
      ? RoomKind.COMPUTER_LAB
      : RoomKind.CLASSROOM;

  const slotOptions: MakeupSlotOption[] = [];
  for (const slot of uniqueSlots) {
    const slotNum = slot.slotNumber ?? 0;
    const isBreakSlot = slotNum === CAMPUS_BREAK_SLOT;
    const isFuture = isFutureSlotWindow(
      resolvedDateStr,
      slot.endMinute,
      istNow.dateStr,
      istNow.minutes
    );
    const secConflict = busySessions.find(
      (b) => b.timeSlotId === slot.id && b.sectionId === missed.sectionId
    );
    const teacherConflict = busySessions.find(
      (b) => b.timeSlotId === slot.id && b.activeTeacherId === missed.activeTeacherId
    );

    const sectionFree = !secConflict;
    const teacherFree = !teacherConflict;
    const mutuallyFree = !isBreakSlot && isFuture && sectionFree && teacherFree;

    let conflictReason: string | null = null;
    if (isBreakSlot) conflictReason = "Universal campus break (13:00-14:00)";
    else if (!isFuture) conflictReason = "Slot has already started or passed";
    else if (secConflict && teacherConflict) {
      conflictReason = `Both Section ${missed.section.code} and faculty busy`;
    } else if (secConflict) {
      conflictReason = `Section ${missed.section.code} has ${secConflict.course.code}`;
    } else if (teacherConflict) {
      conflictReason = `Faculty teaching ${teacherConflict.section.code} (${teacherConflict.course.code})`;
    }

    let recommendedRooms: NearbyFreeRoom[] = [];
    if (mutuallyFree) {
      const rawRooms = await findNearestFreeRooms(db, {
        departmentId: missed.departmentId,
        date: targetDateObj,
        timeSlotId: slot.id,
        sourceBuildingId: missed.room.buildingId,
        sourceFloor: missed.room.floor ?? 1,
        minCapacity: missed.section.strength,
        preferredRoomKind: preferredKind,
        limit: 12,
      });
      recommendedRooms = rawRooms
        .filter((r) => !isReservedBufferRoom(r.roomNumber))
        .slice(0, 6);
    }

    slotOptions.push({
      timeSlotId: slot.id,
      slotNumber: slotNum,
      label: slot.label,
      startMinute: slot.startMinute,
      endMinute: slot.endMinute,
      isFuture,
      isBreakSlot,
      sectionFree,
      teacherFree,
      mutuallyFree,
      conflictReason,
      recommendedRooms,
    });
  }

  return {
    ok: true,
    date: resolvedDateStr,
    missedSessionId,
    sectionCode: missed.section.code,
    courseCode: missed.course.code,
    slots: slotOptions,
  };
}

export async function executeMakeupAction(
  actorId: string | null,
  rawPayload: unknown
): Promise<MakeupActionResult> {
  if (!actorId) {
    return {
      ok: false,
      status: 401,
      code: "UNAUTHORIZED",
      message: "Authentication required.",
    };
  }

  const db = getDb();
  const actor = await db.user.findUnique({
    where: { id: actorId },
    select: { id: true, name: true, active: true, role: true, departmentId: true },
  });
  if (!actor || !actor.active) {
    return {
      ok: false,
      status: 401,
      code: "UNAUTHORIZED",
      message: "Authentication required.",
    };
  }
  if (!CAMPUS_STAFF_ROLES.includes(actor.role)) {
    return {
      ok: false,
      status: 403,
      code: "FORBIDDEN",
      message: "Students cannot mark missed classes or schedule make-up classes.",
    };
  }

  const parsed = makeupActionSchema.safeParse(rawPayload);
  if (!parsed.success) {
    return {
      ok: false,
      status: 400,
      code: "VALIDATION_ERROR",
      message: parsed.error.issues[0]?.message ?? "Invalid makeup request input.",
    };
  }

  const command = parsed.data;
  const istNow = getIstClockSnapshot();

  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const txResult = await db.$transaction(
        async (tx) => {
          if (command.action === "mark_missed") {
            const target = await tx.classSession.findUnique({
              where: { id: command.sessionId },
              include: {
                timeSlot: { select: { startMinute: true, label: true } },
                section: { select: { code: true } },
                course: { select: { code: true } },
              },
            });
            if (!target || target.departmentId !== actor.departmentId) {
              return {
                kind: "error" as const,
                status: 404 as const,
                code: "NOT_FOUND" as const,
                message: "Class session not found.",
              };
            }

            try {
              await assertTeacherSessionOwnership(actor, target);
            } catch (err) {
              return {
                kind: "error" as const,
                status: err instanceof AccessError && err.code === "UNAUTHORIZED" ? (401 as const) : (403 as const),
                code: "FORBIDDEN" as const,
                message: "You can only mark your own classes as missed.",
              };
            }

            const sDate = formatUtcDateOnly(target.date);
            if (
              !isPastOrMissedSession(
                sDate,
                target.timeSlot.startMinute,
                istNow.dateStr,
                istNow.minutes,
                target.status
              )
            ) {
              return {
                kind: "error" as const,
                status: 400 as const,
                code: "PAST_CLASS_REQUIRED" as const,
                message:
                  "Only past or already-started classes can be marked missed for makeup scheduling.",
              };
            }

            if (target.status !== SessionStatus.CANCELLED) {
              await tx.classSession.update({
                where: { id: target.id },
                data: { status: SessionStatus.CANCELLED },
              });
            }

            const existingMissed = await tx.reallocationLog.findFirst({
              where: {
                departmentId: actor.departmentId,
                classSessionId: target.id,
                action: "FACULTY_MISSED_CLASS_MARKED",
              },
              select: { id: true },
            });
            if (!existingMissed) {
              await tx.reallocationLog.create({
                data: {
                  departmentId: actor.departmentId,
                  classSessionId: target.id,
                  action: "FACULTY_MISSED_CLASS_MARKED",
                  triggerSource: "MANUAL_RESCHEDULE",
                  originalRoomId: target.roomId,
                  originalTeacherId: target.activeTeacherId,
                  aiReasoning:
                    command.reason ||
                    `Marked ${target.course.code} (${target.section.code}) on ${sDate} (${target.timeSlot.label}) as missed by ${actor.name}.`,
                  isApproved: true,
                },
              });
            }

            return {
              kind: "marked" as const,
              sessionId: target.id,
              message: `Marked ${target.course.code} (${target.section.code}, ${sDate}) as missed. You can now schedule a future make-up slot.`,
            };
          }

          // action === "schedule_makeup"
          const missed = await tx.classSession.findUnique({
            where: { id: command.missedSessionId },
            include: {
              timeSlot: { select: { startMinute: true, label: true } },
              section: { select: { id: true, code: true, strength: true } },
              course: { select: { id: true, code: true, name: true, defaultRoomKind: true } },
              room: { select: { id: true, roomNumber: true, code: true } },
            },
          });
          if (!missed || missed.departmentId !== actor.departmentId) {
            return {
              kind: "error" as const,
              status: 404 as const,
              code: "NOT_FOUND" as const,
              message: "Source past/missed class session was not found.",
            };
          }

          try {
            await assertTeacherSessionOwnership(actor, missed);
          } catch (err) {
            return {
              kind: "error" as const,
              status: err instanceof AccessError && err.code === "UNAUTHORIZED" ? (401 as const) : (403 as const),
              code: "FORBIDDEN" as const,
              message: "You can only schedule make-ups for your own classes.",
            };
          }

          const missedDateStr = formatUtcDateOnly(missed.date);
          if (
            !isPastOrMissedSession(
              missedDateStr,
              missed.timeSlot.startMinute,
              istNow.dateStr,
              istNow.minutes,
              missed.status
            )
          ) {
            return {
              kind: "error" as const,
              status: 400 as const,
              code: "PAST_CLASS_REQUIRED" as const,
              message:
                "Make-up classes can only be created for past or already missed/cancelled classes.",
            };
          }

          const duplicateLog = await tx.reallocationLog.findFirst({
            where: {
              departmentId: actor.departmentId,
              action: "MAKEUP_CLASS_SCHEDULED",
              aiReasoning: { contains: `[MAKEUP_FOR:${missed.id}]` },
            },
            select: { id: true },
          });
          if (duplicateLog) {
            return {
              kind: "error" as const,
              status: 409 as const,
              code: "ALREADY_MADE_UP" as const,
              message: "A future make-up class has already been scheduled for this missed session.",
            };
          }

          const targetSlot = await tx.timeSlot.findFirst({
            where: { id: command.timeSlotId, departmentId: actor.departmentId, archived: false },
            select: { id: true, slotNumber: true, label: true, endMinute: true },
          });
          if (!targetSlot) {
            return {
              kind: "error" as const,
              status: 404 as const,
              code: "NOT_FOUND" as const,
              message: "Target time slot not found.",
            };
          }

          if (targetSlot.slotNumber === CAMPUS_BREAK_SLOT) {
            return {
              kind: "error" as const,
              status: 409 as const,
              code: "BREAK_SLOT_BLOCKED" as const,
              message: "Slot 5 (13:00-14:00) is the universal campus break and cannot host classes.",
            };
          }

          if (
            !isFutureSlotWindow(
              command.date,
              targetSlot.endMinute,
              istNow.dateStr,
              istNow.minutes
            )
          ) {
            return {
              kind: "error" as const,
              status: 400 as const,
              code: "FUTURE_SLOT_REQUIRED" as const,
              message: "Target make-up date and time slot must strictly be in the future.",
            };
          }

          const targetRoom = await tx.room.findFirst({
            where: { id: command.roomId, departmentId: actor.departmentId, archived: false },
            select: { id: true, roomNumber: true, code: true, isActive: true, capacity: true },
          });
          if (!targetRoom) {
            return {
              kind: "error" as const,
              status: 404 as const,
              code: "NOT_FOUND" as const,
              message: "Target room not found.",
            };
          }
          if (!targetRoom.isActive) {
            return {
              kind: "error" as const,
              status: 409 as const,
              code: "ROOM_INACTIVE" as const,
              message: `Room ${targetRoom.roomNumber ?? targetRoom.code} is inactive/under maintenance.`,
            };
          }

          const roomLabel = targetRoom.roomNumber ?? targetRoom.code;
          if (isReservedBufferRoom(roomLabel)) {
            return {
              kind: "error" as const,
              status: 409 as const,
              code: "BUFFER_ROOM_RESERVED" as const,
              message: `Room ${roomLabel} is a reserved empty buffer room (*05/*08). Choose a regular free room.`,
            };
          }

          if (targetRoom.capacity < missed.section.strength) {
            return {
              kind: "error" as const,
              status: 409 as const,
              code: "CAPACITY_EXCEEDED" as const,
              message: `Room ${roomLabel} capacity (${targetRoom.capacity}) is smaller than Section ${missed.section.code} (${missed.section.strength}).`,
            };
          }

          // Mark past source class as CANCELLED + log missed if not already marked
          if (missed.status !== SessionStatus.CANCELLED) {
            await tx.classSession.update({
              where: { id: missed.id },
              data: { status: SessionStatus.CANCELLED },
            });
          }
          const existingMissedLog = await tx.reallocationLog.findFirst({
            where: {
              departmentId: actor.departmentId,
              classSessionId: missed.id,
              action: "FACULTY_MISSED_CLASS_MARKED",
            },
            select: { id: true },
          });
          if (!existingMissedLog) {
            await tx.reallocationLog.create({
              data: {
                departmentId: actor.departmentId,
                classSessionId: missed.id,
                action: "FACULTY_MISSED_CLASS_MARKED",
                triggerSource: "MANUAL_RESCHEDULE",
                originalRoomId: missed.roomId,
                originalTeacherId: missed.activeTeacherId,
                aiReasoning: `Marked missed when scheduling future make-up for ${missedDateStr} (${missed.timeSlot.label}).`,
                isApproved: true,
              },
            });
          }

          const makeupType =
            missed.sessionType === SessionType.PRACTICE_SESSION ||
            missed.course.defaultRoomKind === RoomKind.COMPUTER_LAB
              ? SessionType.PRACTICE_SESSION
              : SessionType.REGULAR_LECTURE;

          const createdMakeup = await tx.classSession.create({
            data: {
              departmentId: actor.departmentId,
              date: parseIsoDateOnly(command.date),
              timeSlotId: targetSlot.id,
              sectionId: missed.sectionId,
              courseId: missed.courseId,
              scheduledTeacherId: missed.activeTeacherId,
              activeTeacherId: missed.activeTeacherId,
              roomId: targetRoom.id,
              sessionType: makeupType,
              priority: 2,
              status: SessionStatus.SCHEDULED,
            },
          });

          const reasonSuffix = command.reason ? ` — ${command.reason}` : "";
          await tx.reallocationLog.create({
            data: {
              departmentId: actor.departmentId,
              classSessionId: createdMakeup.id,
              action: "MAKEUP_CLASS_SCHEDULED",
              triggerSource: "MANUAL_RESCHEDULE",
              originalRoomId: missed.roomId,
              newRoomId: targetRoom.id,
              originalTeacherId: missed.activeTeacherId,
              newTeacherId: missed.activeTeacherId,
              aiReasoning: `[MAKEUP_FOR:${missed.id}] Future make-up scheduled for missed ${missed.course.code} (${missed.section.code}) from ${missedDateStr} (${missed.timeSlot.label}) on ${command.date} (${targetSlot.label}) in Room ${roomLabel}${reasonSuffix}.`,
              isApproved: true,
            },
          });

          // Notify students enrolled in the section (SectionMembership + Student.userId)
          const memberUsers = await tx.sectionMembership.findMany({
            where: {
              departmentId: actor.departmentId,
              sectionId: missed.sectionId,
              archived: false,
            },
            select: { userId: true },
          });
          const linkedStudents = await tx.student.findMany({
            where: {
              departmentId: actor.departmentId,
              sectionId: missed.sectionId,
              userId: { not: null },
            },
            select: { userId: true },
          });
          const recipientIds = [
            ...new Set([
              ...memberUsers.map((m) => m.userId),
              ...linkedStudents
                .map((s) => s.userId)
                .filter((id): id is string => Boolean(id)),
            ]),
          ];

          if (recipientIds.length > 0) {
            const changeId = `makeup-${createdMakeup.id}`;
            await tx.notification.createMany({
              data: recipientIds.map((recipientId) => ({
                departmentId: actor.departmentId,
                recipientId,
                changeId,
                message: `Make-up class scheduled: ${missed.course.code} (${missed.section.code}) on ${command.date} (${targetSlot.label}) in Room ${roomLabel}.`,
              })),
              skipDuplicates: true,
            });
          }

          return {
            kind: "scheduled" as const,
            missedSessionId: missed.id,
            makeupSessionId: createdMakeup.id,
            date: command.date,
            slotLabel: targetSlot.label,
            roomNumber: roomLabel,
            sectionCode: missed.section.code,
            courseCode: missed.course.code,
            notifiedStudents: recipientIds.length,
          };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
      );

      if (txResult.kind === "error") {
        return {
          ok: false,
          status: txResult.status,
          code: txResult.code,
          message: txResult.message,
        };
      }

      safeRevalidateMakeupPaths();

      if (txResult.kind === "marked") {
        return {
          ok: true,
          action: "mark_missed",
          sessionId: txResult.sessionId,
          message: txResult.message,
        };
      }

      return {
        ok: true,
        action: "schedule_makeup",
        missedSessionId: txResult.missedSessionId,
        makeupSessionId: txResult.makeupSessionId,
        date: txResult.date,
        slotLabel: txResult.slotLabel,
        roomNumber: txResult.roomNumber,
        sectionCode: txResult.sectionCode,
        courseCode: txResult.courseCode,
        notifiedStudents: txResult.notifiedStudents,
        message: `Make-up class scheduled for ${txResult.courseCode} (${txResult.sectionCode}) on ${txResult.date} (${txResult.slotLabel}) in Room ${txResult.roomNumber}.`,
      };
    } catch (err) {
      if (isSerializationFailure(err) && attempt < 2) {
        continue;
      }
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
        const target = String(err.meta?.target ?? err.message ?? "");
        const message = target.includes("section")
          ? "Section already has an active class in that future slot. Pick a mutually free slot."
          : target.includes("teacher") || target.includes("activeTeacherId")
          ? "You already have another active class scheduled at that future slot."
          : "Selected room was just booked by another session. Pick another recommended empty room.";
        return {
          ok: false,
          status: 409,
          code: "CLASH_CONFLICT",
          message,
        };
      }
      throw err;
    }
  }

  return {
    ok: false,
    status: 409,
    code: "CLASH_CONFLICT",
    message: "Concurrent schedule change prevented scheduling. Please try again.",
  };
}

