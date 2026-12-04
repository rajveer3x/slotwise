"use server";

import { sessionIdentity } from "@/server/auth/session";
import {
  markStudentAttendance,
  uploadBulkAssessmentMarks,
  type AttendanceMutationResult,
  type BulkMarksResult,
} from "@/server/services/analytics";

export async function markAttendanceAction(
  input: unknown
): Promise<AttendanceMutationResult> {
  const actorId = await sessionIdentity();
  return markStudentAttendance(actorId, input);
}

export async function uploadBulkMarksAction(
  input: unknown
): Promise<BulkMarksResult> {
  const actorId = await sessionIdentity();
  return uploadBulkAssessmentMarks(actorId, input);
}
