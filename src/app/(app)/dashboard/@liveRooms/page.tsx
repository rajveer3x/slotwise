import Link from "next/link";
import { ArrowUpRight, DoorOpen } from "lucide-react";
import { requirePageSession } from "@/server/auth/page-session";
import {
  defaultIstDateString,
  getRoomAvailabilitySnapshot,
} from "@/server/services/rooms";

export default async function DashboardLiveRoomsSlot() {
  const actor = await requirePageSession();
  const today = defaultIstDateString();
  const snap = await getRoomAvailabilitySnapshot(actor.departmentId, {
    date: today,
  });

  if (snap.totals.totalRooms === 0) return null;

  const topBlocks = snap.buildings
    .slice()
    .sort((a, b) => b.freeRooms - a.freeRooms)
    .slice(0, 3);

  return (
    <section className="schedule-panel" aria-labelledby="parallel-live-rooms">
      <div className="flex items-center justify-between gap-2">
        <div>
          <p className="eyebrow">LIVE CAMPUS ROOM OCCUPANCY</p>
          <h2 id="parallel-live-rooms" className="flex items-center gap-2 text-lg font-semibold">
            <DoorOpen size={18} aria-hidden="true" />
            {snap.totals.freeRooms} / {snap.totals.totalRooms} rooms free
          </h2>
        </div>
        <Link href="/dashboard/rooms" className="button button-secondary">
          Open Finder
          <ArrowUpRight size={15} aria-hidden="true" />
        </Link>
      </div>
      <p className="mt-1 text-xs text-text-secondary">
        Slot {snap.timeSlotLabel} · {snap.date} · Asia/Kolkata
      </p>
      {topBlocks.length > 0 && (
        <ul className="mt-3 grid gap-2 sm:grid-cols-3">
          {topBlocks.map((b) => (
            <li
              key={b.id}
              className="rounded-control border border-border-subtle bg-surface-subtle p-2.5 text-xs"
            >
              <strong>Block {b.code}</strong>
              <p className="text-text-secondary">
                {b.freeRooms}/{b.totalRooms} free
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
