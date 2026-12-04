"use client";

import { useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { TimetableAnalysisResult } from "@/features/scheduler/timetable-upload-schema";
import type { ActiveScheduleRow } from "@/server/services/timetable-publisher";
import {
  AlertTriangle,
  CalendarCheck2,
  CheckCircle2,
  Download,
  FileJson2,
  RefreshCw,
  Search,
  Upload,
} from "lucide-react";

interface PreviewPayload {
  analysis: TimetableAnalysisResult;
  preview: {
    effectiveFromDate: string;
    materializeWeeks: number;
    previousActiveTemplates: number;
    incomingTemplates: number;
    sessionsToCancel: number;
    preservedHighPrioritySessions: number;
    estimatedNewSessions: number;
  };
}

interface PublishPayload {
  effectiveFromDate: string;
  materializeWeeks: number;
  previousActiveTemplates: number;
  publishedTemplates: number;
  cancelledUpcomingSessions: number;
  materializedSessions: number;
  skippedDueToOverrides: number;
  publishedAt: string;
  message: string;
}

const DAY_NAMES: Record<number, string> = {
  1: "Mon",
  2: "Tue",
  3: "Wed",
  4: "Thu",
  5: "Fri",
};

export function TimetablePublisherWorkspace({
  initialSummary,
  initialRows,
  recentPublishes,
  defaultEffectiveDate,
}: {
  initialSummary: {
    totalWeeklySessions: number;
    lectureCount: number;
    labCount: number;
    activeRoomsUsed: number;
    totalRooms: number;
    totalFaculty: number;
    totalSections: number;
    fullDaySections: number;
    afternoonSections: number;
  };
  initialRows: ActiveScheduleRow[];
  recentPublishes: Array<{
    id: string;
    action: string;
    note: string;
    createdAt: string;
  }>;
  defaultEffectiveDate: string;
}) {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [jsonText, setJsonText] = useState("");
  const [loadedFileName, setLoadedFileName] = useState<string | null>(null);
  const [effectiveFromDate, setEffectiveFromDate] = useState(defaultEffectiveDate);
  const [materializeWeeks, setMaterializeWeeks] = useState(2);
  const [allowBreakSlot, setAllowBreakSlot] = useState(false);
  const [allowReservedBufferRooms, setAllowReservedBufferRooms] = useState(false);
  const [notes, setNotes] = useState("");

  const [pendingAction, setPendingAction] = useState<"load" | "preview" | "publish" | null>(null);
  const [previewResult, setPreviewResult] = useState<PreviewPayload | null>(null);
  const [publishResult, setPublishResult] = useState<PublishPayload | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [errorDetails, setErrorDetails] = useState<string[]>([]);

  // Active schedule filters
  const [dayFilter, setDayFilter] = useState<number | 0>(0);
  const [slotFilter, setSlotFilter] = useState<number | 0>(0);
  const [typeFilter, setTypeFilter] = useState<"ALL" | "LECTURE" | "LAB">("ALL");
  const [searchQuery, setSearchQuery] = useState("");

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return initialRows.filter((row) => {
      if (dayFilter !== 0 && row.day !== dayFilter) return false;
      if (slotFilter !== 0 && row.slotNumber !== slotFilter) return false;
      if (typeFilter !== "ALL" && row.type !== typeFilter) return false;
      if (!q) return true;
      return (
        row.sectionCode.toLowerCase().includes(q) ||
        row.courseCode.toLowerCase().includes(q) ||
        row.teacherCode.toLowerCase().includes(q) ||
        row.teacherName.toLowerCase().includes(q) ||
        row.roomNumber.toLowerCase().includes(q)
      );
    });
  }, [initialRows, dayFilter, slotFilter, typeFilter, searchQuery]);

  async function handleFileSelect(file: File | null) {
    if (!file) return;
    setErrorMessage(null);
    setErrorDetails([]);
    setPreviewResult(null);
    setPublishResult(null);
    try {
      const content = await file.text();
      setJsonText(content);
      setLoadedFileName(`${file.name} (${Math.round(file.size / 1024)} KB)`);
    } catch {
      setErrorMessage("Could not read selected JSON file.");
    }
  }

  async function handleLoadCurrentJson() {
    setPendingAction("load");
    setErrorMessage(null);
    setErrorDetails([]);
    setPreviewResult(null);
    try {
      const res = await fetch("/api/scheduler/timetable-json");
      const data = await res.json();
      if (!res.ok) {
        setErrorMessage(data.message ?? "Could not export active timetable JSON.");
        return;
      }
      setJsonText(JSON.stringify(data, null, 2));
      setLoadedFileName("campusflow-active-timetable.json (live DB export)");
    } catch {
      setErrorMessage("Network error loading active timetable JSON.");
    } finally {
      setPendingAction(null);
    }
  }

  function buildRequestEnvelope(action: "preview" | "publish") {
    let parsed: unknown;
    try {
      parsed = JSON.parse(jsonText);
    } catch {
      setErrorMessage("Malformed JSON syntax. Verify brackets, quotes, and commas.");
      return null;
    }

    const baseObj =
      parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : Array.isArray(parsed)
        ? { timetable: parsed }
        : null;

    if (!baseObj) {
      setErrorMessage("JSON root must be an object with a timetable array or an entry array.");
      return null;
    }

    return {
      action,
      payload: {
        ...baseObj,
        effectiveFromDate,
        materializeWeeks,
        allowBreakSlot,
        allowReservedBufferRooms,
        ...(notes.trim() ? { notes: notes.trim() } : {}),
      },
    };
  }

  async function runAction(action: "preview" | "publish") {
    if (!jsonText.trim()) {
      setErrorMessage("Upload a .json file, paste timetable JSON, or load current live JSON first.");
      return;
    }

    setErrorMessage(null);
    setErrorDetails([]);
    if (action === "publish") {
      setPublishResult(null);
    } else {
      setPreviewResult(null);
    }

    const body = buildRequestEnvelope(action);
    if (!body) return;

    setPendingAction(action);
    try {
      const res = await fetch("/api/scheduler/timetable-json", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setErrorMessage(data.message ?? "Timetable validation or publish failed.");
        const errList: string[] = Array.isArray(data.analysis?.errors)
          ? data.analysis.errors.slice(0, 20).map((e: { message: string }) => e.message)
          : [];
        setErrorDetails(errList);
        return;
      }

      if (action === "preview") {
        setPreviewResult(data as PreviewPayload);
      } else {
        setPublishResult(data as PublishPayload);
        setPreviewResult(null);
        router.refresh();
      }
    } catch {
      setErrorMessage("Network error communicating with timetable publisher API.");
    } finally {
      setPendingAction(null);
    }
  }

  return (
    <div className="grid gap-6">
      {/* KPI strip */}
      <div className="dashboard-stats">
        <section className="stat-card">
          <p className="eyebrow">ACTIVE WEEKLY SLOTS</p>
          <p className="stat-value">{initialSummary.totalWeeklySessions}</p>
          <p className="text-xs text-text-secondary">
            {initialSummary.lectureCount} lectures · {initialSummary.labCount} labs
          </p>
        </section>
        <section className="stat-card">
          <p className="eyebrow">SHIFT DISTRIBUTION</p>
          <p className="stat-value">{initialSummary.totalSections}</p>
          <p className="text-xs text-text-secondary">
            {initialSummary.fullDaySections} Full-Day (9-5) · {initialSummary.afternoonSections} Afternoon (2-5)
          </p>
        </section>
        <section className="stat-card">
          <p className="eyebrow">ROOM POOL USAGE</p>
          <p className="stat-value">
            {initialSummary.activeRoomsUsed} / {initialSummary.totalRooms}
          </p>
          <p className="text-xs text-text-secondary">
            120 reserved *05/*08 buffer rooms stay empty
          </p>
        </section>
        <section className="stat-card">
          <p className="eyebrow">FACULTY ASSIGNED</p>
          <p className="stat-value">{initialSummary.totalFaculty}</p>
          <p className="text-xs text-text-secondary">
            Zero Slot 5 break (13:00-14:00) enforcement
          </p>
        </section>
      </div>

      {/* JSON Upload & Publish Panel */}
      <section className="schedule-panel" aria-labelledby="tt-upload-heading">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="eyebrow">ADMINISTRATOR SCHEDULE PUBLISHER</p>
            <h2 id="tt-upload-heading" className="text-xl font-semibold">
              Upload, Validate &amp; Implement Campus Timetable JSON
            </h2>
            <p className="mt-1 max-w-3xl text-sm text-text-secondary">
              Upload a full <code>normalized-compact-v3</code> dataset JSON or a compact{" "}
              <code>{"{ timetable: [...] }"}</code> schedule update. Publishing replaces active weekly templates campus-wide and updates upcoming classes for every faculty, student, and room screen while preserving Exam overrides.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              type="button"
              onClick={handleLoadCurrentJson}
              disabled={pendingAction !== null}
            >
              <RefreshCw size={15} aria-hidden="true" />
              {pendingAction === "load" ? "Loading..." : "Load Current Active JSON"}
            </Button>
            <a
              href="/api/scheduler/timetable-json?download=1"
              className="button button-secondary"
            >
              <Download size={15} aria-hidden="true" />
              Download Active JSON
            </a>
          </div>
        </div>

        <div className="mt-5 grid gap-4 lg:grid-cols-[1.2fr_0.8fr]">
          <div>
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <label htmlFor="tt-json-textarea" className="text-sm font-medium">
                Timetable JSON Payload
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="application/json,.json"
                  className="hidden"
                  onChange={(e) => handleFileSelect(e.target.files?.[0] ?? null)}
                />
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={pendingAction !== null}
                >
                  <Upload size={15} aria-hidden="true" />
                  Choose JSON File
                </Button>
                {jsonText && (
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => {
                      setJsonText("");
                      setLoadedFileName(null);
                      setPreviewResult(null);
                      setErrorMessage(null);
                      setErrorDetails([]);
                    }}
                    disabled={pendingAction !== null}
                  >
                    Clear
                  </Button>
                )}
              </div>
            </div>

            {loadedFileName && (
              <p className="mb-2 inline-flex items-center gap-1.5 rounded-full bg-surface-subtle px-3 py-1 text-xs font-medium text-text-secondary">
                <FileJson2 size={13} aria-hidden="true" />
                {loadedFileName}
              </p>
            )}

            <textarea
              id="tt-json-textarea"
              rows={11}
              value={jsonText}
              onChange={(e) => {
                setJsonText(e.target.value);
                setPreviewResult(null);
              }}
              placeholder='Paste JSON here, e.g. { "timetable": [{ "day": 1, "slot": 1, "section": "K24AN", "subject": "CSE306", "type": "LECTURE", "teacher": "CSE-T028", "room": "25-101" }] }'
              className="w-full rounded-control border border-border-control bg-canvas p-3 font-mono text-xs text-text-primary focus:border-primary focus:outline-none"
            />
          </div>

          <div className="flex flex-col justify-between gap-4 rounded-control border border-border-subtle bg-surface-subtle p-4">
            <div className="grid gap-3">
              <p className="eyebrow">ROLLOUT SETTINGS</p>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="tt-effective-date" className="mb-1 block text-xs font-medium">
                    Effective From Date
                  </label>
                  <Input
                    id="tt-effective-date"
                    type="date"
                    value={effectiveFromDate}
                    onChange={(e) => {
                      if (e.target.value) setEffectiveFromDate(e.target.value);
                    }}
                  />
                </div>
                <div>
                  <label htmlFor="tt-weeks" className="mb-1 block text-xs font-medium">
                    Materialize Weeks
                  </label>
                  <select
                    id="tt-weeks"
                    value={materializeWeeks}
                    onChange={(e) => setMaterializeWeeks(Number(e.target.value))}
                    className="h-10 w-full rounded-control border border-border-control bg-canvas px-3 text-sm"
                  >
                    <option value={1}>1 week ahead</option>
                    <option value={2}>2 weeks ahead (Recommended)</option>
                    <option value={3}>3 weeks ahead</option>
                    <option value={4}>4 weeks ahead</option>
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="tt-notes" className="mb-1 block text-xs font-medium">
                  Publish Note / Change Reason (optional)
                </label>
                <Input
                  id="tt-notes"
                  type="text"
                  placeholder="e.g. Updated v3 timetable with Slot 5 break & *05/*08 buffers"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                />
              </div>

              <div className="grid gap-2 border-t border-border-subtle pt-3 text-xs">
                <label className="inline-flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={allowBreakSlot}
                    onChange={(e) => setAllowBreakSlot(e.target.checked)}
                    className="h-4 w-4 accent-primary"
                  />
                  Allow classes in Slot 5 (13:00-14:00 Universal Break)
                </label>
                <label className="inline-flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={allowReservedBufferRooms}
                    onChange={(e) => setAllowReservedBufferRooms(e.target.checked)}
                    className="h-4 w-4 accent-primary"
                  />
                  Allow booking Reserved Empty Buffer Rooms (*05 / *08)
                </label>
              </div>
            </div>

            <div className="flex flex-wrap gap-2 border-t border-border-subtle pt-3">
              <Button
                type="button"
                variant="secondary"
                onClick={() => runAction("preview")}
                disabled={pendingAction !== null || !jsonText.trim()}
              >
                {pendingAction === "preview" ? "Validating..." : "Validate & Preview"}
              </Button>
              <Button
                type="button"
                variant="primary"
                onClick={() => runAction("publish")}
                disabled={pendingAction !== null || !jsonText.trim()}
              >
                <CalendarCheck2 size={15} aria-hidden="true" />
                {pendingAction === "publish" ? "Publishing for all..." : "Publish Timetable for All"}
              </Button>
            </div>
          </div>
        </div>

        {/* Error feedback */}
        {errorMessage && (
          <div
            role="alert"
            className="mt-4 rounded-control border border-danger bg-danger-tint p-4 text-sm text-danger"
          >
            <div className="flex items-start gap-2 font-semibold">
              <AlertTriangle size={17} className="mt-0.5 shrink-0" aria-hidden="true" />
              <span>{errorMessage}</span>
            </div>
            {errorDetails.length > 0 && (
              <ul className="mt-2 list-disc pl-6 text-xs">
                {errorDetails.map((err, i) => (
                  <li key={i}>{err}</li>
                ))}
              </ul>
            )}
          </div>
        )}

        {/* Preview Summary */}
        {previewResult && (
          <div
            role="status"
            className={`mt-4 rounded-control border p-4 text-sm ${
              previewResult.analysis.isValid
                ? "border-success bg-success-tint text-text-primary"
                : "border-warning bg-warning-tint text-text-primary"
            }`}
          >
            <p className="font-semibold">
              {previewResult.analysis.isValid
                ? "Validation passed — Zero clashes detected"
                : "Validation finished with issues — Fix errors before publishing"}
            </p>
            <div className="mt-2 grid gap-2 text-xs sm:grid-cols-3 lg:grid-cols-6">
              <div>
                <strong>{previewResult.analysis.summary.totalSessions}</strong> incoming slots (
                {previewResult.analysis.summary.lectureCount} Lecture /{" "}
                {previewResult.analysis.summary.labCount} Lab)
              </div>
              <div>
                <strong>{previewResult.analysis.summary.fullDaySections}</strong> Full-Day /{" "}
                <strong>{previewResult.analysis.summary.afternoonSections}</strong> Afternoon sections
              </div>
              <div>
                <strong>{previewResult.analysis.summary.breakSlotSessions}</strong> Slot 5 break classes
              </div>
              <div>
                <strong>{previewResult.analysis.summary.bufferRoomSessions}</strong> *05/*08 buffer classes
              </div>
              <div>
                Replaces <strong>{previewResult.preview.previousActiveTemplates}</strong> templates &amp;{" "}
                <strong>{previewResult.preview.sessionsToCancel}</strong> future classes
              </div>
              <div>
                Materializes <strong>{previewResult.preview.estimatedNewSessions}</strong> live classes (
                {previewResult.preview.preservedHighPrioritySessions} Exam overrides preserved)
              </div>
            </div>
            {previewResult.analysis.errors.length > 0 && (
              <ul className="mt-2 list-disc pl-5 text-xs text-danger">
                {previewResult.analysis.errors.slice(0, 15).map((err, idx) => (
                  <li key={idx}>{err.message}</li>
                ))}
              </ul>
            )}
          </div>
        )}

        {/* Publish Confirmation */}
        {publishResult && (
          <div
            role="status"
            className="mt-4 rounded-control border border-success bg-success-tint p-4 text-sm text-success"
          >
            <div className="flex items-start gap-2 font-semibold">
              <CheckCircle2 size={17} className="mt-0.5 shrink-0" aria-hidden="true" />
              <span>{publishResult.message}</span>
            </div>
            <p className="mt-1 text-xs text-text-secondary">
              Deactivated {publishResult.previousActiveTemplates} prior templates, cancelled{" "}
              {publishResult.cancelledUpcomingSessions} prior sessions, skipped{" "}
              {publishResult.skippedDueToOverrides} slots held by Exam/Emergency overrides.
            </p>
          </div>
        )}
      </section>

      {/* Active Weekly Schedule Explorer & Recent Publishes */}
      <div className="grid gap-6 xl:grid-cols-[1fr_320px]">
        <section className="schedule-panel" aria-labelledby="active-tt-heading">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="eyebrow">LIVE CAMPUS WEEKLY TIMETABLE</p>
              <h2 id="active-tt-heading" className="text-lg font-semibold">
                Showing {Math.min(150, filteredRows.length)} of {filteredRows.length} active weekly classes
              </h2>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search
                  size={14}
                  className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-text-secondary"
                  aria-hidden="true"
                />
                <Input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Filter section, teacher, room..."
                  className="h-9 pl-8 text-xs"
                />
              </div>
              <select
                aria-label="Filter day"
                value={dayFilter}
                onChange={(e) => setDayFilter(Number(e.target.value))}
                className="h-9 rounded-control border border-border-control bg-canvas px-2.5 text-xs"
              >
                <option value={0}>All Days (Mon-Fri)</option>
                <option value={1}>Monday</option>
                <option value={2}>Tuesday</option>
                <option value={3}>Wednesday</option>
                <option value={4}>Thursday</option>
                <option value={5}>Friday</option>
              </select>
              <select
                aria-label="Filter slot"
                value={slotFilter}
                onChange={(e) => setSlotFilter(Number(e.target.value))}
                className="h-9 rounded-control border border-border-control bg-canvas px-2.5 text-xs"
              >
                <option value={0}>All Slots</option>
                {[1, 2, 3, 4, 5, 6, 7, 8].map((s) => (
                  <option key={s} value={s}>
                    Slot {s} {s === 5 ? "(Break)" : ""}
                  </option>
                ))}
              </select>
              <select
                aria-label="Filter class type"
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value as "ALL" | "LECTURE" | "LAB")}
                className="h-9 rounded-control border border-border-control bg-canvas px-2.5 text-xs"
              >
                <option value="ALL">All Types</option>
                <option value="LECTURE">LECTURE</option>
                <option value="LAB">LAB</option>
              </select>
            </div>
          </div>

          <div className="mt-4 overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-border-subtle text-text-secondary">
                  <th className="py-2 pr-3 font-semibold">Day · Slot</th>
                  <th className="py-2 pr-3 font-semibold">Section</th>
                  <th className="py-2 pr-3 font-semibold">Subject</th>
                  <th className="py-2 pr-3 font-semibold">Type</th>
                  <th className="py-2 pr-3 font-semibold">Faculty</th>
                  <th className="py-2 font-semibold">Room</th>
                </tr>
              </thead>
              <tbody>
                {filteredRows.slice(0, 150).map((row) => (
                  <tr
                    key={row.id}
                    className="border-b border-border-subtle/70 hover:bg-surface-hover/50"
                  >
                    <td className="py-2 pr-3 font-medium">
                      {DAY_NAMES[row.day] ?? `D${row.day}`} · S{row.slotNumber}{" "}
                      <span className="text-text-secondary">({row.timeLabel})</span>
                    </td>
                    <td className="py-2 pr-3 font-semibold">{row.sectionCode}</td>
                    <td className="py-2 pr-3">
                      <strong>{row.courseCode}</strong>{" "}
                      <span className="text-text-secondary">{row.courseName}</span>
                    </td>
                    <td className="py-2 pr-3">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          row.type === "LAB"
                            ? "bg-primary-tint text-info"
                            : "bg-surface-subtle text-text-secondary"
                        }`}
                      >
                        {row.type}
                      </span>
                    </td>
                    <td className="py-2 pr-3">
                      {row.teacherName}{" "}
                      <span className="text-text-secondary">({row.teacherCode})</span>
                    </td>
                    <td className="py-2 font-mono font-medium">
                      {row.roomNumber}{" "}
                      <span className="font-sans text-text-secondary">
                        (Blk {row.buildingCode})
                      </span>
                    </td>
                  </tr>
                ))}
                {filteredRows.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-6 text-center text-text-secondary">
                      No scheduled classes match the active filters.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>

        <aside className="schedule-panel" aria-labelledby="publish-history-heading">
          <p className="eyebrow">AUDIT HISTORY</p>
          <h2 id="publish-history-heading" className="text-lg font-semibold">
            Recent Timetable Publishes
          </h2>
          {recentPublishes.length === 0 ? (
            <p className="mt-3 text-xs text-text-secondary">
              No manual administrator JSON publishes logged after initial seed yet.
            </p>
          ) : (
            <ul className="mt-3 grid gap-3">
              {recentPublishes.map((item) => (
                <li
                  key={item.id}
                  className="rounded-control border border-border-subtle bg-surface-subtle p-3 text-xs"
                >
                  <p className="font-semibold text-text-primary">{item.action}</p>
                  <p className="mt-1 text-text-secondary">{item.note}</p>
                  <p className="mt-1 text-[11px] text-text-secondary">
                    {new Date(item.createdAt).toLocaleString()}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </aside>
      </div>
    </div>
  );
}
