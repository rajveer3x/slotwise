import { z } from "zod";
export const calendarChange = z.object({
  operation: z.enum(["create", "rotate", "revoke"]),
  scope: z.enum(["FACULTY", "SECTION"]),
  scopeId: z.string().min(1).max(100),
  expectedVersion: z.number().int().nonnegative(),
});
