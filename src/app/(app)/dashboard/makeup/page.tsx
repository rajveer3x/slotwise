import { requirePageSession } from "@/server/auth/page-session";
import { CAMPUS_STAFF_ROLES } from "@/server/auth/campus-scope";
import { getMakeupWorkspaceData } from "@/server/services/makeup-scheduler";
import { MakeupWorkspace } from "@/features/scheduler/makeup-workspace";

export default async function FacultyMakeupPage({
  searchParams,
}: {
  searchParams: Promise<{ facultyId?: string | string[] }>;
}) {
  const actor = await requirePageSession();
  if (!CAMPUS_STAFF_ROLES.includes(actor.role)) {
    return (
      <main id="main-content" tabIndex={-1} className="app-content">
        <h1 className="text-2xl font-semibold">Access denied</h1>
        <p className="mt-4">
          Scheduling make-up classes requires a Faculty, Coordinator, Head of Department, or Administrator account.
        </p>
      </main>
    );
  }

  const raw = await searchParams;
  const facultyIdFilter = Array.isArray(raw.facultyId)
    ? raw.facultyId[0]
    : raw.facultyId;

  const data = await getMakeupWorkspaceData(actor.id, { facultyIdFilter });

  return (
    <main id="main-content" tabIndex={-1} className="app-content">
      <p className="eyebrow mb-2">
        {actor.department.name} · {actor.department.timezone}
      </p>
      <h1>Missed Class &amp; Future Make-up Scheduler</h1>
      <p className="page-description">
        Mark past or cancelled classes as missed and schedule zero-clash future make-up sessions when both you and the section are free, automatically notifying enrolled students.
      </p>

      <div className="mt-6">
        <MakeupWorkspace
          isOps={data.isOps}
          todayStr={data.todayStr}
          defaultFutureDate={data.defaultFutureDate}
          facultyList={data.facultyList}
          selectedFacultyId={data.selectedFacultyId}
          pastClasses={data.pastClasses}
          scheduledMakeups={data.scheduledMakeups}
        />
      </div>
    </main>
  );
}

