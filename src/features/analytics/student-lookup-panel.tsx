"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Search, UserCheck } from "lucide-react";
import { Input } from "@/components/ui/input";
import type { StudentSummaryCard } from "@/server/services/analytics";

export function StudentLookupPanel({
  initialStudents,
  isStudentView,
}: {
  initialStudents: StudentSummaryCard[];
  isStudentView: boolean;
}) {
  const [query, setQuery] = useState("");
  const [students, setStudents] = useState<StudentSummaryCard[]>(initialStudents);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isStudentView) return;
    const trimmed = query.trim();
    if (trimmed === "") return;

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch(`/api/students?q=${encodeURIComponent(trimmed)}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        const data = await res.json();
        if (!res.ok || !data.ok) {
          setError(data.message ?? "Could not search students.");
          return;
        }
        setStudents(data.students ?? []);
      } catch (err) {
        if ((err as { name?: string }).name === "AbortError") return;
        setError("Network error while searching students.");
      } finally {
        setLoading(false);
      }
    }, 250);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, isStudentView]);

  return (
    <div className="grid gap-6">
      {!isStudentView && (
        <section className="schedule-panel" aria-labelledby="student-search-heading">
          <p className="eyebrow">INSTANT DIRECTORY · 4,363 STUDENTS</p>
          <h2 id="student-search-heading" className="text-lg font-semibold">
            Search by Registration No, Name, or Section
          </h2>
          <div className="mt-3 grid gap-2 sm:max-w-lg">
            <label htmlFor="student-search-input" className="sr-only">
              Search student by registration number, name, or section
            </label>
            <div className="relative">
              <Input
                id="student-search-input"
                type="search"
                value={query}
                onChange={(e) => {
                  const val = e.target.value;
                  setQuery(val);
                  if (val.trim() === "") {
                    setStudents(initialStudents);
                    setError(null);
                  }
                }}
                placeholder="Try 12404352, K24CB, or student name…"
                className="pl-10"
              />
              <Search
                size={16}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text-secondary"
                aria-hidden="true"
              />
            </div>
            <p className="text-xs text-text-secondary" role="status">
              {loading
                ? "Searching student records…"
                : query.trim()
                ? `Showing ${students.length} matching result(s).`
                : "Showing Top 25 students by overall batch rank. Type to filter all 4,363 records."}
            </p>
          </div>
          {error && (
            <p role="alert" className="mt-2 text-sm text-danger">
              {error}
            </p>
          )}
        </section>
      )}

      <section className="schedule-panel" aria-labelledby="student-results-heading">
        <div className="flex items-center justify-between gap-2">
          <h2 id="student-results-heading" className="text-lg font-semibold">
            {isStudentView ? "Your Linked Academic Record" : "Student Results"}
          </h2>
          <span className="small-tag">{students.length} shown</span>
        </div>

        {students.length === 0 ? (
          <p className="mt-4 text-sm text-text-secondary">
            No student matched your query. Try a registration number like <code>12404352</code> or section code <code>K24CB</code>.
          </p>
        ) : (
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {students.map((st) => (
              <Link
                key={st.id}
                href={`/dashboard/students/${encodeURIComponent(st.regNo)}`}
                className="group flex flex-col justify-between rounded-control border border-border-subtle bg-surface-subtle p-4 transition-colors hover:border-primary hover:bg-canvas"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <strong className="text-base text-text-primary group-hover:underline">
                        {st.name}
                      </strong>
                      <p className="text-xs text-text-secondary">
                        RegNo: <strong>{st.regNo}</strong> · Section{" "}
                        <strong>{st.sectionCode}</strong>
                      </p>
                    </div>
                    <span className="rounded-full bg-primary-tint px-2.5 py-0.5 text-[11px] font-semibold text-info">
                      #{st.overallRank ?? "—"}
                    </span>
                  </div>
                </div>

                <div className="mt-3 flex items-center justify-between border-t border-border-subtle pt-2.5 text-xs">
                  <span>
                    CGPA: <strong>{st.cgpa.toFixed(2)}</strong> · Sec #{st.sectionRank ?? "—"}
                  </span>
                  <span className="inline-flex items-center gap-1 font-medium text-success">
                    <UserCheck size={12} aria-hidden="true" />
                    {st.academicStatus.replace("_", " ")}
                  </span>
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
