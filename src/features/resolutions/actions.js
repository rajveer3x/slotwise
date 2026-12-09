"use server";
import { revalidatePath } from "next/cache.js";
import { mutateResolution } from "#slotwise/server/services/resolutions.js";
export async function resolutionAction(input) {
  const result = await mutateResolution(input);
  if (result.ok) {
    revalidatePath("/resolutions");
    revalidatePath("/makeup");
    revalidatePath("/notifications");
    revalidatePath("/audit");
  }
  return result;
}
