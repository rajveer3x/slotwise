"use server";
import { revalidatePath } from "next/cache";
import { sessionIdentity } from "#slotwise/server/auth/session.js";
import { changeCalendarSubscription } from "#slotwise/server/services/calendar-feeds.js";
export async function calendarSubscriptionAction(input) {
  const result = await changeCalendarSubscription(await sessionIdentity(), input);
  if (result.ok) revalidatePath("/calendar-feeds");
  return result;
}
