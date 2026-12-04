"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  MapPin,
  RefreshCw,
  ShieldAlert,
  Zap,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SessionType } from "@/generated/prisma/enums";
import type {
  ExamOverrideResult,
  ResolveAllClashesResult,
} from "@/lib/scheduler/clashResolver";

interface OverrideSimulatorProps {
  initialData: {
    date: string;
    timeSlots: Array<{ id: string; label: string; slotNumber: number | null }>;
    rooms: Array<{
      id: string;
      roomNumber: string;
      buildingCode: string;
      floor: number;
      capacity: number;
    }>;
    sections: Array<{ id: string; code: string; size: number }>;
    courses: Array<{ id: string; code: string; name: string }>;
    occupiedSessions: Array<{
      id: string;
      timeSlotId: string;
      timeSlotLabel: string;
      roomId: string;
      roomNumber: string;
      buildingCode: string;
      floor: number;
      roomCapacity: number;
      sectionId: string;
      sectionCode: string;
      courseCode: string;
      teacherName: string;
    }>;
    recentLogs: Array<{
      id: string;
      action: string;
      triggerSource: string;
      fromRoom: string | null;
      toRoom: string | null;
      walkingMinutes: number | null;
      aiReasoning: string | null;
      isApproved: boolean;
      createdAt: string;
    }>;
  };
}

