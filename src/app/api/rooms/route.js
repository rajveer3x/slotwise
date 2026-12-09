import { roomQuery } from "#slotwise/features/rooms/schema.js";
import { AccessError, requireSession } from "#slotwise/server/auth/session.js";
import { readRoomAvailability } from "#slotwise/server/services/rooms.js";

export async function GET(request) {
  const headers = { "Cache-Control": "private, no-store" };
  try {
    const actor = await requireSession();
    const query = roomQuery.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!query.success) {
      return Response.json({ message: "Choose a valid date and teaching period." }, { status: 400, headers });
    }
    const snapshot = await readRoomAvailability(actor.id, query.data);
    if (!snapshot) {
      return Response.json(
        { message: "Choose a teaching period configured for this date." },
        { status: 400, headers },
      );
    }
    return Response.json(snapshot, { headers });
  } catch (error) {
    if (error instanceof AccessError) {
      return Response.json({ message: "Sign in again to view room availability." }, { status: 401, headers });
    }
    throw error;
  }
}
