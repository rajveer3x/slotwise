import "dotenv/config";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { getDb } from "../../src/server/db";
import { hashPassword } from "../../src/server/auth/password";
import {
  exportActiveTimetableAsJson,
  previewCampusTimetableJson,
  publishCampusTimetableJson,
} from "../../src/server/services/timetable-publisher";
import { readTimetable } from "../../src/server/services/timetable";
import {
  AcademicStatus,
  Role,
  RoomKind,
  SessionStatus,
  SessionType,
  TeachingType,
} from "../../src/generated/prisma/enums";

const url = process.env.TEST_DATABASE_URL;
if (!url || new URL(url).pathname !== "/slotwise_auth_test") {
  throw new Error("TEST_DATABASE_URL must identify slotwise_auth_test.");
}
process.env.DATABASE_URL = url;

const db = getDb();
const prefix = `ttpub-${randomUUID().toLowerCase()}`;
const deptId = prefix;

const adminUserId = `${prefix}-admin`;
const facultyUserId = `${prefix}-fac`;
const studentUserId = `${prefix}-stu`;

let secId = "";
let courseLectureId = "";
let fac1Id = "";
let fac2Id = "";
let room101Id = "";
let room102Id = "";
let room107Id = "";
let slot1Id = "";
let slot5Id = "";
let slot6Id = "";

const examDateObj = new Date(Date.UTC(2026, 11, 8));

before(async () => {
  const passwordHash = await hashPassword(randomUUID());
  await db.department.create({ data: { id: deptId, name: "Timetable Publisher Dept" } });

  await db.user.createMany({
    data: [
      { id: adminUserId, email: `${adminUserId}@test.local`, name: "Admin", role: Role.ADMIN, departmentId: deptId, passwordHash },
      { id: facultyUserId, email: `${facultyUserId}@test.local`, name: "Fac One", role: Role.FACULTY, departmentId: deptId, passwordHash },
      { id: studentUserId, email: `${studentUserId}@test.local`, name: "Student One", role: Role.STUDENT, departmentId: deptId, passwordHash },
    ],
  });

  const fac2User = await db.user.create({
    data: {
      id: `${prefix}-fac2`,
      email: `${prefix}-fac2@test.local`,
      name: "Fac Two",
      role: Role.FACULTY,
      departmentId: deptId,
      passwordHash,
    },
  });

  const semester = await db.semester.create({
    data: {
      departmentId: deptId,
      code: "SEM-1",
      name: "Sem 1",
      startDate: "2026-08-01",
      endDate: "2026-12-31",
      active: true,
    },
  });

  const sec = await db.section.create({
    data: {
      departmentId: deptId,
      semesterId: semester.id,
      code: "K24AN",
      name: "Section K24AN",
      strength: 60,
      studentCount: 60,
      preferredPeriodsPerDay: 6,
    },
  });
  secId = sec.id;

  await db.student.create({
    data: {
      departmentId: deptId,
      userId: studentUserId,
      regNo: `${prefix}-STU1`,
      name: "Student One",
      email: `${prefix}-stu1@student.local`,
      sectionId: sec.id,
      cgpa: 8.1,
      overallRank: 1,
      sectionRank: 1,
      academicStatus: AcademicStatus.GOOD_STANDING,
    },
  });

  const c1 = await db.course.create({
    data: {
      departmentId: deptId,
      code: "CSE306",
      name: "Computer Networks",
      credits: 4,
      type: TeachingType.THEORY,
      requiredContactMinutes: 2400,
      defaultRoomKind: RoomKind.CLASSROOM,
    },
  });
  await db.course.create({
    data: {
      departmentId: deptId,
      code: "CSE310",
      name: "Java Lab",
      credits: 4,
      type: TeachingType.LAB,
      requiredContactMinutes: 2400,
      defaultRoomKind: RoomKind.COMPUTER_LAB,
    },
  });
  courseLectureId = c1.id;

  const f1 = await db.faculty.create({
    data: {
      departmentId: deptId,
      userId: facultyUserId,
      employeeCode: `${prefix}-T01`,
      designation: "Associate Professor",
      targetMinutesPerWeek: 600,
      maxMinutesPerDay: 240,
      maxMinutesPerWeek: 960,
    },
  });
  const f2 = await db.faculty.create({
    data: {
      departmentId: deptId,
      userId: fac2User.id,
      employeeCode: `${prefix}-T02`,
      designation: "Assistant Professor",
      targetMinutesPerWeek: 600,
      maxMinutesPerDay: 240,
      maxMinutesPerWeek: 960,
    },
  });
  fac1Id = f1.id;
  fac2Id = f2.id;

  const s1 = await db.timeSlot.create({
    data: { departmentId: deptId, label: "09:00 - 10:00", weekday: 1, startMinute: 540, endMinute: 600, slotNumber: 1 },
  });
  const s5 = await db.timeSlot.create({
    data: { departmentId: deptId, label: "13:00 - 14:00", weekday: 1, startMinute: 780, endMinute: 840, slotNumber: 5 },
  });
  const s6 = await db.timeSlot.create({
    data: { departmentId: deptId, label: "14:00 - 15:00", weekday: 1, startMinute: 840, endMinute: 900, slotNumber: 6 },
  });
  slot1Id = s1.id;
  slot5Id = s5.id;
  slot6Id = s6.id;

  const r1 = await db.room.create({
    data: {
      departmentId: deptId,
      code: `${prefix}-101`,
      name: "Room 101",
      roomNumber: `${prefix}-101`,
      floor: 1,
      type: TeachingType.THEORY,
      roomKind: RoomKind.CLASSROOM,
      capacity: 70,
    },
  });
  const r2 = await db.room.create({
    data: {
      departmentId: deptId,
      code: `${prefix}-102`,
      name: "Room 102",
      roomNumber: `${prefix}-102`,
      floor: 1,
      type: TeachingType.THEORY,
      roomKind: RoomKind.CLASSROOM,
      capacity: 70,
    },
  });
  const rLab = await db.room.create({
    data: {
      departmentId: deptId,
      code: `${prefix}-107`,
      name: "Lab 107",
      roomNumber: `${prefix}-107`,
      floor: 1,
      type: TeachingType.LAB,
      roomKind: RoomKind.COMPUTER_LAB,
      capacity: 70,
    },
  });
  room101Id = r1.id;
  room102Id = r2.id;
  room107Id = rLab.id;

  // Create a high-priority EXAM override on Tuesday Dec 8 Slot 1 in room 101
  await db.classSession.create({
    data: {
      departmentId: deptId,
      date: examDateObj,
      timeSlotId: slot1Id,
      sectionId: secId,
      courseId: courseLectureId,
      scheduledTeacherId: fac1Id,
      activeTeacherId: fac1Id,
      roomId: room101Id,
      sessionType: SessionType.EXAM,
      priority: 10,
      status: SessionStatus.SCHEDULED,
    },
  });
});

