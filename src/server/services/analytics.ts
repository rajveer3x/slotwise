import "server-only";
import { revalidatePath } from "next/cache";
import { AcademicStatus, AttendanceStatus, SessionStatus } from "@/generated/prisma/enums";
import { getDb } from "@/server/db";
import { AccessError } from "@/server/auth/session";
import {
  assertStudentAccess,
  CAMPUS_OPS_ROLES,
  CAMPUS_STAFF_ROLES,
} from "@/server/auth/campus-scope";
import {
  computeAttendanceRecovery,
  detectLackingSignals,
  type AttendanceRecovery,
  type LackingSignalResult,
} from "@/domain/analytics/student-metrics";
import {
  defaultIstDateString,
  formatUtcDateOnly,
  parseIsoDateOnly,
} from "@/server/services/rooms";
import {
  bulkMarksUploadSchema,
  markAttendanceSchema,
} from "@/features/analytics/schema";

const ACTIVE_SESSION_STATUSES: SessionStatus[] = [
  SessionStatus.SCHEDULED,
  SessionStatus.IN_PROGRESS,
  SessionStatus.RESCHEDULED,
];

function safeRevalidateAnalytics(sectionCode?: string) {
  try {
    revalidatePath("/dashboard/students");
    if (sectionCode) {
      revalidatePath(`/dashboard/sections/${encodeURIComponent(sectionCode)}`);
    }
  } catch {
    // Skip outside Next.js request context (e.g. integration tests).
  }
}

async function resolveActiveUser(actorId: string | null) {
  if (!actorId) throw new AccessError("UNAUTHORIZED");
  const user = await getDb().user.findUnique({
    where: { id: actorId },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      active: true,
      departmentId: true,
      department: { select: { name: true, timezone: true } },
    },
  });
  if (!user?.active) throw new AccessError("UNAUTHORIZED");
  return user;
}

async function assertFacultyCourseSectionAccess(
  actor: { id: string; role: string; departmentId: string },
  sectionId: string,
  courseId: string
) {
  if (CAMPUS_OPS_ROLES.includes(actor.role as never)) return;
  if (actor.role !== "FACULTY") throw new AccessError("FORBIDDEN");

  const db = getDb();
  const faculty = await db.faculty.findUnique({
    where: { userId: actor.id },
    select: { id: true, departmentId: true },
  });
  if (!faculty || faculty.departmentId !== actor.departmentId) {
    throw new AccessError("FORBIDDEN");
  }

  const [tplMatch, sessionMatch] = await Promise.all([
    db.timetableTemplate.findFirst({
      where: {
        departmentId: actor.departmentId,
        sectionId,
        courseId,
        teacherId: faculty.id,
        isActive: true,
      },
      select: { id: true },
    }),
    db.classSession.findFirst({
      where: {
        departmentId: actor.departmentId,
        sectionId,
        courseId,
        OR: [{ scheduledTeacherId: faculty.id }, { activeTeacherId: faculty.id }],
      },
      select: { id: true },
    }),
  ]);

  if (!tplMatch && !sessionMatch) {
    throw new AccessError("FORBIDDEN");
  }
}

export interface StudentSummaryCard {
  id: string;
  regNo: string;
  name: string;
  email: string;
  sectionCode: string;
  cgpa: number;
  overallRank: number | null;
  sectionRank: number | null;
  academicStatus: AcademicStatus;
}

export async function searchStudents(actorId: string | null, rawQuery: string) {
  const actor = await resolveActiveUser(actorId);
  const db = getDb();
  const q = rawQuery.trim().slice(0, 80);

  if (actor.role === "STUDENT") {
    const own = await db.student.findMany({
      where: { departmentId: actor.departmentId, userId: actor.id },
      take: 1,
      include: { section: { select: { code: true } } },
    });
    return {
      isStudentView: true,
      students: own.map((s) => ({
        id: s.id,
        regNo: s.regNo,
        name: s.name,
        email: s.email,
        sectionCode: s.section.code,
        cgpa: Number(s.cgpa),
        overallRank: s.overallRank,
        sectionRank: s.sectionRank,
        academicStatus: s.academicStatus,
      })),
    };
  }

  const students = await db.student.findMany({
    where: {
      departmentId: actor.departmentId,
      ...(q
        ? {
            OR: [
              { regNo: { contains: q, mode: "insensitive" } },
              { name: { contains: q, mode: "insensitive" } },
              { section: { code: { startsWith: q, mode: "insensitive" } } },
            ],
          }
        : {}),
    },
    orderBy: [{ overallRank: "asc" }, { regNo: "asc" }],
    take: 25,
    include: { section: { select: { code: true } } },
  });

  return {
    isStudentView: false,
    students: students.map((s) => ({
      id: s.id,
      regNo: s.regNo,
      name: s.name,
      email: s.email,
      sectionCode: s.section.code,
      cgpa: Number(s.cgpa),
      overallRank: s.overallRank,
      sectionRank: s.sectionRank,
      academicStatus: s.academicStatus,
    })),
  };
}

