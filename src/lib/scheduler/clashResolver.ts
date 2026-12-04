import "server-only";
import { revalidatePath, revalidateTag } from "next/cache";
import { Prisma } from "@/generated/prisma/client";
import { SessionStatus, SessionType } from "@/generated/prisma/enums";
import { getDb } from "@/server/db";
import { CAMPUS_OPS_ROLES } from "@/server/auth/campus-scope";
import {
  defaultIstDateString,
  findNearestFreeRooms,
  parseIsoDateOnly,
  type NearbyFreeRoom,
} from "@/server/services/rooms";
import {
  overrideRoomSchema,
  resolveAllClashesSchema,
} from "@/features/scheduler/schema";

const ACTIVE_SESSION_STATUSES: SessionStatus[] = [
  SessionStatus.SCHEDULED,
  SessionStatus.IN_PROGRESS,
  SessionStatus.RESCHEDULED,
];

export { findNearestFreeRooms };

export interface DisplacedRelocationSummary {
  displacedSessionId: string;
  sectionCode: string;
  courseCode: string;
  teacherName: string;
  fromRoomNumber: string;
  toRoomNumber: string;
  toBuildingCode: string;
  toFloor: number;
  walkingMinutes: number;
  sameBuilding: boolean;
  sameFloor: boolean;
  reasoning: string;
}

export type ExamOverrideResult =
  | {
      ok: true;
      overrideSessionId: string;
      roomNumber: string;
      date: string;
      timeSlotLabel: string;
      incomingType: "EXAM" | "EMERGENCY_EVENT";
      incomingPriority: number;
      displacedRelocation: DisplacedRelocationSummary | null;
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
        | "PRIORITY_CONFLICT"
        | "NO_RELOCATION_ROOM"
        | "CLASH_CONFLICT";
      message: string;
    };

export type ResolveAllClashesResult =
  | {
      ok: true;
      date: string;
      scannedSessions: number;
      anomaliesFound: number;
      resolvedCount: number;
      unresolvedCount: number;
      relocations: DisplacedRelocationSummary[];
      message: string;
    }
  | {
      ok: false;
      status: 400 | 401 | 403;
      code: "UNAUTHORIZED" | "FORBIDDEN" | "VALIDATION_ERROR";
      message: string;
    };

function safeRevalidateOverridePaths() {
  try {
    revalidateTag("occupancy", "max");
    revalidatePath("/dashboard/rooms");
    revalidatePath("/dashboard/admin/overrides");
  } catch {
    // Ignore when executed outside Next.js request context (e.g. Node integration tests).
  }
}

function isSerializationFailure(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as {
    code?: string;
    message?: string;
    cause?: { originalCode?: string; kind?: string };
  };
  if (e.code === "P2034") return true;
  if (e.cause?.originalCode === "40001" || e.cause?.kind === "TransactionWriteConflict") {
    return true;
  }
  return Boolean(
    e.message?.includes("TransactionWriteConflict") ||
      e.message?.includes("could not serialize access")
  );
}

async function verifyOpsActor(actorId: string | null) {
  if (!actorId) {
    return { ok: false as const, status: 401 as const, code: "UNAUTHORIZED" as const, message: "Authentication required." };
  }
  const actor = await getDb().user.findUnique({
    where: { id: actorId },
    select: {
      id: true,
      name: true,
      role: true,
      active: true,
      departmentId: true,
    },
  });
  if (!actor?.active) {
    return { ok: false as const, status: 401 as const, code: "UNAUTHORIZED" as const, message: "Authentication required." };
  }
  if (!CAMPUS_OPS_ROLES.includes(actor.role)) {
    return {
      ok: false as const,
      status: 403 as const,
      code: "FORBIDDEN" as const,
      message: "Administrator, Coordinator, or HoD role required for room overrides.",
    };
  }
  return { ok: true as const, actor };
}

/**
 * Atomically executes a high-priority Exam or Emergency Event room override inside a
 * Serializable PostgreSQL transaction:
 * 1. Locks the target room row.
 * 2. If a lower-priority lecture occupies that (room, date, slot), finds the nearest empty
 *    room via BuildingDistance + same-floor proximity and moves it FIRST (`RESCHEDULED`).
 * 3. Commits the incoming priority-10/8 session without violating partial unique indexes.
 * 4. Writes ReallocationLog + Notification rows and triggers cache revalidation.
 */
