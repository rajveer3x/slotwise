import Link from "next/link";
import { ArrowUpRight, ShieldAlert } from "lucide-react";
import { getDb } from "@/server/db";
import { requirePageSession } from "@/server/auth/page-session";

export default async function DashboardLeaveQueueSlot() {
  const actor = await requirePageSession();
  const db = getDb();

  if (actor.role === "STUDENT") {
    const linked = await db.student.findFirst({
      where: { departmentId: actor.departmentId, userId: actor.id },
      select: { regNo: true, cgpa: true, academicStatus: true },
    });
    if (!linked) return null;
    return (
      <section className="schedule-panel" aria-labelledby="parallel-student-card">
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="eyebrow">STUDENT SNAPSHOT</p>
            <h2 id="parallel-student-card" className="text-lg font-semibold">
              RegNo {linked.regNo} · CGPA {Number(linked.cgpa).toFixed(2)}
            </h2>
          </div>
          <Link
            href={`/dashboard/students/${encodeURIComponent(linked.regNo)}`}
            className="button button-secondary"
          >
            My Profile
            <ArrowUpRight size={15} aria-hidden="true" />
          </Link>
        </div>
        <p className="mt-2 text-xs text-text-secondary">
          Status: {linked.academicStatus.replace("_", " ")} · Open your profile for the 75% attendance calculator.
        </p>
      </section>
    );
  }

  const [pendingLeaveCount, recentReallocs] = await Promise.all([
    db.leaveRequest.count({
      where: { departmentId: actor.departmentId, status: "SUBMITTED" },
    }),
    db.reallocationLog.findMany({
      where: { departmentId: actor.departmentId },
      orderBy: { createdAt: "desc" },
      take: 3,
      select: {
        id: true,
        action: true,
        aiReasoning: true,
        newRoom: { select: { roomNumber: true, code: true } },
      },
    }),
  ]);

  return (
    <section className="schedule-panel" aria-labelledby="parallel-leave-queue">
      <div className="flex items-center justify-between gap-2">
        <div>
          <p className="eyebrow">OPERATIONS &amp; REALLOCATION QUEUE</p>
          <h2 id="parallel-leave-queue" className="flex items-center gap-2 text-lg font-semibold">
            <ShieldAlert size={18} aria-hidden="true" />
            {pendingLeaveCount} pending leave · {recentReallocs.length} recent moves
          </h2>
        </div>
        <Link
          href={
            ["ADMIN", "COORDINATOR", "HOD"].includes(actor.role)
              ? "/dashboard/admin/overrides"
              : "/leave"
          }
          className="button button-secondary"
        >
          {["ADMIN", "COORDINATOR", "HOD"].includes(actor.role)
            ? "Overrides"
            : "Leave"}
          <ArrowUpRight size={15} aria-hidden="true" />
        </Link>
      </div>
      {recentReallocs.length === 0 ? (
        <p className="mt-2 text-xs text-text-secondary">
          No room reallocations recorded yet for {actor.department.name}.
        </p>
      ) : (
        <ul className="mt-3 grid gap-2">
          {recentReallocs.map((r) => (
            <li
              key={r.id}
              className="rounded-control border border-border-subtle bg-surface-subtle px-3 py-2 text-xs"
            >
              <strong>{r.action}</strong> →{" "}
              {r.newRoom ? `Room ${r.newRoom.roomNumber ?? r.newRoom.code}` : "—"}
              {r.aiReasoning && (
                <p className="mt-0.5 truncate text-text-secondary">{r.aiReasoning}</p>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
