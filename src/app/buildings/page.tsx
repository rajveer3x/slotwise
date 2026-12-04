import Link from "next/link";
import { Building2, MapPin } from "lucide-react";
import { PublicShell } from "@/components/public-shell";
import { getDb } from "@/server/db";

export const revalidate = 3600;

async function readPublicBuildings() {
  try {
    const db = getDb();
    const [buildings, distances] = await Promise.all([
      db.building.findMany({
        where: { departmentId: "cse" },
        orderBy: { code: "asc" },
        select: {
          id: true,
          code: true,
          name: true,
          campusZone: true,
          floors: true,
          roomsPerFloor: true,
          totalRooms: true,
          totalCapacity: true,
          roomRange: true,
        },
      }),
      db.buildingDistance.findMany({
        where: { departmentId: "cse" },
        orderBy: [{ fromBuilding: { code: "asc" } }, { walkingMinutes: "asc" }],
        select: {
          walkingMinutes: true,
          distanceMeters: true,
          fromBuilding: { select: { code: true } },
          toBuilding: { select: { code: true } },
        },
      }),
    ]);
    return { buildings, distances };
  } catch {
    return { buildings: [], distances: [] };
  }
}

export default async function BuildingsDirectoryPage() {
  const { buildings, distances } = await readPublicBuildings();

  const nearestByFrom = new Map<string, Array<{ to: string; m: number; min: number }>>();
  for (const d of distances) {
    const arr = nearestByFrom.get(d.fromBuilding.code) ?? [];
    if (arr.length < 3) {
      arr.push({ to: d.toBuilding.code, m: d.distanceMeters, min: d.walkingMinutes });
      nearestByFrom.set(d.fromBuilding.code, arr);
    }
  }

  return (
    <PublicShell>
      <main id="main-content" tabIndex={-1} className="mx-auto max-w-7xl px-5 py-8 md:px-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="eyebrow">STATIC CAMPUS INFRASTRUCTURE DIRECTORY (ISR 3600s)</p>
            <h1 className="mt-1 text-3xl font-semibold">CSE Academic Buildings &amp; Walking Graph</h1>
            <p className="mt-2 max-w-2xl text-sm text-text-secondary">
              Public campus block metadata across 9 CSE blocks (480 active classrooms, lecture halls, and computer labs). Sign in to check real-time slot occupancy.
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <Link href="/campus-timetable" className="button button-secondary">
              Weekly summary
            </Link>
            <Link href="/login" className="button button-primary">
              Sign in for live rooms
            </Link>
          </div>
        </div>

        {buildings.length === 0 ? (
          <section className="schedule-panel mt-6">
            <p className="text-sm text-text-secondary">
              Building directory populates automatically once the database is seeded.
            </p>
          </section>
        ) : (
          <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {buildings.map((b) => {
              const nearest = nearestByFrom.get(b.code) ?? [];
              return (
                <section key={b.id} className="schedule-panel">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="eyebrow">{b.campusZone}</p>
                      <h2 className="mt-1 flex items-center gap-2 text-xl font-semibold">
                        <Building2 size={18} aria-hidden="true" />
                        Block {b.code}
                      </h2>
                      <p className="text-xs text-text-secondary">{b.name}</p>
                    </div>
                    <span className="rounded-full bg-lime px-2.5 py-0.5 text-xs font-semibold text-charcoal">
                      {b.totalRooms} rooms
                    </span>
                  </div>

                  <dl className="mt-4 grid grid-cols-2 gap-2 text-xs">
                    <div className="rounded bg-surface-subtle p-2">
                      <dt className="text-text-secondary">Floors</dt>
                      <dd className="font-semibold">{b.floors}</dd>
                    </div>
                    <div className="rounded bg-surface-subtle p-2">
                      <dt className="text-text-secondary">Total Seats</dt>
                      <dd className="font-semibold">{b.totalCapacity}</dd>
                    </div>
                    <div className="col-span-2 rounded bg-surface-subtle p-2">
                      <dt className="text-text-secondary">Room Range</dt>
                      <dd className="font-semibold">{b.roomRange}</dd>
                    </div>
                  </dl>

                  {nearest.length > 0 && (
                    <div className="mt-3 border-t border-border-subtle pt-3 text-xs">
                      <p className="font-semibold text-text-secondary">Closest blocks</p>
                      <ul className="mt-1 grid gap-1">
                        {nearest.map((n) => (
                          <li key={n.to} className="flex items-center justify-between text-text-secondary">
                            <span className="inline-flex items-center gap-1">
                              <MapPin size={11} aria-hidden="true" />
                              Block {n.to}
                            </span>
                            <span>
                              {n.m}m · {n.min} min walk
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </section>
              );
            })}
          </div>
        )}
      </main>
    </PublicShell>
  );
}
