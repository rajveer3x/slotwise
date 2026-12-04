"use client";

import { useOptimistic, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  FileSpreadsheet,
  Upload,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AttendanceStatus } from "@/generated/prisma/enums";
import { markAttendanceAction, uploadBulkMarksAction } from "./actions";
import { parseMarksCsvText } from "./schema";
import type { SectionStudentAnalyticsRow } from "@/server/services/analytics";

interface SectionAnalyticsProps {
  section: {
    id: string;
    code: string;
    name: string;
    studentCount: number;
    semesterNumber: number | null;
    homeBuildingCode: string | null;
    avgCgpa: number | null;
  };
  targetDate: string;
  activeCourseId: string;
  canModifyActiveCourse: boolean;
  courses: Array<{ id: string; code: string; name: string; teacherTaughtByMe: boolean }>;
  assessments: Array<{
    id: string;
    courseId: string;
    courseCode: string;
    title: string;
    type: string;
    maxMarks: number;
    weightage: number;
    syllabusUnit: string;
  }>;
  students: SectionStudentAnalyticsRow[];
  lackingQueue: SectionStudentAnalyticsRow[];
  cgpaBuckets: Array<{ label: string; count: number }>;
}

const ATTENDANCE_BUTTONS: Array<{ status: AttendanceStatus; short: string }> = [
  { status: AttendanceStatus.PRESENT, short: "P" },
  { status: AttendanceStatus.ABSENT, short: "A" },
  { status: AttendanceStatus.LATE, short: "L" },
  { status: AttendanceStatus.DUTY_LEAVE, short: "DL" },
];

