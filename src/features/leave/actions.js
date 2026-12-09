"use server";
import { revalidatePath } from "next/cache.js";
import { mutateLeave, previewLeave } from "#slotwise/server/services/leave.js";
export async function leaveImpactAction(input) {
  return previewLeave(input);
}
export async function leaveAction(input) {
  const result = await mutateLeave(input);
  if (result.ok) {
    revalidatePath("/leave");
    revalidatePath("/timetable");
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