export interface StudentSubjectAnalytics {
  courseId: string;
  courseCode: string;
  courseName: string;
  credits: number;
  attendance: AttendanceRecovery;
  weightedScorePct: number | null;
  ca1Pct: number | null;
  ca2Pct: number | null;
  assessments: Array<{
    assessmentId: string;
    title: string;
    type: string;
    syllabusUnit: string;
    maxMarks: number;
    weightage: number;
    marksObtained: number;
    pct: number;
    conductedDate: string;
  }>;
  lackingSignals: LackingSignalResult;
}

export async function getStudentProfileByRegNo(actorId: string | null, regNo: string) {
  const actor = await resolveActiveUser(actorId);
  const db = getDb();

  const student = await db.student.findFirst({
    where: {
      departmentId: actor.departmentId,
      regNo: decodeURIComponent(regNo).trim(),
    },
    include: {
      section: {
        select: {
          id: true,
          code: true,
          name: true,
          studentCount: true,
          homeBuildingCode: true,
          avgCgpa: true,
        },
      },
    },
  });

  if (!student) return null;
  assertStudentAccess(actor, student);

  const [totalDeptStudents, totalSectionStudents, scores, attendanceRows, upcomingSessions] =
    await Promise.all([
      db.student.count({ where: { departmentId: actor.departmentId } }),
      db.student.count({
        where: { departmentId: actor.departmentId, sectionId: student.sectionId },
      }),
      db.assessmentScore.findMany({
        where: { departmentId: actor.departmentId, studentId: student.id },
        include: {
          assessment: {
            include: {
              course: { select: { id: true, code: true, name: true, credits: true } },
            },
          },
        },
        orderBy: { assessment: { conductedDate: "asc" } },
      }),
      db.attendanceRecord.findMany({
        where: { departmentId: actor.departmentId, studentId: student.id },
        include: { course: { select: { id: true, code: true, name: true, credits: true } } },
        orderBy: { date: "asc" },
      }),
      db.classSession.findMany({
        where: {
          departmentId: actor.departmentId,
          sectionId: student.sectionId,
          status: { in: ACTIVE_SESSION_STATUSES },
          date: { gte: parseIsoDateOnly(defaultIstDateString()) },
        },
        orderBy: [{ date: "asc" }, { timeSlot: { slotNumber: "asc" } }],
        take: 8,
        select: {
          id: true,
          date: true,
          sessionType: true,
          status: true,
          timeSlot: { select: { label: true } },
          course: { select: { code: true, name: true } },
          room: { select: { roomNumber: true, code: true } },
          activeTeacher: { select: { user: { select: { name: true } } } },
        },
      }),
    ]);

  const courseMap = new Map<
    string,
    {
      courseId: string;
      courseCode: string;
      courseName: string;
      credits: number;
      presentOrLate: number;
      totalAtt: number;
      assessments: StudentSubjectAnalytics["assessments"];
    }
  >();

  for (const sc of scores) {
    const c = sc.assessment.course;
    const entry = courseMap.get(c.id) ?? {
      courseId: c.id,
      courseCode: c.code,
      courseName: c.name,
      credits: c.credits ?? 3,
      presentOrLate: 0,
      totalAtt: 0,
      assessments: [],
    };
    const marks = Number(sc.marksObtained);
    const maxM = sc.assessment.maxMarks || 1;
    entry.assessments.push({
      assessmentId: sc.assessment.id,
      title: sc.assessment.title,
      type: sc.assessment.type,
      syllabusUnit: sc.assessment.syllabusUnit,
      maxMarks: sc.assessment.maxMarks,
      weightage: sc.assessment.weightage,
      marksObtained: marks,
      pct: Math.round((marks / maxM) * 1000) / 10,
      conductedDate: formatUtcDateOnly(sc.assessment.conductedDate),
    });
    courseMap.set(c.id, entry);
  }

  for (const att of attendanceRows) {
    const c = att.course;
    const entry = courseMap.get(c.id) ?? {
      courseId: c.id,
      courseCode: c.code,
      courseName: c.name,
      credits: c.credits ?? 3,
      presentOrLate: 0,
      totalAtt: 0,
      assessments: [],
    };
    entry.totalAtt += 1;
    if (att.status === AttendanceStatus.PRESENT || att.status === AttendanceStatus.LATE) {
      entry.presentOrLate += 1;
    }
    courseMap.set(c.id, entry);
  }

  const cgpaNum = Number(student.cgpa);
  const subjects: StudentSubjectAnalytics[] = Array.from(courseMap.values())
    .sort((a, b) => a.courseCode.localeCompare(b.courseCode))
    .map((entry) => {
      const attendance = computeAttendanceRecovery(entry.presentOrLate, entry.totalAtt);
      let weightedSum = 0;
      let totalWeight = 0;
      let ca1Pct: number | null = null;
      let ca2Pct: number | null = null;

      for (const a of entry.assessments) {
        weightedSum += a.pct * a.weightage;
        totalWeight += a.weightage;
        if (a.title === "CA-1") ca1Pct = a.pct;
        if (a.title === "CA-2") ca2Pct = a.pct;
      }

      const weightedScorePct =
        totalWeight > 0 ? Math.round((weightedSum / totalWeight) * 10) / 10 : null;

      const lackingSignals = detectLackingSignals({
        attendancePct: attendance.attendancePct,
        overallScorePct: weightedScorePct,
        ca1Pct,
        ca2Pct,
        cgpa: cgpaNum,
      });

      return {
        courseId: entry.courseId,
        courseCode: entry.courseCode,
        courseName: entry.courseName,
        credits: entry.credits,
        attendance,
        weightedScorePct,
        ca1Pct,
        ca2Pct,
        assessments: entry.assessments,
        lackingSignals,
      };
    });

  const overallPresent = subjects.reduce((acc, s) => acc + s.attendance.presentCount, 0);
  const overallAttTotal = subjects.reduce((acc, s) => acc + s.attendance.totalSessions, 0);
  const overallAttendance = computeAttendanceRecovery(overallPresent, overallAttTotal);

  return {
    student: {
      id: student.id,
      regNo: student.regNo,
      name: student.name,
      email: student.email,
      branch: student.branch,
      rawSection: student.rawSection,
      cgpa: cgpaNum,
      overallRank: student.overallRank,
      sectionRank: student.sectionRank,
      academicStatus: student.academicStatus,
      totalDeptStudents,
      totalSectionStudents,
      section: {
        id: student.section.id,
        code: student.section.code,
        homeBuildingCode: student.section.homeBuildingCode,
        avgCgpa: student.section.avgCgpa ? Number(student.section.avgCgpa) : null,
      },
    },
    overallAttendance,
    subjects,
    upcomingSessions: upcomingSessions.map((u) => ({
      id: u.id,
      date: formatUtcDateOnly(u.date),
      timeSlotLabel: u.timeSlot.label,
      courseCode: u.course.code,
      courseName: u.course.name,
      roomNumber: u.room.roomNumber ?? u.room.code,
      teacherName: u.activeTeacher.user.name,
      sessionType: u.sessionType,
      status: u.status,
    })),
  };
}

