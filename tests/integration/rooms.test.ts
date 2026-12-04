import "dotenv/config";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { getDb } from "../../src/server/db";
import { hashPassword } from "../../src/server/auth/password";
import {
  allocateOrRescheduleRoom,
  getRoomAvailabilitySnapshot,
} from "../../src/server/services/rooms";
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
const prefix = `rooms-${randomUUID().toLowerCase()}`;
const deptId = prefix;

const adminUserId = `${prefix}-admin`;
const facAUserId = `${prefix}-faca`;
const facBUserId = `${prefix}-facb`;
const studentUserId = `${prefix}-stu`;

let b1Id = "";
let b2Id = "";
let rOccupiedId = "";
let rEmptySameFloorId = "";
let rEmptySameBldgId = "";
let rEmptyNearbyBldgId = "";
let rTinyId = "";
let slotId = "";
let slot2Id = "";
let secAId = "";
let secBId = "";
let secRaceId = "";
let courseId = "";
let facAId = "";
let facBId = "";
let sessionAId = "";
let sessionBId = "";

const testDateStr = "2026-12-04";
const testDate = new Date(Date.UTC(2026, 11, 4));

before(async () => {
  const passwordHash = await hashPassword(randomUUID());
  await db.department.create({ data: { id: deptId, name: "Rooms Test Dept" } });

  await db.user.createMany({
    data: [
      { id: adminUserId, email: `${adminUserId}@test.local`, name: "Admin", role: Role.ADMIN, departmentId: deptId, passwordHash },
      { id: facAUserId, email: `${facAUserId}@test.local`, name: "Faculty A", role: Role.FACULTY, departmentId: deptId, passwordHash },
      { id: facBUserId, email: `${facBUserId}@test.local`, name: "Faculty B", role: Role.FACULTY, departmentId: deptId, passwordHash },
      { id: studentUserId, email: `${studentUserId}@test.local`, name: "Student", role: Role.STUDENT, departmentId: deptId, passwordHash },
    ],
  });

  const b1 = await db.building.create({
    data: {
      departmentId: deptId,
      code: "34",
      name: "Block 34",
      campusZone: "Academic",
      floors: 6,
      roomsPerFloor: 2,
      totalRooms: 4,
      totalCapacity: 220,
      roomRange: "34-101..34-202",
      latitude: 31.25,
      longitude: 75.7,
    },
  });
  const b2 = await db.building.create({
    data: {
      departmentId: deptId,
      code: "33",
      name: "Block 33",
      campusZone: "Academic",
      floors: 6,
      roomsPerFloor: 1,
      totalRooms: 1,
      totalCapacity: 80,
      roomRange: "33-101",
      latitude: 31.251,
      longitude: 75.701,
    },
  });
  b1Id = b1.id;
  b2Id = b2.id;

  await db.buildingDistance.create({
    data: {
      departmentId: deptId,
      fromBuildingId: b1Id,
      toBuildingId: b2Id,
      distanceMeters: 90,
      walkingMinutes: 2,
    },
  });

  const [rOcc, rSameFloor, rSameBldg, rNearby, rTiny] = await Promise.all([
    db.room.create({
      data: {
        departmentId: deptId,
        code: `${prefix}-34-201`,
        roomNumber: `${prefix}-34-201`,
        name: "34-201",
        buildingId: b1Id,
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
        buildingId: b1Id,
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
        code: `${prefix}-34-301`,
        roomNumber: `${prefix}-34-301`,
        name: "34-301",
        buildingId: b1Id,
        floor: 3,
        type: TeachingType.THEORY,
        roomKind: RoomKind.CLASSROOM,
        capacity: 75,
        isActive: true,
      },
    }),
    db.room.create({
      data: {
        departmentId: deptId,
        code: `${prefix}-33-201`,
        roomNumber: `${prefix}-33-201`,
        name: "33-201",
        buildingId: b2Id,
        floor: 2,
        type: TeachingType.THEORY,
        roomKind: RoomKind.CLASSROOM,
        capacity: 80,
        isActive: true,
      },
    }),
    db.room.create({
      data: {
        departmentId: deptId,
        code: `${prefix}-34-105`,
        roomNumber: `${prefix}-34-105`,
        name: "34-105",
        buildingId: b1Id,
        floor: 1,
        type: TeachingType.THEORY,
        roomKind: RoomKind.CLASSROOM,
        capacity: 30,
        isActive: true,
      },
    }),
  ]);
  rOccupiedId = rOcc.id;
  rEmptySameFloorId = rSameFloor.id;
  rEmptySameBldgId = rSameBldg.id;
  rEmptyNearbyBldgId = rNearby.id;
  rTinyId = rTiny.id;

  const sem = await db.semester.create({
    data: {
      departmentId: deptId,
      code: "2026-AUT",
      name: "Autumn 2026",
      startDate: "2026-08-01",
      endDate: "2026-12-31",
      active: true,
    },
  });

  const [secA, secB, secRace] = await Promise.all([
    db.section.create({
      data: { departmentId: deptId, semesterId: sem.id, code: "K24T1", name: "K24T1", strength: 65, studentCount: 65, preferredPeriodsPerDay: 6 },
    }),
    db.section.create({
      data: { departmentId: deptId, semesterId: sem.id, code: "K24T2", name: "K24T2", strength: 60, studentCount: 60, preferredPeriodsPerDay: 6 },
    }),
    db.section.create({
      data: { departmentId: deptId, semesterId: sem.id, code: "K24T3", name: "K24T3", strength: 55, studentCount: 55, preferredPeriodsPerDay: 6 },
    }),
  ]);
  secAId = secA.id;
  secBId = secB.id;
  secRaceId = secRace.id;

  const course = await db.course.create({
    data: {
      departmentId: deptId,
      code: "CSE310",
      name: "Java Programming",
      credits: 4,
      type: TeachingType.THEORY,
      requiredContactMinutes: 2400,
    },
  });
  courseId = course.id;

  const [sl1, sl2] = await Promise.all([
    db.timeSlot.create({
      data: { departmentId: deptId, label: "09:00-10:00", weekday: 1, startMinute: 540, endMinute: 600, slotNumber: 1 },
    }),
    db.timeSlot.create({
      data: { departmentId: deptId, label: "10:00-11:00", weekday: 1, startMinute: 600, endMinute: 660, slotNumber: 2 },
    }),
  ]);
  slotId = sl1.id;
  slot2Id = sl2.id;

  const [fA, fB] = await Promise.all([
    db.faculty.create({
      data: { departmentId: deptId, userId: facAUserId, designation: "Professor", targetMinutesPerWeek: 600, maxMinutesPerDay: 240, maxMinutesPerWeek: 960 },
    }),
    db.faculty.create({
      data: { departmentId: deptId, userId: facBUserId, designation: "Professor", targetMinutesPerWeek: 600, maxMinutesPerDay: 240, maxMinutesPerWeek: 960 },
    }),
  ]);
  facAId = fA.id;
  facBId = fB.id;

  const [sA, sB] = await Promise.all([
    db.classSession.create({
      data: {
        departmentId: deptId,
        date: testDate,
        timeSlotId: slotId,
        sectionId: secAId,
        courseId,
        scheduledTeacherId: facAId,
        activeTeacherId: facAId,
        roomId: rOccupiedId,
        sessionType: SessionType.REGULAR_LECTURE,
        priority: 1,
        status: SessionStatus.SCHEDULED,
      },
    }),
    db.classSession.create({
      data: {
        departmentId: deptId,
        date: testDate,
        timeSlotId: slot2Id,
        sectionId: secBId,
        courseId,
        scheduledTeacherId: facBId,
        activeTeacherId: facBId,
        roomId: rOccupiedId,
        sessionType: SessionType.REGULAR_LECTURE,
        priority: 1,
        status: SessionStatus.SCHEDULED,
      },
    }),
  ]);
  sessionAId = sA.id;
  sessionBId = sB.id;
});

