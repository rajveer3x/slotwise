import { localDate } from "#slotwise/domain/scheduling/timetable.js";
import { roomDate } from "#slotwise/features/rooms/schema.js";
import { RoomFinder } from "#slotwise/features/rooms/room-finder-workspace.jsx";
import { requirePageSession } from "#slotwise/server/auth/page-session.js";
import { readRoomAvailability } from "#slotwise/server/services/rooms.js";

export default async function RoomsPage({ searchParams }) {
  const actor = await requirePageSession();
  const query = await searchParams;
  const requestedDate = roomDate.safeParse(query.date);
  const date = requestedDate.success ? requestedDate.data : localDate();
  const initial = await readRoomAvailability(actor.id, { date });

  return (
    <main id="main-content" tabIndex={-1} className="app-content">
      <p className="eyebrow mb-2">{actor.department.name} · Asia/Kolkata</p>
      <h1>Room Finder</h1>
      <p className="page-description">Check which rooms are reserved in the published timetable.</p>
      <RoomFinder key={date} initial={initial} />
    </main>
  );
}
