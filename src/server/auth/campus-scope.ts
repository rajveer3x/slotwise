import "server-only";
import type { Role } from "@/generated/prisma/enums";
import { getDb } from "@/server/db";
import { AccessError, requireSession } from "./session";

export type CampusActor = Awaited<ReturnType<typeof requireSession>>;

export const CAMPUS_OPS_ROLES: readonly Role[] = ["ADMIN", "COORDINATOR", "HOD"];
export const CAMPUS_STAFF_ROLES: readonly Role[] = ["ADMIN", "COORDINATOR", "HOD", "FACULTY"];

/**
 * Re-verifies active session + role against the database and returns the actor.
 */
export async function requireCampusRole(roles: readonly Role[]): Promise<CampusActor> {
  const actor = await requireSession();
  if (!roles.includes(actor.role)) {
    throw new AccessError("FORBIDDEN");
  }
  return actor;
}

/**
 * Verifies a teacher/staff actor can act on a ClassSession.
 * ADMIN / COORDINATOR / HOD can manage any session in their department;
 * FACULTY can only modify sessions they own (scheduledTeacherId or activeTeacherId).
 * STUDENT and foreign-department users are always rejected with FORBIDDEN.
 */
export async function assertTeacherSessionOwnership(
  actor: Pick<CampusActor, "id" | "active" | "role" | "departmentId">,
  session: { departmentId: string; scheduledTeacherId: string; activeTeacherId: string }
): Promise<{ facultyId: string | null }> {
  if (!actor.active) throw new AccessError("UNAUTHORIZED");
  if (actor.departmentId !== session.departmentId) throw new AccessError("FORBIDDEN");
  if (CAMPUS_OPS_ROLES.includes(actor.role)) {
    return { facultyId: null };
  }
  if (actor.role !== "FACULTY") {
    throw new AccessError("FORBIDDEN");
  }

  const faculty = await getDb().faculty.findUnique({
    where: { userId: actor.id },
    select: { id: true, departmentId: true },
  });
  if (!faculty || faculty.departmentId !== actor.departmentId) {
    throw new AccessError("FORBIDDEN");
  }
  if (
    session.scheduledTeacherId !== faculty.id &&
    session.activeTeacherId !== faculty.id
  ) {
    throw new AccessError("FORBIDDEN");
  }
  return { facultyId: faculty.id };
}

/**
 * Verifies access to an individual Student profile.
 * Staff roles (ADMIN | COORDINATOR | HOD | FACULTY) in the same department may inspect
 * any student in that department; STUDENT users may only read their own record.
 */
export function assertStudentAccess(
  actor: Pick<CampusActor, "id" | "active" | "role" | "departmentId">,
  targetStudent: { departmentId: string; userId: string | null }
): void {
  if (!actor.active) throw new AccessError("UNAUTHORIZED");
  if (actor.departmentId !== targetStudent.departmentId) throw new AccessError("FORBIDDEN");
  if (CAMPUS_STAFF_ROLES.includes(actor.role)) return;
  if (actor.role === "STUDENT" && targetStudent.userId === actor.id) return;
  throw new AccessError("FORBIDDEN");
}