after(async () => {
  await db.notification.deleteMany({ where: { departmentId: deptId } });
  await db.reallocationLog.deleteMany({ where: { departmentId: deptId } });
  await db.classSession.deleteMany({ where: { departmentId: deptId } });
  await db.timeSlot.deleteMany({ where: { departmentId: deptId } });
  await db.course.deleteMany({ where: { departmentId: deptId } });
  await db.section.deleteMany({ where: { departmentId: deptId } });
  await db.semester.deleteMany({ where: { departmentId: deptId } });
  await db.room.deleteMany({ where: { departmentId: deptId } });
  await db.buildingDistance.deleteMany({ where: { departmentId: deptId } });
  await db.building.deleteMany({ where: { departmentId: deptId } });
  await db.faculty.deleteMany({ where: { departmentId: deptId } });
  await db.user.deleteMany({ where: { departmentId: deptId } });
  await db.department.delete({ where: { id: deptId } });
  await db.$disconnect();
});

test("Room Finder snapshot reports exact free/occupied room counts per block and floor", async () => {
  const snap = await getRoomAvailabilitySnapshot(deptId, {
    date: testDateStr,
    timeSlotId: slotId,
  });
  assert.equal(snap.totals.totalRooms, 5);
  assert.equal(snap.totals.occupiedRooms, 1);
  assert.equal(snap.totals.freeRooms, 4);

  const b34 = snap.buildings.find((b) => b.code === "34");
  assert.ok(b34);
  assert.equal(b34.totalRooms, 4);
  assert.equal(b34.freeRooms, 3);
});