export function SectionAnalyticsWorkspace({
  section,
  targetDate,
  activeCourseId,
  canModifyActiveCourse,
  courses,
  assessments,
  students,
  lackingQueue,
  cgpaBuckets,
}: SectionAnalyticsProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [attendanceMsg, setAttendanceMsg] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);

  // React 19 useOptimistic for immediate UI feedback when faculty clicks P/A/L/E
  const [optimisticStudents, setOptimisticAttendance] = useOptimistic(
    students,
    (
      state: SectionStudentAnalyticsRow[],
      update: { studentId: string; status: AttendanceStatus }
    ) =>
      state.map((st) =>
        st.studentId === update.studentId ? { ...st, todayStatus: update.status } : st
      )
  );

  // Bulk CSV marks upload via uncontrolled file input ref + preview
  const fileInputRef = useRef<HTMLInputElement>(null);
  const sectionAssessments = assessments.filter(
    (a) => !activeCourseId || a.courseId === activeCourseId
  );
  const [selectedAssessmentId, setSelectedAssessmentId] = useState(
    sectionAssessments[0]?.id ?? assessments[0]?.id ?? ""
  );
  const [csvText, setCsvText] = useState("");
  const [csvPending, setCsvPending] = useState(false);
  const [csvStatus, setCsvStatus] = useState<{ ok: boolean; text: string } | null>(null);

  const maxBucket = Math.max(1, ...cgpaBuckets.map((b) => b.count));

  function updateContextParams(nextCourseId: string, nextDate: string) {
    router.push(
      `/dashboard/sections/${encodeURIComponent(section.code)}?courseId=${encodeURIComponent(nextCourseId)}&date=${encodeURIComponent(nextDate)}`
    );
  }

  function handleMarkAttendance(studentId: string, status: AttendanceStatus) {
    if (!canModifyActiveCourse || !activeCourseId) return;
    setAttendanceMsg(null);
    startTransition(async () => {
      setOptimisticAttendance({ studentId, status });
      const res = await markAttendanceAction({
        studentId,
        sectionCode: section.code,
        courseId: activeCourseId,
        date: targetDate,
        status,
      });
      setAttendanceMsg({ ok: res.ok, text: res.message });
      if (res.ok) {
        router.refresh();
      }
    });
  }

  async function handleFileSelected() {
    const file = fileInputRef.current?.files?.[0];
    if (!file) return;
    const text = await file.text();
    setCsvText(text);
    setCsvStatus(null);
  }

  function prefillSampleCsv() {
    const sampleRows = students
      .slice(0, 5)
      .map((s) => `${s.regNo},24`)
      .join("\n");
    setCsvText(`regNo,marksObtained\n${sampleRows}`);
    setCsvStatus(null);
  }

  async function handleBulkMarksSubmit() {
    if (csvPending || !selectedAssessmentId) return;
    const rows = parseMarksCsvText(csvText);
    if (rows.length === 0) {
      setCsvStatus({
        ok: false,
        text: "Provide at least one `regNo,marksObtained` row via CSV file or editor.",
      });
      return;
    }

    setCsvPending(true);
    setCsvStatus(null);
    try {
      const res = await uploadBulkMarksAction({
        assessmentId: selectedAssessmentId,
        sectionCode: section.code,
        rows,
      });
      setCsvStatus({ ok: res.ok, text: res.message });
      if (res.ok) {
        router.refresh();
      }
    } finally {
      setCsvPending(false);
    }
  }

  return (
    <div className="grid gap-6">
      {/* KPI cards */}
      <div className="dashboard-stats">
        <section className="stat-card">
          <span className="stat-icon lavender">
            <Users size={20} aria-hidden="true" />
          </span>
          <p>Enrolled students</p>
          <div>
            <strong>{section.studentCount}</strong>
            <span className="stat-chip">Section {section.code}</span>
          </div>
          <small>
            Avg CGPA: {section.avgCgpa?.toFixed(2) ?? "—"} · Home Block{" "}
            {section.homeBuildingCode ?? "CSE"}
          </small>
        </section>

        <section className="stat-card">
          <span className="stat-icon peach">
            <AlertTriangle size={20} aria-hidden="true" />
          </span>
          <p>Students lacking behind</p>
          <div>
            <strong>{lackingQueue.length}</strong>
            <span className="stat-chip">
              {lackingQueue.filter((s) => s.lackingSignals.severity === "CRITICAL").length} critical
            </span>
          </div>
          <small>Attendance &lt; 75% or CA-1→CA-2 drop ≥ 18%</small>
        </section>

        <section className="stat-card">
          <span className="stat-icon lime">
            <BarChart3 size={20} aria-hidden="true" />
          </span>
          <p>Course &amp; Date filter</p>
          <div className="grid w-full gap-2">
            <select
              aria-label="Filter by course"
              className="input text-xs"
              value={activeCourseId}
              onChange={(e) => updateContextParams(e.target.value, targetDate)}
            >
              {courses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.code} · {c.name} {c.teacherTaughtByMe ? "" : "(Read-only)"}
                </option>
              ))}
            </select>
            <Input
              aria-label="Attendance date"
              type="date"
              className="text-xs"
              value={targetDate}
              onChange={(e) => {
                if (e.target.value) updateContextParams(activeCourseId, e.target.value);
              }}
            />
          </div>
        </section>
      </div>

      {/* Students Lacking Behind Priority Queue + Pure CSS CGPA Chart */}
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="schedule-panel" aria-labelledby="lacking-queue-heading">
          <p className="eyebrow">EARLY INTERVENTION QUEUE</p>
          <h2 id="lacking-queue-heading" className="text-lg font-semibold">
            Students Lacking Behind ({lackingQueue.length})
          </h2>
          {lackingQueue.length === 0 ? (
            <p className="mt-3 text-sm text-text-secondary">
              Every student in Section {section.code} meets attendance and assessment velocity thresholds.
            </p>
          ) : (
            <ul className="mt-4 grid max-h-80 gap-2 overflow-y-auto pr-1">
              {lackingQueue.map((st) => (
                <li
                  key={st.studentId}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-border-subtle bg-surface-subtle p-3 text-xs"
                >
                  <div>
                    <Link
                      href={`/dashboard/students/${encodeURIComponent(st.regNo)}`}
                      className="font-semibold text-text-primary hover:underline"
                    >
                      {st.name} ({st.regNo})
                    </Link>
                    <p className="mt-0.5 text-text-secondary">
                      {st.lackingSignals.reasons.join(" · ")}
                    </p>
                  </div>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                      st.lackingSignals.severity === "CRITICAL"
                        ? "bg-danger-tint text-danger"
                        : "bg-warning-tint text-warning"
                    }`}
                  >
                    {st.lackingSignals.severity}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="schedule-panel" aria-labelledby="cgpa-dist-heading">
          <p className="eyebrow">COHORT PERFORMANCE DISTRIBUTION</p>
          <h2 id="cgpa-dist-heading" className="text-lg font-semibold">
            CGPA Bands · Section {section.code}
          </h2>
          <div
            className="mt-4 grid gap-3"
            role="img"
            aria-label={`CGPA distribution for section ${section.code}`}
            aria-describedby="cgpa-table-sr"
          >
            {cgpaBuckets.map((b, i) => (
              <div key={b.label} className="grid gap-1 text-xs">
                <div className="flex justify-between">
                  <span className="font-medium">{b.label} CGPA</span>
                  <strong>{b.count} students</strong>
                </div>
                <div className="h-4 w-full overflow-hidden rounded-full bg-surface-subtle">
                  <div
                    className={`h-full rounded-full ${
                      i === 0 ? "bg-lime" : i === 1 ? "bg-lavender" : i === 2 ? "bg-primary" : "bg-danger"
                    }`}
                    style={{
                      width: b.count > 0 ? `${Math.max(5, (b.count / maxBucket) * 100)}%` : "0%",
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
          <p id="cgpa-table-sr" className="sr-only">
            {cgpaBuckets.map((b) => `${b.label}: ${b.count} students`).join("; ")}
          </p>
        </section>
      </div>

      {/* Bulk CSV Marks Upload (useRef + Zod + Server Action) */}
      <section className="schedule-panel" aria-labelledby="bulk-csv-heading">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="eyebrow">BULK MARKS UPLOAD (USEREF + ZOD + TRANSACTION)</p>
            <h2 id="bulk-csv-heading" className="text-lg font-semibold">
              Upload Assessment Marks via CSV
            </h2>
          </div>
          <Button variant="secondary" onClick={prefillSampleCsv}>
            <FileSpreadsheet size={15} aria-hidden="true" />
            Load sample 5 rows
          </Button>
        </div>

        {!canModifyActiveCourse ? (
          <p className="mt-3 text-sm text-text-secondary">
            Read-only mode: you can only upload marks for sections and courses assigned to you.
          </p>
        ) : (
          <div className="mt-4 grid gap-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="bulk-assessment-select" className="mb-1.5 block text-sm font-medium">
                  Target assessment
                </label>
                <select
                  id="bulk-assessment-select"
                  className="input"
                  value={selectedAssessmentId}
                  onChange={(e) => setSelectedAssessmentId(e.target.value)}
                >
                  {(sectionAssessments.length > 0 ? sectionAssessments : assessments).map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.courseCode} · {a.title} (Max {a.maxMarks})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="bulk-csv-file" className="mb-1.5 block text-sm font-medium">
                  Choose CSV file (<code>regNo,marksObtained</code>)
                </label>
                <input
                  ref={fileInputRef}
                  id="bulk-csv-file"
                  type="file"
                  accept=".csv,text/csv"
                  onChange={handleFileSelected}
                  className="input py-2 text-xs"
                />
              </div>
            </div>

            <div>
              <label htmlFor="bulk-csv-textarea" className="mb-1.5 block text-sm font-medium">
                CSV Preview / Paste Rows
              </label>
              <textarea
                id="bulk-csv-textarea"
                rows={4}
                className="input min-h-24 font-mono text-xs"
                value={csvText}
                onChange={(e) => setCsvText(e.target.value)}
                placeholder={"regNo,marksObtained\n12404352,26.5"}
              />
            </div>

            {csvStatus && (
              <div
                role="status"
                className={`flex items-center gap-2 rounded-control border p-3 text-sm ${
                  csvStatus.ok
                    ? "border-success bg-success-tint text-success"
                    : "border-danger bg-danger-tint text-danger"
                }`}
              >
                {csvStatus.ok ? (
                  <CheckCircle2 size={16} aria-hidden="true" />
                ) : (
                  <AlertTriangle size={16} aria-hidden="true" />
                )}
                <span>{csvStatus.text}</span>
              </div>
            )}

            <div className="flex justify-end">
              <Button onClick={handleBulkMarksSubmit} disabled={csvPending || !selectedAssessmentId}>
                <Upload size={15} aria-hidden="true" />
                {csvPending ? "Validating & saving marks…" : "Commit CSV Marks"}
              </Button>
            </div>
          </div>
        )}
      </section>

      {/* DENSE_RANK() Student Table + useOptimistic Attendance Marking */}
      <section className="schedule-panel" aria-labelledby="section-leaderboard-heading">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="eyebrow">POSTGRESQL DENSE_RANK() + USEOPTIMISTIC ATTENDANCE</p>
            <h2 id="section-leaderboard-heading" className="text-lg font-semibold">
              Section {section.code} Student Analytics ({optimisticStudents.length})
            </h2>
          </div>
          {attendanceMsg && (
            <span
              role="status"
              className={`rounded-full px-3 py-1 text-xs font-medium ${
                attendanceMsg.ok
                  ? "bg-success-tint text-success"
                  : "bg-danger-tint text-danger"
              }`}
            >
              {attendanceMsg.text}
            </span>
          )}
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[780px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-border-subtle text-text-secondary">
                <th className="py-2 pr-3 font-semibold">Rank</th>
                <th className="py-2 pr-3 font-semibold">Student</th>
                <th className="py-2 pr-3 font-semibold">CGPA</th>
                <th className="py-2 pr-3 font-semibold">Avg %</th>
                <th className="py-2 pr-3 font-semibold">CA-1→CA-2</th>
                <th className="py-2 pr-3 font-semibold">Attendance</th>
                <th className="py-2 pr-3 font-semibold">Status</th>
                <th className="py-2 pr-3 font-semibold">Mark ({targetDate})</th>
              </tr>
            </thead>
            <tbody>
              {optimisticStudents.map((st) => (
                <tr key={st.studentId} className="border-b border-border-subtle/60">
                  <td className="py-2.5 pr-3 font-semibold">#{st.denseRank}</td>
                  <td className="py-2.5 pr-3">
                    <Link
                      href={`/dashboard/students/${encodeURIComponent(st.regNo)}`}
                      className="font-medium text-text-primary hover:underline"
                    >
                      {st.name}
                    </Link>
                    <span className="block text-[11px] text-text-secondary">{st.regNo}</span>
                  </td>
                  <td className="py-2.5 pr-3 font-medium">{st.cgpa.toFixed(2)}</td>
                  <td className="py-2.5 pr-3">
                    {st.avgScorePct !== null ? `${st.avgScorePct.toFixed(1)}%` : "—"}
                  </td>
                  <td className="py-2.5 pr-3">
                    {st.ca1Pct !== null && st.ca2Pct !== null ? (
                      <span
                        className={
                          st.ca1Pct - st.ca2Pct >= 18 ? "font-semibold text-danger" : ""
                        }
                      >
                        {st.ca1Pct.toFixed(0)}% → {st.ca2Pct.toFixed(0)}%
                      </span>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td className="py-2.5 pr-3">
                    <span
                      className={
                        st.attendancePct < 75 ? "font-semibold text-danger" : "text-success"
                      }
                    >
                      {st.attendancePct.toFixed(1)}% ({st.presentSessions}/{st.totalSessions})
                    </span>
                  </td>
                  <td className="py-2.5 pr-3">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        st.lackingSignals.severity === "CRITICAL"
                          ? "bg-danger-tint text-danger"
                          : st.lackingSignals.severity === "WATCH"
                          ? "bg-warning-tint text-warning"
                          : "bg-success-tint text-success"
                      }`}
                    >
                      {st.lackingSignals.severity}
                    </span>
                  </td>
                  <td className="py-2.5 pr-3">
                    <div className="flex items-center gap-1">
                      {ATTENDANCE_BUTTONS.map((btn) => {
                        const active = st.todayStatus === btn.status;
                        return (
                          <button
                            key={btn.status}
                            type="button"
                            disabled={!canModifyActiveCourse || isPending}
                            onClick={() => handleMarkAttendance(st.studentId, btn.status)}
                            aria-pressed={active}
                            title={`Mark ${st.name} ${btn.status}`}
                            className={`h-7 w-7 rounded border text-[11px] font-semibold transition-colors ${
                              active
                                ? btn.status === AttendanceStatus.ABSENT
                                  ? "border-danger bg-danger text-white"
                                  : "border-primary bg-primary text-on-primary"
                                : "border-border-control bg-canvas text-text-primary hover:bg-surface-hover"
                            }`}
                          >
                            {btn.short}
                          </button>
                        );
                      })}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
