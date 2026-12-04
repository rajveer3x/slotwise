"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, CheckCircle2, MapPin } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { RoomKind, SessionStatus, SessionType } from "@/generated/prisma/enums";
import type { NearbyFreeRoom } from "@/server/services/rooms";

interface RoomDetailProps {
  date: string;
  initialSlotId?: string;
  canModifyRooms: boolean;
  userRole: string;
  room: {
    id: string;
    roomNumber: string;
    name: string;
    buildingCode: string;
    buildingName: string;
    campusZone: string;
    floor: number;
    roomKind: RoomKind;
    capacity: number;
    hasProjector: boolean;
    hasSmartBoard: boolean;
    hasAC: boolean;
    isAccessible: boolean;
    isActive: boolean;
  };
  slots: Array<{
    timeSlotId: string;
    label: string;
    slotNumber: number | null;
    isFree: boolean;
    session: {
      id: string;
      sectionCode: string;
      courseCode: string;
      courseName: string;
      teacherName: string;
      teacherCode: string | null;
      sessionType: SessionType;
      status: SessionStatus;
    } | null;
  }>;
  schedulableSessions: Array<{
    id: string;
    date: string;
    timeSlotId: string;
    timeSlotLabel: string;
    sectionId: string;
    sectionCode: string;
    sectionSize: number;
    courseCode: string;
    courseName: string;
    currentRoomId: string;
    currentRoomNumber: string;
    teacherName: string;
  }>;
  sections: Array<{
    id: string;
    code: string;
    name: string;
    strength: number;
    studentCount: number | null;
  }>;
  courses: Array<{
    id: string;
    code: string;
    name: string;
  }>;
}

