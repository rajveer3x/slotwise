import { requirePageSession } from "@/server/auth/page-session";
import {
  defaultIstDateString,
  getRoomAvailabilitySnapshot,
  getRoomFinderMetadata,
} from "@/server/services/rooms";
import { FinderProvider } from "@/features/rooms/finder-context";
import { RoomFinderWorkspace } from "@/features/rooms/room-finder-workspace";
import type { RoomKind } from "@/generated/prisma/enums";

function firstStr(val: string | string[] | undefined): string | undefined {
  return Array.isArray(val) ? val[0] : val;
}

export default async function RoomsFinderPage({
  searchParams,
}: {
  searchParams: Promise<{
    date?: string | string[];
    slot?: string | string[];
    building?: string | string[];
    floor?: string | string[];
    type?: string | string[];
    free?: string | string[];
  }>;
}) {
  const actor = await requirePageSession();
  const raw = await searchParams;

  const dateRaw = firstStr(raw.date);
  const date =
    dateRaw && /^\d{4}-\d{2}-\d{2}$/.test(dateRaw)
      ? dateRaw
      : defaultIstDateString();
  const slotIdParam = firstStr(raw.slot) ?? "";
  const buildingId = firstStr(raw.building) ?? "";
  const floorRaw = firstStr(raw.floor);
  const floor =
    floorRaw !== undefined && /^\d+$/.test(floorRaw) ? Number(floorRaw) : null;
  const typeRaw = firstStr(raw.type) ?? "";
  const roomKind = ["CLASSROOM", "LECTURE_HALL", "COMPUTER_LAB", "SEMINAR_ROOM"].includes(typeRaw)
    ? (typeRaw as RoomKind)
    : "";
  const onlyFree = firstStr(raw.free) === "true";

  const metadata = await getRoomFinderMetadata(actor.id);
  const initialSlotId =
    (slotIdParam && metadata.timeSlots.find((s) => s.id === slotIdParam)?.id) ??
    metadata.timeSlots[0]?.id ??
    "";

  const initialSnapshot = await getRoomAvailabilitySnapshot(actor.departmentId, {
    date,
    timeSlotId: initialSlotId || undefined,
    buildingId: buildingId || undefined,
    floor: floor !== null ? floor : undefined,
    roomKind: roomKind || undefined,
    onlyFree,
  });

  return (
    <main id="main-content" tabIndex={-1} className="app-content">
      <p className="eyebrow mb-2">
        {actor.department.name} · {actor.department.timezone}
      </p>
      <h1>Live Room Finder &amp; Class Relocator</h1>
      <p className="page-description">
        Drill down by date, hourly time slot, building block, and floor to spot empty classrooms and labs or relocate classes with database zero-clash guarantees.
      </p>

      <div className="mt-6">
        <FinderProvider
          initialSnapshot={initialSnapshot}
          initialFilters={{
            date,
            timeSlotId: initialSnapshot.timeSlotId,
            buildingId,
            floor,
            roomKind,
            onlyFree,
          }}
        >
          <RoomFinderWorkspace timeSlots={metadata.timeSlots} />
        </FinderProvider>
      </div>
    </main>
  );
}
