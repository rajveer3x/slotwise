import { requirePageSession } from "@/server/auth/page-session";
import { defaultIstDateString } from "@/server/services/rooms";
import {
  getAdminTimetableConsoleData,
  TIMETABLE_PUBLISH_ROLES,
} from "@/server/services/timetable-publisher";
import { TimetablePublisherWorkspace } from "@/features/scheduler/timetable-publisher-workspace";

export default async function AdminTimetableImportPage() {
  const actor = await requirePageSession();
  if (!TIMETABLE_PUBLISH_ROLES.includes(actor.role)) {
    return (
      <main id="main-content" tabIndex={-1} className="app-content">
        <h1 className="text-2xl font-semibold">Access denied</h1>
        <p className="mt-4">
          Publishing or replacing the campus timetable requires an Administrator or Coordinator account.
        </p>
      </main>
    );
  }

  const data = await getAdminTimetableConsoleData(actor.departmentId);

  return (
    <main id="main-content" tabIndex={-1} className="app-content">
      <p className="eyebrow mb-2">
        {actor.department.name} · {actor.department.timezone}
      </p>
      <h1>Campus Timetable JSON Publisher</h1>
      <p className="page-description">
        Upload or paste a CampusFlow timetable JSON to validate clashes, shifts, break slots, and reserved buffer rooms, then publish the new schedule for everyone in one atomic transaction.
      </p>

      <div className="mt-6">
        <TimetablePublisherWorkspace
          initialSummary={data.summary}
          initialRows={data.rows}
          recentPublishes={data.recentPublishes}
          defaultEffectiveDate={defaultIstDateString()}
        />
      </div>
    </main>
  );
}
