import "server-only";
import { z } from "zod";
import { clockTime } from "#slotwise/domain/scheduling/timetable.js";
import { csvTemplates } from "#slotwise/features/csv/config.js";
import { requireScope } from "#slotwise/server/auth/permissions.js";
import { AccessError, actorSelect } from "#slotwise/server/auth/session.js";
import { getDb } from "#slotwise/server/db.js";
import { renderCsv } from "./csv-format.js";
import { occurrenceMinutes } from "./scheduling-store.js";
export function downloadTemplate(kind) {
  const { headers, example } = csvTemplates[kind];
  return renderCsv([headers, example]);
}
export async function exportTimetableCsv(actorId, semesterId) {
  return getDb().$transaction(
    async (tx) => {
      const actor = actorId
        ? await tx.user.findUnique({ where: { id: actorId }, select: actorSelect })
        : null;
      if (!actor?.active) throw new AccessError("UNAUTHORIZED");
      const { departmentId } = actor;
      requireScope(actor, ["ADMIN", "COORDINATOR"], departmentId);
      if (!z.string().min(1).max(100).safeParse(semesterId).success) throw new AccessError("FORBIDDEN");
      const semester = await tx.semester.findFirst({
        where: { id: semesterId, departmentId, archived: false },
        select: { id: true },
      });
      if (!semester) throw new AccessError("FORBIDDEN");
      const rows = await tx.classOccurrence.findMany({
        where: {
          departmentId,
          entry: { timetableVersion: { semesterId: semester.id, status: "PUBLISHED" } },
          schedulingStatus: "ACTIVE",
        },
        orderBy: [{ startAt: "asc" }, { id: "asc" }],
        select: {
          localDate: true,
          startAt: true,
          endAt: true,
          deliveryStatus: true,
          teachingObligation: {
            select: { allocation: { select: { course: { select: { code: true, name: true } } } } },
          },
          section: { select: { code: true } },
          room: { select: { code: true } },
          faculty: { select: { user: { select: { name: true } } } },
        },
      });
      // Convert timestamps using the same institution-local clock as Timetable.
      return renderCsv([
        [
          "date",
          "startTime",
          "endTime",
          "sectionCode",
          "courseCode",
          "courseName",
          "facultyName",
          "roomCode",
          "deliveryStatus",
        ],
        ...rows.map((row) => {
          const { startMinute, endMinute } = occurrenceMinutes(row);
          const { course } = row.teachingObligation.allocation;
          return [
            row.localDate,
            clockTime(startMinute),
            clockTime(endMinute),
            row.section.code,
            course.code,
            course.name,
            row.faculty.user.name,
            row.room?.code ?? "Online",
            row.deliveryStatus,
          ];
        }),
      ]);
    },
    { isolationLevel: "RepeatableRead" },
  );
}
