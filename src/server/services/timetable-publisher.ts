import "server-only";
import { revalidatePath, revalidateTag } from "next/cache";
import { Prisma } from "@/generated/prisma/client";
import { Role, RoomKind, SessionStatus, SessionType } from "@/generated/prisma/enums";
import { getDb } from "@/server/db";
import {
  defaultIstDateString,
  formatUtcDateOnly,
  parseIsoDateOnly,
} from "@/server/services/rooms";
import {
  analyzeTimetableEntries,
  CAMPUS_BREAK_SLOT,
  campusTimetableUploadSchema,
  isReservedBufferRoom,
  type CampusTimetableUpload,
  type TimetableAnalysisResult,
  type TimetableEntryUpload,
  type TimetableLookupSets,
} from "@/features/scheduler/timetable-upload-schema";

export const TIMETABLE_PUBLISH_ROLES: readonly Role[] = ["ADMIN", "COORDINATOR"];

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

function getWeekMondayUtc(anchorDate: Date): Date {
  const dow = anchorDate.getUTCDay();
  const diff = dow === 0 ? -6 : 1 - dow;
  return addDaysUtc(anchorDate, diff);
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

function safeRevalidateCampusSchedule() {
  try {
    revalidateTag("occupancy", "max");
    revalidatePath("/dashboard");
    revalidatePath("/timetable");
    revalidatePath("/calendar-feeds");
    revalidatePath("/dashboard/rooms");
    revalidatePath("/dashboard/sections");
    revalidatePath("/dashboard/students");
    revalidatePath("/dashboard/admin/overrides");
    revalidatePath("/dashboard/admin/timetable-import");
    revalidatePath("/campus-timetable");
  } catch {
    // Non-request context (e.g. integration test runner)
  }
}

export interface PublishServiceError {
  ok: false;
  status: 400 | 401 | 403 | 409;
  code:
    | "UNAUTHORIZED"
    | "FORBIDDEN"
    | "VALIDATION_ERROR"
    | "POLICY_CONFLICT";
  message: string;
  analysis?: TimetableAnalysisResult;
}

export interface TimetablePreviewResult {
  ok: true;
  analysis: TimetableAnalysisResult;
  preview: {
    effectiveFromDate: string;
    materializeWeeks: number;
    previousActiveTemplates: number;
    incomingTemplates: number;
    sessionsToCancel: number;
    preservedHighPrioritySessions: number;
    estimatedNewSessions: number;
  };
}

export interface TimetablePublishResult {
  ok: true;
  effectiveFromDate: string;
  materializeWeeks: number;
  previousActiveTemplates: number;
  publishedTemplates: number;
  cancelledUpcomingSessions: number;
  materializedSessions: number;
  skippedDueToOverrides: number;
  analysis: TimetableAnalysisResult;
  publishedAt: string;
  message: string;
}

type DbLike = ReturnType<typeof getDb> | Prisma.TransactionClient;

async function loadDepartmentLookups(db: DbLike, departmentId: string) {
  const sections = await db.section.findMany({
    where: { departmentId, archived: false },
    select: { id: true, code: true },
  });
  const courses = await db.course.findMany({
    where: { departmentId, archived: false },
    select: { id: true, code: true },
  });
  const faculty = await db.faculty.findMany({
    where: { departmentId, employeeCode: { not: null } },
    select: { id: true, employeeCode: true, weeklyClassesAssigned: true },
  });
  const rooms = await db.room.findMany({
    where: { departmentId, archived: false, roomNumber: { not: null } },
    select: { id: true, roomNumber: true, isActive: true, roomKind: true },
  });
  const timeSlots = await db.timeSlot.findMany({
    where: { departmentId, archived: false, slotNumber: { not: null } },
    select: { id: true, slotNumber: true, label: true },
  });

  const sectionByCode = new Map(sections.map((s) => [s.code, s.id]));
  const courseByCode = new Map(courses.map((c) => [c.code, c.id]));
  const facultyByCode = new Map(
    faculty.map((f) => [f.employeeCode!, { id: f.id, weeklyClassesAssigned: f.weeklyClassesAssigned }])
  );
  const roomByNumber = new Map(rooms.map((r) => [r.roomNumber!, r]));
  const slotByNumber = new Map(timeSlots.map((t) => [t.slotNumber!, t]));

  const sets: TimetableLookupSets = {
    sections: new Set(sectionByCode.keys()),
    subjects: new Set(courseByCode.keys()),
    teachers: new Set(facultyByCode.keys()),
    rooms: new Set(roomByNumber.keys()),
    slots: new Set(slotByNumber.keys()),
  };

  return {
    sectionByCode,
    courseByCode,
    facultyByCode,
    roomByNumber,
    slotByNumber,
    sets,
  };
}

function parseUploadInput(rawPayload: unknown):
  | { ok: true; data: CampusTimetableUpload }
  | PublishServiceError {
  let obj: unknown = rawPayload;
  if (typeof rawPayload === "string") {
    try {
      obj = JSON.parse(rawPayload);
    } catch {
      return {
        ok: false,
        status: 400,
        code: "VALIDATION_ERROR",
        message: "Malformed JSON input. Paste valid CampusFlow JSON.",
      };
    }
  }

  const parsed = campusTimetableUploadSchema.safeParse(obj);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    return {
      ok: false,
      status: 400,
      code: "VALIDATION_ERROR",
      message: firstIssue
        ? `${firstIssue.path.join(".") || "payload"}: ${firstIssue.message}`
        : "Invalid timetable JSON schema.",
    };
  }

  return { ok: true, data: parsed.data };
}

