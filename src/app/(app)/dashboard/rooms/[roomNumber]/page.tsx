import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { requirePageSession } from "@/server/auth/page-session";
import {
  defaultIstDateString,
  getRoomDetail,
  getRoomFinderMetadata,
} from "@/server/services/rooms";
import { RoomAllocationForm } from "@/features/rooms/room-allocation-form";

function firstStr(val: string | string[] | undefined): string | undefined {
  return Array.isArray(val) ? val[0] : val;
}

export default async function RoomDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ roomNumber: string }>;
  searchParams: Promise<{ date?: string | string[]; slot?: string | string[] }>;
}) {
  const actor = await requirePageSession();
  const { roomNumber } = await params;
  const rawSearch = await searchParams;
  const dateParam = firstStr(rawSearch.date);
  const slotParam = firstStr(rawSearch.slot);
  const targetDate =
    dateParam && /^\d{4}-\d{2}-\d{2}$/.test(dateParam)
      ? dateParam
      : defaultIstDateString();

  const [detail, metadata] = await Promise.all([
    getRoomDetail(actor.departmentId, roomNumber, targetDate),
    getRoomFinderMetadata(actor.id),
  ]);

  if (!detail) {
    notFound();
  }

  return (
    <main id="main-content" tabIndex={-1} className="app-content">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <Link
          href={`/dashboard/rooms?date=${encodeURIComponent(detail.date)}${slotParam ? `&slot=${encodeURIComponent(slotParam)}` : ""}`}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-text-secondary hover:text-text-primary"
        >
          <ArrowLeft size={16} aria-hidden="true" />
          Back to Room Finder
        </Link>
      </div>

      <p className="eyebrow mb-2">
        {actor.department.name} · {actor.department.timezone}
      </p>
      <h1>Room {detail.room.roomNumber}</h1>
      <p className="page-description">
        Daily 8-slot timetable and zero-clash class relocation for Block {detail.room.buildingCode}, Floor {detail.room.floor}.
      </p>

      <section className="schedule-panel mt-6" aria-label={`Room ${detail.room.roomNumber} details`}>
        <RoomAllocationForm
          date={detail.date}
          initialSlotId={slotParam}
          canModifyRooms={actor.role !== "STUDENT"}
          userRole={actor.role}
          room={detail.room}
          slots={detail.slots}
          schedulableSessions={metadata.schedulableSessions}
          sections={metadata.sections}
          courses={metadata.courses}
        />
      </section>
    </main>
  );
}
