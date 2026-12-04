import Link from "next/link";
import { BookOpen } from "lucide-react";
import { PublicShell } from "@/components/public-shell";
import { getDb } from "@/server/db";

export const revalidate = 3600;

async function readCampusWeeklyAggregate() {
  try {
    const db = getDb();
    const [courses, slots, totalTemplates, groupedByCourse] = await Promise.all([
      db.course.findMany({
        where: { departmentId: "cse", archived: false },
        orderBy: { code: "asc" },
        select: { id: true, code: true, name: true, credits: true, defaultRoomKind: true },
      }),
      db.timeSlot.findMany({
        where: { departmentId: "cse", archived: false },
        orderBy: { slotNumber: "asc" },
        select: { id: true, slotNumber: true, label: true },
      }),
      db.timetableTemplate.count({
        where: { departmentId: "cse", isActive: true },
      }),
      db.timetableTemplate.groupBy({
        by: ["courseId"],
        where: { departmentId: "cse", isActive: true },
        _count: { id: true },
      }),
    ]);
    const countMap = new Map(groupedByCourse.map((g) => [g.courseId, g._count.id]));
    return {
      totalTemplates,
      slots,
      courses: courses.map((c) => ({
        ...c,
        weeklyClasses: countMap.get(c.id) ?? 0,
      })),
    };
  } catch {
    return { totalTemplates: 0, slots: [], courses: [] };
  }
}

export default async function PublicCampusTimetablePage() {
  const data = await readCampusWeeklyAggregate();

  return (
    <PublicShell>
      <main id="main-content" tabIndex={-1} className="mx-auto max-w-7xl px-5 py-8 md:px-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="eyebrow">ISR PUBLIC TIMETABLE OVERVIEW (REVALIDATE = 3600s)</p>
            <h1 className="mt-1 text-3xl font-semibold">CSE Weekly Teaching Load Summary</h1>
            <p className="mt-2 max-w-2xl text-sm text-text-secondary">
              Anonymized departmental distribution across {data.totalTemplates} active weekly timetable slots (no personal schedules or student data exposed). Sign in for section timetables.
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <Link href="/buildings" className="button button-secondary">
              Buildings directory
            </Link>
            <Link href="/login" className="button button-primary">
              Sign in for personal timetable
            </Link>
          </div>
        </div>

        <div className="mt-6 grid gap-6 lg:grid-cols-2">
          <section className="schedule-panel" aria-labelledby="isr-courses-heading">
            <h2 id="isr-courses-heading" className="text-lg font-semibold">
              CSE Core Subjects ({data.courses.length})
            </h2>
            <ul className="mt-4 grid gap-3">
              {data.courses.map((c) => (
                <li
                  key={c.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-border-subtle bg-surface-subtle p-3 text-sm"
                >
                  <div>
                    <strong className="flex items-center gap-1.5">
                      <BookOpen size={15} aria-hidden="true" />
                      {c.code} · {c.name}
                    </strong>
                    <span className="text-xs text-text-secondary">
                      {c.credits ?? 3} credits · {(c.defaultRoomKind ?? "CLASSROOM").replace("_", " ")}
                    </span>
                  </div>
                  <span className="rounded-full bg-primary-tint px-3 py-0.5 text-xs font-semibold text-info">
                    {c.weeklyClasses} weekly sessions
                  </span>
                </li>
              ))}
            </ul>
          </section>

          <section className="schedule-panel" aria-labelledby="isr-slots-heading">
            <h2 id="isr-slots-heading" className="text-lg font-semibold">
              Standard Hourly Academic Slots ({data.slots.length})
            </h2>
            <ul className="mt-4 grid gap-2 sm:grid-cols-2">
              {data.slots.map((s) => (
                <li
                  key={s.id}
                  className="rounded-control border border-border-subtle bg-surface-subtle px-3 py-2.5 text-xs"
                >
                  <strong>Slot {s.slotNumber ?? "—"}</strong>
                  <p className="text-text-secondary">{s.label} · Asia/Kolkata</p>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </main>
    </PublicShell>
  );
}