function countPlannedSessionsInWindow(
  entries: TimetableEntryUpload[],
  effectiveDate: Date,
  materializeWeeks: number
): number {
  const weekMonday = getWeekMondayUtc(effectiveDate);
  let count = 0;
  for (let week = 0; week < materializeWeeks; week++) {
    for (const entry of entries) {
      const sessionDate = addDaysUtc(weekMonday, week * 7 + (entry.day - 1));
      if (sessionDate.getTime() >= effectiveDate.getTime()) {
        count++;
      }
    }
  }
  return count;
}

async function resolvePublishingActor(actorId: string) {
  const db = getDb();
  const actor = await db.user.findUnique({
    where: { id: actorId },
    select: { id: true, name: true, active: true, role: true, departmentId: true },
  });
  if (!actor || !actor.active) {
    return {
      ok: false as const,
      error: {
        ok: false as const,
        status: 401 as const,
        code: "UNAUTHORIZED" as const,
        message: "Authentication required.",
      },
    };
  }
  if (!TIMETABLE_PUBLISH_ROLES.includes(actor.role)) {
    return {
      ok: false as const,
      error: {
        ok: false as const,
        status: 403 as const,
        code: "FORBIDDEN" as const,
        message: "Only Campus Administrators or Coordinators can upload and publish campus timetables.",
      },
    };
  }
  return { ok: true as const, actor };
}