after(async () => {
  await db.notification.deleteMany({ where: { departmentId: deptId } });
  await db.reallocationLog.deleteMany({ where: { departmentId: deptId } });
  await db.classSession.deleteMany({ where: { departmentId: deptId } });
  await db.timetableTemplate.deleteMany({ where: { departmentId: deptId } });
  await db.student.deleteMany({ where: { departmentId: deptId } });
  await db.faculty.deleteMany({ where: { departmentId: deptId } });
  await db.section.deleteMany({ where: { departmentId: deptId } });
  await db.course.deleteMany({ where: { departmentId: deptId } });
  await db.timeSlot.deleteMany({ where: { departmentId: deptId } });
  await db.room.deleteMany({ where: { departmentId: deptId } });
  await db.semester.deleteMany({ where: { departmentId: deptId } });
  await db.user.deleteMany({ where: { departmentId: deptId } });
  await db.department.delete({ where: { id: deptId } });
  await db.$disconnect();
});

test("rejects FACULTY and STUDENT from previewing, publishing, or exporting timetable JSON", async () => {
  const payload = {
    effectiveFromDate: "2026-12-07",
    timetable: [
      {
        day: 1,
        slot: 1,
        section: "K24AN",
        subject: "CSE306",
        type: "LECTURE",
        teacher: `${prefix}-T01`,
        room: `${prefix}-101`,
      },
    ],
  };

  for (const userId of [facultyUserId, studentUserId]) {
    const prev = await previewCampusTimetableJson(userId, payload);
    assert.equal(prev.ok, false);
    if (!prev.ok) assert.equal(prev.status, 403);

    const pub = await publishCampusTimetableJson(userId, payload);
    assert.equal(pub.ok, false);
    if (!pub.ok) assert.equal(pub.status, 403);

    const exp = await exportActiveTimetableAsJson(userId);
    assert.equal(exp.ok, false);
    if (!exp.ok) assert.equal(exp.status, 403);
  }
});

