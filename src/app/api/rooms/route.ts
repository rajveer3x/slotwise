import { NextRequest } from "next/server";
import { getDb } from "@/server/db";
import { sessionIdentity } from "@/server/auth/session";
import { roomAvailabilityQuerySchema } from "@/features/rooms/schema";
import {
  defaultIstDateString,
  getRoomAvailabilitySnapshot,
} from "@/server/services/rooms";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const actorId = await sessionIdentity();
  if (!actorId) {
    return Response.json(
      { ok: false, code: "UNAUTHORIZED", message: "Authentication required." },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  const user = await getDb().user.findUnique({
    where: { id: actorId },
    select: { active: true, departmentId: true },
  });
  if (!user?.active) {
    return Response.json(
      { ok: false, code: "UNAUTHORIZED", message: "Authentication required." },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  const sp = request.nextUrl.searchParams;
  const parsed = roomAvailabilityQuerySchema.safeParse({
    date: sp.get("date") ?? defaultIstDateString(),
    timeSlotId: sp.get("timeSlotId") || undefined,
    buildingId: sp.get("buildingId") || undefined,
    floor: sp.get("floor") || undefined,
    roomKind: sp.get("roomKind") || undefined,
    minCapacity: sp.get("minCapacity") || undefined,
    onlyFree: sp.get("onlyFree") || undefined,
  });

  if (!parsed.success) {
    return Response.json(
      {
        ok: false,
        code: "VALIDATION_ERROR",
        message: parsed.error.issues[0]?.message ?? "Invalid room query parameters.",
      },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const snapshot = await getRoomAvailabilitySnapshot(user.departmentId, parsed.data);
  return Response.json(
    { ok: true, ...snapshot },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}
