import "dotenv/config";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { getDb } from "../../src/server/db";
import { hashPassword } from "../../src/server/auth/password";
import { AccessError } from "../../src/server/auth/session";
import {
  getSectionAnalytics,
  getStudentProfileByRegNo,
  markStudentAttendance,
  uploadBulkAssessmentMarks,
} from "../../src/server/services/analytics";
import {
  AcademicStatus,
  AssessmentType,
  AttendanceStatus,
  Role,
  RoomKind,
  TeachingType,
} from "../../src/generated/prisma/enums";

const url = process.env.TEST_DATABASE_URL;
if (!url || new URL(url).pathname !== "/slotwise_auth_test") {
  throw new Error("TEST_DATABASE_URL must identify slotwise_auth_test.");
}
process.env.DATABASE_URL = url;

const db = getDb();
const prefix = `analytics-${randomUUID().toLowerCase()}`;
const deptId = prefix;

const facAUserId = `${prefix}-faca`;
const facBUserId = `${prefix}-facb`;
const stuAUserId = `${prefix}-stua`;

let secId = "";
let courseId = "";
let ca1Id = "";
let ca2Id = "";
let stuAId = "";
let stuBId = "";
const stuAReg = `${prefix}-01`;
const stuBReg = `${prefix}-02`;