export async function listSectionsForStaff(actorId: string | null) {
  const actor = await resolveActiveUser(actorId);
  if (!CAMPUS_STAFF_ROLES.includes(actor.role)) {
    throw new AccessError("FORBIDDEN");
  }

  const db = getDb();
  const [sections, myFaculty] = await Promise.all([
    db.section.findMany({
      where: { departmentId: actor.departmentId, archived: false },
      orderBy: { code: "asc" },
      select: {
        id: true,
        code: true,
        name: true,
        strength: true,
        studentCount: true,
        semesterNumber: true,
        homeBuildingCode: true,
        avgCgpa: true,
      },
    }),
    actor.role === "FACULTY"
      ? db.faculty.findUnique({
          where: { userId: actor.id },
          select: { id: true },
        })
      : Promise.resolve(null),
  ]);

  let assignedSectionIds = new Set<string>();
  if (myFaculty) {
    const tpls = await db.timetableTemplate.findMany({
      where: { departmentId: actor.departmentId, teacherId: myFaculty.id, isActive: true },
      select: { sectionId: true },
      distinct: ["sectionId"],
    });
    assignedSectionIds = new Set(tpls.map((t) => t.sectionId));
  }

  return sections.map((s) => ({
    id: s.id,
    code: s.code,
    name: s.name,
    studentCount: s.studentCount ?? s.strength,
    semesterNumber: s.semesterNumber,
    homeBuildingCode: s.homeBuildingCode,
    avgCgpa: s.avgCgpa ? Number(s.avgCgpa) : null,
    isAssignedToMe: assignedSectionIds.has(s.id),
  }));
}

