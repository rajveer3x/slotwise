import Link from "next/link";
import { notFound } from "next/navigation";
import { clockTime, localDate } from "#slotwise/domain/scheduling/timetable.js";
import { roomDate } from "#slotwise/features/rooms/schema.js";
import { requirePageSession } from "#slotwise/server/auth/page-session.js";
import { readRoomDay } from "#slotwise/server/services/rooms.js";

export default async function RoomPage({ params, searchParams }) {
  const actor = await requirePageSession();
  const [{ roomNumber }, query] = await Promise.all([params, searchParams]);
  const requestedDate = roomDate.safeParse(query.date);
  const date = requestedDate.success ? requestedDate.data : localDate();
  const room = await readRoomDay(actor.id, roomNumber, date);
  if (!room) notFound();

  return (
    <main id="main-content" tabIndex={-1} className="app-content">
      <Link className="inline-link" href={`/dashboard/rooms?date=${date}`}>
        Back to Room Finder
      </Link>
      <h1 className="mt-4">
        {room.code} · {room.name}
      </h1>
      <p className="page-description">
        {room.type === "LAB" ? "Laboratory" : "Classroom"} · {room.capacity} seats
      </p>
      <section className="schedule-panel mt-6" aria-labelledby="room-bookings">
        <h2 id="room-bookings" className="font-semibold">
          Published bookings on <time dateTime={date}>{date}</time>
        </h2>
        {room.bookings.length ? (
          <ul className="mt-3 grid gap-2">
            {room.bookings.map((booking) => (
              <li key={booking.id}>
                {clockTime(booking.startMinute)}–{clockTime(booking.endMinute)} · Reserved
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-3">No published bookings for this date.</p>
        )}
      </section>
    </main>
  );
}
