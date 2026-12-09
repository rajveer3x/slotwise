import { z } from "zod";
const id = z.string().min(1).max(100);
export const publicationCommand = z
  .object({
    operation: z.enum(["preview", "publish"]),
    leaveId: id,
    occurrenceIds: z
      .array(id)
      .min(1)
      .max(200)
      .refine((ids) => new Set(ids).size === ids.length),
    meetingUrls: z.record(id, z.string().trim().max(2048)).refine((x) => Object.keys(x).length <= 200),
    expectedToken: z.string().length(64),
    expectedVersion: z.number().int().positive(),
    previewFingerprint: z.string().length(64).optional(),
    requestId: z.uuid(),
  })
  .strict();