export function RoomAllocationForm({
  date,
  initialSlotId,
  canModifyRooms,
  userRole,
  room,
  slots,
  schedulableSessions,
  sections,
  courses,
}: RoomDetailProps) {
  const router = useRouter();
  const firstFreeSlot = slots.find((s) => s.isFree)?.timeSlotId ?? slots[0]?.timeSlotId ?? "";
  const [selectedSlotId, setSelectedSlotId] = useState(
    (initialSlotId && slots.some((s) => s.timeSlotId === initialSlotId) ? initialSlotId : firstFreeSlot) || ""
  );
  const [mode, setMode] = useState<"move_session" | "book_extra">(
    schedulableSessions.length > 0 ? "move_session" : "book_extra"
  );
  const [classSessionId, setClassSessionId] = useState(schedulableSessions[0]?.id ?? "");
  const [sectionId, setSectionId] = useState(sections[0]?.id ?? "");
  const [courseId, setCourseId] = useState(courses[0]?.id ?? "");
  const [reason, setReason] = useState("");
  const [pending, setPending] = useState(false);
  const [resultMessage, setResultMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [alternatives, setAlternatives] = useState<NearbyFreeRoom[]>([]);

  const selectedSession = schedulableSessions.find((s) => s.id === classSessionId) ?? null;
  const selectedSection = sections.find((s) => s.id === sectionId) ?? null;
  const activeSeatNeed =
    mode === "move_session"
      ? selectedSession?.sectionSize ?? 0
      : selectedSection?.studentCount ?? selectedSection?.strength ?? 0;
  const overCapacity = activeSeatNeed > room.capacity;

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (pending || !selectedSlotId) return;

    setPending(true);
    setResultMessage(null);
    setErrorMessage(null);
    setAlternatives([]);

    try {
      const payload =
        mode === "move_session"
          ? {
              mode,
              date,
              timeSlotId: selectedSlotId,
              roomId: room.id,
              classSessionId,
              reason: reason.trim() || undefined,
            }
          : {
              mode,
              date,
              timeSlotId: selectedSlotId,
              roomId: room.id,
              sectionId,
              courseId,
              reason: reason.trim() || undefined,
            };

      const res = await fetch("/api/rooms/allocate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();

      if (!res.ok || !data.ok) {
        setErrorMessage(data.message ?? "Unable to allocate room.");
        if (Array.isArray(data.alternatives)) {
          setAlternatives(data.alternatives as NearbyFreeRoom[]);
        }
      } else {
        setResultMessage(data.message ?? "Room scheduled successfully.");
        setReason("");
        router.refresh();
      }
    } catch {
      setErrorMessage("Network error while scheduling this room. Please retry.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="grid gap-5">
      <div className="rounded-panel border border-border-subtle bg-surface-subtle p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="eyebrow">
              BLOCK {room.buildingCode} · FLOOR {room.floor} · {room.campusZone}
            </p>
            <h2 className="mt-1 text-xl font-semibold">
              Room {room.roomNumber} ({room.roomKind.replace("_", " ")})
            </h2>
            <p className="mt-1 text-sm text-text-secondary">
              {room.buildingName} · Seating capacity: <strong>{room.capacity}</strong>
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {room.hasProjector && <span className="small-tag">Projector</span>}
            {room.hasSmartBoard && <span className="small-tag">SmartBoard</span>}
            {room.hasAC && <span className="small-tag">AC</span>}
            {room.isAccessible && <span className="small-tag">Accessible</span>}
          </div>
        </div>
      </div>

      {/* 8-slot daily availability matrix for this room */}
      <div>
        <h3 className="text-sm font-semibold">Hourly schedule on {date} (Asia/Kolkata)</h3>
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          {slots.map((slot) => {
            const selected = selectedSlotId === slot.timeSlotId;
            return (
              <button
                key={slot.timeSlotId}
                type="button"
                aria-pressed={selected}
                onClick={() => setSelectedSlotId(slot.timeSlotId)}
                className={`rounded-control border p-3 text-left text-xs transition-colors ${
                  selected
                    ? "border-primary bg-primary text-on-primary"
                    : slot.isFree
                    ? "border-border-subtle bg-canvas text-text-primary hover:bg-surface-hover"
                    : "border-border-subtle bg-surface-subtle text-text-secondary hover:bg-surface-hover"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold">
                    {slot.slotNumber ? `Slot ${slot.slotNumber} · ` : ""}
                    {slot.label}
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                      selected
                        ? "bg-lime text-charcoal"
                        : slot.isFree
                        ? "bg-success-tint text-success"
                        : "bg-warning-tint text-warning"
                    }`}
                  >
                    {slot.isFree ? "Free" : "Occupied"}
                  </span>
                </div>
                {slot.session ? (
                  <p className={`mt-1 ${selected ? "text-white/85" : "text-text-secondary"}`}>
                    {slot.session.sectionCode} · {slot.session.courseCode} · {slot.session.teacherName}
                  </p>
                ) : (
                  <p className={`mt-1 ${selected ? "text-white/80" : "text-text-muted"}`}>
                    Empty slot — available for booking
                  </p>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Mutation Form (Faculty & Ops only) */}
      {!canModifyRooms ? (
        <div className="rounded-panel border border-border-subtle bg-surface-subtle p-4 text-sm text-text-secondary">
          Signed in as <strong>{userRole}</strong>. Students can inspect room availability, while only faculty and coordinators can book or relocate classes.
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="grid gap-4 rounded-panel border border-border-subtle bg-canvas p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-base font-semibold">Allocate or relocate class</h3>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                aria-pressed={mode === "move_session"}
                onClick={() => setMode("move_session")}
                className={`min-h-10 rounded-control border px-3 py-1.5 text-xs font-medium ${
                  mode === "move_session"
                    ? "border-primary bg-primary text-on-primary"
                    : "border-border-control bg-canvas text-text-primary"
                }`}
              >
                Move existing class
              </button>
              <button
                type="button"
                aria-pressed={mode === "book_extra"}
                onClick={() => setMode("book_extra")}
                className={`min-h-10 rounded-control border px-3 py-1.5 text-xs font-medium ${
                  mode === "book_extra"
                    ? "border-primary bg-primary text-on-primary"
                    : "border-border-control bg-canvas text-text-primary"
                }`}
              >
                Schedule extra class
              </button>
            </div>
          </div>

          {mode === "move_session" ? (
            <div>
              <label htmlFor="move-session-select" className="mb-2 block text-sm font-medium">
                {userRole === "FACULTY" ? "Your upcoming classes" : "Active department classes"}
              </label>
              {schedulableSessions.length === 0 ? (
                <p className="text-sm text-text-secondary">
                  No upcoming active sessions found for your account. Switch to &ldquo;Schedule extra class&rdquo; to book an ad-hoc session.
                </p>
              ) : (
                <select
                  id="move-session-select"
                  className="input"
                  value={classSessionId}
                  onChange={(e) => setClassSessionId(e.target.value)}
                >
                  {schedulableSessions.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.date} · {s.timeSlotLabel} · {s.sectionCode} ({s.sectionSize} students) · {s.courseCode} · Room {s.currentRoomNumber} · {s.teacherName}
                    </option>
                  ))}
                </select>
              )}
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="book-section-select" className="mb-2 block text-sm font-medium">
                  Section
                </label>
                <select
                  id="book-section-select"
                  className="input"
                  value={sectionId}
                  onChange={(e) => setSectionId(e.target.value)}
                >
                  {sections.map((sec) => (
                    <option key={sec.id} value={sec.id}>
                      {sec.code} ({sec.studentCount ?? sec.strength} students)
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="book-course-select" className="mb-2 block text-sm font-medium">
                  Subject
                </label>
                <select
                  id="book-course-select"
                  className="input"
                  value={courseId}
                  onChange={(e) => setCourseId(e.target.value)}
                >
                  {courses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.code} · {c.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          <div>
            <label htmlFor="alloc-reason" className="mb-2 block text-sm font-medium">
              Note / reason (optional)
            </label>
            <Input
              id="alloc-reason"
              type="text"
              maxLength={240}
              value={reason}
              placeholder="e.g., Projector required for lab demo / makeup lecture"
              onChange={(e) => setReason(e.target.value)}
            />
          </div>

          {overCapacity && (
            <div role="alert" className="flex items-start gap-2 rounded-control border border-warning bg-warning-tint p-3 text-xs text-warning">
              <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
              <span>
                Section size ({activeSeatNeed}) exceeds Room {room.roomNumber} capacity ({room.capacity}). The server will reject over-capacity bookings.
              </span>
            </div>
          )}

          {errorMessage && (
            <div role="alert" className="grid gap-3 rounded-control border border-danger bg-danger-tint p-3 text-sm text-danger">
              <p className="font-medium">{errorMessage}</p>
              {alternatives.length > 0 && (
                <div className="rounded-control border border-border-subtle bg-canvas p-3 text-text-primary">
                  <p className="text-xs font-semibold uppercase tracking-wide text-text-secondary">
                    Top 3 nearest empty rooms with sufficient capacity
                  </p>
                  <ul className="mt-2 grid gap-2">
                    {alternatives.map((alt) => (
                      <li key={alt.roomId} className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-border-subtle bg-surface-subtle px-3 py-2 text-xs">
                        <span>
                          <strong>{alt.roomNumber}</strong> · Block {alt.buildingCode}, Floor {alt.floor} · {alt.capacity} seats ·{" "}
                          <span className="inline-flex items-center gap-1 text-text-secondary">
                            <MapPin size={12} aria-hidden="true" />
                            {alt.sameFloor
                              ? "Same floor"
                              : alt.sameBuilding
                              ? "Same block"
                              : `${alt.walkingMinutes} min walk`}
                          </span>
                        </span>
                        <Link
                          href={`/dashboard/rooms/${encodeURIComponent(alt.roomNumber)}?date=${encodeURIComponent(date)}&slot=${encodeURIComponent(selectedSlotId)}`}
                          className="inline-link font-semibold"
                        >
                          Switch to {alt.roomNumber}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          {resultMessage && (
            <div role="status" className="flex items-center gap-2 rounded-control border border-success bg-success-tint p-3 text-sm text-success">
              <CheckCircle2 size={18} aria-hidden="true" />
              <span>{resultMessage}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-end gap-3">
            <Button
              type="submit"
              disabled={
                pending ||
                !selectedSlotId ||
                (mode === "move_session" && schedulableSessions.length === 0)
              }
            >
              {pending
                ? "Checking zero-clash constraints…"
                : mode === "move_session"
                ? `Relocate class to ${room.roomNumber}`
                : `Book ${room.roomNumber}`}
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
