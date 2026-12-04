import "server-only";
import fs from "node:fs";
import path from "node:path";
import type { PrismaClient } from "../src/generated/prisma/client";
import {
  AcademicStatus,
  AssessmentType,
  AttendanceStatus,
  Role,
  RoomKind,
  SessionStatus,
  SessionType,
  TeachingType,
} from "../src/generated/prisma/enums";

interface SeedDataset {
  buildings: Array<{
    code: string;
    name: string;
    campusZone: string;
    floors: number;
    roomsPerFloor: number;
    totalRooms: number;
    totalCapacity: number;
    roomRange: string;
    latitude: number;
    longitude: number;
  }>;
  buildingDistances: Array<{
    from: string;
    to: string;
    m: number;
    min: number;
  }>;
  rooms: Array<{
    roomNumber: string;
    buildingCode: string;
    floor: number;
    type: "CLASSROOM" | "LECTURE_HALL" | "COMPUTER_LAB";
    capacity: number;
    hasProjector: boolean;
    hasSmartBoard: boolean;
    hasAC: boolean;
    isAccessible: boolean;
    isActive: boolean;
  }>;
  subjects: Array<{
    code: string;
    name: string;
    credits: number;
    defaultRoomType: "CLASSROOM" | "LECTURE_HALL" | "COMPUTER_LAB";
  }>;
  timeSlots: Array<{
    slotNumber: number;
    label: string;
  }>;
  faculty: Array<{
    employeeCode: string;
    name: string;
    designation: string;
    email: string;
    primarySubject: string;
    secondarySubjects: string[];
    homeBlock: string;
    maxDailyClasses: number;
    maxWeeklyClasses: number;
    weeklyClassesAssigned: number;
  }>;
  sections: Array<{
    code: string;
    semester: number;
    studentCount: number;
    homeBuildingCode: string;
    avgCgpa: number;
  }>;
  students: Array<{
    rank: number;
    regNo: string;
    name: string;
    section: string;
    rawSection?: string;
    sectionRank: number;
    cgpa: number;
  }>;
  timetable: Array<{
    day: number;
    slot: number;
    section: string;
    subject: string;
    type?: "LECTURE" | "LAB";
    teacher: string;
    room: string;
  }>;
}

const CSE_DEPT_ID = "cse";
const CSE_SEMESTER_ID = "cse-2026-autumn";

function deriveAcademicStatus(cgpa: number): AcademicStatus {
  if (cgpa >= 8.5) return AcademicStatus.HONORS;
  if (cgpa >= 6.0) return AcademicStatus.GOOD_STANDING;
  if (cgpa >= 4.0) return AcademicStatus.NEEDS_SUPPORT;
  return AcademicStatus.AT_RISK;
}

function deterministicHash(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function getLocalMondayOfCurrentWeek(): Date {
  // Compute current Monday in Asia/Kolkata (UTC+5:30) as a UTC midnight Date for @db.Date
  const now = new Date();
  const istMs = now.getTime() + 330 * 60 * 1000;
  const ist = new Date(istMs);
  const day = ist.getUTCDay(); // 0=Sun..6=Sat
  const diffToMon = day === 0 ? -6 : 1 - day;
  return new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate() + diffToMon));
}

function addDaysUtc(base: Date, days: number): Date {
  return new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate() + days));
}

async function chunkCreateMany<T>(
  items: T[],
  chunkSize: number,
  insertFn: (chunk: T[]) => Promise<unknown>
) {
  for (let i = 0; i < items.length; i += chunkSize) {
    await insertFn(items.slice(i, i + chunkSize));
  }
}