before(async () => {
  const passwordHash = await hashPassword(randomUUID());
  await db.department.create({ data: { id: deptId, name: "Analytics Test Dept" } });

  await db.user.createMany({
    data: [
      { id: facAUserId, email: `${facAUserId}@test.local`, name: "Faculty A", role: Role.FACULTY, departmentId: deptId, passwordHash },
      { id: facBUserId, email: `${facBUserId}@test.local`, name: "Faculty B", role: Role.FACULTY, departmentId: deptId, passwordHash },
      { id: stuAUserId, email: `${stuAUserId}@test.local`, name: "Student A", role: Role.STUDENT, departmentId: deptId, passwordHash },
    ],
  });

  const [fA] = await Promise.all([
    db.faculty.create({
      data: { departmentId: deptId, userId: facAUserId, designation: "Professor", targetMinutesPerWeek: 600, maxMinutesPerDay: 240, maxMinutesPerWeek: 960 },
    }),
    db.faculty.create({
      data: { departmentId: deptId, userId: facBUserId, designation: "Professor", targetMinutesPerWeek: 600, maxMinutesPerDay: 240, maxMinutesPerWeek: 960 },
    }),
  ]);

  const sem = await db.semester.create({
    data: { departmentId: deptId, code: "2026-AUT", name: "Autumn 2026", startDate: "2026-08-01", endDate: "2026-12-31", active: true },
  });
  const sec = await db.section.create({
    data: { departmentId: deptId, semesterId: sem.id, code: "K24A1", name: "K24A1", strength: 60, studentCount: 2, preferredPeriodsPerDay: 6 },
  });
  secId = sec.id;

  const course = await db.course.create({
    data: { departmentId: deptId, code: "CSE310", name: "Java Programming", credits: 4, type: TeachingType.THEORY, requiredContactMinutes: 2400 },
  });
  courseId = course.id;

  const slot = await db.timeSlot.create({
    data: { departmentId: deptId, label: "09:00-10:00", weekday: 1, startMinute: 540, endMinute: 600, slotNumber: 1 },
  });
  const room = await db.room.create({
    data: { departmentId: deptId, code: `${prefix}-r1`, roomNumber: `${prefix}-r1`, name: "R1", floor: 1, type: TeachingType.THEORY, roomKind: RoomKind.CLASSROOM, capacity: 70 },
  });

  // Only Faculty A is assigned to K24A1 · CSE310
  await db.timetableTemplate.create({
    data: {
      departmentId: deptId,
      day: 1,
      slotNumber: 1,
      timeSlotId: slot.id,
      sectionId: secId,
      courseId,
      teacherId: fA.id,
      roomId: room.id,
      isActive: true,
    },
  });

  const sA = await db.student.create({
    data: {
      departmentId: deptId,
      userId: stuAUserId,
      regNo: stuAReg,
      name: "Top Student",
      email: `${stuAReg}@test.local`,
      branch: "B.Tech CSE",
      sectionId: secId,
      cgpa: 9.1,
      overallRank: 1,
      sectionRank: 1,
      academicStatus: AcademicStatus.HONORS,
    },
  });
  const sB = await db.student.create({
    data: {
      departmentId: deptId,
      userId: null,
      regNo: stuBReg,
      name: "Lacking Student",
      email: `${stuBReg}@test.local`,
      branch: "B.Tech CSE",
      sectionId: secId,
      cgpa: 6.2,
      overallRank: 2,
      sectionRank: 2,
      academicStatus: AcademicStatus.GOOD_STANDING,
    },
  });
  stuAId = sA.id;
  stuBId = sB.id;

  const a1 = await db.assessment.create({
    data: {
      departmentId: deptId,
      sectionId: secId,
      courseId,
      title: "CA-1",
      type: AssessmentType.CA,
      syllabusUnit: "Unit 1",
      maxMarks: 30,
      weightage: 50,
      conductedDate: new Date(Date.UTC(2026, 10, 1)),
    },
  });
  const a2 = await db.assessment.create({
    data: {
      departmentId: deptId,
      sectionId: secId,
      courseId,
      title: "CA-2",
      type: AssessmentType.CA,
      syllabusUnit: "Unit 2",
      maxMarks: 30,
      weightage: 50,
      conductedDate: new Date(Date.UTC(2026, 10, 15)),
    },
  });
  ca1Id = a1.id;
  ca2Id = a2.id;

  await db.assessmentScore.createMany({
    data: [
      { departmentId: deptId, assessmentId: ca1Id, studentId: stuAId, marksObtained: 27 },
      { departmentId: deptId, assessmentId: ca2Id, studentId: stuAId, marksObtained: 28 },
      // Student B drops from 27/30 (90%) -> 15/30 (50%) = -40% drop!
      { departmentId: deptId, assessmentId: ca1Id, studentId: stuBId, marksObtained: 27 },
      { departmentId: deptId, assessmentId: ca2Id, studentId: stuBId, marksObtained: 15 },
    ],
  });

  // Student A: 4/4 PRESENT (100%); Student B: 2/4 PRESENT (50% < 75%)
  const attDates = [1, 2, 3, 4].map((d) => new Date(Date.UTC(2026, 10, d)));
  await db.attendanceRecord.createMany({
    data: [
      ...attDates.map((date) => ({ departmentId: deptId, studentId: stuAId, courseId, date, status: AttendanceStatus.PRESENT })),
      { departmentId: deptId, studentId: stuBId, courseId, date: attDates[0], status: AttendanceStatus.PRESENT },
      { departmentId: deptId, studentId: stuBId, courseId, date: attDates[1], status: AttendanceStatus.PRESENT },
      { departmentId: deptId, studentId: stuBId, courseId, date: attDates[2], status: AttendanceStatus.ABSENT },
      { departmentId: deptId, studentId: stuBId, courseId, date: attDates[3], status: AttendanceStatus.ABSENT },
    ],
  });
});

after(async () => {
  await db.attendanceRecord.deleteMany({ where: { departmentId: deptId } });
  await db.assessmentScore.deleteMany({ where: { departmentId: deptId } });
  await db.assessment.deleteMany({ where: { departmentId: deptId } });
  await db.student.deleteMany({ where: { departmentId: deptId } });
  await db.timetableTemplate.deleteMany({ where: { departmentId: deptId } });
  await db.room.deleteMany({ where: { departmentId: deptId } });
  await db.timeSlot.deleteMany({ where: { departmentId: deptId } });
  await db.course.deleteMany({ where: { departmentId: deptId } });
  await db.section.deleteMany({ where: { departmentId: deptId } });
  await db.semester.deleteMany({ where: { departmentId: deptId } });
  await db.faculty.deleteMany({ where: { departmentId: deptId } });
  await db.user.deleteMany({ where: { departmentId: deptId } });
  await db.department.delete({ where: { id: deptId } });
  await db.$disconnect();
});

