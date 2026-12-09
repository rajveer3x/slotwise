"use server";
import { revalidatePath } from "next/cache.js";
import { config } from "./config.js";
import { mutateMasterData } from "#slotwise/server/services/master-data.js";
export async function saveMasterRecord(_previous, form) {
  const kind = String(form.get("kind"));
  const data = {};
  for (const field of config[kind]?.fields ?? []) {
    const value = form.get(field.key);
    if (field.type === "checkbox") data[field.key] = value === "on";
    else if (field.type === "time")
      data[field.key] =
        typeof value === "string" && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)
          ? Number(value.slice(0, 2)) * 60 + Number(value.slice(3))
          : null;
    else data[field.key] = value;
  }
  const result = await mutateMasterData({
    kind,
    operation: form.get("operation"),
    id: form.get("id") || undefined,
    expectedVersion: form.get("expectedVersion") || undefined,
    requestId: form.get("requestId"),
    data,
  });
  if (result.ok) {
    revalidatePath("/admin");
    revalidatePath("/timetable");
    revalidatePath("/leave");
    revalidatePath("/workload");
    revalidatePath("/reports");
  }
  return result;
}
