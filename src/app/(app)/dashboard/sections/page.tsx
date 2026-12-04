import Link from "next/link";
import { Building2, Users } from "lucide-react";
import { requirePageSession } from "@/server/auth/page-session";
import { listSectionsForStaff } from "@/server/services/analytics";

export default async function SectionsDirectoryPage() {
  const actor = await requirePageSession();
  if (actor.role === "STUDENT") {
    return (
      <main id="main-content" tabIndex={-1} className="app-content">
        <h1 className="text-2xl font-semibold">Access denied</h1>
        <p className="mt-4">
          Section performance analytics and attendance tools are restricted to faculty and coordinators.
        </p>
      </main>
    );
  }

  const sections = await listSectionsForStaff(actor.id);
  const mySections = sections.filter((s) => s.isAssignedToMe);

  return (
    <main id="main-content" tabIndex={-1} className="app-content">
      <p className="eyebrow mb-2">
        {actor.department.name} · {actor.department.timezone}
      </p>
      <h1>Section Performance &amp; Attendance</h1>
      <p className="page-description">
        Inspect PostgreSQL <code>DENSE_RANK()</code> class leaderboards, identify students lacking behind (&lt;75% attendance or ≥18% CA-1→CA-2 drop), mark optimistic attendance, and upload CSV marks.
      </p>

      {actor.role === "FACULTY" && mySections.length > 0 && (
        <section className="schedule-panel mt-6" aria-labelledby="assigned-sections-heading">
          <p className="eyebrow">YOUR ASSIGNED SECTIONS</p>
          <h2 id="assigned-sections-heading" className="text-lg font-semibold">
            Sections You Teach ({mySections.length})
          </h2>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {mySections.map((sec) => (
              <Link
                key={sec.id}
                href={`/dashboard/sections/${encodeURIComponent(sec.code)}`}
                className="group rounded-control border border-primary/40 bg-primary-tint/50 p-4 transition-colors hover:border-primary hover:bg-primary-tint"
              >
                <div className="flex items-center justify-between">
                  <strong className="text-base text-info group-hover:underline">
                    {sec.code}
                  </strong>
                  <span className="rounded-full bg-canvas px-2 py-0.5 text-xs font-semibold text-text-primary">
                    {sec.studentCount} students
                  </span>
                </div>
                <p className="mt-2 text-xs text-text-secondary">
                  Avg CGPA: <strong>{sec.avgCgpa?.toFixed(2) ?? "—"}</strong> · Block{" "}
                  {sec.homeBuildingCode ?? "CSE"}
                </p>
              </Link>
            ))}
          </div>
        </section>
      )}

      <section className="schedule-panel mt-6" aria-labelledby="all-sections-heading">
        <p className="eyebrow">DEPARTMENT COHORTS</p>
        <h2 id="all-sections-heading" className="text-lg font-semibold">
          All Sections ({sections.length})
        </h2>

        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {sections.map((sec) => (
            <Link
              key={sec.id}
              href={`/dashboard/sections/${encodeURIComponent(sec.code)}`}
              className="group flex flex-col justify-between rounded-control border border-border-subtle bg-surface-subtle p-4 transition-colors hover:border-primary hover:bg-canvas"
            >
              <div className="flex items-center justify-between gap-2">
                <strong className="text-base group-hover:underline">{sec.code}</strong>
                <span className="inline-flex items-center gap-1 rounded-full bg-canvas px-2.5 py-0.5 text-xs font-medium text-text-secondary">
                  <Users size={12} aria-hidden="true" />
                  {sec.studentCount}
                </span>
              </div>
              <div className="mt-2 flex items-center justify-between text-xs text-text-secondary">
                <span>Avg CGPA: {sec.avgCgpa?.toFixed(2) ?? "—"}</span>
                <span className="inline-flex items-center gap-1">
                  <Building2 size={12} aria-hidden="true" />
                  Block {sec.homeBuildingCode ?? "—"}
                </span>
              </div>
            </Link>
          ))}
        </div>
      </section>
    </main>
  );
}