export async function previewCampusTimetableJson(
  actorId: string,
  rawPayload: unknown
): Promise<TimetablePreviewResult | PublishServiceError> {
  const auth = await resolvePublishingActor(actorId);
  if (!auth.ok) return auth.error;

  const parsedInput = parseUploadInput(rawPayload);
  if (!parsedInput.ok) return parsedInput;

  const upload = parsedInput.data;
  const effectiveFromStr = upload.effectiveFromDate ?? defaultIstDateString();
  const effectiveDate = parseIsoDateOnly(effectiveFromStr);
  const db = getDb();

  const lookups = await loadDepartmentLookups(db, auth.actor.departmentId);
  const analysis = analyzeTimetableEntries(upload.timetable, lookups.sets, {
    allowBreakSlot: upload.allowBreakSlot,
    allowReservedBufferRooms: upload.allowReservedBufferRooms,
  });

  const previousActiveTemplates = await db.timetableTemplate.count({
    where: { departmentId: auth.actor.departmentId, isActive: true },
  });
  const sessionsToCancel = await db.classSession.count({
    where: {
      departmentId: auth.actor.departmentId,
      date: { gte: effectiveDate },
      priority: { lt: 8 },
      status: { in: ACTIVE_SESSION_STATUSES },
    },
  });
  const preservedHighPrioritySessions = await db.classSession.count({
    where: {
      departmentId: auth.actor.departmentId,
      date: { gte: effectiveDate },
      priority: { gte: 8 },
      status: { in: ACTIVE_SESSION_STATUSES },
    },
  });

  return {
    ok: true,
    analysis,
    preview: {
      effectiveFromDate: formatUtcDateOnly(effectiveDate),
      materializeWeeks: upload.materializeWeeks,
      previousActiveTemplates,
      incomingTemplates: upload.timetable.length,
      sessionsToCancel,
      preservedHighPrioritySessions,
      estimatedNewSessions: countPlannedSessionsInWindow(
        upload.timetable,
        effectiveDate,
        upload.materializeWeeks
      ),
    },
  };
}

