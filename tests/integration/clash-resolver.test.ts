import "dotenv/config";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { getDb } from "../../src/server/db";
import { hashPassword } from "../../src/server/auth/password";
import {
  handleSuddenRoomOverride,
  resolveAllClashesForDate,
} from "../../src/lib/scheduler/clashResolver";
import {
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
const prefix = `clash-${randomUUID().toLowerCase()}`;
const deptId = prefix;

const adminUserId = `${prefix}-admin`;
const facultyUserId = `${prefix}-fac`;
const studentUserId = `${prefix}-stu`;

let rTargetId = "";
let rSameFloorFreeId = "";
let rClosedId = "";
let slotId = "";
let slot2Id = "";
let secDisplacedId = "";
let secIncomingExamId = "";
let secBusyExamId = "";
let courseId = "";
let fac1Id = "";
let fac2Id = "";
let regularLectureId = "";
let strandedLectureId = "";

const dateStr = "2026-12-05";
const dateObj = new Date(Date.UTC(2026, 11, 5));

before(async () => {
  const passwordHash = await hashPassword(randomUUID());
  await db.department.create({ data: { id: deptId, name: "Clash Resolver Dept" } });

  await db.user.createMany({
    data: [
      { id: adminUserId, email: `${adminUserId}@test.local`, name: "Admin", role: Role.ADMIN, departmentId: deptId, passwordHash },
      { id: facultyUserId, email: `${facultyUserId}@test.local`, name: "Faculty 1", role: Role.FACULTY, departmentId: deptId, passwordHash },
      { id: studentUserId, email: `${studentUserId}@test.local`, name: "Student 1", role: Role.STUDENT, departmentId: deptId, passwordHash },
    ],
  });

  const fac2User = await db.user.create({
    data: {
      id: `${prefix}-fac2`,
      email: `${prefix}-fac2@test.local`,
      name: "Faculty 2",
      role: Role.FACULTY,
      departmentId: deptId,
      passwordHash,
    },
  });
  const fac3User = await db.user.create({
    data: {
      id: `${prefix}-fac3`,
      email: `${prefix}-fac3@test.local`,
      name: "Faculty 3",
      role: Role.FACULTY,
      departmentId: deptId,
      passwordHash,
    },
  });

  const b34 = await db.building.create({
    data: {
      departmentId: deptId,
      code: "34",
      name: "Block 34",
      campusZone: "Academic",
      floors: 6,
      roomsPerFloor: 3,
      totalRooms: 3,
      totalCapacity: 240,
      roomRange: "34-201..34-203",
      latitude: 31.25,
      longitude: 75.7,
    },
  });

  const [r1, r2, r3] = await Promise.all([
    db.room.create({
      data: {
        departmentId: deptId,
        code: `${prefix}-34-201`,
        roomNumber: `${prefix}-34-201`,
        name: "34-201",
        buildingId: b34.id,
        floor: 2,
        type: TeachingType.THEORY,
        roomKind: RoomKind.CLASSROOM,
        capacity: 75,
        isActive: true,
      },
    }),
    db.room.create({
      data: {
        departmentId: deptId,
        code: `${prefix}-34-202`,
        roomNumber: `${prefix}-34-202`,
        name: "34-202",
        buildingId: b34.id,
        floor: 2,
        type: TeachingType.THEORY,
        roomKind: RoomKind.CLASSROOM,
        capacity: 75,
        isActive: true,
      },
    }),
    db.room.create({
      data: {
        departmentId: deptId,
        code: `${prefix}-34-203`,
        roomNumber: `${prefix}-34-203`,
        name: "34-203",
        buildingId: b34.id,
        floor: 2,
        type: TeachingType.THEORY,
        roomKind: RoomKind.CLASSROOM,
        capacity: 75,
        isActive: true,
      },
    }),
  ]);
  rTargetId = r1.id;
  rSameFloorFreeId = r2.id;
  rClosedId = r3.id;

  const sem = await db.semester.create({
    data: { departmentId: deptId, code: "2026-AUT", name: "Autumn 2026", startDate: "2026-08-01", endDate: "2026-12-31", active: true },
  });

  const [s1, s2, s3] = await Promise.all([
    db.section.create({ data: { departmentId: deptId, semesterId: sem.id, code: "K24EX1", name: "K24EX1", strength: 65, studentCount: 65, preferredPeriodsPerDay: 6 } }),
    db.section.create({ data: { departmentId: deptId, semesterId: sem.id, code: "K24EX2", name: "K24EX2", strength: 60, studentCount: 60, preferredPeriodsPerDay: 6 } }),
    db.section.create({ data: { departmentId: deptId, semesterId: sem.id, code: "K24EX3", name: "K24EX3", strength: 55, studentCount: 55, preferredPeriodsPerDay: 6 } }),
  ]);
  secDisplacedId = s1.id;
  secIncomingExamId = s2.id;
  secBusyExamId = s3.id;

  await db.sectionMembership.create({
    data: { departmentId: deptId, sectionId: secDisplacedId, userId: studentUserId },
  });

  const course = await db.course.create({
    data: { departmentId: deptId, code: "CSE316", name: "Operating Systems", credits: 4, type: TeachingType.THEORY, requiredContactMinutes: 2400 },
  });
  courseId = course.id;

  const [sl1, sl2] = await Promise.all([
    db.timeSlot.create({ data: { departmentId: deptId, label: "09:00-10:00", weekday: 1, startMinute: 540, endMinute: 600, slotNumber: 1 } }),
    db.timeSlot.create({ data: { departmentId: deptId, label: "10:00-11:00", weekday: 1, startMinute: 600, endMinute: 660, slotNumber: 2 } }),
  ]);
  slotId = sl1.id;
  slot2Id = sl2.id;

  const [f1, f2] = await Promise.all([
    db.faculty.create({ data: { departmentId: deptId, userId: facultyUserId, designation: "Associate Professor", targetMinutesPerWeek: 600, maxMinutesPerDay: 240, maxMinutesPerWeek: 960 } }),
    db.faculty.create({ data: { departmentId: deptId, userId: fac2User.id, designation: "Assistant Professor", targetMinutesPerWeek: 600, maxMinutesPerDay: 240, maxMinutesPerWeek: 960 } }),
  ]);
  await db.faculty.create({
    data: {
      departmentId: deptId,
      userId: fac3User.id,
      designation: "Assistant Professor",
      targetMinutesPerWeek: 600,
      maxMinutesPerDay: 240,
      maxMinutesPerWeek: 960,
    },
  });
  fac1Id = f1.id;
  fac2Id = f2.id;

  // Regular lecture in target room (slot 1)
  const reg = await db.classSession.create({
    data: {
      departmentId: deptId,
      date: dateObj,
      timeSlotId: slotId,
      sectionId: secDisplacedId,
      courseId,
      scheduledTeacherId: fac1Id,
      activeTeacherId: fac1Id,
      roomId: rTargetId,
      sessionType: SessionType.REGULAR_LECTURE,
      priority: 1,
      status: SessionStatus.SCHEDULED,
    },
  });
  regularLectureId = reg.id;

  // Busy section in another room on slot 1 (used to test atomic rollback on incoming section clash)
  await db.classSession.create({
    data: {
      departmentId: deptId,
      date: dateObj,
      timeSlotId: slotId,
      sectionId: secBusyExamId,
      courseId,
      scheduledTeacherId: fac2Id,
      activeTeacherId: fac2Id,
      roomId: rClosedId,
      sessionType: SessionType.REGULAR_LECTURE,
      priority: 1,
      status: SessionStatus.SCHEDULED,
    },
  });

  // Session in slot 2 inside rClosedId (which we'll deactivate to test resolveAllClashesForDate)
  const stranded = await db.classSession.create({
    data: {
      departmentId: deptId,
      date: dateObj,
      timeSlotId: slot2Id,
      sectionId: secDisplacedId,
      courseId,
      scheduledTeacherId: fac1Id,
      activeTeacherId: fac1Id,
      roomId: rClosedId,
      sessionType: SessionType.REGULAR_LECTURE,
      priority: 1,
      status: SessionStatus.SCHEDULED,
    },
  });
  strandedLectureId = stranded.id;
});

after(async () => {
  await db.notification.deleteMany({ where: { departmentId: deptId } });
  await db.reallocationLog.deleteMany({ where: { departmentId: deptId } });
  await db.classSession.deleteMany({ where: { departmentId: deptId } });
  await db.sectionMembership.deleteMany({ where: { departmentId: deptId } });
  await db.timeSlot.deleteMany({ where: { departmentId: deptId } });
  await db.course.deleteMany({ where: { departmentId: deptId } });
  await db.section.deleteMany({ where: { departmentId: deptId } });
  await db.semester.deleteMany({ where: { departmentId: deptId } });
  await db.room.deleteMany({ where: { departmentId: deptId } });
  await db.building.deleteMany({ where: { departmentId: deptId } });
  await db.faculty.deleteMany({ where: { departmentId: deptId } });
  await db.user.deleteMany({ where: { departmentId: deptId } });
  await db.department.delete({ where: { id: deptId } });
  await db.$disconnect();
});

test("FACULTY and STUDENT are blocked (403) from handleSuddenRoomOverride and resolveAllClashesForDate", async () => {
  const facRes = await handleSuddenRoomOverride(facultyUserId, {
    date: dateStr,
    timeSlotId: slotId,
    roomId: rTargetId,
    incomingType: SessionType.EXAM,
    sectionId: secIncomingExamId,
    courseId,
  });
  assert.equal(facRes.ok, false);
  if (!facRes.ok) assert.equal(facRes.status, 403);

  const stuScan = await resolveAllClashesForDate(studentUserId, { date: dateStr });
  assert.equal(stuScan.ok, false);
  if (!stuScan.ok) assert.equal(stuScan.status, 403);
});

test("Exam override rolls back atomically on incoming section clash without leaving displaced lecture moved", async () => {
  const clashRes = await handleSuddenRoomOverride(adminUserId, {
    date: dateStr,
    timeSlotId: slotId,
    roomId: rTargetId,
    incomingType: SessionType.EXAM,
    sectionId: secBusyExamId, // Already booked in rClosedId at slotId!
    courseId,
  });
  assert.equal(clashRes.ok, false);
  if (!clashRes.ok) assert.equal(clashRes.status, 409);

  // Verify displaced regularLectureId stayed cleanly in rTargetId
  const unchanged = await db.classSession.findUniqueOrThrow({ where: { id: regularLectureId } });
  assert.equal(unchanged.roomId, rTargetId);
  assert.equal(unchanged.status, SessionStatus.SCHEDULED);
});

test("Exam override atomically relocates displaced lecture to nearest empty room and commits Priority-10 EXAM", async () => {
  const res = await handleSuddenRoomOverride(adminUserId, {
    date: dateStr,
    timeSlotId: slotId,
    roomId: rTargetId,
    incomingType: SessionType.EXAM,
    sectionId: secIncomingExamId,
    courseId,
    reason: "End-term mid-slot exam injection",
  });
  assert.equal(res.ok, true);
  if (!res.ok) return;

  assert.equal(res.incomingPriority, 10);
  assert.ok(res.displacedRelocation);
  assert.equal(res.displacedRelocation.displacedSessionId, regularLectureId);
  assert.equal(res.displacedRelocation.toRoomNumber, `${prefix}-34-202`);

  const moved = await db.classSession.findUniqueOrThrow({ where: { id: regularLectureId } });
  assert.equal(moved.roomId, rSameFloorFreeId);
  assert.equal(moved.status, SessionStatus.RESCHEDULED);

  const exam = await db.classSession.findUniqueOrThrow({ where: { id: res.overrideSessionId } });
  assert.equal(exam.roomId, rTargetId);
  assert.equal(exam.sessionType, SessionType.EXAM);
  assert.equal(exam.priority, 10);

  const logs = await db.reallocationLog.count({
    where: { departmentId: deptId, triggerSource: "EXAM_OVERRIDE_AUTO_RELOCATE" },
  });
  assert.equal(logs, 2);

  // Attempting to override the newly committed Priority-10 EXAM returns PRIORITY_CONFLICT
  const secondOverride = await handleSuddenRoomOverride(adminUserId, {
    date: dateStr,
    timeSlotId: slotId,
    roomId: rTargetId,
    incomingType: SessionType.EXAM,
    sectionId: secIncomingExamId,
    courseId,
  });
  assert.equal(secondOverride.ok, false);
  if (!secondOverride.ok) assert.equal(secondOverride.code, "PRIORITY_CONFLICT");
});

test("resolveAllClashesForDate recovers active sessions stranded in a closed/inactive room", async () => {
  // Close rClosedId while strandedLectureId is scheduled in it at slot2Id
  await db.room.update({ where: { id: rClosedId }, data: { isActive: false } });

  const scan = await resolveAllClashesForDate(adminUserId, { date: dateStr });
  assert.equal(scan.ok, true);
  if (!scan.ok) return;

  assert.equal(scan.anomaliesFound, 2); // slot1 (no 4th room free) and slot2 (strandedLectureId recovers to free room!)
  assert.equal(scan.resolvedCount, 1);
  assert.equal(scan.unresolvedCount, 1);

  const recovered = await db.classSession.findUniqueOrThrow({ where: { id: strandedLectureId } });
  assert.notEqual(recovered.roomId, rClosedId);
  assert.equal(recovered.status, SessionStatus.RESCHEDULED);
});
