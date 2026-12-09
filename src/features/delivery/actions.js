"use server";
import { revalidatePath } from "next/cache.js";
import { mutateDelivery } from "#slotwise/server/services/delivery.js";
export async function deliveryAction(input) {
  const result = await mutateDelivery(input);
  if (result.ok)
    for (const path of [
      "/delivery",
      "/classes-owed",
      "/timetable",
      "/dashboard",
      "/resolutions",
      "/makeup",
      "/leave",
      "/cover-requests",
      "/workload",
      "/reports",
      "/notifications",
      "/audit",
    ])
      revalidatePath(path);
  return result;
}