export interface SectionStudentAnalyticsRow {
  studentId: string;
  regNo: string;
  name: string;
  cgpa: number;
  overallRank: number | null;
  denseRank: number;
  academicStatus: AcademicStatus;
  avgScorePct: number | null;
  ca1Pct: number | null;
  ca2Pct: number | null;
  presentSessions: number;
  totalSessions: number;
  attendancePct: number;
  lackingSignals: LackingSignalResult;
  todayStatus: AttendanceStatus | null;
}

export async function getSectionAnalytics(
  actorId: string | null,
  sectionCode: string,
  selectedCourseId?: string,
  selectedDateStr?: string
) {
  const actor = await resolveActiveUser(actorId);
  if (!CAMPUS_STAFF_ROLES.includes(actor.role)) {
    throw new AccessError("FORBIDDEN");
  }

  const db = getDb();
  const decodedCode = decodeURIComponent(sectionCode).trim();
  const section = await db.section.findFirst({
    where: { departmentId: actor.departmentId, code: decodedCode, archived: false },
    select: {
      id: true,
      code: true,
      name: true,
      strength: true,
      studentCount: true,
      semesterNumber: true,
      homeBuildingCode: true,
      avgCgpa: true,
    },
  });
  if (!section) return null;

  const targetDate =
    selectedDateStr && /^\d{4}-\d{2}-\d{2}$/.test(selectedDateStr)
      ? selectedDateStr
      : defaultIstDateString();
  const targetDateObj = parseIsoDateOnly(targetDate);

  // Courses & Assessments taught in this section
  const [templates, assessments, facultyProfile] = await Promise.all([
    db.timetableTemplate.findMany({
      where: { departmentId: actor.departmentId, sectionId: section.id, isActive: true },
      select: {
        courseId: true,
        teacherId: true,
        course: { select: { id: true, code: true, name: true } },
      },
    }),
    db.assessment.findMany({
      where: { departmentId: actor.departmentId, sectionId: section.id },
      orderBy: [{ course: { code: "asc" } }, { conductedDate: "asc" }],
      select: {
        id: true,
        courseId: true,
        title: true,
        type: true,
        maxMarks: true,
        weightage: true,
        syllabusUnit: true,
        course: { select: { code: true } },
      },
    }),
    actor.role === "FACULTY"
      ? db.faculty.findUnique({ where: { userId: actor.id }, select: { id: true } })
      : Promise.resolve(null),
  ]);

  const courseMap = new Map<string, { id: string; code: string; name: string; teacherTaughtByMe: boolean }>();
  for (const t of templates) {
    const existing = courseMap.get(t.course.id);
    const taughtByMe = facultyProfile ? t.teacherId === facultyProfile.id : true;
    courseMap.set(t.course.id, {
      id: t.course.id,
      code: t.course.code,
      name: t.course.name,
      teacherTaughtByMe: (existing?.teacherTaughtByMe ?? false) || taughtByMe,
    });
  }
  const courses = Array.from(courseMap.values()).sort((a, b) => a.code.localeCompare(b.code));
  const activeCourseId =
    (selectedCourseId && courses.some((c) => c.id === selectedCourseId)
      ? selectedCourseId
      : courses.find((c) => c.teacherTaughtByMe)?.id ?? courses[0]?.id) ?? "";

  type RawRankedRow = {
    studentId: string;
    regNo: string;
    name: string;
    cgpa: string;
    overallRank: number | null;
    denseRank: number;
    academicStatus: AcademicStatus;
    avgScorePct: number | null;
    ca1Pct: number | null;
    ca2Pct: number | null;
    presentSessions: number;
    totalSessions: number;
  };

  // Single SQL aggregation using PostgreSQL DENSE_RANK() window function
  const rankedRows = await db.$queryRaw<RawRankedRow[]>`
    WITH score_agg AS (
      SELECT
        sc."studentId",
        AVG((sc."marksObtained"::float / NULLIF(a."maxMarks", 0)::float) * 100.0) AS "avgScorePct",
        AVG(CASE WHEN a.title = 'CA-1' THEN (sc."marksObtained"::float / NULLIF(a."maxMarks", 0)::float) * 100.0 END) AS "ca1Pct",
        AVG(CASE WHEN a.title = 'CA-2' THEN (sc."marksObtained"::float / NULLIF(a."maxMarks", 0)::float) * 100.0 END) AS "ca2Pct"
      FROM "AssessmentScore" sc
      JOIN "Assessment" a ON a.id = sc."assessmentId"
      WHERE sc."departmentId" = ${actor.departmentId}
        AND a."sectionId" = ${section.id}
      GROUP BY sc."studentId"
    ),
    att_agg AS (
      SELECT
        ar."studentId",
        SUM(CASE WHEN ar.status IN ('PRESENT'::"AttendanceStatus", 'LATE'::"AttendanceStatus") THEN 1 ELSE 0 END)::int AS "presentSessions",
        COUNT(*)::int AS "totalSessions"
      FROM "AttendanceRecord" ar
      WHERE ar."departmentId" = ${actor.departmentId}
        AND (${activeCourseId} = '' OR ar."courseId" = ${activeCourseId})
      GROUP BY ar."studentId"
    )
    SELECT
      st.id AS "studentId",
      st."regNo" AS "regNo",
      st.name AS name,
      st.cgpa::text AS cgpa,
      st."overallRank" AS "overallRank",
      DENSE_RANK() OVER (ORDER BY st.cgpa DESC, COALESCE(sa."avgScorePct", 0) DESC)::int AS "denseRank",
      st."academicStatus" AS "academicStatus",
      sa."avgScorePct" AS "avgScorePct",
      sa."ca1Pct" AS "ca1Pct",
      sa."ca2Pct" AS "ca2Pct",
      COALESCE(aa."presentSessions", 0)::int AS "presentSessions",
      COALESCE(aa."totalSessions", 0)::int AS "totalSessions"
    FROM "Student" st
    LEFT JOIN score_agg sa ON sa."studentId" = st.id
    LEFT JOIN att_agg aa ON aa."studentId" = st.id
    WHERE st."departmentId" = ${actor.departmentId}
      AND st."sectionId" = ${section.id}
    ORDER BY "denseRank" ASC, st."regNo" ASC
  `;

  const dayAttendance =
    activeCourseId
      ? await db.attendanceRecord.findMany({
          where: {
            departmentId: actor.departmentId,
            courseId: activeCourseId,
            date: targetDateObj,
            student: { sectionId: section.id },
          },
          select: { studentId: true, status: true },
        })
      : [];
  const todayStatusByStudent = new Map(dayAttendance.map((d) => [d.studentId, d.status]));

  const students: SectionStudentAnalyticsRow[] = rankedRows.map((r) => {
    const cgpa = Number(r.cgpa);
    const avgScorePct = r.avgScorePct !== null ? Math.round(Number(r.avgScorePct) * 10) / 10 : null;
    const ca1Pct = r.ca1Pct !== null ? Math.round(Number(r.ca1Pct) * 10) / 10 : null;
    const ca2Pct = r.ca2Pct !== null ? Math.round(Number(r.ca2Pct) * 10) / 10 : null;
    const recovery = computeAttendanceRecovery(r.presentSessions, r.totalSessions);
    const lackingSignals = detectLackingSignals({
      attendancePct: recovery.attendancePct,
      overallScorePct: avgScorePct,
      ca1Pct,
      ca2Pct,
      cgpa,
    });

    return {
      studentId: r.studentId,
      regNo: r.regNo,
      name: r.name,
      cgpa,
      overallRank: r.overallRank,
      denseRank: r.denseRank,
      academicStatus: r.academicStatus,
      avgScorePct,
      ca1Pct,
      ca2Pct,
      presentSessions: r.presentSessions,
      totalSessions: r.totalSessions,
      attendancePct: recovery.attendancePct,
      lackingSignals,
      todayStatus: todayStatusByStudent.get(r.studentId) ?? null,
    };
  });

  const lackingQueue = students
    .filter((s) => s.lackingSignals.isLacking)
    .sort((a, b) => {
      if (a.lackingSignals.severity !== b.lackingSignals.severity) {
        return a.lackingSignals.severity === "CRITICAL" ? -1 : 1;
      }
      return a.attendancePct - b.attendancePct;
    });

  const canModifyActiveCourse =
    CAMPUS_OPS_ROLES.includes(actor.role) ||
    Boolean(courses.find((c) => c.id === activeCourseId)?.teacherTaughtByMe);

  // CGPA distribution buckets for pure CSS/SVG chart
  const buckets = [
    { label: "9.0 – 10.0", count: students.filter((s) => s.cgpa >= 9).length },
    { label: "7.5 – 8.99", count: students.filter((s) => s.cgpa >= 7.5 && s.cgpa < 9).length },
    { label: "6.0 – 7.49", count: students.filter((s) => s.cgpa >= 6 && s.cgpa < 7.5).length },
    { label: "< 6.0", count: students.filter((s) => s.cgpa < 6).length },
  ];

  return {
    section: {
      id: section.id,
      code: section.code,
      name: section.name,
      studentCount: students.length,
      semesterNumber: section.semesterNumber,
      homeBuildingCode: section.homeBuildingCode,
      avgCgpa: section.avgCgpa ? Number(section.avgCgpa) : null,
    },
    targetDate,
    activeCourseId,
    canModifyActiveCourse,
    courses,
    assessments: assessments.map((a) => ({
      id: a.id,
      courseId: a.courseId,
      courseCode: a.course.code,
      title: a.title,
      type: a.type,
      maxMarks: a.maxMarks,
      weightage: a.weightage,
      syllabusUnit: a.syllabusUnit,
    })),
    students,
    lackingQueue,
    cgpaBuckets: buckets,
  };
}

