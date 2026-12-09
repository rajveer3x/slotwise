"use server";
import { revalidatePath } from "next/cache.js";
import { mutateTimetable } from "#slotwise/server/services/timetable.js";
export async function timetableAction(input) {
  const result = await mutateTimetable(input);
  if (result.ok && !result.preview) {
    revalidatePath("/timetable");
    revalidatePath("/leave");
    revalidatePath("/dashboard");
    revalidatePath("/delivery");
    revalidatePath("/classes-owed");
    revalidatePath("/workload");
    revalidatePath("/reports");
    revalidatePath("/notifications");
    revalidatePath("/audit");
  }
  return result;
}