export async function handleSuddenRoomOverride(
  actorId: string | null,
  rawInput: unknown
): Promise<ExamOverrideResult> {
  const auth = await verifyOpsActor(actorId);
  if (!auth.ok) return auth;
  const { actor } = auth;

  const parsed = overrideRoomSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      status: 400,
      code: "VALIDATION_ERROR",
      message: parsed.error.issues[0]?.message ?? "Invalid override parameters.",
    };
  }
  const input = parsed.data;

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

  const incomingPriority = input.incomingType === SessionType.EXAM ? 10 : 8;
  const db = getDb();

  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const txResult = await db.$transaction(
      async (tx) => {
        // Lock target room row to serialize concurrent overrides targeting this room
        await tx.$queryRaw`SELECT id FROM "Room" WHERE id = ${input.roomId} FOR UPDATE`;

        const targetRoom = await tx.room.findFirst({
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
        const timeSlot = await tx.timeSlot.findFirst({
          where: { id: input.timeSlotId, departmentId: actor.departmentId, archived: false },
          select: { id: true, label: true },
        });
        const incomingSection = await tx.section.findFirst({
          where: { id: input.sectionId, departmentId: actor.departmentId, archived: false },
          select: { id: true, code: true, strength: true, studentCount: true },
        });
        const incomingCourse = await tx.course.findFirst({
          where: { id: input.courseId, departmentId: actor.departmentId, archived: false },
          select: { id: true, code: true, name: true },
        });

        if (!targetRoom || !timeSlot || !incomingSection || !incomingCourse) {
          return {
            kind: "error" as const,
            status: 404 as const,
            code: "NOT_FOUND" as const,
            message: "Room, time slot, section, or subject not found in your department.",
          };
        }
        if (!targetRoom.isActive || targetRoom.archived) {
          return {
            kind: "error" as const,
            status: 400 as const,
            code: "ROOM_INACTIVE" as const,
            message: `Room ${targetRoom.roomNumber ?? targetRoom.code} is inactive or archived.`,
          };
        }

        const incomingCapacityNeed = incomingSection.studentCount ?? incomingSection.strength;
        if (targetRoom.capacity < incomingCapacityNeed) {
          return {
            kind: "error" as const,
            status: 400 as const,
            code: "CAPACITY_EXCEEDED" as const,
            message: `Room ${targetRoom.roomNumber ?? targetRoom.code} capacity (${targetRoom.capacity}) cannot seat ${incomingSection.code} (${incomingCapacityNeed}).`,
          };
        }

        // Check existing active occupant of targetRoom at (date, timeSlotId) FIRST
        const existing = await tx.classSession.findFirst({
          where: {
            departmentId: actor.departmentId,
            roomId: targetRoom.id,
            date: dateObj,
            timeSlotId: timeSlot.id,
            status: { in: ACTIVE_SESSION_STATUSES },
          },
          include: {
            section: { select: { id: true, code: true, strength: true, studentCount: true } },
            course: { select: { id: true, code: true, defaultRoomKind: true } },
            activeTeacher: { select: { id: true, userId: true, user: { select: { name: true } } } },
          },
        });

        let displacedRelocation: DisplacedRelocationSummary | null = null;
        const targetRoomLabel = targetRoom.roomNumber ?? targetRoom.code;

        if (existing) {
          if (existing.priority >= incomingPriority) {
            return {
              kind: "error" as const,
              status: 409 as const,
              code: "PRIORITY_CONFLICT" as const,
              message: `Room ${targetRoomLabel} already holds a priority-${existing.priority} ${existing.sessionType} (${existing.section.code}).`,
            };
          }

          if (existing.sectionId === incomingSection.id) {
            return {
              kind: "error" as const,
              status: 409 as const,
              code: "CLASH_CONFLICT" as const,
              message: `Section ${incomingSection.code} is already scheduled in this slot; choose another section for the exam override.`,
            };
          }
        }

        // Resolve a non-clashing faculty invigilator when caller omits teacherId
        let invigilatorId = input.teacherId;
        if (invigilatorId) {
          const exists = await tx.faculty.findFirst({
            where: { id: invigilatorId, departmentId: actor.departmentId, archived: false },
            select: { id: true },
          });
          if (!exists) {
            return {
              kind: "error" as const,
              status: 404 as const,
              code: "NOT_FOUND" as const,
              message: "Selected invigilator/faculty not found.",
            };
          }
        } else {
          const busyTeacherIds = await tx.classSession.findMany({
            where: {
              departmentId: actor.departmentId,
              date: dateObj,
              timeSlotId: timeSlot.id,
              status: { in: ACTIVE_SESSION_STATUSES },
            },
            select: { activeTeacherId: true },
          });
          const busySet = new Set(busyTeacherIds.map((t) => t.activeTeacherId));
          const freeFaculty = await tx.faculty.findFirst({
            where: {
              departmentId: actor.departmentId,
              archived: false,
              id: { notIn: Array.from(busySet) },
            },
            orderBy: { id: "asc" },
            select: { id: true },
          });
          if (!freeFaculty) {
            return {
              kind: "error" as const,
              status: 409 as const,
              code: "CLASH_CONFLICT" as const,
              message: "No conflict-free faculty member is available at this slot to supervise the override.",
            };
          }
          invigilatorId = freeFaculty.id;
        }

        if (existing) {

          const displacedNeed = existing.section.studentCount ?? existing.section.strength;
          const candidates = await findNearestFreeRooms(tx, {
            departmentId: actor.departmentId,
            date: dateObj,
            timeSlotId: timeSlot.id,
            sourceBuildingId: targetRoom.buildingId,
            sourceFloor: targetRoom.floor ?? 0,
            minCapacity: displacedNeed,
            preferredRoomKind: existing.course.defaultRoomKind ?? targetRoom.roomKind ?? undefined,
            excludeRoomId: targetRoom.id,
            limit: 3,
          });

          const chosen: NearbyFreeRoom | undefined = candidates[0];
          if (!chosen) {
            return {
              kind: "error" as const,
              status: 409 as const,
              code: "NO_RELOCATION_ROOM" as const,
              message: `Cannot override Room ${targetRoomLabel}: no empty room with capacity >= ${displacedNeed} is available to relocate ${existing.course.code} (${existing.section.code}).`,
            };
          }

          // Relocate displaced session FIRST to vacate (roomId, date, timeSlotId)
          await tx.classSession.update({
            where: { id: existing.id },
            data: {
              roomId: chosen.roomId,
              status: SessionStatus.RESCHEDULED,
            },
          });

          const distLabel = chosen.sameFloor
            ? "same floor"
            : chosen.sameBuilding
            ? "same building"
            : `${chosen.walkingMinutes} min walk to Block ${chosen.buildingCode}`;
          const reasoning =
            `Auto-relocated ${existing.course.code} (${existing.section.code}) from Room ${targetRoomLabel} ` +
            `to nearest empty Room ${chosen.roomNumber} (Block ${chosen.buildingCode}, Floor ${chosen.floor}, ${distLabel}) ` +
            `to clear space for ${input.incomingType} (Priority ${incomingPriority}).`;

          await tx.reallocationLog.create({
            data: {
              departmentId: actor.departmentId,
              classSessionId: existing.id,
              action: "EXAM_DISPLACED_AUTO_RELOCATE",
              triggerSource: "EXAM_OVERRIDE_AUTO_RELOCATE",
              originalRoomId: targetRoom.id,
              newRoomId: chosen.roomId,
              originalTeacherId: existing.activeTeacherId,
              newTeacherId: existing.activeTeacherId,
              walkingMinutes: chosen.walkingMinutes,
              aiReasoning: reasoning,
              isApproved: true,
            },
          });

          const secMembers = await tx.sectionMembership.findMany({
            where: { departmentId: actor.departmentId, sectionId: existing.sectionId },
            select: { userId: true },
          });
          const notifyIds = Array.from(
            new Set([existing.activeTeacher.userId, ...secMembers.map((m) => m.userId)])
          );
          if (notifyIds.length > 0) {
            const changeId = `exam-override-reloc:${existing.id}:${Date.now()}`;
            await tx.notification.createMany({
              data: notifyIds.map((recipientId) => ({
                departmentId: actor.departmentId,
                recipientId,
                changeId,
                message: `${existing.course.code} (${existing.section.code}) moved from Room ${targetRoomLabel} to Room ${chosen.roomNumber} (${timeSlot.label}, ${input.date}) due to ${input.incomingType}.`,
              })),
            });
          }

          displacedRelocation = {
            displacedSessionId: existing.id,
            sectionCode: existing.section.code,
            courseCode: existing.course.code,
            teacherName: existing.activeTeacher.user.name,
            fromRoomNumber: targetRoomLabel,
            toRoomNumber: chosen.roomNumber,
            toBuildingCode: chosen.buildingCode,
            toFloor: chosen.floor,
            walkingMinutes: chosen.walkingMinutes,
            sameBuilding: chosen.sameBuilding,
            sameFloor: chosen.sameFloor,
            reasoning,
          };
        }

        // Insert the incoming Exam / Emergency Event session into the vacated room
        const overrideSession = await tx.classSession.create({
          data: {
            departmentId: actor.departmentId,
            date: dateObj,
            timeSlotId: timeSlot.id,
            sectionId: incomingSection.id,
            courseId: incomingCourse.id,
            scheduledTeacherId: invigilatorId,
            activeTeacherId: invigilatorId,
            roomId: targetRoom.id,
            sessionType: input.incomingType,
            priority: incomingPriority,
            status: SessionStatus.SCHEDULED,
          },
        });

        await tx.reallocationLog.create({
          data: {
            departmentId: actor.departmentId,
            classSessionId: overrideSession.id,
            action: `${input.incomingType}_COMMITTED`,
            triggerSource: "EXAM_OVERRIDE_AUTO_RELOCATE",
            newRoomId: targetRoom.id,
            newTeacherId: invigilatorId,
            walkingMinutes: 0,
            aiReasoning:
              input.reason ??
              `Committed ${input.incomingType} (Priority ${incomingPriority}) for ${incomingSection.code} (${incomingCourse.code}) in Room ${targetRoomLabel}.`,
            isApproved: true,
          },
        });

        return {
          kind: "ok" as const,
          overrideSessionId: overrideSession.id,
          roomNumber: targetRoomLabel,
          timeSlotLabel: timeSlot.label,
          displacedRelocation,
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

    safeRevalidateOverridePaths();

    const msg = txResult.displacedRelocation
      ? `${input.incomingType} scheduled in Room ${txResult.roomNumber} (${txResult.timeSlotLabel}). Displaced lecture ${txResult.displacedRelocation.courseCode} (${txResult.displacedRelocation.sectionCode}) auto-relocated to Room ${txResult.displacedRelocation.toRoomNumber}.`
      : `${input.incomingType} scheduled in empty Room ${txResult.roomNumber} (${txResult.timeSlotLabel}) with zero clashes.`;

    return {
      ok: true,
      overrideSessionId: txResult.overrideSessionId,
      roomNumber: txResult.roomNumber,
      date: input.date,
      timeSlotLabel: txResult.timeSlotLabel,
      incomingType: input.incomingType,
      incomingPriority,
      displacedRelocation: txResult.displacedRelocation,
      message: msg,
    };
  } catch (err) {
    if (isSerializationFailure(err) && attempt < 2) {
      continue;
    }
    if (
      (err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === "P2002") ||
      isSerializationFailure(err)
    ) {
      const target =
        err instanceof Prisma.PrismaClientKnownRequestError
          ? String(err.meta?.target ?? err.message ?? "")
          : "";
      const message = target.includes("section")
        ? "Incoming exam section already has another active class at this date & slot. Transaction rolled back cleanly."
        : target.includes("teacher") || target.includes("activeTeacherId")
        ? "Selected invigilator already has another active class at this date & slot. Transaction rolled back cleanly."
        : "Concurrent room booking conflict detected. Zero-clash transaction rolled back cleanly.";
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
    message: "Concurrent room booking conflict detected. Zero-clash transaction rolled back cleanly.",
  };
}

/**
 * Scans all active ClassSessions for a date in the actor's department and automatically
 * relocates any anomalous sessions (e.g. sessions in closed/inactive rooms or rooms whose
 * capacity is smaller than the section's size) to the nearest empty compliant room.
 */
export async function resolveAllClashesForDate(
  actorId: string | null,
  rawInput: unknown
): Promise<ResolveAllClashesResult> {
  const auth = await verifyOpsActor(actorId);
  if (!auth.ok) return auth;
  const { actor } = auth;

  const parsed = resolveAllClashesSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      status: 400,
      code: "VALIDATION_ERROR",
      message: parsed.error.issues[0]?.message ?? "Date must be YYYY-MM-DD.",
    };
  }

  let dateObj: Date;
  try {
    dateObj = parseIsoDateOnly(parsed.data.date);
  } catch {
    return {
      ok: false,
      status: 400,
      code: "VALIDATION_ERROR",
      message: "Invalid calendar date.",
    };
  }

  const db = getDb();
  let txOutcome:
    | {
        scannedSessions: number;
        anomaliesFound: number;
        resolvedCount: number;
        unresolvedCount: number;
        relocations: DisplacedRelocationSummary[];
      }
    | undefined;

  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      txOutcome = await db.$transaction(
        async (tx) => {
          const sessions = await tx.classSession.findMany({
            where: {
              departmentId: actor.departmentId,
              date: dateObj,
              status: { in: ACTIVE_SESSION_STATUSES },
            },
            orderBy: [{ priority: "desc" }, { updatedAt: "asc" }],
            include: {
              room: {
                select: {
                  id: true,
                  roomNumber: true,
                  code: true,
                  buildingId: true,
                  floor: true,
                  capacity: true,
                  isActive: true,
                  archived: true,
                },
              },
              section: { select: { id: true, code: true, strength: true, studentCount: true } },
              course: { select: { id: true, code: true, defaultRoomKind: true } },
              activeTeacher: { select: { id: true, user: { select: { name: true } } } },
              timeSlot: { select: { id: true, label: true } },
            },
          });

          const relocations: DisplacedRelocationSummary[] = [];
          let anomaliesFound = 0;
          let unresolvedCount = 0;

          for (const s of sessions) {
            const neededCap = s.section.studentCount ?? s.section.strength;
            const roomBroken = !s.room.isActive || s.room.archived;
            const roomUnderCapacity = s.room.capacity < neededCap;

            if (!roomBroken && !roomUnderCapacity) continue;

            anomaliesFound++;
            const candidates = await findNearestFreeRooms(tx, {
              departmentId: actor.departmentId,
              date: dateObj,
              timeSlotId: s.timeSlotId,
              sourceBuildingId: s.room.buildingId,
              sourceFloor: s.room.floor ?? 0,
              minCapacity: neededCap,
              preferredRoomKind: s.course.defaultRoomKind ?? undefined,
              excludeRoomId: s.roomId,
              limit: 3,
            });

            const chosen = candidates[0];
            if (!chosen) {
              unresolvedCount++;
              continue;
            }

            const oldRoomLabel = s.room.roomNumber ?? s.room.code;
            await tx.classSession.update({
              where: { id: s.id },
              data: {
                roomId: chosen.roomId,
                status: SessionStatus.RESCHEDULED,
              },
            });

            const reason = roomBroken
              ? `Recovered ${s.course.code} (${s.section.code}) from closed/inactive Room ${oldRoomLabel} to Room ${chosen.roomNumber}.`
              : `Upsized ${s.course.code} (${s.section.code}) from capacity-${s.room.capacity} Room ${oldRoomLabel} to capacity-${chosen.capacity} Room ${chosen.roomNumber}.`;

            await tx.reallocationLog.create({
              data: {
                departmentId: actor.departmentId,
                classSessionId: s.id,
                action: "CLASH_RECOVERY_RELOCATE",
                triggerSource: "CLASH_RECOVERY",
                originalRoomId: s.roomId,
                newRoomId: chosen.roomId,
                originalTeacherId: s.activeTeacherId,
                newTeacherId: s.activeTeacherId,
                walkingMinutes: chosen.walkingMinutes,
                aiReasoning: reason,
                isApproved: true,
              },
            });

            relocations.push({
              displacedSessionId: s.id,
              sectionCode: s.section.code,
              courseCode: s.course.code,
              teacherName: s.activeTeacher.user.name,
              fromRoomNumber: oldRoomLabel,
              toRoomNumber: chosen.roomNumber,
              toBuildingCode: chosen.buildingCode,
              toFloor: chosen.floor,
              walkingMinutes: chosen.walkingMinutes,
              sameBuilding: chosen.sameBuilding,
              sameFloor: chosen.sameFloor,
              reasoning: reason,
            });
          }

          return {
            scannedSessions: sessions.length,
            anomaliesFound,
            resolvedCount: relocations.length,
            unresolvedCount,
            relocations,
          };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
      );
      break;
    } catch (err) {
      if (isSerializationFailure(err) && attempt < 2) {
        continue;
      }
      throw err;
    }
  }
  if (!txOutcome) {
    throw new Error("Could not complete clash scan after retries.");
  }

  safeRevalidateOverridePaths();

  const message =
    txOutcome.anomaliesFound === 0
      ? `Scanned ${txOutcome.scannedSessions} active sessions on ${parsed.data.date}: zero clashes, closed-room conflicts, or capacity shortfalls found.`
      : `Scanned ${txOutcome.scannedSessions} sessions: resolved ${txOutcome.resolvedCount}/${txOutcome.anomaliesFound} room anomalies (${txOutcome.unresolvedCount} unresolved).`;

  return {
    ok: true,
    date: parsed.data.date,
    ...txOutcome,
    message,
  };
}

export async function getOverrideSimulatorData(departmentId: string, dateStr?: string) {
  const db = getDb();
  const targetDate =
    dateStr && /^\d{4}-\d{2}-\d{2}$/.test(dateStr) ? dateStr : defaultIstDateString();
  const dateObj = parseIsoDateOnly(targetDate);

  const [timeSlots, rooms, sections, courses, occupiedSessions, recentLogs] = await Promise.all([
    db.timeSlot.findMany({
      where: { departmentId, archived: false },
      orderBy: [{ slotNumber: "asc" }, { startMinute: "asc" }],
      select: { id: true, label: true, slotNumber: true, startMinute: true },
    }),
    db.room.findMany({
      where: { departmentId, isActive: true, archived: false },
      orderBy: [{ roomNumber: "asc" }, { code: "asc" }],
      select: {
        id: true,
        roomNumber: true,
        code: true,
        floor: true,
        capacity: true,
        building: { select: { code: true } },
      },
    }),
    db.section.findMany({
      where: { departmentId, archived: false },
      orderBy: { code: "asc" },
      select: { id: true, code: true, strength: true, studentCount: true },
    }),
    db.course.findMany({
      where: { departmentId, archived: false },
      orderBy: { code: "asc" },
      select: { id: true, code: true, name: true },
    }),
    db.classSession.findMany({
      where: {
        departmentId,
        date: dateObj,
        status: { in: ACTIVE_SESSION_STATUSES },
        priority: { lt: 10 },
      },
      orderBy: [{ timeSlot: { slotNumber: "asc" } }, { room: { roomNumber: "asc" } }],
      take: 40,
      select: {
        id: true,
        timeSlotId: true,
        roomId: true,
        sectionId: true,
        sessionType: true,
        priority: true,
        timeSlot: { select: { label: true } },
        room: { select: { roomNumber: true, code: true, floor: true, capacity: true, building: { select: { code: true } } } },
        section: { select: { code: true, studentCount: true, strength: true } },
        course: { select: { code: true, name: true } },
        activeTeacher: { select: { user: { select: { name: true } } } },
      },
    }),
    db.reallocationLog.findMany({
      where: { departmentId },
      orderBy: { createdAt: "desc" },
      take: 25,
      select: {
        id: true,
        action: true,
        triggerSource: true,
        walkingMinutes: true,
        aiReasoning: true,
        isApproved: true,
        createdAt: true,
        originalRoom: { select: { roomNumber: true, code: true } },
        newRoom: { select: { roomNumber: true, code: true } },
      },
    }),
  ]);

  const uniqueSlots = timeSlots.filter((slot, idx, arr) => {
    if (slot.slotNumber != null) {
      return arr.findIndex((s) => s.slotNumber === slot.slotNumber) === idx;
    }
    return arr.findIndex((s) => s.startMinute === slot.startMinute) === idx;
  });

  return {
    date: targetDate,
    timeSlots: uniqueSlots,
    rooms: rooms.map((r) => ({
      id: r.id,
      roomNumber: r.roomNumber ?? r.code,
      buildingCode: r.building?.code ?? "DEPT",
      floor: r.floor ?? 0,
      capacity: r.capacity,
    })),
    sections: sections.map((s) => ({
      id: s.id,
      code: s.code,
      size: s.studentCount ?? s.strength,
    })),
    courses,
    occupiedSessions: occupiedSessions.map((o) => ({
      id: o.id,
      timeSlotId: o.timeSlotId,
      timeSlotLabel: o.timeSlot.label,
      roomId: o.roomId,
      roomNumber: o.room.roomNumber ?? o.room.code,
      buildingCode: o.room.building?.code ?? "DEPT",
      floor: o.room.floor ?? 0,
      roomCapacity: o.room.capacity,
      sectionId: o.sectionId,
      sectionCode: o.section.code,
      courseCode: o.course.code,
      teacherName: o.activeTeacher.user.name,
    })),
    recentLogs: recentLogs.map((log) => ({
      id: log.id,
      action: log.action,
      triggerSource: log.triggerSource,
      fromRoom: log.originalRoom ? log.originalRoom.roomNumber ?? log.originalRoom.code : null,
      toRoom: log.newRoom ? log.newRoom.roomNumber ?? log.newRoom.code : null,
      walkingMinutes: log.walkingMinutes,
      aiReasoning: log.aiReasoning,
      isApproved: log.isApproved,
      createdAt: log.createdAt.toISOString(),
    })),
  };
}