export async function seedCampusData(db: PrismaClient, passwordHash: string) {
  if (process.env.NODE_ENV === "production") {
    throw new Error("Campus seeding is disabled in production.");
  }

  const dataPath = path.join(process.cwd(), "prisma", "data", "campus_seed_data.json");
  if (!fs.existsSync(dataPath)) {
    throw new Error(`Missing dataset file at ${dataPath}`);
  }
  const dataset = JSON.parse(fs.readFileSync(dataPath, "utf8")) as SeedDataset;

  // 1. Department & Semester (upsert without touching existing Computing/Design rows)
  await db.department.upsert({
    where: { id: CSE_DEPT_ID },
    create: {
      id: CSE_DEPT_ID,
      name: "Computer Science & Engineering",
      timezone: "Asia/Kolkata",
    },
    update: {},
  });

  await db.semester.upsert({
    where: { id: CSE_SEMESTER_ID },
    create: {
      id: CSE_SEMESTER_ID,
      departmentId: CSE_DEPT_ID,
      code: "2026-AUTUMN",
      name: "Autumn 2026 · B.Tech CSE",
      startDate: "2026-08-03",
      endDate: "2026-12-31",
      active: true,
    },
    update: {},
  });

  // 2. Buildings (9) & BuildingDistances (72)
  await db.building.createMany({
    data: dataset.buildings.map((b) => ({
      departmentId: CSE_DEPT_ID,
      code: b.code,
      name: b.name,
      campusZone: b.campusZone,
      floors: b.floors,
      roomsPerFloor: b.roomsPerFloor,
      totalRooms: b.totalRooms,
      totalCapacity: b.totalCapacity,
      roomRange: b.roomRange,
      latitude: b.latitude,
      longitude: b.longitude,
    })),
    skipDuplicates: true,
  });

  const buildings = await db.building.findMany({
    where: { departmentId: CSE_DEPT_ID },
    select: { id: true, code: true },
  });
  const buildingByCode = new Map(buildings.map((b) => [b.code, b.id]));

  await db.buildingDistance.createMany({
    data: dataset.buildingDistances.map((d) => ({
      departmentId: CSE_DEPT_ID,
      fromBuildingId: buildingByCode.get(d.from)!,
      toBuildingId: buildingByCode.get(d.to)!,
      distanceMeters: d.m,
      walkingMinutes: d.min,
    })),
    skipDuplicates: true,
  });

  // 3. Rooms (480)
  await db.room.createMany({
    data: dataset.rooms.map((r) => ({
      departmentId: CSE_DEPT_ID,
      code: r.roomNumber,
      name: `Room ${r.roomNumber}`,
      roomNumber: r.roomNumber,
      buildingId: buildingByCode.get(r.buildingCode)!,
      floor: r.floor,
      type: r.type === "COMPUTER_LAB" ? TeachingType.LAB : TeachingType.THEORY,
      roomKind: r.type as RoomKind,
      capacity: r.capacity,
      hasProjector: r.hasProjector,
      hasSmartBoard: r.hasSmartBoard,
      hasAC: r.hasAC,
      isAccessible: r.isAccessible,
      isActive: r.isActive,
    })),
    skipDuplicates: true,
  });

  // 4. Subjects -> Course (6)
  await db.course.createMany({
    data: dataset.subjects.map((s) => ({
      departmentId: CSE_DEPT_ID,
      code: s.code,
      name: s.name,
      credits: s.credits,
      defaultRoomKind: s.defaultRoomType as RoomKind,
      type: s.defaultRoomType === "COMPUTER_LAB" ? TeachingType.LAB : TeachingType.THEORY,
      requiredContactMinutes: s.credits * 600,
    })),
    skipDuplicates: true,
  });

  // 5. TimeSlots (8 hourly slots 09:00 - 17:00)
  await db.timeSlot.createMany({
    data: dataset.timeSlots.map((t) => {
      const startMinute = 540 + (t.slotNumber - 1) * 60;
      return {
        departmentId: CSE_DEPT_ID,
        label: t.label,
        weekday: 1, // satisfies CHECK (weekday BETWEEN 1 AND 6)
        startMinute,
        endMinute: startMinute + 60,
        slotNumber: t.slotNumber,
      };
    }),
    skipDuplicates: true,
  });

  // 6. Demo Users (Admin, Coordinator, HoD, 100 Faculty, Demo Student)
  const demoUsersToEnsure: Array<{
    email: string;
    name: string;
    role: Role;
  }> = [
    { email: "admin@campus.edu", name: "Campus Admin", role: Role.ADMIN },
    { email: "coordinator@campus.edu", name: "CSE Timetable Coordinator", role: Role.COORDINATOR },
    { email: "hod@campus.edu", name: "CSE Head of Department", role: Role.HOD },
    { email: "12404352@student.campus.edu", name: "Pranay Kumar Gupta", role: Role.STUDENT },
    ...dataset.faculty.map((f) => ({
      email: f.email,
      name: f.name,
      role: Role.FACULTY,
    })),
  ];

  // Insert only missing emails so existing accounts/passwords are strictly preserved
  await db.user.createMany({
    data: demoUsersToEnsure.map((u) => ({
      email: u.email,
      name: u.name,
      role: u.role,
      departmentId: CSE_DEPT_ID,
      passwordHash,
      active: true,
    })),
    skipDuplicates: true,
  });

  const cseUsers = await db.user.findMany({
    where: {
      email: { in: demoUsersToEnsure.map((u) => u.email) },
    },
    select: { id: true, email: true, departmentId: true },
  });
  const userByEmail = new Map(cseUsers.map((u) => [u.email, u]));
  for (const u of cseUsers) {
    if (u.departmentId !== CSE_DEPT_ID) {
      throw new Error(
        `Conflict: user ${u.email} already exists in another department (${u.departmentId}). Seeding stopped without overwriting.`
      );
    }
  }

  // 7. Faculty (100) + Availability + Qualifications
  await db.faculty.createMany({
    data: dataset.faculty.map((f) => {
      const u = userByEmail.get(f.email)!;
      const maxMinutesPerDay = Math.max(60, f.maxDailyClasses * 60);
      const maxMinutesPerWeek = Math.max(maxMinutesPerDay, f.maxWeeklyClasses * 60);
      const targetMinutesPerWeek = Math.min(
        maxMinutesPerWeek,
        Math.max(60, f.weeklyClassesAssigned * 60)
      );
      return {
        departmentId: CSE_DEPT_ID,
        userId: u.id,
        employeeCode: f.employeeCode,
        designation: f.designation,
        homeBlock: f.homeBlock,
        maxDailyClasses: f.maxDailyClasses,
        maxWeeklyClasses: f.maxWeeklyClasses,
        weeklyClassesAssigned: f.weeklyClassesAssigned,
        targetMinutesPerWeek,
        maxMinutesPerDay,
        maxMinutesPerWeek,
      };
    }),
    skipDuplicates: true,
  });

  const facultyRows = await db.faculty.findMany({
    where: { departmentId: CSE_DEPT_ID, employeeCode: { not: null } },
    select: { id: true, employeeCode: true, weeklyClassesAssigned: true, homeBlock: true },
  });
  const facultyByCode = new Map(facultyRows.map((f) => [f.employeeCode!, f.id]));
  const facultyRowByCode = new Map(facultyRows.map((f) => [f.employeeCode!, f]));

  for (const f of dataset.faculty) {
    const existing = facultyRowByCode.get(f.employeeCode);
    if (
      existing &&
      (existing.weeklyClassesAssigned !== f.weeklyClassesAssigned ||
        existing.homeBlock !== f.homeBlock)
    ) {
      const maxMinutesPerDay = Math.max(60, f.maxDailyClasses * 60);
      const maxMinutesPerWeek = Math.max(maxMinutesPerDay, f.maxWeeklyClasses * 60);
      const targetMinutesPerWeek = Math.min(
        maxMinutesPerWeek,
        Math.max(60, f.weeklyClassesAssigned * 60)
      );
      await db.faculty.update({
        where: { id: existing.id },
        data: {
          homeBlock: f.homeBlock,
          maxDailyClasses: f.maxDailyClasses,
          maxWeeklyClasses: f.maxWeeklyClasses,
          weeklyClassesAssigned: f.weeklyClassesAssigned,
          targetMinutesPerWeek,
          maxMinutesPerDay,
          maxMinutesPerWeek,
        },
      });
    }
  }

  const courseRows = await db.course.findMany({
    where: { departmentId: CSE_DEPT_ID },
    select: { id: true, code: true },
  });
  const courseByCode = new Map(courseRows.map((c) => [c.code, c.id]));

  const availabilities: Array<{
    departmentId: string;
    facultyId: string;
    weekday: number;
    startMinute: number;
    endMinute: number;
  }> = [];
  const qualifications: Array<{
    departmentId: string;
    facultyId: string;
    courseId: string;
  }> = [];

  for (const f of dataset.faculty) {
    const fId = facultyByCode.get(f.employeeCode);
    if (!fId) continue;
    for (let weekday = 1; weekday <= 5; weekday++) {
      availabilities.push({
        departmentId: CSE_DEPT_ID,
        facultyId: fId,
        weekday,
        startMinute: 540,
        endMinute: 1020,
      });
    }
    const subCodes = new Set([f.primarySubject, ...f.secondarySubjects]);
    for (const sc of subCodes) {
      const cId = courseByCode.get(sc);
      if (cId) {
        qualifications.push({
          departmentId: CSE_DEPT_ID,
          facultyId: fId,
          courseId: cId,
        });
      }
    }
  }

  await db.facultyAvailability.createMany({ data: availabilities, skipDuplicates: true });
  await db.facultyQualification.createMany({ data: qualifications, skipDuplicates: true });

  // 8. Sections (71)
  await db.section.createMany({
    data: dataset.sections.map((s) => ({
      departmentId: CSE_DEPT_ID,
      semesterId: CSE_SEMESTER_ID,
      code: s.code,
      name: `Section ${s.code}`,
      strength: Math.max(1, s.studentCount),
      preferredPeriodsPerDay: 6,
      semesterNumber: s.semester,
      studentCount: s.studentCount,
      homeBuildingCode: s.homeBuildingCode,
      avgCgpa: s.avgCgpa,
    })),
    skipDuplicates: true,
  });

  const sectionRows = await db.section.findMany({
    where: { departmentId: CSE_DEPT_ID, semesterId: CSE_SEMESTER_ID },
    select: { id: true, code: true },
  });
  const sectionByCode = new Map(sectionRows.map((s) => [s.code, s.id]));

  // Link demo student user to K24CB SectionMembership
  const demoStudentUser = userByEmail.get("12404352@student.campus.edu");
  const k24cbId = sectionByCode.get("K24CB");
  if (demoStudentUser && k24cbId) {
    await db.sectionMembership.createMany({
      data: [
        {
          departmentId: CSE_DEPT_ID,
          sectionId: k24cbId,
          userId: demoStudentUser.id,
          isRepresentative: true,
        },
      ],
      skipDuplicates: true,
    });
  }

  // 9. Students (4,363)
  await chunkCreateMany(
    dataset.students.map((st) => ({
      departmentId: CSE_DEPT_ID,
      userId: st.regNo === "12404352" ? demoStudentUser?.id ?? null : null,
      regNo: st.regNo,
      name: st.name,
      email: `${st.regNo}@student.campus.edu`,
      branch: "B.Tech CSE",
      rawSection: st.rawSection ?? null,
      sectionId: sectionByCode.get(st.section)!,
      cgpa: st.cgpa,
      overallRank: st.rank,
      sectionRank: st.sectionRank,
      academicStatus: deriveAcademicStatus(st.cgpa),
    })),
    1000,
    (chunk) => db.student.createMany({ data: chunk, skipDuplicates: true })
  );

  // 10. Sync TimetableTemplates (1,436 in v3) cleanly without leaving stale v2 slots active
  const roomRows = await db.room.findMany({
    where: { departmentId: CSE_DEPT_ID, roomNumber: { not: null } },
    select: { id: true, roomNumber: true },
  });
  const roomByNumber = new Map(roomRows.map((r) => [r.roomNumber!, r.id]));

  const slotRows = await db.timeSlot.findMany({
    where: { departmentId: CSE_DEPT_ID, slotNumber: { not: null } },
    select: { id: true, slotNumber: true },
  });
  const slotByNumber = new Map(slotRows.map((t) => [t.slotNumber!, t.id]));

  const existingTemplates = await db.timetableTemplate.findMany({
    where: { departmentId: CSE_DEPT_ID },
    select: {
      id: true,
      day: true,
      slotNumber: true,
      timeSlotId: true,
      sectionId: true,
      courseId: true,
      teacherId: true,
      roomId: true,
      isActive: true,
    },
  });

  await db.timetableTemplate.updateMany({
    where: { departmentId: CSE_DEPT_ID, isActive: true },
    data: { isActive: false },
  });

  const existingTplByKey = new Map(
    existingTemplates.map((t) => [
      `${t.day}:${t.slotNumber}:${t.sectionId}:${t.courseId}`,
      t,
    ])
  );
  const sessionTypeByKey = new Map<string, SessionType>();
  const unchangedTplIds: string[] = [];
  const toUpdateTpls: Array<{
    id: string;
    timeSlotId: string;
    teacherId: string;
    roomId: string;
  }> = [];
  const toCreateTpls: Array<{
    departmentId: string;
    day: number;
    slotNumber: number;
    timeSlotId: string;
    sectionId: string;
    courseId: string;
    teacherId: string;
    roomId: string;
    isActive: boolean;
  }> = [];

  for (const t of dataset.timetable) {
    const timeSlotId = slotByNumber.get(t.slot)!;
    const sectionId = sectionByCode.get(t.section)!;
    const courseId = courseByCode.get(t.subject)!;
    const teacherId = facultyByCode.get(t.teacher)!;
    const roomId = roomByNumber.get(t.room)!;
    const key = `${t.day}:${t.slot}:${sectionId}:${courseId}`;

    sessionTypeByKey.set(
      key,
      t.type === "LAB" ? SessionType.PRACTICE_SESSION : SessionType.REGULAR_LECTURE
    );

    const existing = existingTplByKey.get(key);
    if (existing) {
      if (
        existing.timeSlotId === timeSlotId &&
        existing.teacherId === teacherId &&
        existing.roomId === roomId
      ) {
        unchangedTplIds.push(existing.id);
      } else {
        toUpdateTpls.push({ id: existing.id, timeSlotId, teacherId, roomId });
      }
    } else {
      toCreateTpls.push({
        departmentId: CSE_DEPT_ID,
        day: t.day,
        slotNumber: t.slot,
        timeSlotId,
        sectionId,
        courseId,
        teacherId,
        roomId,
        isActive: true,
      });
    }
  }

  for (let i = 0; i < unchangedTplIds.length; i += 500) {
    await db.timetableTemplate.updateMany({
      where: { id: { in: unchangedTplIds.slice(i, i + 500) } },
      data: { isActive: true },
    });
  }
  for (const item of toUpdateTpls) {
    await db.timetableTemplate.update({
      where: { id: item.id },
      data: {
        timeSlotId: item.timeSlotId,
        teacherId: item.teacherId,
        roomId: item.roomId,
        isActive: true,
      },
    });
  }
  await chunkCreateMany(toCreateTpls, 500, (chunk) =>
    db.timetableTemplate.createMany({ data: chunk, skipDuplicates: true })
  );

  // 11. Materialize ClassSession rows for current week AND next week (Mon-Fri)
  const templates = await db.timetableTemplate.findMany({
    where: { departmentId: CSE_DEPT_ID, isActive: true },
    select: {
      id: true,
      day: true,
      slotNumber: true,
      timeSlotId: true,
      sectionId: true,
      courseId: true,
      teacherId: true,
      roomId: true,
    },
  });

  const currentMonday = getLocalMondayOfCurrentWeek();
  // Cancel stale non-override active ClassSessions from currentMonday onward before re-materializing
  await db.classSession.updateMany({
    where: {
      departmentId: CSE_DEPT_ID,
      date: { gte: currentMonday },
      priority: { lt: 8 },
      status: {
        in: [
          SessionStatus.SCHEDULED,
          SessionStatus.IN_PROGRESS,
          SessionStatus.RESCHEDULED,
        ],
      },
    },
    data: { status: SessionStatus.CANCELLED },
  });

  const sessionPayloads: Array<{
    departmentId: string;
    templateId: string;
    date: Date;
    timeSlotId: string;
    sectionId: string;
    courseId: string;
    scheduledTeacherId: string;
    activeTeacherId: string;
    roomId: string;
    sessionType: SessionType;
    priority: number;
    status: SessionStatus;
  }> = [];

  for (const weekOffset of [0, 7]) {
    for (const tpl of templates) {
      const sessionDate = addDaysUtc(currentMonday, weekOffset + (tpl.day - 1));
      const key = `${tpl.day}:${tpl.slotNumber}:${tpl.sectionId}:${tpl.courseId}`;
      sessionPayloads.push({
        departmentId: CSE_DEPT_ID,
        templateId: tpl.id,
        date: sessionDate,
        timeSlotId: tpl.timeSlotId,
        sectionId: tpl.sectionId,
        courseId: tpl.courseId,
        scheduledTeacherId: tpl.teacherId,
        activeTeacherId: tpl.teacherId,
        roomId: tpl.roomId,
        sessionType: sessionTypeByKey.get(key) ?? SessionType.REGULAR_LECTURE,
        priority: 1,
        status: SessionStatus.SCHEDULED,
      });
    }
  }

  await chunkCreateMany(sessionPayloads, 1000, (chunk) =>
    db.classSession.createMany({ data: chunk, skipDuplicates: true })
  );

  // 12. Assessments, AssessmentScores & 12-Session AttendanceRecords
  const sectionCoursePairs = new Map<string, { sectionId: string; courseId: string }>();
  for (const tpl of templates) {
    sectionCoursePairs.set(`${tpl.sectionId}:${tpl.courseId}`, {
      sectionId: tpl.sectionId,
      courseId: tpl.courseId,
    });
  }

  const assessmentTemplates: Array<{
    title: string;
    type: AssessmentType;
    syllabusUnit: string;
    maxMarks: number;
    weightage: number;
    dayOffset: number;
  }> = [
    { title: "CA-1", type: AssessmentType.CA, syllabusUnit: "Unit 1-2", maxMarks: 30, weightage: 25, dayOffset: -28 },
    { title: "CA-2", type: AssessmentType.CA, syllabusUnit: "Unit 3-4", maxMarks: 30, weightage: 25, dayOffset: -14 },
    { title: "Mid-Term", type: AssessmentType.MID_TERM, syllabusUnit: "Unit 1-3", maxMarks: 50, weightage: 30, dayOffset: -7 },
    { title: "Practice Set", type: AssessmentType.PRACTICE_SESSION, syllabusUnit: "Lab & Coding", maxMarks: 20, weightage: 20, dayOffset: -3 },
  ];

  const assessmentRowsToCreate: Array<{
    departmentId: string;
    sectionId: string;
    courseId: string;
    title: string;
    type: AssessmentType;
    syllabusUnit: string;
    maxMarks: number;
    weightage: number;
    conductedDate: Date;
  }> = [];

  for (const pair of sectionCoursePairs.values()) {
    for (const at of assessmentTemplates) {
      assessmentRowsToCreate.push({
        departmentId: CSE_DEPT_ID,
        sectionId: pair.sectionId,
        courseId: pair.courseId,
        title: at.title,
        type: at.type,
        syllabusUnit: at.syllabusUnit,
        maxMarks: at.maxMarks,
        weightage: at.weightage,
        conductedDate: addDaysUtc(currentMonday, at.dayOffset),
      });
    }
  }

  await chunkCreateMany(assessmentRowsToCreate, 1000, (chunk) =>
    db.assessment.createMany({ data: chunk, skipDuplicates: true })
  );

  // Skip score/attendance generation if already populated
  const existingScoreCount = await db.assessmentScore.count({ where: { departmentId: CSE_DEPT_ID } });
  const existingAttendanceCount = await db.attendanceRecord.count({ where: { departmentId: CSE_DEPT_ID } });

  if (existingScoreCount === 0 || existingAttendanceCount === 0) {
    const allStudents = await db.student.findMany({
      where: { departmentId: CSE_DEPT_ID },
      select: { id: true, regNo: true, sectionId: true, cgpa: true },
    });

    const studentsBySection = new Map<string, typeof allStudents>();
    for (const st of allStudents) {
      const list = studentsBySection.get(st.sectionId) ?? [];
      list.push(st);
      studentsBySection.set(st.sectionId, list);
    }

    if (existingScoreCount === 0) {
      const allAssessments = await db.assessment.findMany({
        where: { departmentId: CSE_DEPT_ID },
        select: { id: true, sectionId: true, courseId: true, title: true, maxMarks: true },
      });

      const scoresBatch: Array<{
        departmentId: string;
        assessmentId: string;
        studentId: string;
        marksObtained: number;
      }> = [];

      for (const a of allAssessments) {
        const secStudents = studentsBySection.get(a.sectionId) ?? [];
        for (const st of secStudents) {
          const cgpaNum = Number(st.cgpa);
          const h = deterministicHash(`${st.regNo}:${a.courseId}`);
          const jitter = ((h % 13) - 6) * 1.1; // +/- ~6.6%
          let pct = clamp(cgpaNum * 9.2 + 5 + jitter, 15, 98);

          // ~10% of students experience a >= 18% CA-1 -> CA-2 velocity drop
          const hasDrop = h % 10 === 0;
          if (hasDrop && a.title === "CA-1") {
            pct = clamp(pct + 12, 55, 96);
          } else if (hasDrop && a.title === "CA-2") {
            pct = clamp(pct - 22, 12, 70);
          }

          const marksObtained = Math.round(((pct / 100) * a.maxMarks) * 10) / 10;
          scoresBatch.push({
            departmentId: CSE_DEPT_ID,
            assessmentId: a.id,
            studentId: st.id,
            marksObtained,
          });
        }
      }

      await chunkCreateMany(scoresBatch, 5000, (chunk) =>
        db.assessmentScore.createMany({ data: chunk, skipDuplicates: true })
      );
    }

    if (existingAttendanceCount === 0) {
      const attendanceBatch: Array<{
        departmentId: string;
        studentId: string;
        courseId: string;
        date: Date;
        status: AttendanceStatus;
      }> = [];

      // 12 historical sessions per student-subject
      const sessionDates = Array.from({ length: 12 }, (_, idx) =>
        addDaysUtc(currentMonday, -21 + idx * 2)
      );

      for (const pair of sectionCoursePairs.values()) {
        const secStudents = studentsBySection.get(pair.sectionId) ?? [];
        for (const st of secStudents) {
          const cgpaNum = Number(st.cgpa);
          const h = deterministicHash(`${st.regNo}:${pair.courseId}:att`);
          const lowAttendance = h % 7 === 0; // ~14.3% below 75%
          const targetPresent = lowAttendance
            ? 6 + (h % 3) // 6, 7, or 8 out of 12 (50% - 66.7% < 75%)
            : clamp(Math.round((cgpaNum >= 7 ? 10 : 9) + (h % 3)), 9, 12);

          for (let i = 0; i < 12; i++) {
            const isPresent = i < targetPresent;
            attendanceBatch.push({
              departmentId: CSE_DEPT_ID,
              studentId: st.id,
              courseId: pair.courseId,
              date: sessionDates[i],
              status: isPresent
                ? AttendanceStatus.PRESENT
                : i === 11 && h % 5 === 0
                ? AttendanceStatus.LATE
                : AttendanceStatus.ABSENT,
            });
          }
        }
      }

      await chunkCreateMany(attendanceBatch, 5000, (chunk) =>
        db.attendanceRecord.createMany({ data: chunk, skipDuplicates: true })
      );
    }
  }

  // Verify exact counts
  const counts = {
    buildings: await db.building.count({ where: { departmentId: CSE_DEPT_ID } }),
    buildingDistances: await db.buildingDistance.count({ where: { departmentId: CSE_DEPT_ID } }),
    rooms: await db.room.count({ where: { departmentId: CSE_DEPT_ID } }),
    subjects: await db.course.count({ where: { departmentId: CSE_DEPT_ID } }),
    timeSlots: await db.timeSlot.count({ where: { departmentId: CSE_DEPT_ID } }),
    faculty: await db.faculty.count({ where: { departmentId: CSE_DEPT_ID } }),
    sections: await db.section.count({ where: { departmentId: CSE_DEPT_ID } }),
    students: await db.student.count({ where: { departmentId: CSE_DEPT_ID } }),
    timetableTemplates: await db.timetableTemplate.count({
      where: { departmentId: CSE_DEPT_ID, isActive: true },
    }),
    classSessions: await db.classSession.count({
      where: {
        departmentId: CSE_DEPT_ID,
        status: {
          in: [
            SessionStatus.SCHEDULED,
            SessionStatus.IN_PROGRESS,
            SessionStatus.RESCHEDULED,
          ],
        },
      },
    }),
    assessments: await db.assessment.count({ where: { departmentId: CSE_DEPT_ID } }),
    assessmentScores: await db.assessmentScore.count({ where: { departmentId: CSE_DEPT_ID } }),
    attendanceRecords: await db.attendanceRecord.count({ where: { departmentId: CSE_DEPT_ID } }),
  };

  console.log("CampusFlow CSE Seed Counts:", JSON.stringify(counts));
  return counts;
}
