"use server";
import { revalidatePath } from "next/cache.js";
import { mutateCover } from "#slotwise/server/services/covers.js";
export async function coverAction(input) {
  const result = await mutateCover(input);
  if (result.ok || result.code === "EXPIRED") {
    revalidatePath("/cover-requests");
    revalidatePath("/resolutions");
    revalidatePath("/notifications");
    revalidatePath("/audit");
  }
  return result;
}
