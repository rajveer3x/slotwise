import "dotenv/config";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { getDb } from "../../src/server/db";
import { hashPassword } from "../../src/server/auth/password";
import {
  executeMakeupAction,
  findFreeMakeupOptions,
  getMakeupWorkspaceData,
} from "../../src/server/services/makeup-scheduler";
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
const prefix = `mkup-${randomUUID().toLowerCase()}`;
const deptId = prefix;

const facAUserId = `${prefix}-faca`;
const facBUserId = `${prefix}-facb`;
const stuUserId = `${prefix}-stu`;

let secId = "";
let facAId = "";
let facBId = "";
let slot1Id = "";
let slot5Id = "";
let slot6Id = "";
let roomRegularId = "";
let roomBufferId = "";
let pastSessionId = "";
let futureSessionId = "";

const pastDateStr = "2024-01-10";
const pastDateObj = new Date(Date.UTC(2024, 0, 10));
const futureDateStr = "2099-01-15";
const futureDateObj = new Date(Date.UTC(2099, 0, 15));

before(async () => {
  const passwordHash = await hashPassword(randomUUID());
  await db.department.create({ data: { id: deptId, name: "Makeup Scheduler Dept" } });

  await db.user.createMany({
    data: [
      { id: facAUserId, email: `${facAUserId}@test.local`, name: "Fac Alpha", role: Role.FACULTY, departmentId: deptId, passwordHash },
      { id: facBUserId, email: `${facBUserId}@test.local`, name: "Fac Beta", role: Role.FACULTY, departmentId: deptId, passwordHash },
      { id: stuUserId, email: `${stuUserId}@test.local`, name: "Student One", role: Role.STUDENT, departmentId: deptId, passwordHash },
    ],
  });

  const semester = await db.semester.create({
    data: {
      departmentId: deptId,
      code: "2026-AUT",
      name: "Autumn 2026",
      startDate: "2024-01-01",
      endDate: "2099-12-31",
      active: true,
    },
  });

  const sec = await db.section.create({
    data: {
      departmentId: deptId,
      semesterId: semester.id,
      code: "K24MK",
      name: "Section K24MK",
      strength: 50,
      studentCount: 50,
      preferredPeriodsPerDay: 6,
    },
  });
  secId = sec.id;

  await db.student.create({
    data: {
      departmentId: deptId,
      userId: stuUserId,
      regNo: `${prefix}-S1`,
      name: "Student One",
      email: `${prefix}-s1@student.local`,
      sectionId: sec.id,
      cgpa: 7.5,
      overallRank: 1,
      sectionRank: 1,
      academicStatus: AcademicStatus.GOOD_STANDING,
    },
  });

  const course = await db.course.create({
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

  const fA = await db.faculty.create({
    data: {
      departmentId: deptId,
      userId: facAUserId,
      employeeCode: `${prefix}-TA`,
      designation: "Associate Professor",
      targetMinutesPerWeek: 600,
      maxMinutesPerDay: 240,
      maxMinutesPerWeek: 960,
    },
  });
  const fB = await db.faculty.create({
    data: {
      departmentId: deptId,
      userId: facBUserId,
      employeeCode: `${prefix}-TB`,
      designation: "Assistant Professor",
      targetMinutesPerWeek: 600,
      maxMinutesPerDay: 240,
      maxMinutesPerWeek: 960,
    },
  });
  facAId = fA.id;
  facBId = fB.id;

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

  const bld = await db.building.create({
    data: {
      departmentId: deptId,
      code: "25",
      name: "Block 25",
      campusZone: "Academic",
      floors: 2,
      roomsPerFloor: 2,
      totalRooms: 2,
      totalCapacity: 140,
      roomRange: "25-101..25-105",
      latitude: 31.25,
      longitude: 75.7,
    },
  });

  const rReg = await db.room.create({
    data: {
      departmentId: deptId,
      code: `${prefix}-101`,
      roomNumber: `${prefix}-101`,
      name: "Room 101",
      buildingId: bld.id,
      floor: 1,
      type: TeachingType.THEORY,
      roomKind: RoomKind.CLASSROOM,
      capacity: 70,
    },
  });
  const rBuf = await db.room.create({
    data: {
      departmentId: deptId,
      code: `${prefix}-105`,
      roomNumber: `${prefix}-105`,
      name: "Buffer 105",
      buildingId: bld.id,
      floor: 1,
      type: TeachingType.THEORY,
      roomKind: RoomKind.CLASSROOM,
      capacity: 70,
    },
  });
  roomRegularId = rReg.id;
  roomBufferId = rBuf.id;

  // Past session for Faculty A (eligible for makeup)
  const pastSess = await db.classSession.create({
    data: {
      departmentId: deptId,
      date: pastDateObj,
      timeSlotId: slot1Id,
      sectionId: secId,
      courseId: course.id,
      scheduledTeacherId: facAId,
      activeTeacherId: facAId,
      roomId: roomRegularId,
      sessionType: SessionType.REGULAR_LECTURE,
      priority: 1,
      status: SessionStatus.SCHEDULED,
    },
  });
  pastSessionId = pastSess.id;

  // Future busy session on futureDateStr Slot 1 for Faculty A & K24MK (so Slot 1 shows busy, Slot 6 shows free!)
  const futSess = await db.classSession.create({
    data: {
      departmentId: deptId,
      date: futureDateObj,
      timeSlotId: slot1Id,
      sectionId: secId,
      courseId: course.id,
      scheduledTeacherId: facAId,
      activeTeacherId: facAId,
      roomId: roomRegularId,
      sessionType: SessionType.REGULAR_LECTURE,
      priority: 1,
      status: SessionStatus.SCHEDULED,
    },
  });
  futureSessionId = futSess.id;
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
  await db.building.deleteMany({ where: { departmentId: deptId } });
  await db.semester.deleteMany({ where: { departmentId: deptId } });
  await db.user.deleteMany({ where: { departmentId: deptId } });
  await db.department.delete({ where: { id: deptId } });
  await db.$disconnect();
});

test("blocks STUDENT and other teachers from accessing or scheduling Faculty A missed classes", async () => {
  await assert.rejects(() => getMakeupWorkspaceData(stuUserId));

  const stuAct = await executeMakeupAction(stuUserId, {
    action: "mark_missed",
    sessionId: pastSessionId,
  });
  assert.equal(stuAct.ok, false);
  if (!stuAct.ok) assert.equal(stuAct.status, 403);

  const otherFacAct = await executeMakeupAction(facBUserId, {
    action: "schedule_makeup",
    missedSessionId: pastSessionId,
    date: futureDateStr,
    timeSlotId: slot6Id,
    roomId: roomRegularId,
  });
  assert.equal(otherFacAct.ok, false);
  if (!otherFacAct.ok) assert.equal(otherFacAct.status, 403);
});

test("enforces past-source, future-target, Slot 5 break, and *05/*08 buffer guards, then schedules makeup for students", async () => {
  // Cannot mark a future class as missed
  const futureAsMissed = await executeMakeupAction(facAUserId, {
    action: "mark_missed",
    sessionId: futureSessionId,
  });
  assert.equal(futureAsMissed.ok, false);
  if (!futureAsMissed.ok) assert.equal(futureAsMissed.code, "PAST_CLASS_REQUIRED");

  // Inspect mutually free future slots on futureDateStr
  const options = await findFreeMakeupOptions(facAUserId, pastSessionId, futureDateStr);
  assert.equal(options.ok, true);
  if (options.ok) {
    const s1Opt = options.slots.find((s) => s.slotNumber === 1);
    const s5Opt = options.slots.find((s) => s.slotNumber === 5);
    const s6Opt = options.slots.find((s) => s.slotNumber === 6);
    assert.equal(s1Opt?.mutuallyFree, false);
    assert.equal(s5Opt?.isBreakSlot, true);
    assert.equal(s6Opt?.mutuallyFree, true);
    // Reserved *105 buffer room excluded from recommendations
    assert.equal(
      s6Opt?.recommendedRooms.some((r) => r.roomId === roomBufferId),
      false
    );
  }

  // Cannot schedule makeup in the past
  const pastTarget = await executeMakeupAction(facAUserId, {
    action: "schedule_makeup",
    missedSessionId: pastSessionId,
    date: pastDateStr,
    timeSlotId: slot6Id,
    roomId: roomRegularId,
  });
  assert.equal(pastTarget.ok, false);
  if (!pastTarget.ok) assert.equal(pastTarget.code, "FUTURE_SLOT_REQUIRED");

  // Cannot schedule makeup in Slot 5 break or *105 buffer room
  const breakTarget = await executeMakeupAction(facAUserId, {
    action: "schedule_makeup",
    missedSessionId: pastSessionId,
    date: futureDateStr,
    timeSlotId: slot5Id,
    roomId: roomRegularId,
  });
  assert.equal(breakTarget.ok, false);
  if (!breakTarget.ok) assert.equal(breakTarget.code, "BREAK_SLOT_BLOCKED");

  const bufferTarget = await executeMakeupAction(facAUserId, {
    action: "schedule_makeup",
    missedSessionId: pastSessionId,
    date: futureDateStr,
    timeSlotId: slot6Id,
    roomId: roomBufferId,
  });
  assert.equal(bufferTarget.ok, false);
  if (!bufferTarget.ok) assert.equal(bufferTarget.code, "BUFFER_ROOM_RESERVED");

  // Happy path: Mark missed & schedule future makeup on futureDateStr Slot 6 in regular room
  const scheduled = await executeMakeupAction(facAUserId, {
    action: "schedule_makeup",
    missedSessionId: pastSessionId,
    date: futureDateStr,
    timeSlotId: slot6Id,
    roomId: roomRegularId,
    reason: "Compensating missed class",
  });
  assert.equal(scheduled.ok, true, JSON.stringify(scheduled));
  if (scheduled.ok && scheduled.action === "schedule_makeup") {
    assert.equal(scheduled.notifiedStudents, 1);
    assert.equal(scheduled.date, futureDateStr);
  }

  // Duplicate makeup for the same missed class is rejected (409 ALREADY_MADE_UP)
  const dup = await executeMakeupAction(facAUserId, {
    action: "schedule_makeup",
    missedSessionId: pastSessionId,
    date: futureDateStr,
    timeSlotId: slot6Id,
    roomId: roomRegularId,
  });
  assert.equal(dup.ok, false);
  if (!dup.ok) assert.equal(dup.code, "ALREADY_MADE_UP");

  // Student timetable now shows the future scheduled Make-up class
  const stuTimetable = await readTimetable(stuUserId);
  const makeupOccurrence = stuTimetable.occurrences.find(
    (o) => o.localDate === futureDateStr && o.startMinute === 840
  );
  assert.ok(makeupOccurrence);
  assert.ok(makeupOccurrence.course.includes("Make-up"));
  assert.equal(makeupOccurrence.schedulingStatus, "ACTIVE");

  // Student received in-app notification
  const notifs = await db.notification.findMany({
    where: { departmentId: deptId, recipientId: stuUserId },
  });
  assert.equal(notifs.length, 1);
  assert.ok(notifs[0].message.includes(futureDateStr));

  void facBId;
});
