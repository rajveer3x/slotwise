import Link from "next/link";
import { notFound } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  Award,
  CheckCircle2,
  Clock3,
  GraduationCap,
} from "lucide-react";
import { AccessError } from "@/server/auth/session";
import { requirePageSession } from "@/server/auth/page-session";
import { getStudentProfileByRegNo } from "@/server/services/analytics";

export default async function StudentProfilePage({
  params,
}: {
  params: Promise<{ regNo: string }>;
}) {
  const actor = await requirePageSession();
  const { regNo } = await params;

  let profile;
  try {
    profile = await getStudentProfileByRegNo(actor.id, regNo);
  } catch (err) {
    if (err instanceof AccessError && err.code === "FORBIDDEN") {
      return (
        <main id="main-content" tabIndex={-1} className="app-content">
          <h1 className="text-2xl font-semibold">Access denied</h1>
          <p className="mt-4">
            Students can only inspect their own academic profile. Contact your faculty advisor or coordinator if you believe this is an error.
          </p>
          <Link href="/dashboard/students" className="inline-link mt-4 inline-block">
            Return to your profile
          </Link>
        </main>
      );
    }
    throw err;
  }

  if (!profile) {
    notFound();
  }

  const { student, overallAttendance, subjects, upcomingSessions } = profile;
  const anyLacking = subjects.some((s) => s.lackingSignals.isLacking);

  return (
    <main id="main-content" tabIndex={-1} className="app-content">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <Link
          href="/dashboard/students"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-text-secondary hover:text-text-primary"
        >
          <ArrowLeft size={16} aria-hidden="true" />
          Back to student lookup
        </Link>
        {actor.role !== "STUDENT" && (
          <Link
            href={`/dashboard/sections/${encodeURIComponent(student.section.code)}`}
            className="inline-link text-sm"
          >
            Open Section {student.section.code} analytics →
          </Link>
        )}
      </div>

      <p className="eyebrow mb-2">
        {student.branch} · SECTION {student.section.code} · {actor.department.timezone}
      </p>
      <h1>
        {student.name}{" "}
        <span className="text-lg font-normal text-text-secondary">({student.regNo})</span>
      </h1>
      <p className="page-description">
        Academic status: <strong>{student.academicStatus.replace("_", " ")}</strong> · Home Block{" "}
        {student.section.homeBuildingCode ?? "CSE"} · {student.email}
      </p>

      {/* Top 3 KPI cards */}
      <div className="dashboard-stats mt-6">
        <section className="stat-card">
          <span className="stat-icon lavender">
            <GraduationCap size={20} aria-hidden="true" />
          </span>
          <p>CGPA &amp; Status</p>
          <div>
            <strong>{student.cgpa.toFixed(2)}</strong>
            <span className="stat-chip">{student.academicStatus}</span>
          </div>
          <small>
            Section avg CGPA:{" "}
            {student.section.avgCgpa !== null ? student.section.avgCgpa.toFixed(2) : "—"}
          </small>
        </section>

        <section className="stat-card">
          <span className="stat-icon lime">
            <Award size={20} aria-hidden="true" />
          </span>
          <p>Batch &amp; Section Ranks</p>
          <div>
            <strong>#{student.overallRank ?? "—"}</strong>
            <span className="stat-chip">of {student.totalDeptStudents}</span>
          </div>
          <small>
            Section {student.section.code} rank #{student.sectionRank ?? "—"} of{" "}
            {student.totalSectionStudents}
          </small>
        </section>

        <section className="stat-card">
          <span className="stat-icon peach">
            <Clock3 size={20} aria-hidden="true" />
          </span>
          <p>Overall Attendance</p>
          <div>
            <strong>{overallAttendance.attendancePct.toFixed(1)}%</strong>
            <span className="stat-chip">
              {overallAttendance.presentCount}/{overallAttendance.totalSessions}
            </span>
          </div>
          <small>
            {overallAttendance.meetsThreshold
              ? `Above 75% (can miss up to ${overallAttendance.safeSkipsRemaining})`
              : `Attend next ${overallAttendance.classesNeededFor75} consecutive class(es) to reach 75%`}
          </small>
        </section>
      </div>

      {/* Warning banner if any subject has lacking signals */}
      {anyLacking && (
        <section
          role="status"
          className="mt-6 rounded-panel border border-warning bg-warning-tint p-4 text-sm text-warning"
        >
          <p className="flex items-center gap-2 font-semibold">
            <AlertTriangle size={18} aria-hidden="true" />
            Early Warning: Attention needed in {subjects.filter((s) => s.lackingSignals.isLacking).length} subject(s)
          </p>
          <ul className="mt-2 grid gap-1 text-xs text-text-primary">
            {subjects
              .filter((s) => s.lackingSignals.isLacking)
              .map((s) => (
                <li key={s.courseId}>
                  <strong>{s.courseCode}:</strong> {s.lackingSignals.reasons.join(" · ")}
                </li>
              ))}
          </ul>
        </section>
      )}

      {/* Pure CSS/SVG Subject Attendance vs Weighted Score Comparison */}
      <section className="schedule-panel mt-6" aria-labelledby="subject-chart-heading">
        <p className="eyebrow">VISUAL PERFORMANCE &amp; ATTENDANCE</p>
        <h2 id="subject-chart-heading" className="text-lg font-semibold">
          Subject-Wise Attendance vs. Weighted Score (%)
        </h2>
        <p className="mt-1 text-xs text-text-secondary">
          Lime bars show attendance % (target 75%); lavender bars show weighted CA/Mid-Term score %.
        </p>

        <div
          className="mt-4 grid gap-4"
          role="img"
          aria-label={`Subject comparison for ${student.name}`}
          aria-describedby="subject-chart-table"
        >
          {subjects.map((sub) => (
            <div key={sub.courseId} className="grid gap-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold">
                  {sub.courseCode} · {sub.courseName}
                </span>
                <span className="text-text-secondary">
                  Att: <strong>{sub.attendance.attendancePct.toFixed(1)}%</strong> · Score:{" "}
                  <strong>
                    {sub.weightedScorePct !== null ? `${sub.weightedScorePct.toFixed(1)}%` : "—"}
                  </strong>
                </span>
              </div>
              <div className="grid gap-1">
                <div className="h-3 w-full overflow-hidden rounded-full bg-surface-subtle">
                  <div
                    className={`h-full rounded-full ${
                      sub.attendance.meetsThreshold ? "bg-lime" : "bg-danger"
                    }`}
                    style={{ width: `${Math.min(100, Math.max(4, sub.attendance.attendancePct))}%` }}
                  />
                </div>
                <div className="h-3 w-full overflow-hidden rounded-full bg-surface-subtle">
                  <div
                    className="h-full rounded-full bg-lavender"
                    style={{
                      width: `${Math.min(100, Math.max(4, sub.weightedScorePct ?? 0))}%`,
                    }}
                  />
                </div>
              </div>
            </div>
          ))}
        </div>

        <p id="subject-chart-table" className="sr-only">
          {subjects
            .map(
              (s) =>
                `${s.courseCode}: attendance ${s.attendance.attendancePct}%, weighted score ${s.weightedScorePct ?? "none"}%`
            )
            .join("; ")}
        </p>
      </section>

      {/* Subject-wise 75% Attendance Calculator & Assessments Breakdown */}
      <section className="schedule-panel mt-6" aria-labelledby="subject-breakdown-heading">
        <p className="eyebrow">SUBJECT BREAKDOWN &amp; 75% ATTENDANCE CALCULATOR</p>
        <h2 id="subject-breakdown-heading" className="text-lg font-semibold">
          Assessments &amp; Attendance Recovery Plan
        </h2>

        <div className="mt-4 grid gap-4 md:grid-cols-2">
          {subjects.map((sub) => {
            const caDelta =
              sub.ca1Pct !== null && sub.ca2Pct !== null
                ? Math.round((sub.ca2Pct - sub.ca1Pct) * 10) / 10
                : null;
            return (
              <article
                key={sub.courseId}
                className="rounded-control border border-border-subtle bg-surface-subtle p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h3 className="text-base font-semibold">
                      {sub.courseCode} · {sub.courseName}
                    </h3>
                    <p className="text-xs text-text-secondary">{sub.credits} credits</p>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                      sub.attendance.meetsThreshold
                        ? "bg-success-tint text-success"
                        : "bg-danger-tint text-danger"
                    }`}
                  >
                    {sub.attendance.meetsThreshold ? (
                      <CheckCircle2 size={12} aria-hidden="true" />
                    ) : (
                      <AlertTriangle size={12} aria-hidden="true" />
                    )}
                    {sub.attendance.attendancePct.toFixed(1)}% ({sub.attendance.presentCount}/
                    {sub.attendance.totalSessions})
                  </span>
                </div>

                {/* 75% Attendance Calculator output */}
                <p className="mt-2 rounded bg-canvas px-3 py-2 text-xs">
                  {sub.attendance.meetsThreshold ? (
                    <span>
                      On track: can miss up to{" "}
                      <strong>{sub.attendance.safeSkipsRemaining}</strong> more class(es) and stay ≥ 75%.
                    </span>
                  ) : (
                    <span className="font-medium text-danger">
                      Below 75%: attend next{" "}
                      <strong>{sub.attendance.classesNeededFor75}</strong> consecutive class(es) to reach 75%.
                    </span>
                  )}
                </p>

                {/* Assessments list */}
                <div className="mt-3 grid gap-1.5">
                  <div className="flex items-center justify-between text-xs text-text-secondary">
                    <span>Assessments</span>
                    {caDelta !== null && (
                      <span
                        className={
                          caDelta <= -18 ? "font-semibold text-danger" : "text-text-secondary"
                        }
                      >
                        CA-1 → CA-2: {caDelta > 0 ? `+${caDelta}%` : `${caDelta}%`}
                      </span>
                    )}
                  </div>
                  <ul className="grid gap-1 text-xs">
                    {sub.assessments.map((a) => (
                      <li
                        key={a.assessmentId}
                        className="flex items-center justify-between rounded bg-canvas px-2.5 py-1.5"
                      >
                        <span>
                          <strong>{a.title}</strong> ({a.syllabusUnit})
                        </span>
                        <span>
                          {a.marksObtained} / {a.maxMarks} ({a.pct.toFixed(1)}%)
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      {/* Upcoming Section Classes */}
      <section className="schedule-panel mt-6" aria-labelledby="student-upcoming-heading">
        <p className="eyebrow">SECTION {student.section.code} LIVE SCHEDULE</p>
        <h2 id="student-upcoming-heading" className="text-lg font-semibold">
          Upcoming Scheduled Sessions
        </h2>
        {upcomingSessions.length === 0 ? (
          <p className="mt-3 text-sm text-text-secondary">
            No upcoming sessions scheduled for Section {student.section.code}.
          </p>
        ) : (
          <ul className="mt-3 grid gap-2 sm:grid-cols-2">
            {upcomingSessions.map((u) => (
              <li
                key={u.id}
                className="rounded-control border border-border-subtle bg-surface-subtle px-3 py-2.5 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <strong>
                    {u.date} · {u.timeSlotLabel}
                  </strong>
                  <span className="small-tag">{u.status}</span>
                </div>
                <p className="mt-1 text-text-secondary">
                  {u.courseCode} ({u.courseName}) · Room <strong>{u.roomNumber}</strong> ·{" "}
                  {u.teacherName}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
