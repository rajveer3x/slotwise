import { z } from "zod";
import { RoomKind } from "@/generated/prisma/enums";

const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;

export const roomAvailabilityQuerySchema = z.object({
  date: z.string().regex(isoDateRegex, "Date must be YYYY-MM-DD."),
  timeSlotId: z.string().trim().min(1).optional(),
  buildingId: z.string().trim().min(1).optional(),
  floor: z.coerce.number().int().min(0).max(25).optional(),
  roomKind: z.nativeEnum(RoomKind).optional(),
  minCapacity: z.coerce.number().int().min(0).max(500).optional(),
  onlyFree: z
    .union([z.literal("true"), z.literal("false"), z.boolean()])
    .transform((v) => v === true || v === "true")
    .optional(),
});

export const roomAllocateSchema = z
  .object({
    mode: z.enum(["move_session", "book_extra"]),
    date: z.string().regex(isoDateRegex, "Date must be YYYY-MM-DD."),
    timeSlotId: z.string().trim().min(1, "Select a time slot."),
    roomId: z.string().trim().min(1, "Select a room."),
    classSessionId: z.string().trim().min(1).optional(),
    sectionId: z.string().trim().min(1).optional(),
    courseId: z.string().trim().min(1).optional(),
    teacherId: z.string().trim().min(1).optional(),
    reason: z.string().trim().max(240).optional(),
  })
  .superRefine((val, ctx) => {
    if (val.mode === "move_session" && !val.classSessionId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["classSessionId"],
        message: "Select an existing class session to relocate.",
      });
    }
    if (val.mode === "book_extra") {
      if (!val.sectionId) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["sectionId"],
          message: "Select a section for the extra class.",
        });
      }
      if (!val.courseId) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["courseId"],
          message: "Select a subject for the extra class.",
        });
      }
    }
  });

export type RoomAllocateInput = z.infer<typeof roomAllocateSchema>;
