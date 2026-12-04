import { notFound } from "next/navigation";
import { requirePageSession } from "@/server/auth/page-session";
import {
  defaultIstDateString,
  getRoomDetail,
  getRoomFinderMetadata,
} from "@/server/services/rooms";
import { RoomAllocationForm } from "@/features/rooms/room-allocation-form";
import { RoomModalDialog } from "@/features/rooms/room-modal-dialog";

function firstStr(val: string | string[] | undefined): string | undefined {
  return Array.isArray(val) ? val[0] : val;
}

export default async function InterceptedRoomModalPage({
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

  const fullPageHref = `/dashboard/rooms/${encodeURIComponent(detail.room.roomNumber)}?date=${encodeURIComponent(detail.date)}${slotParam ? `&slot=${encodeURIComponent(slotParam)}` : ""}`;

  return (
    <RoomModalDialog roomNumber={detail.room.roomNumber} fullPageHref={fullPageHref}>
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
    </RoomModalDialog>
  );
}