export async function publishCampusTimetableJson(
  actorId: string,
  rawPayload: unknown
): Promise<TimetablePublishResult | PublishServiceError> {
  const auth = await resolvePublishingActor(actorId);
  if (!auth.ok) return auth.error;

  const parsedInput = parseUploadInput(rawPayload);
  if (!parsedInput.ok) return parsedInput;

  const upload = parsedInput.data;
  const effectiveFromStr = upload.effectiveFromDate ?? defaultIstDateString();
  const effectiveDate = parseIsoDateOnly(effectiveFromStr);
  const weekMonday = getWeekMondayUtc(effectiveDate);
  const db = getDb();

  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const txResult = await db.$transaction(
        async (tx) => {
          const lookups = await loadDepartmentLookups(tx, auth.actor.departmentId);
          const analysis = analyzeTimetableEntries(upload.timetable, lookups.sets, {
            allowBreakSlot: upload.allowBreakSlot,
            allowReservedBufferRooms: upload.allowReservedBufferRooms,
          });

          if (!analysis.isValid) {
            return {
              kind: "error" as const,
              status: 400 as const,
              code: "VALIDATION_ERROR" as const,
              message:
                analysis.errors[0]?.message ??
                "Timetable contains validation or clash errors and cannot be published.",
              analysis,
            };
          }

          // Reject inactive rooms before writing
          for (const entry of upload.timetable) {
            const roomRow = lookups.roomByNumber.get(entry.room);
            if (!roomRow || !roomRow.isActive) {
              return {
                kind: "error" as const,
                status: 409 as const,
                code: "POLICY_CONFLICT" as const,
                message: `Room ${entry.room} is inactive and cannot be scheduled.`,
                analysis,
              };
            }
          }

          const existingTemplates = await tx.timetableTemplate.findMany({
            where: { departmentId: auth.actor.departmentId },
            select: {
              id: true,
              day: true,
              slotNumber: true,
              timeSlotId: true,
              sectionId: true,
              courseId: true,
              teacherId: true,
              roomId: true,
              isActive: true,
            },
          });

          const previousActiveTemplates = existingTemplates.filter((t) => t.isActive).length;

          // 1. Deactivate all active templates first
          await tx.timetableTemplate.updateMany({
            where: { departmentId: auth.actor.departmentId, isActive: true },
            data: { isActive: false },
          });

          // 2. Cancel upcoming non-override active ClassSession rows
          const cancelledUpcoming = await tx.classSession.updateMany({
            where: {
              departmentId: auth.actor.departmentId,
              date: { gte: effectiveDate },
              priority: { lt: 8 },
              status: { in: ACTIVE_SESSION_STATUSES },
            },
            data: { status: SessionStatus.CANCELLED },
          });

          // 3. Synchronize TimetableTemplate rows without violating @@unique([departmentId, day, slotNumber, sectionId, courseId])
          const existingByKey = new Map(
            existingTemplates.map((t) => [
              `${t.day}:${t.slotNumber}:${t.sectionId}:${t.courseId}`,
              t,
            ])
          );

          const unchangedIds: string[] = [];
          const toUpdate: Array<{
            id: string;
            timeSlotId: string;
            teacherId: string;
            roomId: string;
          }> = [];
          const toCreate: Array<{
            departmentId: string;
            day: number;
            slotNumber: number;
            timeSlotId: string;
            sectionId: string;
            courseId: string;
            teacherId: string;
            roomId: string;
            isActive: boolean;
          }> = [];

          const sessionTypeByKey = new Map<string, SessionType>();
          const facultyLoadCounts = new Map<string, number>();

          for (const entry of upload.timetable) {
            const sectionId = lookups.sectionByCode.get(entry.section)!;
            const courseId = lookups.courseByCode.get(entry.subject)!;
            const teacherId = lookups.facultyByCode.get(entry.teacher)!.id;
            const roomId = lookups.roomByNumber.get(entry.room)!.id;
            const timeSlotId = lookups.slotByNumber.get(entry.slot)!.id;

            const key = `${entry.day}:${entry.slot}:${sectionId}:${courseId}`;
            sessionTypeByKey.set(
              key,
              entry.type === "LAB" ? SessionType.PRACTICE_SESSION : SessionType.REGULAR_LECTURE
            );
            facultyLoadCounts.set(teacherId, (facultyLoadCounts.get(teacherId) ?? 0) + 1);

            const existing = existingByKey.get(key);
            if (existing) {
              if (
                existing.timeSlotId === timeSlotId &&
                existing.teacherId === teacherId &&
                existing.roomId === roomId
              ) {
                unchangedIds.push(existing.id);
              } else {
                toUpdate.push({ id: existing.id, timeSlotId, teacherId, roomId });
              }
            } else {
              toCreate.push({
                departmentId: auth.actor.departmentId,
                day: entry.day,
                slotNumber: entry.slot,
                timeSlotId,
                sectionId,
                courseId,
                teacherId,
                roomId,
                isActive: true,
              });
            }
          }

          for (let i = 0; i < unchangedIds.length; i += 500) {
            await tx.timetableTemplate.updateMany({
              where: { id: { in: unchangedIds.slice(i, i + 500) } },
              data: { isActive: true },
            });
          }

          for (const item of toUpdate) {
            await tx.timetableTemplate.update({
              where: { id: item.id },
              data: {
                timeSlotId: item.timeSlotId,
                teacherId: item.teacherId,
                roomId: item.roomId,
                isActive: true,
              },
            });
          }

          for (let i = 0; i < toCreate.length; i += 500) {
            await tx.timetableTemplate.createMany({
              data: toCreate.slice(i, i + 500),
            });
          }

          // Sync faculty weeklyClassesAssigned sequentially
          for (const fac of lookups.facultyByCode.values()) {
            const newAssigned = facultyLoadCounts.get(fac.id) ?? 0;
            if (newAssigned !== fac.weeklyClassesAssigned) {
              await tx.faculty.update({
                where: { id: fac.id },
                data: { weeklyClassesAssigned: newAssigned },
              });
            }
          }

          // 4. Fetch freshly active templates and preserved high-priority sessions
          const activeTemplates = await tx.timetableTemplate.findMany({
            where: { departmentId: auth.actor.departmentId, isActive: true },
            select: {
              id: true,
              day: true,
              slotNumber: true,
              timeSlotId: true,
              sectionId: true,
              courseId: true,
              teacherId: true,
              roomId: true,
            },
          });

          const preservedSessions = await tx.classSession.findMany({
            where: {
              departmentId: auth.actor.departmentId,
              date: { gte: effectiveDate },
              status: { in: ACTIVE_SESSION_STATUSES },
            },
            select: {
              date: true,
              timeSlotId: true,
              roomId: true,
              sectionId: true,
              activeTeacherId: true,
            },
          });

          const occupiedRoom = new Set<string>();
          const occupiedSection = new Set<string>();
          const occupiedTeacher = new Set<string>();
          for (const p of preservedSessions) {
            const dStr = formatUtcDateOnly(p.date);
            occupiedRoom.add(`${dStr}:${p.timeSlotId}:${p.roomId}`);
            occupiedSection.add(`${dStr}:${p.timeSlotId}:${p.sectionId}`);
            occupiedTeacher.add(`${dStr}:${p.timeSlotId}:${p.activeTeacherId}`);
          }

          const newSessions: Array<{
            departmentId: string;
            templateId: string;
            date: Date;
            timeSlotId: string;
            sectionId: string;
            courseId: string;
            scheduledTeacherId: string;
            activeTeacherId: string;
            roomId: string;
            sessionType: SessionType;
            priority: number;
            status: SessionStatus;
          }> = [];

          let skippedDueToOverrides = 0;

          for (let week = 0; week < upload.materializeWeeks; week++) {
            for (const tpl of activeTemplates) {
              const sessionDate = addDaysUtc(weekMonday, week * 7 + (tpl.day - 1));
              if (sessionDate.getTime() < effectiveDate.getTime()) {
                continue;
              }
              const dateKey = formatUtcDateOnly(sessionDate);
              if (
                occupiedRoom.has(`${dateKey}:${tpl.timeSlotId}:${tpl.roomId}`) ||
                occupiedSection.has(`${dateKey}:${tpl.timeSlotId}:${tpl.sectionId}`) ||
                occupiedTeacher.has(`${dateKey}:${tpl.timeSlotId}:${tpl.teacherId}`)
              ) {
                skippedDueToOverrides++;
                continue;
              }

              const key = `${tpl.day}:${tpl.slotNumber}:${tpl.sectionId}:${tpl.courseId}`;
              newSessions.push({
                departmentId: auth.actor.departmentId,
                templateId: tpl.id,
                date: sessionDate,
                timeSlotId: tpl.timeSlotId,
                sectionId: tpl.sectionId,
                courseId: tpl.courseId,
                scheduledTeacherId: tpl.teacherId,
                activeTeacherId: tpl.teacherId,
                roomId: tpl.roomId,
                sessionType: sessionTypeByKey.get(key) ?? SessionType.REGULAR_LECTURE,
                priority: 1,
                status: SessionStatus.SCHEDULED,
              });
            }
          }

          for (let i = 0; i < newSessions.length; i += 500) {
            await tx.classSession.createMany({
              data: newSessions.slice(i, i + 500),
            });
          }

          // 5. Record ReallocationLog audit entry + broadcast notification to staff
          const summaryNote = upload.notes
            ? `${upload.notes} — `
            : "";
          await tx.reallocationLog.create({
            data: {
              departmentId: auth.actor.departmentId,
              action: "ADMIN_TIMETABLE_JSON_PUBLISHED",
              triggerSource: "MANUAL_RESCHEDULE",
              aiReasoning: `${summaryNote}Administrator ${auth.actor.name} published ${activeTemplates.length} weekly timetable slots (${newSessions.length} sessions materialized from ${formatUtcDateOnly(effectiveDate)}, ${cancelledUpcoming.count} prior regular sessions superseded).`,
              isApproved: true,
            },
          });

          const recipients = await tx.user.findMany({
            where: {
              departmentId: auth.actor.departmentId,
              active: true,
              role: { in: ["ADMIN", "COORDINATOR", "HOD", "FACULTY"] },
            },
            select: { id: true },
          });

          const changeId = `tt-pub-${Date.now()}`;
          if (recipients.length > 0) {
            await tx.notification.createMany({
              data: recipients.map((r) => ({
                departmentId: auth.actor.departmentId,
                recipientId: r.id,
                changeId,
                message: `New campus timetable published (${activeTemplates.length} weekly slots, effective ${formatUtcDateOnly(effectiveDate)}).`,
              })),
              skipDuplicates: true,
            });
          }

          return {
            kind: "ok" as const,
            previousActiveTemplates,
            publishedTemplates: activeTemplates.length,
            cancelledUpcomingSessions: cancelledUpcoming.count,
            materializedSessions: newSessions.length,
            skippedDueToOverrides,
            analysis,
          };
        },
        {
          isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
          maxWait: 10000,
          timeout: 60000,
        }
      );

      if (txResult.kind === "error") {
        return {
          ok: false,
          status: txResult.status,
          code: txResult.code,
          message: txResult.message,
          analysis: txResult.analysis,
        };
      }

      safeRevalidateCampusSchedule();

      return {
        ok: true,
        effectiveFromDate: formatUtcDateOnly(effectiveDate),
        materializeWeeks: upload.materializeWeeks,
        previousActiveTemplates: txResult.previousActiveTemplates,
        publishedTemplates: txResult.publishedTemplates,
        cancelledUpcomingSessions: txResult.cancelledUpcomingSessions,
        materializedSessions: txResult.materializedSessions,
        skippedDueToOverrides: txResult.skippedDueToOverrides,
        analysis: txResult.analysis,
        publishedAt: new Date().toISOString(),
        message: `Published ${txResult.publishedTemplates} weekly timetable templates and materialized ${txResult.materializedSessions} live sessions effective ${formatUtcDateOnly(effectiveDate)}.`,
      };
    } catch (err) {
      if (isSerializationFailure(err) && attempt < 2) {
        continue;
      }
      throw err;
    }
  }

  return {
    ok: false,
    status: 409,
    code: "POLICY_CONFLICT",
    message: "Concurrent schedule modification prevented publish. Please retry.",
  };
}

