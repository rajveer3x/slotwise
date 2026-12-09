import "dotenv/config";
import { randomUUID } from "node:crypto";
import { addDays, clockTime, instant, localDate, weekOf } from "../src/domain/scheduling/timetable.js";
import { getDb } from "../src/server/db.js";
import { getDatabaseUrl } from "../src/server/env.js";
import { changeLeave, readLeaveImpact } from "../src/server/services/leave.js";
import { changeTimetable } from "../src/server/services/timetable.js";
import { importGeneration, runGeneration } from "../src/server/services/timetable-generation.js";
import { preparePresentationTimetable } from "./demo-presentation.js";
const departmentId = "demo-computing";
const semesterId = `${departmentId}-2026-autumn`;
// Keep the same receipt IDs across runs so an interrupted setup can resume.
const draftRequestId = "51a496e0-4e99-4ae2-869d-7a9b59806315";
const prepareOnly = process.argv.includes("--prepare");
const leaveRequestId = "90101327-8f09-4b36-891b-5b64f0f942ca";
if (process.env.NODE_ENV === "production") throw new Error("Demo seeding is disabled in production.");
if (!["127.0.0.1", "localhost", "[::1]"].includes(new URL(getDatabaseUrl()).hostname)) {
  throw new Error("The demo scenario needs a local PostgreSQL database.");
}
const db = getDb();
async function receiptId(id, actorId, key) {
  const receipt = await db.mutationReceipt.findFirst({ where: { id, actorId, departmentId } });
  const result = receipt?.result;
  if (result && typeof result === "object" && !Array.isArray(result) && typeof result[key] === "string")
    return result[key];
}
// This historical class gives the delivery screen a real ended occurrence.
async function seedEndedClass(semester, facultyId, actorId) {
  const date = addDays(weekOf(localDate()), -7);
  if (date < semester.startDate) return;
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Department" WHERE id = ${departmentId} FOR UPDATE`;
    const historyId = `${departmentId}-demo-history`;
    if (await tx.timetableVersion.findUnique({ where: { id: historyId } })) return;
    const allocation = await tx.courseAllocation.findFirstOrThrow({
      where: { departmentId, semesterId, facultyId, archived: false, course: { code: "CS101" } },
    });
    const room = await tx.room.findFirstOrThrow({ where: { departmentId, code: "R1", archived: false } });
    const version = await tx.timetableVersion.create({
      data: {
        id: historyId,
        departmentId,
        semesterId,
        status: "PUBLISHED",
        effectiveFrom: date,
        effectiveTo: date,
        baseScheduleRevision: semester.scheduleRevision,
        publishedAt: instant(date, 0),
      },
    });
    const seriesId = `${historyId}-cs101`;
    const entry = await tx.timetableEntry.create({
      data: {
        departmentId,
        timetableVersionId: version.id,
        seriesId,
        allocationId: allocation.id,
        roomId: room.id,
        weekday: 1,
        startMinute: 540,
        endMinute: 600,
      },
    });
    const obligation = await tx.teachingObligation.create({
      data: {
        departmentId,
        allocationId: allocation.id,
        seriesId,
        weekDate: date,
        originalDate: date,
        requiredMinutes: 60,
      },
    });
    const startAt = instant(date, 540),
      endAt = instant(date, 600);
    const occurrence = await tx.classOccurrence.create({
      data: {
        departmentId,
        entryId: entry.id,
        teachingObligationId: obligation.id,
        facultyId,
        sectionId: allocation.sectionId,
        roomId: room.id,
        localDate: date,
        startAt,
        endAt,
      },
    });
    const resources = [
      { resourceType: "FACULTY", resourceId: facultyId },
      { resourceType: "SECTION", resourceId: allocation.sectionId },
      { resourceType: "ROOM", resourceId: room.id },
    ];
    await tx.resourceReservation.createMany({
      data: resources.map((resource) => ({
        ...resource,
        departmentId,
        occurrenceId: occurrence.id,
        startAt,
        endAt,
      })),
    });
    await tx.semester.update({ where: { id: semesterId }, data: { scheduleRevision: { increment: 1 } } });
    await tx.auditEvent.create({
      data: {
        departmentId,
        actorId,
        action: "DEMO_HISTORY_SEEDED",
        entityId: occurrence.id,
        before: {},
        after: { date, requiredMinutes: 60 },
      },
    });
    console.log(`Ended demonstration class (${date}): /delivery`);
  });
}
async function seedScenario() {
  const semester = await db.semester.findFirst({
    where: { id: semesterId, departmentId, archived: false, active: true },
  });
  const coordinator = await db.user.findFirst({
    where: { email: "coordinator@demo.slotwise.test", departmentId, role: "COORDINATOR", active: true },
  });
  const faculty = await db.faculty.findFirst({
    where: {
      departmentId,
      archived: false,
      user: { email: "faculty@demo.slotwise.test", role: "FACULTY", active: true },
    },
  });
  if (!semester || !coordinator || !faculty)
    throw new Error(
      "The active Computing demo semester and demo accounts are required. Run npm run db:seed first.",
    );
  const today = localDate();
  const tomorrow = addDays(today, 1);
  const effectiveFrom = semester.startDate > tomorrow ? semester.startDate : tomorrow;
  if (effectiveFrom > semester.endDate)
    throw new Error("The seeded Computing semester has no future dates for this scenario.");
  const published = await db.timetableVersion.findFirst({
    where: { departmentId, semesterId, status: "PUBLISHED", effectiveTo: { gte: tomorrow } },
  });
  if (!published) {
    let draftId = await receiptId(draftRequestId, coordinator.id, "draftId");
    if (!draftId) {
      const proposal = await runGeneration(coordinator.id, {
        semesterId,
        expectedRevision: semester.scheduleRevision,
        effectiveFrom,
        seed: 42,
      });
      if (!proposal.ok) throw new Error(proposal.message);
      if (!proposal.token || proposal.summary.placed !== proposal.summary.required) {
        throw new Error(
          "The generator could not place every demo period. Review the semester’s master data.",
        );
      }
      const imported = await importGeneration(coordinator.id, {
        requestId: draftRequestId,
        token: proposal.token,
      });
      if (!imported.ok || !imported.draftId) throw new Error(imported.message);
      draftId = imported.draftId;
    }
    const draft = await db.timetableVersion.findFirstOrThrow({
      where: { id: draftId, departmentId, semesterId },
    });
    if (
      draft.status !== "DRAFT" ||
      draft.version !== 1 ||
      draft.baseScheduleRevision !== semester.scheduleRevision
    ) {
      throw new Error(
        "The demo draft or timetable changed during setup. Review it in Timetable before publishing.",
      );
    }
    const target = {
      semesterId,
      draftId,
      expectedRevision: semester.scheduleRevision,
      expectedVersion: draft.version,
    };
    const preview = await changeTimetable(coordinator.id, {
      ...target,
      requestId: randomUUID(),
      operation: "preview",
    });
    if (!preview.ok || !preview.preview) throw new Error(preview.message);
    if (preview.preview.count === 0)
      throw new Error("There are no dated classes to publish within the remaining term.");
    const result = await changeTimetable(coordinator.id, {
      ...target,
      requestId: randomUUID(),
      operation: "publish",
      previewFingerprint: preview.preview.fingerprint,
    });
    if (!result.ok) throw new Error(result.message);
    console.log(result.message);
  } else {
    console.log("Reused the existing published timetable.");
  }
  await seedEndedClass(semester, faculty.id, coordinator.id);
  const presentationWeek = await preparePresentationTimetable(db, {
    departmentId,
    semester,
    coordinator,
    today,
  });
  console.log(`Expanded week (all sections): /timetable?week=${presentationWeek}&view=section&resource=`);
  const existingLeaveId = await receiptId(leaveRequestId, faculty.userId, "leaveId");
  if (existingLeaveId) {
    const leave = await db.leaveRequest.findFirstOrThrow({
      where: { id: existingLeaveId, departmentId, facultyId: faculty.id },
    });
    console.log(`Existing scenario leave (${leave.startDate}, ${leave.status}): /leave?request=${leave.id}`);
    console.log(`Timetable: /timetable?week=${weekOf(leave.startDate)}`);
    return;
  }
  const [classes, blockedDates] = await Promise.all([
    db.classOccurrence.findMany({
      where: {
        departmentId,
        facultyId: faculty.id,
        localDate: { gte: tomorrow },
        schedulingStatus: "ACTIVE",
        deliveryStatus: "PENDING",
        entry: { timetableVersion: { semesterId } },
      },
      select: { localDate: true },
      orderBy: [{ startAt: "asc" }, { id: "asc" }],
    }),
    db.leaveRequest.findMany({
      where: {
        departmentId,
        facultyId: faculty.id,
        status: { in: ["SUBMITTED", "APPROVED"] },
        endDate: { gte: tomorrow },
      },
      select: { startDate: true, endDate: true },
    }),
  ]);
  const occurrence = classes.find(
    ({ localDate }) =>
      !blockedDates.some(({ startDate, endDate }) => startDate <= localDate && localDate <= endDate),
  );
  if (!occurrence)
    throw new Error("No future classes are free of conflicting leave for the demo faculty member.");
  const dates = { semesterId, startDate: occurrence.localDate, endDate: occurrence.localDate };
  const preview = await readLeaveImpact(faculty.userId, dates);
  if (!preview.ok || !preview.impact?.classes.length)
    throw new Error("No classes are available for the demo leave preview.");
  console.log(`Leave date to demonstrate: ${dates.startDate}`);
  for (const entry of preview.impact.classes) {
    console.log(
      `  ${entry.course} · ${entry.section} · ${clockTime(entry.startMinute)}–${clockTime(entry.endMinute)} · ${entry.room}`,
    );
  }
  console.log(`Timetable: /timetable?week=${weekOf(dates.startDate)}`);
  if (prepareOnly) return;

  const request = await changeLeave(faculty.userId, {
    ...dates,
    operation: "submit",
    requestId: leaveRequestId,
    privateReason: "Synthetic demo: attending a faculty development workshop.",
  });
  if (!request.ok || !request.leaveId) throw new Error(request.message);
  console.log(`Pending leave: /leave?request=${request.leaveId}`);
}
try {
  await seedScenario();
} finally {
  await db.$disconnect();
}