export type AttendanceMutationResult =
  | { ok: true; studentId: string; status: AttendanceStatus; message: string }
  | { ok: false; code: "UNAUTHORIZED" | "FORBIDDEN" | "VALIDATION_ERROR" | "NOT_FOUND"; message: string };

export async function markStudentAttendance(
  actorId: string | null,
  rawInput: unknown
): Promise<AttendanceMutationResult> {
  let actor;
  try {
    actor = await resolveActiveUser(actorId);
  } catch {
    return { ok: false, code: "UNAUTHORIZED", message: "Authentication required." };
  }

  if (!CAMPUS_STAFF_ROLES.includes(actor.role)) {
    return { ok: false, code: "FORBIDDEN", message: "Staff access required to mark attendance." };
  }

  const parsed = markAttendanceSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      code: "VALIDATION_ERROR",
      message: parsed.error.issues[0]?.message ?? "Invalid attendance input.",
    };
  }
  const input = parsed.data;
  const dateObj = parseIsoDateOnly(input.date);

  const db = getDb();
  const student = await db.student.findFirst({
    where: { id: input.studentId, departmentId: actor.departmentId },
    select: { id: true, regNo: true, name: true, sectionId: true },
  });
  if (!student) {
    return { ok: false, code: "NOT_FOUND", message: "Student record not found." };
  }

  try {
    await assertFacultyCourseSectionAccess(actor, student.sectionId, input.courseId);
  } catch {
    return {
      ok: false,
      code: "FORBIDDEN",
      message: "You are only authorized to mark attendance for courses/sections you teach.",
    };
  }

  await db.attendanceRecord.upsert({
    where: {
      studentId_courseId_date: {
        studentId: student.id,
        courseId: input.courseId,
        date: dateObj,
      },
    },
    create: {
      departmentId: actor.departmentId,
      studentId: student.id,
      courseId: input.courseId,
      date: dateObj,
      status: input.status,
    },
    update: {
      status: input.status,
    },
  });

  safeRevalidateAnalytics(input.sectionCode);
  return {
    ok: true,
    studentId: student.id,
    status: input.status,
    message: `Marked ${student.name} (${student.regNo}) as ${input.status} on ${input.date}.`,
  };
}

