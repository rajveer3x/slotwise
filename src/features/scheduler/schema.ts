import { z } from "zod";
import { SessionType } from "@/generated/prisma/enums";

const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;

export const overrideRoomSchema = z.object({
  date: z.string().regex(isoDateRegex, "Date must be YYYY-MM-DD."),
  timeSlotId: z.string().trim().min(1, "Select a time slot."),
  roomId: z.string().trim().min(1, "Select a target room."),
  incomingType: z
    .enum([SessionType.EXAM, SessionType.EMERGENCY_EVENT])
    .default(SessionType.EXAM),
  sectionId: z.string().trim().min(1, "Select a section for the incoming exam/event."),
  courseId: z.string().trim().min(1, "Select a subject."),
  teacherId: z.string().trim().min(1).optional(),
  reason: z.string().trim().max(240).optional(),
});

export const resolveAllClashesSchema = z.object({
  date: z.string().regex(isoDateRegex, "Date must be YYYY-MM-DD."),
});

export type OverrideRoomInput = z.infer<typeof overrideRoomSchema>;
export type ResolveAllClashesInput = z.infer<typeof resolveAllClashesSchema>;
