import { z } from "zod";
const id = z.string().min(1).max(100);
const request = { requestId: z.uuid() };
const selected = {
  ...request,
  leaveId: id,
  occurrenceId: id,
  candidateId: z.string().min(1).max(3000),
  expectedVersion: z.number().int().positive(),
  expectedToken: z.string().length(64),
};
export const coverCommand = z.discriminatedUnion("operation", [
  z
    .object({
      ...selected,
      operation: z.literal("invite"),
      expiryHours: z.number().int().min(1).max(168).default(24),
    })
    .strict(),
  z
    .object({
      ...selected,
      operation: z.literal("request-exception"),
      reason: z.string().trim().min(1).max(1000),
    })
    .strict(),
  z.object({ ...request, operation: z.enum(["accept", "decline", "cancel-cover"]), id }).strict(),
  z
    .object({
      ...request,
      operation: z.enum(["approve-exception", "reject-exception"]),
      id,
      reason: z.string().trim().min(1).max(1000),
    })
    .strict(),
]);
