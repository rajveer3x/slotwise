import { requirePageSession } from "@/server/auth/page-session";
import { CAMPUS_OPS_ROLES } from "@/server/auth/campus-scope";
import { defaultIstDateString } from "@/server/services/rooms";
import { getOverrideSimulatorData } from "@/lib/scheduler/clashResolver";
import { OverrideSimulatorWorkspace } from "@/features/scheduler/override-simulator-workspace";

function firstStr(val: string | string[] | undefined): string | undefined {
  return Array.isArray(val) ? val[0] : val;
}

export default async function ExamOverridesPage({
  searchParams,
}: {
  searchParams: Promise<{ date?: string | string[] }>;
}) {
  const actor = await requirePageSession();
  if (!CAMPUS_OPS_ROLES.includes(actor.role)) {
    return (
      <main id="main-content" tabIndex={-1} className="app-content">
        <h1 className="text-2xl font-semibold">Access denied</h1>
        <p className="mt-4">
          Exam overrides and clash resolution require an Administrator, Coordinator, or Head of Department account.
        </p>
      </main>
    );
  }

  const raw = await searchParams;
  const dateParam = firstStr(raw.date);
  const targetDate =
    dateParam && /^\d{4}-\d{2}-\d{2}$/.test(dateParam)
      ? dateParam
      : defaultIstDateString();

  const initialData = await getOverrideSimulatorData(actor.departmentId, targetDate);

  return (
    <main id="main-content" tabIndex={-1} className="app-content">
      <p className="eyebrow mb-2">
        {actor.department.name} · {actor.department.timezone}
      </p>
      <h1>Exam Override &amp; Zero-Clash Engine</h1>
      <p className="page-description">
        Simulate end-moment examination or emergency overrides. Displaced regular lectures automatically relocate to the nearest empty compliant room inside a Serializable PostgreSQL transaction.
      </p>

      <div className="mt-6">
        <OverrideSimulatorWorkspace initialData={initialData} />
      </div>
    </main>
  );
}
