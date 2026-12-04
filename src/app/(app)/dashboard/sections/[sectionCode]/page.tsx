import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { requirePageSession } from "@/server/auth/page-session";
import { getSectionAnalytics } from "@/server/services/analytics";
import { SectionAnalyticsWorkspace } from "@/features/analytics/section-analytics-workspace";

function firstStr(val: string | string[] | undefined): string | undefined {
  return Array.isArray(val) ? val[0] : val;
}

export default async function SectionAnalyticsPage({
  params,
  searchParams,
}: {
  params: Promise<{ sectionCode: string }>;
  searchParams: Promise<{ courseId?: string | string[]; date?: string | string[] }>;
}) {
  const actor = await requirePageSession();
  if (actor.role === "STUDENT") {
    return (
      <main id="main-content" tabIndex={-1} className="app-content">
        <h1 className="text-2xl font-semibold">Access denied</h1>
        <p className="mt-4">
          Section analytics and grading tools require a faculty or coordinator account.
        </p>
      </main>
    );
  }

  const { sectionCode } = await params;
  const raw = await searchParams;
  const courseId = firstStr(raw.courseId);
  const dateParam = firstStr(raw.date);

  const data = await getSectionAnalytics(actor.id, sectionCode, courseId, dateParam);
  if (!data) {
    notFound();
  }

  return (
    <main id="main-content" tabIndex={-1} className="app-content">
      <div className="mb-4">
        <Link
          href="/dashboard/sections"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-text-secondary hover:text-text-primary"
        >
          <ArrowLeft size={16} aria-hidden="true" />
          Back to all sections
        </Link>
      </div>

      <p className="eyebrow mb-2">
        {actor.department.name} · SECTION {data.section.code} · {actor.department.timezone}
      </p>
      <h1>Section {data.section.code} Analytics</h1>
      <p className="page-description">
        PostgreSQL <code>DENSE_RANK()</code> cohort ranking, early intervention queue, instant optimistic attendance, and atomic CSV marks upload.
      </p>

      <div className="mt-6">
        <SectionAnalyticsWorkspace
          section={data.section}
          targetDate={data.targetDate}
          activeCourseId={data.activeCourseId}
          canModifyActiveCourse={data.canModifyActiveCourse}
          courses={data.courses}
          assessments={data.assessments}
          students={data.students}
          lackingQueue={data.lackingQueue}
          cgpaBuckets={data.cgpaBuckets}
        />
      </div>
    </main>
  );
}