test("publishes timetable JSON for all, preserves Exam overrides, and supports iterative updates", async () => {
  // 1. Publish initial v1 schedule (Mon Slot 1 Lecture, Tue Slot 1 Lecture, Mon Slot 6 Lab)
  const v1 = await publishCampusTimetableJson(adminUserId, {
    effectiveFromDate: "2026-12-07",
    materializeWeeks: 1,
    notes: "Initial test rollout v1",
    timetable: [
      {
        day: 1,
        slot: 1,
        section: "K24AN",
        subject: "CSE306",
        type: "LECTURE",
        teacher: `${prefix}-T01`,
        room: `${prefix}-101`,
      },
      {
        day: 2,
        slot: 1,
        section: "K24AN",
        subject: "CSE306",
        type: "LECTURE",
        teacher: `${prefix}-T01`,
        room: `${prefix}-101`,
      },
      {
        day: 1,
        slot: 6,
        section: "K24AN",
        subject: "CSE310",
        type: "LAB",
        teacher: `${prefix}-T02`,
        room: `${prefix}-107`,
      },
    ],
  });

  assert.equal(v1.ok, true, JSON.stringify(v1));
  if (v1.ok) {
    assert.equal(v1.publishedTemplates, 3);
    // Tuesday Dec 8 Slot 1 is held by Priority-10 EXAM override -> skipped!
    assert.equal(v1.skippedDueToOverrides, 1);
    assert.equal(v1.materializedSessions, 2);
  }

  // Verify EXAM override survived untouched
  const examRows = await db.classSession.findMany({
    where: { departmentId: deptId, sessionType: SessionType.EXAM, status: SessionStatus.SCHEDULED },
  });
  assert.equal(examRows.length, 1);

  // Verify LAB session materialized as PRACTICE_SESSION
  const labSession = await db.classSession.findFirst({
    where: {
      departmentId: deptId,
      roomId: room107Id,
      status: SessionStatus.SCHEDULED,
    },
  });
  assert.equal(labSession?.sessionType, SessionType.PRACTICE_SESSION);

  // Verify Student & Faculty readTimetable() reflect published v1 schedule
  const stuSnapV1 = await readTimetable(studentUserId);
  assert.equal(stuSnapV1.isCampusSchedule, true);
  assert.ok(
    stuSnapV1.occurrences.some(
      (o) =>
        o.schedulingStatus === "ACTIVE" &&
        o.room === `${prefix}-107` &&
        o.course.includes("(Lab)")
    )
  );
  const facSnapV1 = await readTimetable(facultyUserId);
  assert.equal(facSnapV1.viewerFacultyId, fac1Id);

  // 2. Administrator modifies & re-publishes v2 JSON (moves Mon Slot 1 to Room 102 + Teacher T02, drops Mon Slot 6)
  const v2 = await publishCampusTimetableJson(adminUserId, {
    effectiveFromDate: "2026-12-07",
    materializeWeeks: 1,
    notes: "Revised rollout v2",
    timetable: [
      {
        day: 1,
        slot: 1,
        section: "K24AN",
        subject: "CSE306",
        type: "LECTURE",
        teacher: `${prefix}-T02`,
        room: `${prefix}-102`,
      },
    ],
  });

  assert.equal(v2.ok, true);
  if (v2.ok) {
    assert.equal(v2.previousActiveTemplates, 3);
    assert.equal(v2.publishedTemplates, 1);
    assert.equal(v2.cancelledUpcomingSessions, 2);
    assert.equal(v2.materializedSessions, 1);
  }

  // Verify updated active session uses new room102 & fac2
  const updatedMonSession = await db.classSession.findFirst({
    where: {
      departmentId: deptId,
      timeSlotId: slot1Id,
      sessionType: SessionType.REGULAR_LECTURE,
      status: SessionStatus.SCHEDULED,
    },
  });
  assert.equal(updatedMonSession?.roomId, room102Id);
  assert.equal(updatedMonSession?.activeTeacherId, fac2Id);

  // Verify Student readTimetable() immediately reflects v2 change (Room 102, Fac Two, no Room 107 Lab active)
  const stuSnapV2 = await readTimetable(studentUserId);
  const stuActiveDec7 = stuSnapV2.occurrences.filter(
    (o) => o.localDate === "2026-12-07" && o.schedulingStatus === "ACTIVE"
  );
  assert.equal(stuActiveDec7.length, 1);
  assert.equal(stuActiveDec7[0].room, `${prefix}-102`);
  assert.equal(stuActiveDec7[0].faculty, "Fac Two");

  // Verify Faculty weeklyClassesAssigned updated (T01 -> 0, T02 -> 1)
  const f1Updated = await db.faculty.findUnique({ where: { id: fac1Id } });
  const f2Updated = await db.faculty.findUnique({ where: { id: fac2Id } });
  assert.equal(f1Updated?.weeklyClassesAssigned, 0);
  assert.equal(f2Updated?.weeklyClassesAssigned, 1);

  // Verify export round-trips the single active template
  const exported = await exportActiveTimetableAsJson(adminUserId);
  assert.equal(exported.ok, true);
  if (exported.ok) {
    assert.equal(exported.payload.timetable.length, 1);
    assert.equal(exported.payload.timetable[0].room, `${prefix}-102`);
  }

  // Verify clean rollback/re-publish back to Slot 5 rejected by policy unless allowed
  const breakRejected = await previewCampusTimetableJson(adminUserId, {
    timetable: [
      {
        day: 1,
        slot: 5,
        section: "K24AN",
        subject: "CSE306",
        type: "LECTURE",
        teacher: `${prefix}-T01`,
        room: `${prefix}-101`,
      },
    ],
  });
  assert.equal(breakRejected.ok, true);
  if (breakRejected.ok) {
    assert.equal(breakRejected.analysis.isValid, false);
    assert.equal(breakRejected.analysis.summary.breakSlotSessions, 1);
  }

  void slot5Id;
  void slot6Id;
});