export function OverrideSimulatorWorkspace({ initialData }: OverrideSimulatorProps) {
  const router = useRouter();
  const firstOccupied = initialData.occupiedSessions[0] ?? null;

  const [date, setDate] = useState(initialData.date);
  const [timeSlotId, setTimeSlotId] = useState(
    firstOccupied?.timeSlotId ?? initialData.timeSlots[0]?.id ?? ""
  );
  const [roomId, setRoomId] = useState(
    firstOccupied?.roomId ?? initialData.rooms[0]?.id ?? ""
  );
  const [incomingType, setIncomingType] = useState<"EXAM" | "EMERGENCY_EVENT">(
    SessionType.EXAM
  );

  // Pick a default incoming section that is NOT the currently occupying section
  const nonCollidingDefaultSection =
    initialData.sections.find((s) => s.id !== firstOccupied?.sectionId) ??
    initialData.sections[0];
  const [sectionId, setSectionId] = useState(nonCollidingDefaultSection?.id ?? "");
  const [courseId, setCourseId] = useState(initialData.courses[0]?.id ?? "");
  const [reason, setReason] = useState("");

  const [overridePending, setOverridePending] = useState(false);
  const [overrideResult, setOverrideResult] = useState<ExamOverrideResult | null>(null);

  const [scanPending, setScanPending] = useState(false);
  const [scanResult, setScanResult] = useState<ResolveAllClashesResult | null>(null);

  function handleDateNavigate(nextDate: string) {
    setDate(nextDate);
    router.push(`/dashboard/admin/overrides?date=${encodeURIComponent(nextDate)}`);
  }

  function prefillFromOccupied(occ: OverrideSimulatorProps["initialData"]["occupiedSessions"][number]) {
    setTimeSlotId(occ.timeSlotId);
    setRoomId(occ.roomId);
    const altSection = initialData.sections.find(
      (s) => s.id !== occ.sectionId && s.size <= occ.roomCapacity
    );
    if (altSection) setSectionId(altSection.id);
    setOverrideResult(null);
  }

  async function submitOverride(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (overridePending) return;
    setOverridePending(true);
    setOverrideResult(null);

    try {
      const res = await fetch("/api/scheduler/override-room", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          date,
          timeSlotId,
          roomId,
          incomingType,
          sectionId,
          courseId,
          reason: reason.trim() || undefined,
        }),
      });
      const data = (await res.json()) as ExamOverrideResult;
      setOverrideResult(data);
      if (data.ok) {
        setReason("");
        router.refresh();
      }
    } catch {
      setOverrideResult({
        ok: false,
        status: 400,
        code: "VALIDATION_ERROR",
        message: "Network error while triggering room override.",
      });
    } finally {
      setOverridePending(false);
    }
  }

  async function runOneClickExamOverride() {
    if (overridePending || !firstOccupied) return;
    const altSection =
      initialData.sections.find(
        (s) => s.id !== firstOccupied.sectionId && s.size <= firstOccupied.roomCapacity
      ) ?? initialData.sections[0];
    if (!altSection || !initialData.courses[0]) return;

    setTimeSlotId(firstOccupied.timeSlotId);
    setRoomId(firstOccupied.roomId);
    setIncomingType(SessionType.EXAM);
    setSectionId(altSection.id);
    setOverridePending(true);
    setOverrideResult(null);

    try {
      const res = await fetch("/api/scheduler/override-room", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          date,
          timeSlotId: firstOccupied.timeSlotId,
          roomId: firstOccupied.roomId,
          incomingType: SessionType.EXAM,
          sectionId: altSection.id,
          courseId: initialData.courses[0].id,
          reason: "End-moment examination room override simulation",
        }),
      });
      const data = (await res.json()) as ExamOverrideResult;
      setOverrideResult(data);
      if (data.ok) {
        router.refresh();
      }
    } catch {
      setOverrideResult({
        ok: false,
        status: 400,
        code: "VALIDATION_ERROR",
        message: "Network error during exam override simulation.",
      });
    } finally {
      setOverridePending(false);
    }
  }

  async function handleResolveAllForDate() {
    if (scanPending) return;
    setScanPending(true);
    setScanResult(null);
    try {
      const res = await fetch("/api/scheduler/resolve-all-clashes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ date }),
      });
      const data = (await res.json()) as ResolveAllClashesResult;
      setScanResult(data);
      if (data.ok && data.resolvedCount > 0) {
        router.refresh();
      }
    } catch {
      setScanResult({
        ok: false,
        status: 400,
        code: "VALIDATION_ERROR",
        message: "Network error while scanning date for clashes.",
      });
    } finally {
      setScanPending(false);
    }
  }

  return (
    <div className="grid gap-6">
      {/* Top KPI & Quick Actions Strip */}
      <div className="dashboard-stats">
        <section className="stat-card">
          <span className="stat-icon lavender">
            <ShieldAlert size={20} aria-hidden="true" />
          </span>
          <p>Occupied lectures today</p>
          <div>
            <strong>{initialData.occupiedSessions.length}</strong>
            <span className="stat-chip">Displaceable</span>
          </div>
          <small>{date} · Priority &lt; 10</small>
        </section>

        <section className="stat-card">
          <span className="stat-icon lime">
            <Zap size={20} aria-hidden="true" />
          </span>
          <p>One-click simulator</p>
          <div>
            <Button
              onClick={runOneClickExamOverride}
              disabled={overridePending || !firstOccupied}
            >
              {overridePending
                ? "Overriding…"
                : "Simulate End-Moment Exam Override"}
            </Button>
          </div>
          <small>
            {firstOccupied
              ? `Targets Room ${firstOccupied.roomNumber} (${firstOccupied.courseCode}, ${firstOccupied.sectionCode})`
              : "No active regular lectures on this date"}
          </small>
        </section>

        <section className="stat-card">
          <span className="stat-icon peach">
            <RefreshCw size={20} aria-hidden="true" />
          </span>
          <p>Full-day clash scanner</p>
          <div>
            <Button
              variant="secondary"
              onClick={handleResolveAllForDate}
              disabled={scanPending}
            >
              {scanPending ? "Scanning…" : "Scan & Resolve Clashes"}
            </Button>
          </div>
          <small>Audits closed rooms &amp; capacity mismatches</small>
        </section>
      </div>

      {/* Live Auto-Relocation / Override Outcome Banner */}
      {overrideResult && (
        <section
          role="status"
          className={`rounded-panel border p-5 ${
            overrideResult.ok
              ? "border-success bg-success-tint text-text-primary"
              : "border-danger bg-danger-tint text-danger"
          }`}
        >
          <div className="flex items-start gap-3">
            {overrideResult.ok ? (
              <CheckCircle2 size={22} className="mt-0.5 shrink-0 text-success" aria-hidden="true" />
            ) : (
              <AlertTriangle size={22} className="mt-0.5 shrink-0 text-danger" aria-hidden="true" />
            )}
            <div className="grid gap-2">
              <p className="font-semibold">{overrideResult.message}</p>
              {overrideResult.ok && overrideResult.displacedRelocation && (
                <div className="rounded-control border border-border-subtle bg-canvas p-3 text-sm">
                  <p className="eyebrow text-text-secondary">AUTOMATIC ZERO-CLASH RELOCATION</p>
                  <p className="mt-1 flex flex-wrap items-center gap-2 font-medium">
                    <span>
                      {overrideResult.displacedRelocation.courseCode} (
                      {overrideResult.displacedRelocation.sectionCode}) ·{" "}
                      {overrideResult.displacedRelocation.teacherName}
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-full bg-surface-subtle px-2.5 py-0.5 text-xs">
                      Room {overrideResult.displacedRelocation.fromRoomNumber}
                      <ArrowRight size={13} aria-hidden="true" />
                      <strong>Room {overrideResult.displacedRelocation.toRoomNumber}</strong>
                    </span>
                    <span className="inline-flex items-center gap-1 text-xs text-text-secondary">
                      <MapPin size={12} aria-hidden="true" />
                      Block {overrideResult.displacedRelocation.toBuildingCode} · Floor{" "}
                      {overrideResult.displacedRelocation.toFloor} ·{" "}
                      {overrideResult.displacedRelocation.sameFloor
                        ? "Same floor"
                        : overrideResult.displacedRelocation.sameBuilding
                        ? "Same building"
                        : `${overrideResult.displacedRelocation.walkingMinutes} min walk`}
                    </span>
                  </p>
                  <p className="mt-1 text-xs text-text-secondary">
                    {overrideResult.displacedRelocation.reasoning}
                  </p>
                </div>
              )}
            </div>
          </div>
        </section>
      )}

      {scanResult && (
        <section
          role="status"
          className={`rounded-panel border p-4 text-sm ${
            scanResult.ok
              ? "border-info bg-primary-tint text-text-primary"
              : "border-danger bg-danger-tint text-danger"
          }`}
        >
          <p className="font-semibold">{scanResult.message}</p>
          {scanResult.ok && scanResult.relocations.length > 0 && (
            <ul className="mt-2 grid gap-1 text-xs">
              {scanResult.relocations.map((rel) => (
                <li key={rel.displacedSessionId}>• {rel.reasoning}</li>
              ))}
            </ul>
          )}
        </section>
      )}

      {/* Split Workspace: Custom Override Form + Occupied Target Picker */}
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="schedule-panel" aria-labelledby="override-form-heading">
          <p className="eyebrow">PRIORITY OVERRIDE ENGINE</p>
          <h2 id="override-form-heading" className="text-lg font-semibold">
            Inject Exam or Emergency Event
          </h2>
          <p className="mt-1 text-sm text-text-secondary">
            Runs inside a Serializable PostgreSQL transaction. Any displaced lecture moves to the nearest empty compliant room before the override commits.
          </p>

          <form onSubmit={submitOverride} className="mt-4 grid gap-4" aria-busy={overridePending}>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="override-date" className="mb-1.5 block text-sm font-medium">
                  Date (Asia/Kolkata)
                </label>
                <Input
                  id="override-date"
                  type="date"
                  value={date}
                  onChange={(e) => {
                    if (e.target.value) handleDateNavigate(e.target.value);
                  }}
                />
              </div>

              <div>
                <label htmlFor="override-type" className="mb-1.5 block text-sm font-medium">
                  Override type &amp; priority
                </label>
                <select
                  id="override-type"
                  className="input"
                  value={incomingType}
                  onChange={(e) =>
                    setIncomingType(e.target.value as "EXAM" | "EMERGENCY_EVENT")
                  }
                >
                  <option value={SessionType.EXAM}>EXAM (Priority 10)</option>
                  <option value={SessionType.EMERGENCY_EVENT}>
                    EMERGENCY_EVENT (Priority 8)
                  </option>
                </select>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="override-slot" className="mb-1.5 block text-sm font-medium">
                  Time slot
                </label>
                <select
                  id="override-slot"
                  className="input"
                  value={timeSlotId}
                  onChange={(e) => setTimeSlotId(e.target.value)}
                >
                  {initialData.timeSlots.map((slot) => (
                    <option key={slot.id} value={slot.id}>
                      {slot.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="override-room" className="mb-1.5 block text-sm font-medium">
                  Target room
                </label>
                <select
                  id="override-room"
                  className="input"
                  value={roomId}
                  onChange={(e) => setRoomId(e.target.value)}
                >
                  {initialData.rooms.map((r) => (
                    <option key={r.id} value={r.id}>
                      Room {r.roomNumber} · Block {r.buildingCode} · Fl {r.floor} (Cap {r.capacity})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="override-section" className="mb-1.5 block text-sm font-medium">
                  Incoming exam section
                </label>
                <select
                  id="override-section"
                  className="input"
                  value={sectionId}
                  onChange={(e) => setSectionId(e.target.value)}
                >
                  {initialData.sections.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.code} ({s.size} students)
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="override-course" className="mb-1.5 block text-sm font-medium">
                  Subject
                </label>
                <select
                  id="override-course"
                  className="input"
                  value={courseId}
                  onChange={(e) => setCourseId(e.target.value)}
                >
                  {initialData.courses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.code} · {c.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="override-reason" className="mb-1.5 block text-sm font-medium">
                Override note (optional)
              </label>
              <Input
                id="override-reason"
                type="text"
                maxLength={240}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="e.g., End-term practical examination room allocation"
              />
            </div>

            <div className="flex justify-end">
              <Button type="submit" disabled={overridePending}>
                {overridePending ? "Executing atomic override…" : "Execute Zero-Clash Override"}
              </Button>
            </div>
          </form>
        </section>

        {/* Occupied Rooms Quick-Target Picker */}
        <section className="schedule-panel" aria-labelledby="occupied-targets-heading">
          <p className="eyebrow">OCCUPIED ROOMS ON {date}</p>
          <h2 id="occupied-targets-heading" className="text-lg font-semibold">
            Click a scheduled lecture to target for override
          </h2>
          <p className="mt-1 text-sm text-text-secondary">
            Selecting an occupied room prefills its exact slot so you can watch the displaced class auto-relocate nearby.
          </p>

          {initialData.occupiedSessions.length === 0 ? (
            <p className="mt-4 text-sm text-text-secondary">
              No active lower-priority classes found on {date}. Choose a weekday date (Mon–Fri) from the seeded timetable.
            </p>
          ) : (
            <ul className="mt-4 grid max-h-96 gap-2 overflow-y-auto pr-1">
              {initialData.occupiedSessions.map((occ) => (
                <li
                  key={occ.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-border-subtle bg-surface-subtle px-3 py-2.5 text-xs"
                >
                  <div>
                    <strong>
                      Room {occ.roomNumber} · {occ.timeSlotLabel}
                    </strong>
                    <p className="text-text-secondary">
                      {occ.courseCode} · {occ.sectionCode} · {occ.teacherName} (Cap {occ.roomCapacity})
                    </p>
                  </div>
                  <Button
                    variant="secondary"
                    onClick={() => prefillFromOccupied(occ)}
                  >
                    Target room
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* Reallocation Audit Log */}
      <section className="schedule-panel" aria-labelledby="reallocation-log-heading">
        <p className="eyebrow">AUDIT TRAIL</p>
        <h2 id="reallocation-log-heading" className="text-lg font-semibold">
          Recent Room &amp; Clash Reallocations ({initialData.recentLogs.length})
        </h2>

        {initialData.recentLogs.length === 0 ? (
          <p className="mt-3 text-sm text-text-secondary">
            No reallocations recorded yet. Relocate a class in Room Finder or run an Exam Override above.
          </p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[680px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-border-subtle text-text-secondary">
                  <th className="py-2 pr-3 font-semibold">Action</th>
                  <th className="py-2 pr-3 font-semibold">Trigger</th>
                  <th className="py-2 pr-3 font-semibold">Move</th>
                  <th className="py-2 pr-3 font-semibold">Walk</th>
                  <th className="py-2 pr-3 font-semibold">Reasoning</th>
                </tr>
              </thead>
              <tbody>
                {initialData.recentLogs.map((log) => (
                  <tr key={log.id} className="border-b border-border-subtle/70">
                    <td className="py-2.5 pr-3 font-medium">{log.action}</td>
                    <td className="py-2.5 pr-3">
                      <span className="small-tag">{log.triggerSource}</span>
                    </td>
                    <td className="py-2.5 pr-3 whitespace-nowrap">
                      {log.fromRoom ? `${log.fromRoom} → ` : ""}
                      <strong>{log.toRoom ?? "—"}</strong>
                    </td>
                    <td className="py-2.5 pr-3 whitespace-nowrap">
                      {log.walkingMinutes !== null ? `${log.walkingMinutes} min` : "—"}
                    </td>
                    <td className="py-2.5 pr-3 text-text-secondary">
                      {log.aiReasoning ?? "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
