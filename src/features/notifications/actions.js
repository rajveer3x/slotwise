"use server";
import { revalidatePath } from "next/cache.js";
import { sessionIdentity } from "#slotwise/server/auth/session.js";
import { changeNotification } from "#slotwise/server/services/notifications.js";
export async function notificationAction(input) {
  const result = await changeNotification(await sessionIdentity(), input);
  if (result.ok) revalidatePath("/notifications");
  return result;
}