export type BulkMarksResult =
  | { ok: true; updatedCount: number; message: string }
  | { ok: false; code: "UNAUTHORIZED" | "FORBIDDEN" | "VALIDATION_ERROR" | "NOT_FOUND"; message: string };

export async function uploadBulkAssessmentMarks(
  actorId: string | null,
  rawInput: unknown
): Promise<BulkMarksResult> {
  let actor;
  try {
    actor = await resolveActiveUser(actorId);
  } catch {
    return { ok: false, code: "UNAUTHORIZED", message: "Authentication required." };
  }

  if (!CAMPUS_STAFF_ROLES.includes(actor.role)) {
    return { ok: false, code: "FORBIDDEN", message: "Staff access required to upload marks." };
  }

  const parsed = bulkMarksUploadSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      code: "VALIDATION_ERROR",
      message: parsed.error.issues[0]?.message ?? "Invalid CSV marks payload.",
    };
  }
  const input = parsed.data;
  const db = getDb();

  const assessment = await db.assessment.findFirst({
    where: { id: input.assessmentId, departmentId: actor.departmentId },
    select: {
      id: true,
      sectionId: true,
      courseId: true,
      title: true,
      maxMarks: true,
      section: { select: { code: true } },
    },
  });
  if (!assessment) {
    return { ok: false, code: "NOT_FOUND", message: "Selected assessment was not found." };
  }

  try {
    await assertFacultyCourseSectionAccess(actor, assessment.sectionId, assessment.courseId);
  } catch {
    return {
      ok: false,
      code: "FORBIDDEN",
      message: "You are only authorized to upload marks for courses/sections you teach.",
    };
  }

  // Validate marks range (0..maxMarks) and resolve section students atomically
  for (const row of input.rows) {
    if (row.marksObtained > assessment.maxMarks) {
      return {
        ok: false,
        code: "VALIDATION_ERROR",
        message: `Marks for ${row.regNo} (${row.marksObtained}) exceed ${assessment.title} maxMarks (${assessment.maxMarks}).`,
      };
    }
  }

  const sectionStudents = await db.student.findMany({
    where: {
      departmentId: actor.departmentId,
      sectionId: assessment.sectionId,
      regNo: { in: input.rows.map((r) => r.regNo) },
    },
    select: { id: true, regNo: true },
  });
  const studentIdByReg = new Map(sectionStudents.map((s) => [s.regNo, s.id]));

  const missingRegs = input.rows.filter((r) => !studentIdByReg.has(r.regNo)).map((r) => r.regNo);
  if (missingRegs.length > 0) {
    return {
      ok: false,
      code: "VALIDATION_ERROR",
      message: `RegNo(s) not enrolled in section ${assessment.section.code}: ${missingRegs.slice(0, 5).join(", ")}.`,
    };
  }

  // Deduplicate by regNo keeping last row, then upsert inside a single transaction sequentially
  const deduped = new Map<string, number>();
  for (const row of input.rows) {
    deduped.set(studentIdByReg.get(row.regNo)!, Math.round(row.marksObtained * 100) / 100);
  }

  await db.$transaction(async (tx) => {
    for (const [studentId, marksObtained] of deduped.entries()) {
      await tx.assessmentScore.upsert({
        where: {
          assessmentId_studentId: {
            assessmentId: assessment.id,
            studentId,
          },
        },
        create: {
          departmentId: actor.departmentId,
          assessmentId: assessment.id,
          studentId,
          marksObtained,
        },
        update: {
          marksObtained,
        },
      });
    }
  });

  safeRevalidateAnalytics(assessment.section.code);
  return {
    ok: true,
    updatedCount: deduped.size,
    message: `Uploaded ${deduped.size} student mark${deduped.size === 1 ? "" : "s"} for ${assessment.title} (${assessment.section.code}).`,
  };
}
