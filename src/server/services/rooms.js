import "server-only";
import { AccessError } from "#slotwise/server/auth/session.js";
import { getDb } from "#slotwise/server/db.js";
import { instant, weekday } from "#slotwise/domain/scheduling/timetable.js";

const roomFields = { id: true, code: true, name: true, capacity: true, type: true };
const reservationOrder = [{ startAt: "asc" }, { id: "asc" }];

async function roomDepartment(tx, actorId) {
  const actor =
    actorId &&
    (await tx.user.findUnique({
      where: { id: actorId },
      select: { active: true, departmentId: true },
    }));
  if (!actor?.active) throw new AccessError("UNAUTHORIZED");
  return actor.departmentId;
}

function roomReservations(departmentId, startAt, endAt) {
  return {
    departmentId,
    resourceType: "ROOM",
    startAt: { lt: endAt },
    endAt: { gt: startAt },
  };
}

export async function readRoomAvailability(actorId, { date, slotId }) {
  return getDb().$transaction(
    async (tx) => {
      const departmentId = await roomDepartment(tx, actorId);
      const slots = await tx.timeSlot.findMany({
        where: { departmentId, weekday: weekday(date), archived: false },
        select: { id: true, label: true, startMinute: true, endMinute: true },
        orderBy: [{ startMinute: "asc" }, { id: "asc" }],
      });
      const slot = slotId ? slots.find((period) => period.id === slotId) : slots[0];
      if (slotId && !slot) return null;
      if (!slot) return { date, slots, slotId: "", rooms: [] };

      const rooms = await tx.room.findMany({
        where: { departmentId, archived: false, isActive: true },
        select: roomFields,
        orderBy: { code: "asc" },
      });
      const bookings = await tx.resourceReservation.findMany({
        where: roomReservations(departmentId, instant(date, slot.startMinute), instant(date, slot.endMinute)),
        select: { resourceId: true },
      });
      const bookedRoomIds = new Set(bookings.map((booking) => booking.resourceId));
      return {
        date,
        slots,
        slotId: slot.id,
        rooms: rooms.map((room) => ({ ...room, isFree: !bookedRoomIds.has(room.id) })),
      };
    },
    { isolationLevel: "RepeatableRead" },
  );
}

export async function readRoomDay(actorId, code, date) {
  return getDb().$transaction(
    async (tx) => {
      const departmentId = await roomDepartment(tx, actorId);
      const room = await tx.room.findFirst({
        where: { departmentId, code, archived: false, isActive: true },
        select: roomFields,
      });
      if (!room) return null;

      // Return room reservations without faculty, course or student identities.
      const bookings = await tx.resourceReservation.findMany({
        where: {
          ...roomReservations(departmentId, instant(date, 0), instant(date, 1440)),
          resourceId: room.id,
        },
        select: { id: true, startAt: true, endAt: true },
        orderBy: reservationOrder,
      });
      const dateStart = instant(date, 0).getTime();
      return {
        ...room,
        bookings: bookings.map((booking) => ({
          id: booking.id,
          startMinute: Math.max(0, (booking.startAt.getTime() - dateStart) / 60000),
          endMinute: Math.min(1440, (booking.endAt.getTime() - dateStart) / 60000),
        })),
      };
    },
    { isolationLevel: "RepeatableRead" },
  );
}
