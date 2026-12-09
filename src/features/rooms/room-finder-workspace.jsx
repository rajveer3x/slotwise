"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Button } from "#slotwise/components/ui/button.jsx";
import { Input } from "#slotwise/components/ui/input.jsx";
import { clockTime } from "#slotwise/domain/scheduling/timetable.js";

export function RoomFinder({ initial }) {
  const [snapshot, setSnapshot] = useState(initial);
  const [date, setDate] = useState(initial.date);
  const [slotId, setSlotId] = useState(initial.slotId);
  const [onlyFree, setOnlyFree] = useState(false);
  const [request, setRequest] = useState(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!request) return;
    const controller = new AbortController();

    async function loadAvailability() {
      try {
        const response = await fetch(`/api/rooms?${request}`, { signal: controller.signal });
        const data = await response.json().catch(() => null);
        if (!response.ok || !data) throw new Error(data?.message ?? "Room availability could not be loaded.");
        if (controller.signal.aborted) return;
        setSnapshot(data);
        setSlotId(data.slotId);
      } catch (failure) {
        if (!controller.signal.aborted) setError(failure.message);
      } finally {
        if (!controller.signal.aborted) setPending(false);
      }
    }

    loadAvailability();
    return () => controller.abort();
  }, [request]);

  function apply(event) {
    event.preventDefault();
    const query = new URLSearchParams({ date });
    if (slotId) query.set("slotId", slotId);
    setError("");
    setPending(true);
    setRequest(query);
  }

  const slots = date === snapshot.date ? snapshot.slots : [];
  const rooms = onlyFree ? snapshot.rooms.filter((room) => room.isFree) : snapshot.rooms;
  const freeCount = snapshot.rooms.filter((room) => room.isFree).length;

  return (
    <>
      <form
        onSubmit={apply}
        className="schedule-panel schedule-form my-6"
        aria-label="Room availability filters"
      >
        <label>
          Date
          <Input
            type="date"
            value={date}
            required
            disabled={pending}
            onChange={(event) => {
              setDate(event.target.value);
              setSlotId("");
            }}
          />
        </label>
        <label>
          Teaching period
          <select
            className="input"
            value={slotId}
            disabled={pending || !slots.length}
            onChange={(event) => setSlotId(event.target.value)}
          >
            <option value="">First teaching period</option>
            {slots.map((slot) => (
              <option key={slot.id} value={slot.id}>
                {slot.label} · {clockTime(slot.startMinute)}–{clockTime(slot.endMinute)}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={onlyFree} onChange={(event) => setOnlyFree(event.target.checked)} />
          Available rooms only
        </label>
        <Button type="submit" disabled={pending}>
          {pending ? "Checking…" : "Check availability"}
        </Button>
      </form>
      {error && (
        <p role="alert" className="my-4 text-danger">
          {error} Showing the last successful result below.
        </p>
      )}
      <section aria-busy={pending} aria-labelledby="room-results">
        <h2 id="room-results" className="font-semibold">
          Availability on {snapshot.date}
        </h2>
        {pending && (
          <p role="status" className="mt-3">
            Checking the published timetable…
          </p>
        )}
        {!pending && !snapshot.slots.length && (
          <p className="schedule-panel mt-4">There are no teaching periods configured for this day.</p>
        )}
        {!pending && !!snapshot.slots.length && (
          <>
            <p role="status" className="my-3">
              {freeCount} of {snapshot.rooms.length} rooms available ·{" "}
              {snapshot.slots.find((slot) => slot.id === snapshot.slotId)?.label}
            </p>
            {rooms.length ? (
              <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {rooms.map((room) => (
                  <li key={room.id} className="schedule-panel grid gap-2">
                    <h3 className="font-semibold">
                      <Link
                        className="inline-link"
                        href={`/dashboard/rooms/${encodeURIComponent(room.code)}?date=${snapshot.date}`}
                      >
                        {room.code} · {room.name}
                      </Link>
                    </h3>
                    <p>
                      {room.type === "LAB" ? "Laboratory" : "Classroom"} · {room.capacity} seats
                    </p>
                    <p className={room.isFree ? "text-success" : "text-warning"}>
                      {room.isFree ? "Available" : "Reserved"}
                    </p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="schedule-panel">No rooms match these filters.</p>
            )}
          </>
        )}
      </section>
    </>
  );
}