test("RBAC rejects STUDENT and cross-teacher moves while capacity check rejects small rooms", async () => {
  const stuRes = await allocateOrRescheduleRoom(studentUserId, {
    mode: "book_extra",
    date: testDateStr,
    timeSlotId: slot2Id,
    roomId: rEmptySameFloorId,
    sectionId: secRaceId,
    courseId,
  });
  assert.equal(stuRes.ok, false);
  if (!stuRes.ok) assert.equal(stuRes.status, 403);

  // Faculty A tries to move Faculty B's session -> 403 FORBIDDEN
  const crossTeacherRes = await allocateOrRescheduleRoom(facAUserId, {
    mode: "move_session",
    date: testDateStr,
    timeSlotId: slot2Id,
    roomId: rEmptySameFloorId,
    classSessionId: sessionBId,
  });
  assert.equal(crossTeacherRes.ok, false);
  if (!crossTeacherRes.ok) assert.equal(crossTeacherRes.status, 403);

  // Faculty A tries to move K24T1 (65 seats) into rTiny (30 seats) -> 400 CAPACITY_EXCEEDED
  const smallCapRes = await allocateOrRescheduleRoom(facAUserId, {
    mode: "move_session",
    date: testDateStr,
    timeSlotId: slotId,
    roomId: rTinyId,
    classSessionId: sessionAId,
  });
  assert.equal(smallCapRes.ok, false);
  if (!smallCapRes.ok) assert.equal(smallCapRes.code, "CAPACITY_EXCEEDED");
});

test("Occupied target room triggers 409 CLASH_CONFLICT with Top-3 nearest free alternatives ranked properly", async () => {
  // Section K24T3 tries to book rOccupiedId (34-201 floor 2) during slot 1 -> P2002 clash!
  const clashRes = await allocateOrRescheduleRoom(adminUserId, {
    mode: "book_extra",
    date: testDateStr,
    timeSlotId: slotId,
    roomId: rOccupiedId,
    sectionId: secRaceId,
    courseId,
  });
  assert.equal(clashRes.ok, false);
  if (!clashRes.ok) {
    assert.equal(clashRes.status, 409);
    assert.equal(clashRes.code, "CLASH_CONFLICT");
    assert.equal(clashRes.conflictTarget, "room");
    assert.ok(clashRes.alternatives && clashRes.alternatives.length === 3);
    // Ranking: 34-202 (same floor 2, same bldg) -> 34-301 (same bldg floor 3) -> 33-201 (nearby bldg 2 min walk)
    // rTiny (30 seats) excluded automatically because secRace needs 55 seats!
    assert.equal(clashRes.alternatives[0].roomId, rEmptySameFloorId);
    assert.equal(clashRes.alternatives[1].roomId, rEmptySameBldgId);
    assert.equal(clashRes.alternatives[2].roomId, rEmptyNearbyBldgId);
  }
});

test("Faculty A relocates own class successfully and concurrent room race commits exactly once", async () => {
  // Faculty A moves sessionAId from rOccupiedId to rEmptySameFloorId (34-202) on slot 1
  const moveOk = await allocateOrRescheduleRoom(facAUserId, {
    mode: "move_session",
    date: testDateStr,
    timeSlotId: slotId,
    roomId: rEmptySameFloorId,
    classSessionId: sessionAId,
    reason: "Projector test move",
  });
  assert.equal(moveOk.ok, true);

  const logs = await db.reallocationLog.count({
    where: { departmentId: deptId, classSessionId: sessionAId, triggerSource: "MANUAL_RESCHEDULE" },
  });
  assert.equal(logs, 1);

  // Concurrent race: two parallel attempts booking rEmptySameBldgId at slot 2
  const race = await Promise.all([
    allocateOrRescheduleRoom(adminUserId, {
      mode: "book_extra",
      date: testDateStr,
      timeSlotId: slot2Id,
      roomId: rEmptySameBldgId,
      sectionId: secRaceId,
      courseId,
      teacherId: facAId,
    }),
    allocateOrRescheduleRoom(adminUserId, {
      mode: "book_extra",
      date: testDateStr,
      timeSlotId: slot2Id,
      roomId: rEmptySameBldgId,
      sectionId: secAId,
      courseId,
      teacherId: facBId,
    }),
  ]);

  assert.equal(race.filter((r) => r.ok).length, 1);
  assert.equal(race.filter((r) => !r.ok && r.status === 409 && r.code === "CLASH_CONFLICT").length, 1);
});