test("Student profile RBAC isolates peers and computes 75% attendance calculator", async () => {
  const own = await getStudentProfileByRegNo(stuAUserId, stuAReg);
  assert.ok(own);
  assert.equal(own.overallAttendance.attendancePct, 100);
  assert.equal(own.overallAttendance.meetsThreshold, true);

  // Student A cannot inspect Student B's profile
  await assert.rejects(
    getStudentProfileByRegNo(stuAUserId, stuBReg),
    (err: unknown) => err instanceof AccessError && err.code === "FORBIDDEN"
  );

  // Faculty A inspects Student B (2/4 = 50% -> needs 4 consecutive classes for 75%)
  const stuB = await getStudentProfileByRegNo(facAUserId, stuBReg);
  assert.ok(stuB);
  assert.equal(stuB.overallAttendance.attendancePct, 50);
  assert.equal(stuB.overallAttendance.classesNeededFor75, 4);
  assert.equal(stuB.subjects[0].lackingSignals.severity, "CRITICAL");
});

test("Section analytics DENSE_RANK() surfaces Students Lacking Behind and enforces RBAC on attendance & marks", async () => {
  await assert.rejects(
    getSectionAnalytics(stuAUserId, "K24A1"),
    (err: unknown) => err instanceof AccessError && err.code === "FORBIDDEN"
  );

  const analytics = await getSectionAnalytics(facAUserId, "K24A1", courseId, "2026-12-04");
  assert.ok(analytics);
  assert.equal(analytics.students.length, 2);
  assert.equal(analytics.students[0].denseRank, 1);
  assert.equal(analytics.students[1].denseRank, 2);
  assert.equal(analytics.lackingQueue.length, 1);
  assert.equal(analytics.lackingQueue[0].regNo, stuBReg);

  // Faculty B does NOT teach K24A1 · CSE310 -> FORBIDDEN on markAttendance & uploadMarks
  const unauthAtt = await markStudentAttendance(facBUserId, {
    studentId: stuBId,
    sectionCode: "K24A1",
    courseId,
    date: "2026-12-04",
    status: AttendanceStatus.PRESENT,
  });
  assert.equal(unauthAtt.ok, false);
  assert.equal(unauthAtt.code, "FORBIDDEN");

  // Faculty A marks Student B PRESENT on 2026-12-04 -> succeeds
  const okAtt = await markStudentAttendance(facAUserId, {
    studentId: stuBId,
    sectionCode: "K24A1",
    courseId,
    date: "2026-12-04",
    status: AttendanceStatus.PRESENT,
  });
  assert.equal(okAtt.ok, true);

  // Faculty A uploads marks exceeding maxMarks (35 > 30) -> rejected cleanly
  const badMarks = await uploadBulkAssessmentMarks(facAUserId, {
    assessmentId: ca2Id,
    sectionCode: "K24A1",
    rows: [{ regNo: stuBReg, marksObtained: 35 }],
  });
  assert.equal(badMarks.ok, false);
  assert.equal(badMarks.code, "VALIDATION_ERROR");

  // Faculty A uploads valid CSV marks -> updates cleanly
  const okMarks = await uploadBulkAssessmentMarks(facAUserId, {
    assessmentId: ca2Id,
    sectionCode: "K24A1",
    rows: [
      { regNo: stuAReg, marksObtained: 29 },
      { regNo: stuBReg, marksObtained: 26 },
    ],
  });
  assert.equal(okMarks.ok, true);
  if (okMarks.ok) assert.equal(okMarks.updatedCount, 2);
});