export async function exportActiveTimetableAsJson(actorId: string) {
  const auth = await resolvePublishingActor(actorId);
  if (!auth.ok) return auth.error;

  const db = getDb();
  const templates = await db.timetableTemplate.findMany({
    where: { departmentId: auth.actor.departmentId, isActive: true },
    orderBy: [{ day: "asc" }, { slotNumber: "asc" }, { section: { code: "asc" } }],
    include: {
      section: { select: { code: true } },
      course: { select: { code: true, defaultRoomKind: true } },
      teacher: { select: { employeeCode: true } },
      room: { select: { roomNumber: true, roomKind: true } },
      sessions: {
        take: 1,
        orderBy: { date: "desc" },
        select: { sessionType: true },
      },
    },
  });

  const timetable = templates.map((t) => {
    const lastType = t.sessions[0]?.sessionType;
    const type: "LECTURE" | "LAB" =
      lastType === SessionType.PRACTICE_SESSION ||
      (!lastType &&
        (t.room.roomKind === RoomKind.COMPUTER_LAB ||
          t.course.defaultRoomKind === RoomKind.COMPUTER_LAB))
        ? "LAB"
        : "LECTURE";

    return {
      day: t.day,
      slot: t.slotNumber,
      section: t.section.code,
      subject: t.course.code,
      type,
      teacher: t.teacher.employeeCode ?? "",
      room: t.room.roomNumber ?? "",
    };
  });

  return {
    ok: true as const,
    payload: {
      meta: {
        exportedAt: new Date().toISOString(),
        format: "normalized-compact-v3",
        schedulePolicy: {
          fullDayShift: "09:00 - 17:00 (Slots 1-4 & 6-8)",
          afternoonShift: "14:00 - 17:00 (Slots 6-8 only)",
          universalBreak: `13:00 - 14:00 (Slot ${CAMPUS_BREAK_SLOT} — 0 classes campus-wide)`,
          reservedEmptyBufferRule:
            "Rooms ending in 05 (Classroom) and 08 (Lab) on every floor remain 100% empty",
        },
        totalWeeklySessions: timetable.length,
      },
      timetable,
    },
  };
}

