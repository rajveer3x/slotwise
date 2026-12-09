"use server";
import { revalidatePath } from "next/cache.js";
import { sessionIdentity } from "#slotwise/server/auth/session.js";
import { importGeneration } from "#slotwise/server/services/timetable-generation.js";
export async function openGeneratedDraft(input) {
  const result = await importGeneration(await sessionIdentity(), input);
  if (result.ok) {
    revalidatePath("/timetable");
    revalidatePath("/audit");
  }
  return result;
}
