"use server";
import { revalidatePath } from "next/cache";
import { mutateMakeupPoll } from "#slotwise/server/services/makeup-polls.js";
export async function makeupPollAction(input) {
  const result = await mutateMakeupPoll(input);
  if (result.ok) {
    revalidatePath("/makeup-polls");
    revalidatePath("/resolutions");
    revalidatePath("/makeup");
    revalidatePath("/audit");
  }
  return result;
}
