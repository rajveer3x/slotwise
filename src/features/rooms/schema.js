import { z } from "zod";

export const roomDate = z.iso.date();
export const roomQuery = z.object({
  date: roomDate,
  slotId: z.string().min(1).max(100).optional(),
});
