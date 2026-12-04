import "dotenv/config";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { getDb } from "../../src/server/db";
import { hashPassword } from "../../src/server/auth/password";
import {
  runCopilotReallocateRecommendation,
  runCopilotRoomSearch,
} from "../../src/lib/ai/copilot";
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
const prefix = `copilot-${randomUUID().toLowerCase()}`;
const deptId = prefix;

const adminUserId = `${prefix}-admin`;
const facultyUserId = `${prefix}-fac`;
const studentUserId = `${prefix}-stu`;

let slot6Id = "";
let rOccRoomNum = "";
let rFreeLabNum = "";
const testDateStr = "2026-12-04";
const testDateObj = new Date(Date.UTC(2026, 11, 4));

before(async () => {
  const passwordHash = await hashPassword(randomUUID());
  await db.department.create({ data: { id: deptId, name: "Copilot Dept" } });
  await db.user.createMany({
    data: [
      { id: adminUserId, email: `${adminUserId}@test.local`, name: "Admin", role: Role.ADMIN, departmentId: deptId, passwordHash },
      { id: facultyUserId, email: `${facultyUserId}@test.local`, name: "Faculty", role: Role.FACULTY, departmentId: deptId, passwordHash },
      { id: studentUserId, email: `${studentUserId}@test.local`, name: "Student", role: Role.STUDENT, departmentId: deptId, passwordHash },
    ],
  });

  const b34 = await db.building.create({
    data: {
      departmentId: deptId,
      code: "34",
      name: "Block 34",
      campusZone: "Academic",
      floors: 6,
      roomsPerFloor: 2,
      totalRooms: 2,
      totalCapacity: 130,
      roomRange: "34-301..34-302",
      latitude: 31.25,
      longitude: 75.7,
    },
  });

  rOccRoomNum = `${prefix}-34-301`;
  rFreeLabNum = `${prefix}-34-302`;

  const [r1, r2] = await Promise.all([
    db.room.create({
      data: {
        departmentId: deptId,
        code: rOccRoomNum,
        roomNumber: rOccRoomNum,
        name: "Lab 1",
        buildingId: b34.id,
        floor: 3,
        type: TeachingType.LAB,
        roomKind: RoomKind.COMPUTER_LAB,
        capacity: 65,
        hasProjector: true,
      },
    }),
    db.room.create({
      data: {
        departmentId: deptId,
        code: rFreeLabNum,
        roomNumber: rFreeLabNum,
        name: "Lab 2",
        buildingId: b34.id,
        floor: 3,
        type: TeachingType.LAB,
        roomKind: RoomKind.COMPUTER_LAB,
        capacity: 70,
        hasProjector: true,
      },
    }),
  ]);

  const sem = await db.semester.create({
    data: { departmentId: deptId, code: "2026-AUT", name: "Autumn 2026", startDate: "2026-08-01", endDate: "2026-12-31", active: true },
  });
  const sec = await db.section.create({
    data: { departmentId: deptId, semesterId: sem.id, code: "K24AI", name: "K24AI", strength: 60, studentCount: 60, preferredPeriodsPerDay: 6 },
  });
  const course = await db.course.create({
    data: { departmentId: deptId, code: "CSE310", name: "Java Programming", credits: 4, type: TeachingType.LAB, defaultRoomKind: RoomKind.COMPUTER_LAB, requiredContactMinutes: 2400 },
  });
  const slot6 = await db.timeSlot.create({
    data: { departmentId: deptId, label: "14:00-15:00", weekday: 1, startMinute: 840, endMinute: 900, slotNumber: 6 },
  });
  slot6Id = slot6.id;

  const fac = await db.faculty.create({
    data: { departmentId: deptId, userId: facultyUserId, designation: "Professor", targetMinutesPerWeek: 600, maxMinutesPerDay: 240, maxMinutesPerWeek: 960 },
  });

  // Occupy Lab 1 at slot 6, keep Lab 2 free!
  await db.classSession.create({
    data: {
      departmentId: deptId,
      date: testDateObj,
      timeSlotId: slot6Id,
      sectionId: sec.id,
      courseId: course.id,
      scheduledTeacherId: fac.id,
      activeTeacherId: fac.id,
      roomId: r1.id,
      sessionType: SessionType.PRACTICE_SESSION,
      priority: 1,
      status: SessionStatus.SCHEDULED,
    },
  });
  assert.ok(r2.id);
});

after(async () => {
  await db.classSession.deleteMany({ where: { departmentId: deptId } });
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

test("Copilot room-search matches free Block 34 floor 3 lab at 2pm", async () => {
  const res = await runCopilotRoomSearch(deptId, {
    prompt: "empty computer lab in block 34 floor 3 capacity 60 with projector at 2pm",
    date: testDateStr,
  });
  assert.equal(res.ok, true);
  if (!res.ok) return;
  assert.equal(res.timeSlotId, slot6Id);
  assert.equal(res.matches.length, 1);
  assert.equal(res.matches[0].roomNumber, rFreeLabNum);
});

test("Copilot reallocate blocks FACULTY/STUDENT (403) and recommends nearest empty lab for ADMIN", async () => {
  const facDenied = await runCopilotReallocateRecommendation(facultyUserId, {
    date: testDateStr,
    timeSlotId: slot6Id,
    sourceRoomNumber: rOccRoomNum,
  });
  assert.equal(facDenied.ok, false);
  if (!facDenied.ok) assert.equal(facDenied.status, 403);

  const stuDenied = await runCopilotReallocateRecommendation(studentUserId, {
    date: testDateStr,
    timeSlotId: slot6Id,
    sourceRoomNumber: rOccRoomNum,
  });
  assert.equal(stuDenied.ok, false);
  if (!stuDenied.ok) assert.equal(stuDenied.status, 403);

  const adminOk = await runCopilotReallocateRecommendation(adminUserId, {
    date: testDateStr,
    timeSlotId: slot6Id,
    sourceRoomNumber: rOccRoomNum,
  });
  assert.equal(adminOk.ok, true);
  if (!adminOk.ok) return;
  assert.ok(adminOk.occupant);
  assert.equal(adminOk.recommendations.length, 1);
  assert.equal(adminOk.recommendations[0].roomNumber, rFreeLabNum);
});
