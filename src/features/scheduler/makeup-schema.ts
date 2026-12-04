import { z } from "zod";

export const markMissedClassSchema = z.object({
  action: z.literal("mark_missed"),
  sessionId: z.string().trim().min(1),
  reason: z.string().trim().max(300).optional(),
});

export const scheduleMakeupSchema = z.object({
  action: z.literal("schedule_makeup"),
  missedSessionId: z.string().trim().min(1),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD date format"),
  timeSlotId: z.string().trim().min(1),
  roomId: z.string().trim().min(1),
  reason: z.string().trim().max(300).optional(),
});

export const makeupActionSchema = z.discriminatedUnion("action", [
  markMissedClassSchema,
  scheduleMakeupSchema,
]);

export type MakeupActionInput = z.infer<typeof makeupActionSchema>;

/**
 * Target slot must strictly be in the future relative to Asia/Kolkata current date/minute.
 */
export function isFutureSlotWindow(
  targetDateStr: string,
  slotEndMinute: number,
  nowDateStr: string,
  nowMinutes: number
): boolean {
  if (targetDateStr > nowDateStr) return true;
  if (targetDateStr < nowDateStr) return false;
  return slotEndMinute > nowMinutes + 5;
}

/**
 * Only sessions that have already started/passed OR have already been marked CANCELLED
 * are eligible as "past/missed" sources for scheduling a make-up class.
 */
export function isPastOrMissedSession(
  sessionDateStr: string,
  slotStartMinute: number,
  nowDateStr: string,
  nowMinutes: number,
  status: string
): boolean {
  if (status === "CANCELLED") return true;
  if (sessionDateStr < nowDateStr) return true;
  if (sessionDateStr > nowDateStr) return false;
  return slotStartMinute <= nowMinutes;
}