export interface ActiveScheduleRow {
  id: string;
  day: number;
  slotNumber: number;
  timeLabel: string;
  sectionCode: string;
  courseCode: string;
  courseName: string;
  type: "LECTURE" | "LAB";
  teacherCode: string;
  teacherName: string;
  roomNumber: string;
  buildingCode: string;
  isBufferRoom: boolean;
}

export async function getAdminTimetableConsoleData(departmentId: string) {
  const db = getDb();

  const [templates, logs, totalRooms, totalFaculty, totalSections] = await Promise.all([
    db.timetableTemplate.findMany({
      where: { departmentId, isActive: true },
      orderBy: [{ day: "asc" }, { slotNumber: "asc" }, { section: { code: "asc" } }],
      include: {
        timeSlot: { select: { label: true } },
        section: { select: { code: true } },
        course: { select: { code: true, name: true, defaultRoomKind: true } },
        teacher: { select: { employeeCode: true, user: { select: { name: true } } } },
        room: { select: { roomNumber: true, roomKind: true, building: { select: { code: true } } } },
        sessions: {
          take: 1,
          orderBy: { date: "desc" },
          select: { sessionType: true },
        },
      },
    }),
    db.reallocationLog.findMany({
      where: {
        departmentId,
        action: "ADMIN_TIMETABLE_JSON_PUBLISHED",
      },
      orderBy: { createdAt: "desc" },
      take: 8,
      select: {
        id: true,
        action: true,
        aiReasoning: true,
        createdAt: true,
      },
    }),
    db.room.count({ where: { departmentId, archived: false, roomNumber: { not: null } } }),
    db.faculty.count({ where: { departmentId, employeeCode: { not: null } } }),
    db.section.count({ where: { departmentId, archived: false } }),
  ]);

  const rows: ActiveScheduleRow[] = templates.map((t) => {
    const lastType = t.sessions[0]?.sessionType;
    const type: "LECTURE" | "LAB" =
      lastType === SessionType.PRACTICE_SESSION ||
      (!lastType &&
        (t.room.roomKind === RoomKind.COMPUTER_LAB ||
          t.course.defaultRoomKind === RoomKind.COMPUTER_LAB))
        ? "LAB"
        : "LECTURE";
    const roomNumber = t.room.roomNumber ?? "";
    return {
      id: t.id,
      day: t.day,
      slotNumber: t.slotNumber,
      timeLabel: t.timeSlot.label,
      sectionCode: t.section.code,
      courseCode: t.course.code,
      courseName: t.course.name,
      type,
      teacherCode: t.teacher.employeeCode ?? "",
      teacherName: t.teacher.user.name,
      roomNumber,
      buildingCode: t.room.building?.code ?? "",
      isBufferRoom: isReservedBufferRoom(roomNumber),
    };
  });

  const sectionSlots = new Map<string, Set<number>>();
  const activeRoomsUsed = new Set<string>();
  let labCount = 0;
  let lectureCount = 0;

  for (const row of rows) {
    if (row.type === "LAB") labCount++;
    else lectureCount++;
    if (row.roomNumber) activeRoomsUsed.add(row.roomNumber);
    const set = sectionSlots.get(row.sectionCode) ?? new Set<number>();
    set.add(row.slotNumber);
    sectionSlots.set(row.sectionCode, set);
  }

  let fullDaySections = 0;
  let afternoonSections = 0;
  for (const slotSet of sectionSlots.values()) {
    let hasMorning = false;
    for (const s of slotSet) {
      if (s <= 4) {
        hasMorning = true;
        break;
      }
    }
    if (hasMorning) fullDaySections++;
    else afternoonSections++;
  }

  return {
    rows,
    summary: {
      totalWeeklySessions: rows.length,
      lectureCount,
      labCount,
      activeRoomsUsed: activeRoomsUsed.size,
      totalRooms,
      totalFaculty,
      totalSections,
      fullDaySections,
      afternoonSections,
    },
    recentPublishes: logs.map((l) => ({
      id: l.id,
      action: l.action,
      note: l.aiReasoning ?? "",
      createdAt: l.createdAt.toISOString(),
    })),
  };
}
