import "dotenv/config";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { getDb } from "../../src/server/db";
import { hashPassword } from "../../src/server/auth/password";
import { AccessError } from "../../src/server/auth/session";
import {
  assertStudentAccess,
  assertTeacherSessionOwnership,
} from "../../src/server/auth/campus-scope";
import { Role } from "../../src/generated/prisma/enums";

const url = process.env.TEST_DATABASE_URL;
if (!url || new URL(url).pathname !== "/slotwise_auth_test") {
  throw new Error("TEST_DATABASE_URL must identify slotwise_auth_test.");
}
process.env.DATABASE_URL = url;

const db = getDb();
const prefix = `rbac-${randomUUID()}`;
const deptId = prefix;
const otherDeptId = `${prefix}-other`;

const adminId = `${prefix}-admin`;
const facultyAUserId = `${prefix}-faca`;
const facultyBUserId = `${prefix}-facb`;
const studentAUserId = `${prefix}-stua`;
const studentBUserId = `${prefix}-stub`;
const foreignAdminId = `${prefix}-foreign`;

let facultyAId = "";
let facultyBId = "";

before(async () => {
  const passwordHash = await hashPassword(randomUUID());
  await db.department.createMany({
    data: [
      { id: deptId, name: "RBAC Test Dept" },
      { id: otherDeptId, name: "Foreign Dept" },
    ],
  });

  await db.user.createMany({
    data: [
      { id: adminId, email: `${adminId}@test.local`, name: "Admin", role: Role.ADMIN, departmentId: deptId, passwordHash },
      { id: facultyAUserId, email: `${facultyAUserId}@test.local`, name: "Faculty A", role: Role.FACULTY, departmentId: deptId, passwordHash },
      { id: facultyBUserId, email: `${facultyBUserId}@test.local`, name: "Faculty B", role: Role.FACULTY, departmentId: deptId, passwordHash },
      { id: studentAUserId, email: `${studentAUserId}@test.local`, name: "Student A", role: Role.STUDENT, departmentId: deptId, passwordHash },
      { id: studentBUserId, email: `${studentBUserId}@test.local`, name: "Student B", role: Role.STUDENT, departmentId: deptId, passwordHash },
      { id: foreignAdminId, email: `${foreignAdminId}@test.local`, name: "Foreign Admin", role: Role.ADMIN, departmentId: otherDeptId, passwordHash },
    ],
  });

  const facA = await db.faculty.create({
    data: {
      departmentId: deptId,
      userId: facultyAUserId,
      designation: "Assistant Professor",
      targetMinutesPerWeek: 600,
      maxMinutesPerDay: 240,
      maxMinutesPerWeek: 960,
    },
  });
  const facB = await db.faculty.create({
    data: {
      departmentId: deptId,
      userId: facultyBUserId,
      designation: "Assistant Professor",
      targetMinutesPerWeek: 600,
      maxMinutesPerDay: 240,
      maxMinutesPerWeek: 960,
    },
  });
  facultyAId = facA.id;
  facultyBId = facB.id;
});

after(async () => {
  await db.faculty.deleteMany({ where: { departmentId: deptId } });
  await db.user.deleteMany({ where: { departmentId: { in: [deptId, otherDeptId] } } });
  await db.department.deleteMany({ where: { id: { in: [deptId, otherDeptId] } } });
  await db.$disconnect();
});

test("assertTeacherSessionOwnership allows own classes and ops, blocks other teachers & students", async () => {
  const sessionOwnedByA = {
    departmentId: deptId,
    scheduledTeacherId: facultyAId,
    activeTeacherId: facultyAId,
  };

  // Faculty A owns session -> allowed
  const own = await assertTeacherSessionOwnership(
    { id: facultyAUserId, active: true, role: Role.FACULTY, departmentId: deptId },
    sessionOwnedByA
  );
  assert.equal(own.facultyId, facultyAId);

  // Faculty B does NOT own Faculty A's session -> FORBIDDEN
  await assert.rejects(
    assertTeacherSessionOwnership(
      { id: facultyBUserId, active: true, role: Role.FACULTY, departmentId: deptId },
      sessionOwnedByA
    ),
    (err: unknown) => err instanceof AccessError && err.code === "FORBIDDEN"
  );

  // Student -> FORBIDDEN
  await assert.rejects(
    assertTeacherSessionOwnership(
      { id: studentAUserId, active: true, role: Role.STUDENT, departmentId: deptId },
      sessionOwnedByA
    ),
    (err: unknown) => err instanceof AccessError && err.code === "FORBIDDEN"
  );

  // Admin in same department -> allowed
  await assertTeacherSessionOwnership(
    { id: adminId, active: true, role: Role.ADMIN, departmentId: deptId },
    sessionOwnedByA
  );

  // Foreign Admin -> FORBIDDEN
  await assert.rejects(
    assertTeacherSessionOwnership(
      { id: foreignAdminId, active: true, role: Role.ADMIN, departmentId: otherDeptId },
      sessionOwnedByA
    ),
    (err: unknown) => err instanceof AccessError && err.code === "FORBIDDEN"
  );

  // Reassigned session: activeTeacherId = facultyBId -> Faculty B allowed
  await assertTeacherSessionOwnership(
    { id: facultyBUserId, active: true, role: Role.FACULTY, departmentId: deptId },
    { departmentId: deptId, scheduledTeacherId: facultyAId, activeTeacherId: facultyBId }
  );
});

test("assertStudentAccess allows self and department staff, blocks cross-student & cross-department", () => {
  const studentARecord = { departmentId: deptId, userId: studentAUserId };

  // Student A reading own record -> allowed
  assertStudentAccess(
    { id: studentAUserId, active: true, role: Role.STUDENT, departmentId: deptId },
    studentARecord
  );

  // Student B reading Student A's record -> FORBIDDEN
  assert.throws(
    () =>
      assertStudentAccess(
        { id: studentBUserId, active: true, role: Role.STUDENT, departmentId: deptId },
        studentARecord
      ),
    (err: unknown) => err instanceof AccessError && err.code === "FORBIDDEN"
  );

  // Faculty A in same dept -> allowed
  assertStudentAccess(
    { id: facultyAUserId, active: true, role: Role.FACULTY, departmentId: deptId },
    studentARecord
  );

  // Foreign Admin -> FORBIDDEN
  assert.throws(
    () =>
      assertStudentAccess(
        { id: foreignAdminId, active: true, role: Role.ADMIN, departmentId: otherDeptId },
        studentARecord
      ),
    (err: unknown) => err instanceof AccessError && err.code === "FORBIDDEN"
  );
});
