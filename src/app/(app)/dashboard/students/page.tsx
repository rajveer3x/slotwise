import { requirePageSession } from "@/server/auth/page-session";
import { searchStudents } from "@/server/services/analytics";
import { StudentLookupPanel } from "@/features/analytics/student-lookup-panel";

export default async function StudentsDirectoryPage() {
  const actor = await requirePageSession();
  const data = await searchStudents(actor.id, "");

  return (
    <main id="main-content" tabIndex={-1} className="app-content">
      <p className="eyebrow mb-2">
        {actor.department.name} · {actor.department.timezone}
      </p>
      <h1>{data.isStudentView ? "My Academic Profile" : "Student Profile Lookup"}</h1>
      <p className="page-description">
        {data.isStudentView
          ? "Inspect your rank, CGPA, subject marks breakdown, and 75% attendance calculator."
          : "Look up any CSE student by registration number, name, or section to inspect ranks, CA velocity, and attendance standing."}
      </p>

      <div className="mt-6">
        <StudentLookupPanel
          initialStudents={data.students}
          isStudentView={data.isStudentView}
        />
      </div>
    </main>
  );
}
