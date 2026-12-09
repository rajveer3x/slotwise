"use server";
import { revalidatePath } from "next/cache.js";
import { mutatePublication } from "#slotwise/server/services/publications.js";
export async function publicationAction(input) {
  const result = await mutatePublication(input);
  if (result.ok && result.publicationId)
    for (const path of [
      "/resolutions",
      "/makeup",
      "/makeup-polls",
      "/timetable",
      "/dashboard",
      "/leave",
      "/cover-requests",
      "/delivery",
      "/classes-owed",
      "/workload",
      "/reports",
      "/notifications",
      "/audit",
    ])
      revalidatePath(path);
  return result;
}
