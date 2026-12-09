import { z } from "zod";
export const generationRequest = z
  .object({
    semesterId: z.string().min(1).max(100),
    expectedRevision: z.number().int().nonnegative(),
    effectiveFrom: z.iso.date(),
    seed: z.number().int().min(0).max(0xffffffff),
  })
  .strict();
export const importRequest = z
  .object({ requestId: z.uuid(), token: z.string().min(1).max(160_000) })
  .strict();
