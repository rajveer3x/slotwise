"use client";

import Link from "next/link";
import { useMemo, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { RoomKind } from "@/generated/prisma/enums";
import { useRoomFinder } from "./finder-context";
import {
  Building2,
  CheckCircle2,
  DoorOpen,
  Layers3,
  RefreshCw,
  SearchX,
  Sparkles,
  Users,
} from "lucide-react";

const ROOM_KIND_OPTIONS: Array<{ value: RoomKind | ""; label: string }> = [
  { value: "", label: "All room types" },
  { value: "CLASSROOM", label: "Classroom" },
  { value: "COMPUTER_LAB", label: "Computer Lab" },
  { value: "LECTURE_HALL", label: "Lecture Hall" },
];

export function RoomFinderWorkspace({
  timeSlots,
}: {
  timeSlots: Array<{ id: string; label: string; slotNumber: number | null }>;
}) {
  const {
    filters,
    snapshot,
    loading,
    error,
    lastRefreshedLabel,
    setDate,
    setTimeSlotId,
    selectBuilding,
    setFloor,
    setRoomKind,
    setOnlyFree,
    applyBatchFilters,
    refreshNow,
  } = useRoomFinder();

  const [copilotPrompt, setCopilotPrompt] = useState("");
  const [copilotPending, setCopilotPending] = useState(false);
  const [copilotSummary, setCopilotSummary] = useState<string | null>(null);

  async function handleCopilotSearch(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (copilotPending || !copilotPrompt.trim()) return;
    setCopilotPending(true);
    setCopilotSummary(null);
    try {
      const res = await fetch("/api/ai/room-search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: copilotPrompt, date: filters.date }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setCopilotSummary(data.message ?? "Could not interpret room search prompt.");
        return;
      }
      setCopilotSummary(data.summary);
      applyBatchFilters({
        timeSlotId: data.timeSlotId || filters.timeSlotId,
        buildingId: data.interpretedFilters?.buildingId || "",
        floor:
          data.interpretedFilters?.floor !== undefined
            ? data.interpretedFilters.floor
            : null,
        roomKind: data.interpretedFilters?.roomKind || "",
        onlyFree: true,
      });
    } catch {
      setCopilotSummary("Network error reaching CampusFlow Room Copilot.");
    } finally {
      setCopilotPending(false);
    }
  }

  const selectedBuilding = useMemo(
    () => snapshot.buildings.find((b) => b.id === filters.buildingId) ?? null,
    [snapshot.buildings, filters.buildingId]
  );

  return (
    <div className="grid gap-6">
      {/* Live occupancy KPIs */}
      <div className="dashboard-stats">
        <section className="stat-card">
          <span className="stat-icon lime">
            <DoorOpen size={20} aria-hidden="true" />
          </span>
          <p>Empty rooms right now</p>
          <div>
            <strong>{snapshot.totals.freeRooms}</strong>
            <span className="stat-chip">{snapshot.timeSlotLabel}</span>
          </div>
          <small>{snapshot.date} · Asia/Kolkata</small>
        </section>

        <section className="stat-card">
          <span className="stat-icon lavender">
            <Building2 size={20} aria-hidden="true" />
          </span>
          <p>Occupied rooms</p>
          <div>
            <strong>{snapshot.totals.occupiedRooms}</strong>
            <span className="stat-chip">Active sessions</span>
          </div>
          <small>Zero-clash enforced across {snapshot.totals.totalRooms} rooms</small>
        </section>

        <section className="stat-card">
          <span className="stat-icon peach">
            <RefreshCw size={20} aria-hidden="true" />
          </span>
          <p>Live polling</p>
          <div className="flex items-center gap-2">
            <strong className="text-xl">{lastRefreshedLabel}</strong>
            <Button
              variant="secondary"
              onClick={refreshNow}
              disabled={loading}
              aria-label="Refresh room occupancy"
            >
              {loading ? "Syncing…" : "Refresh"}
            </Button>
          </div>
          <small>Auto-refreshes every 30 seconds</small>
        </section>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-panel border border-danger bg-danger-tint px-4 py-3 text-sm text-danger"
        >
          {error}
        </div>
      )}

      {/* Natural-Language Room Search Copilot */}
      <section className="schedule-panel" aria-labelledby="copilot-search-heading">
        <p className="eyebrow">SMART ROOM COPILOT</p>
        <h2 id="copilot-search-heading" className="flex items-center gap-2 text-lg font-semibold">
          <Sparkles size={18} aria-hidden="true" />
          Natural-Language Empty Room Finder
        </h2>
        <form onSubmit={handleCopilotSearch} className="mt-3 flex flex-wrap gap-2">
          <label htmlFor="copilot-room-query" className="sr-only">
            Describe the empty room you need
          </label>
          <Input
            id="copilot-room-query"
            type="text"
            className="min-w-[240px] flex-1"
            value={copilotPrompt}
            onChange={(e) => setCopilotPrompt(e.target.value)}
            placeholder='Try: "empty computer lab in block 34 floor 3 capacity 60 with projector at 2pm"'
          />
          <Button type="submit" disabled={copilotPending || !copilotPrompt.trim()}>
            {copilotPending ? "Matching…" : "Ask Copilot"}
          </Button>
        </form>
        {copilotSummary && (
          <p role="status" className="mt-2 rounded-control bg-primary-tint px-3 py-2 text-xs text-info">
            {copilotSummary}
          </p>
        )}
      </section>

      {/* Step 1: Date, Time Slot & Filters */}
      <section className="schedule-panel" aria-labelledby="step-1-heading">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="eyebrow">STEP 1 · DATE &amp; TIME SLOT</p>
            <h2 id="step-1-heading" className="text-lg font-semibold">
              Pick when you need a room
            </h2>
          </div>
          <label className="inline-flex cursor-pointer items-center gap-2 text-sm font-medium">
            <input
              type="checkbox"
              checked={filters.onlyFree}
              onChange={(e) => setOnlyFree(e.target.checked)}
              className="h-4 w-4 accent-primary"
            />
            Show empty rooms only
          </label>
        </div>

        <div className="mt-4 grid gap-4 md:grid-cols-[200px_1fr]">
          <div>
            <label htmlFor="finder-date" className="mb-1.5 block text-sm font-medium">
              Date
            </label>
            <Input
              id="finder-date"
              type="date"
              value={filters.date}
              onChange={(e) => {
                if (e.target.value) setDate(e.target.value);
              }}
            />
          </div>

          <div>
            <span className="mb-1.5 block text-sm font-medium">Hourly Time Slot</span>
            <div className="flex flex-wrap gap-2">
              {timeSlots.map((slot) => {
                const active = snapshot.timeSlotId === slot.id;
                return (
                  <button
                    key={slot.id}
                    type="button"
                    onClick={() => setTimeSlotId(slot.id)}
                    aria-pressed={active}
                    className={`min-h-10 rounded-control border px-3 py-1.5 text-xs font-medium transition-colors ${
                      active
                        ? "border-primary bg-primary text-on-primary"
                        : "border-border-control bg-canvas text-text-primary hover:bg-surface-hover"
                    }`}
                  >
                    {slot.slotNumber === 5 ? `${slot.label} · Break` : slot.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-border-subtle pt-4">
          <span className="text-xs font-semibold uppercase tracking-wide text-text-secondary">
            Room type:
          </span>
          {ROOM_KIND_OPTIONS.map((opt) => {
            const active = filters.roomKind === opt.value;
            return (
              <button
                key={opt.label}
                type="button"
                onClick={() => setRoomKind(opt.value)}
                aria-pressed={active}
                className={`rounded-full border px-3 py-1 text-xs font-medium ${
                  active
                    ? "border-info bg-primary-tint text-info"
                    : "border-border-subtle bg-canvas text-text-secondary hover:bg-surface-hover"
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </section>

      {/* Step 2: Building Selector */}
      <section className="schedule-panel" aria-labelledby="step-2-heading">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="eyebrow">STEP 2 · BUILDING</p>
            <h2 id="step-2-heading" className="text-lg font-semibold">
              Blocks ({snapshot.buildings.length}) — click to drill into floors
            </h2>
          </div>
          {filters.buildingId && (
            <Button variant="secondary" onClick={() => selectBuilding(filters.buildingId)}>
              Show all buildings
            </Button>
          )}
        </div>

        {snapshot.buildings.length === 0 ? (
          <p className="mt-4 text-sm text-text-secondary">
            No buildings configured for this department. Rooms are shown below.
          </p>
        ) : (
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {snapshot.buildings.map((b) => {
              const active = filters.buildingId === b.id;
              return (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => selectBuilding(b.id)}
                  aria-pressed={active}
                  className={`rounded-control border p-4 text-left transition-colors ${
                    active
                      ? "border-primary bg-primary text-on-primary"
                      : "border-border-subtle bg-surface-subtle text-text-primary hover:bg-surface-hover"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-base font-semibold">Block {b.code}</span>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                        active
                          ? "bg-lime text-charcoal"
                          : b.freeRooms > 0
                          ? "bg-success-tint text-success"
                          : "bg-danger-tint text-danger"
                      }`}
                    >
                      {b.freeRooms} / {b.totalRooms} free
                    </span>
                  </div>
                  <p
                    className={`mt-1 text-xs ${
                      active ? "text-on-primary/85" : "text-text-secondary"
                    }`}
                  >
                    {b.name} · {b.campusZone} · {b.floors} floors
                  </p>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* Step 3: Floor Strip (shown when a building is selected) */}
      {selectedBuilding && (
        <section className="schedule-panel" aria-labelledby="step-3-heading">
          <p className="eyebrow">STEP 3 · FLOOR — BLOCK {selectedBuilding.code}</p>
          <h2 id="step-3-heading" className="text-lg font-semibold">
            Filter by floor ({selectedBuilding.floors} floors)
          </h2>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setFloor(null)}
              aria-pressed={filters.floor === null}
              className={`min-h-10 rounded-control border px-3 py-1.5 text-xs font-medium ${
                filters.floor === null
                  ? "border-primary bg-primary text-on-primary"
                  : "border-border-control bg-canvas text-text-primary hover:bg-surface-hover"
              }`}
            >
              All floors ({selectedBuilding.freeRooms}/{selectedBuilding.totalRooms} free)
            </button>
            {selectedBuilding.floorSummaries.map((fl) => {
              const active = filters.floor === fl.floor;
              return (
                <button
                  key={fl.floor}
                  type="button"
                  onClick={() => setFloor(fl.floor)}
                  aria-pressed={active}
                  className={`min-h-10 rounded-control border px-3 py-1.5 text-xs font-medium ${
                    active
                      ? "border-primary bg-primary text-on-primary"
                      : "border-border-control bg-canvas text-text-primary hover:bg-surface-hover"
                  }`}
                >
                  <span className="inline-flex items-center gap-1">
                    <Layers3 size={13} aria-hidden="true" />
                    Floor {fl.floor}
                  </span>{" "}
                  <span className={active ? "text-lime" : "text-text-secondary"}>
                    ({fl.freeRooms}/{fl.totalRooms})
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Step 4: Room Grid */}
      <section className="schedule-panel" aria-labelledby="step-4-heading">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="eyebrow">STEP 4 · ROOM AVAILABILITY</p>
            <h2 id="step-4-heading" className="text-lg font-semibold">
              {snapshot.rooms.length} matching room{snapshot.rooms.length === 1 ? "" : "s"}
            </h2>
          </div>
          <span className="text-xs text-text-secondary">
            Click any room to view all 8 slots or reschedule a class
          </span>
        </div>

        {snapshot.rooms.length === 0 ? (
          <div className="mt-6 flex flex-col items-center justify-center rounded-control border border-border-subtle bg-surface-subtle p-8 text-center">
            <SearchX size={28} className="text-text-secondary" aria-hidden="true" />
            <p className="mt-2 font-medium">No rooms match these filters</p>
            <p className="mt-1 text-sm text-text-secondary">
              Try clearing the floor, room type, or empty-only filter.
            </p>
          </div>
        ) : (
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {snapshot.rooms.map((room) => (
              <Link
                key={room.id}
                href={`/dashboard/rooms/${encodeURIComponent(room.roomNumber)}?date=${encodeURIComponent(snapshot.date)}&slot=${encodeURIComponent(snapshot.timeSlotId)}`}
                className={`group flex flex-col justify-between rounded-control border p-4 transition-colors ${
                  room.isFree
                    ? "border-border-subtle bg-canvas hover:border-primary hover:bg-surface-subtle"
                    : "border-border-subtle bg-surface-subtle/70 hover:border-border-control"
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <strong className="text-base text-text-primary group-hover:underline">
                        Room {room.roomNumber}
                      </strong>
                      <p className="text-xs text-text-secondary">
                        Block {room.buildingCode} · Floor {room.floor}
                      </p>
                    </div>
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                        room.isFree
                          ? "bg-lime text-charcoal"
                          : "bg-danger-tint text-danger"
                      }`}
                    >
                      {room.isFree ? (
                        <>
                          <CheckCircle2 size={12} aria-hidden="true" />
                          Empty
                        </>
                      ) : (
                        "Occupied"
                      )}
                    </span>
                  </div>

                  <div className="mt-3 flex flex-wrap gap-1.5 text-[11px] text-text-secondary">
                    <span className="inline-flex items-center gap-1 rounded bg-surface-subtle px-2 py-0.5">
                      <Users size={11} aria-hidden="true" />
                      {room.capacity}
                    </span>
                    <span className="rounded bg-surface-subtle px-2 py-0.5">
                      {room.roomKind.replace("_", " ")}
                    </span>
                    {room.hasProjector && (
                      <span className="rounded bg-surface-subtle px-2 py-0.5">Projector</span>
                    )}
                    {room.hasAC && (
                      <span className="rounded bg-surface-subtle px-2 py-0.5">AC</span>
                    )}
                    {(room.roomNumber.endsWith("05") || room.roomNumber.endsWith("08")) && (
                      <span className="rounded bg-primary-tint px-2 py-0.5 font-medium text-info">
                        Reserved Buffer (*05/*08)
                      </span>
                    )}
                  </div>
                </div>

                <div className="mt-3 border-t border-border-subtle pt-2.5 text-xs">
                  {room.occupiedBy ? (
                    <p className="text-text-secondary">
                      <strong className="text-text-primary">
                        {room.occupiedBy.courseCode}
                      </strong>{" "}
                      · {room.occupiedBy.sectionCode}
                      <br />
                      {room.occupiedBy.teacherName}
                    </p>
                  ) : (
                    <p className="font-medium text-success">
                      Ready to book or relocate →
                    </p>
                  )}
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
