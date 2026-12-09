import "server-only";
import { randomUUID } from "node:crypto";
import { addDays, weekOf } from "../src/domain/scheduling/timetable.js";
import { changeTimetable } from "../src/server/services/timetable.js";
import { importGeneration, runGeneration } from "../src/server/services/timetable-generation.js";

// Fictional identities and an authored teaching plan for the Computing demo.
const instructors = [
  ["faculty7", "Aarav Mehta", "Assistant professor"],
  ["faculty8", "Meera Sethi", "Associate professor"],
  ["faculty9", "Dev Joshi", "Assistant professor"],
  ["faculty10", "Ananya Rao", "Lecturer"],
  ["faculty11", "Kabir Nair", "Assistant professor"],
  ["faculty12", "Ishita Verma", "Lecturer"],
  ["faculty13", "Maya Batra", "Lab instructor"],
  ["faculty14", "Rohan Sinha", "Lab instructor"],
];
const courses = [
  { code: "CS201", name: "Operating systems", teachers: [0, 1] },
  { code: "CS202", name: "Computer networks", teachers: [2, 3] },
  { code: "CS203", name: "Web application development", teachers: [4, 5] },
  { code: "CS204", name: "Software engineering", teachers: [1, 4] },
  { code: "CS205", name: "Networks laboratory", teachers: [6, 7], lab: true },
  { code: "CS206", name: "Web development laboratory", teachers: [7, 6], lab: true },
];
const sections = [
  { number: 1, offerings: [2, 5] },
  { number: 2, offerings: [1, 4] },
  { number: 3, name: "Computing · Section 3", offerings: [0, 1, 2, 3, 4] },
  { number: 4, name: "Computing · Section 4", offerings: [0, 1, 2, 3, 5] },
  { number: 5, name: "Computing · Section 5", offerings: [0, 1, 2, 3, 5] },
  { number: 6, name: "Computing · Section 6", offerings: [0, 1, 2, 3, 4] },
];
const rooms = [
  ["C-201", "North Wing classroom", "THEORY", 48],
  ["C-203", "North Wing lecture room", "THEORY", 42],
  ["C-301", "Central Wing lecture room", "THEORY", 54],
  ["C-305", "Project seminar room", "THEORY", 30],
  ["L-204", "Networks laboratory", "LAB", 40],
  ["L-206", "Web development laboratory", "LAB", 42],
];
const givenNames = [
  "Aditi",
  "Advait",
  "Diya",
  "Eshan",
  "Gauri",
  "Ira",
  "Ishaan",
  "Kiara",
  "Neil",
  "Nisha",
  "Pranav",
  "Riya",
  "Samar",
  "Tara",
  "Varun",
  "Zoya",
];
const familyNames = [
  "Arora",
  "Basu",
  "Bedi",
  "Bose",
  "Chawla",
  "Desai",
  "Garg",
  "Iyer",
  "Kapoor",
  "Kohli",
  "Oberoi",
  "Pai",
  "Rana",
  "Sen",
];
const sectionSize = 36;
const draftRequestId = "8e7a3fdb-f56a-4ac5-a143-cfcebc81a2cc";

async function seedPresentationRecords(db, { departmentId, semesterId, passwordHash }) {
  const id = (key) => `${departmentId}-${key}`;
  const staff = instructors.map(([key, name, designation]) => ({ key, name, designation }));
  const studentRows = sections.flatMap(({ number }) => {
    const sectionId = id(`section-${number}`);
    return Array.from({ length: sectionSize }, (_, index) => {
      // The original S1 and S2 student logins already hold the first seats.
      if (number <= 2 && index === 0) return null;
      const seat = String(index + 1).padStart(2, "0");
      const key = `s${number}-${seat}`;
      const rosterIndex = (number - 1) * sectionSize + index;
      const given = givenNames[rosterIndex % givenNames.length];
      const family = familyNames[Math.floor(rosterIndex / givenNames.length)];
      return { key, name: `${given} ${family}`, sectionId, isRepresentative: index === 0 };
    }).filter(Boolean);
  });

  await db.$transaction(
    async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Department" WHERE id = ${departmentId} FOR UPDATE`;
      let created = 0;

      async function insertFixtures(model, records) {
        const result = await model.createMany({ data: records, skipDuplicates: true });
        const count = await model.count({
          where: { departmentId, id: { in: records.map((row) => row.id) } },
        });
        if (count !== records.length) {
          throw new Error(
            "A presentation fixture conflicts with an existing record. No demo additions were saved.",
          );
        }
        created += result.count;
      }

      function user({ key, name }, role) {
        return {
          id: id(key),
          email: `${key}@${departmentId}.slotwise.test`,
          name,
          departmentId,
          role,
          passwordHash,
        };
      }

      await insertFixtures(tx.user, [
        ...staff.map((person) => user(person, "FACULTY")),
        ...studentRows.map((person) => user(person, "STUDENT")),
      ]);
      await insertFixtures(
        tx.faculty,
        staff.map(({ key, designation }) => ({
          id: id(`${key}-profile`),
          departmentId,
          userId: id(key),
          designation,
          targetMinutesPerWeek: 720,
          maxMinutesPerDay: 240,
          maxMinutesPerWeek: 1080,
        })),
      );
      await insertFixtures(
        tx.facultyAvailability,
        staff.flatMap(({ key }, index) =>
          [1, 2, 3, 4, 5].map((weekday) => ({
            id: id(`${key}-availability-${weekday}`),
            departmentId,
            facultyId: id(`${key}-profile`),
            weekday,
            startMinute: weekday === (index % 5) + 1 ? 600 : 540,
            endMinute: 960,
          })),
        ),
      );
      await insertFixtures(
        tx.course,
        courses.map(({ code, name, lab }) => ({
          id: id(code),
          departmentId,
          code,
          name,
          type: lab ? "LAB" : "THEORY",
          requiredContactMinutes: lab ? 1440 : 2160,
        })),
      );
      await insertFixtures(
        tx.facultyQualification,
        courses.flatMap(({ code, teachers }) =>
          teachers.map((index) => ({
            id: id(`${code}-${staff[index].key}-qualification`),
            departmentId,
            courseId: id(code),
            facultyId: id(`${staff[index].key}-profile`),
          })),
        ),
      );
      await insertFixtures(
        tx.section,
        sections
          .filter(({ name }) => name)
          .map(({ number, name }) => ({
            id: id(`section-${number}`),
            departmentId,
            semesterId,
            code: `S${number}`,
            name,
            strength: sectionSize,
            preferredPeriodsPerDay: 5,
          })),
      );
      await insertFixtures(
        tx.sectionMembership,
        studentRows.map(({ key, sectionId, isRepresentative }) => ({
          id: id(`${key}-membership`),
          departmentId,
          sectionId,
          userId: id(key),
          isRepresentative,
        })),
      );
      await insertFixtures(
        tx.room,
        rooms.map(([code, name, type, capacity]) => ({
          id: id(`room-${code}`),
          departmentId,
          code,
          name,
          type,
          capacity,
        })),
      );
      await insertFixtures(
        tx.courseAllocation,
        sections.flatMap(({ number, offerings }) =>
          offerings.map((offering) => {
            const { code, lab, teachers } = courses[offering];
            const sectionId = id(`section-${number}`);
            return {
              id: `${sectionId}-${code}-allocation`,
              departmentId,
              semesterId,
              sectionId,
              courseId: id(code),
              facultyId: id(`${staff[teachers[number % teachers.length]].key}-profile`),
              weeklyPeriods: lab ? 2 : 3,
              requiredContactMinutes: lab ? 1440 : 2160,
            };
          }),
        ),
      );
      if (created) {
        await tx.semester.update({ where: { id: semesterId }, data: { scheduleRevision: { increment: 1 } } });
      }
    },
    { timeout: 30000 },
  );
}

export async function preparePresentationTimetable(db, { departmentId, semester, coordinator, today }) {
  const receipt = await db.mutationReceipt.findFirst({
    where: { id: draftRequestId, departmentId, actorId: coordinator.id },
    select: { result: true },
  });
  let draftId = receipt?.result?.draftId;
  const previousDraft = draftId
    ? await db.timetableVersion.findFirst({ where: { id: draftId, departmentId, semesterId: semester.id } })
    : null;
  if (draftId && !previousDraft) throw new Error("The saved presentation draft is unavailable.");
  if (previousDraft?.status === "PUBLISHED") return previousDraft.effectiveFrom;

  // Start after the original rehearsal week and any reviewed future recovery.
  const protectedClass = await db.classOccurrence.findFirst({
    where: {
      departmentId,
      localDate: { gt: today },
      OR: [{ resolved: true }, { leaveRequestId: { not: null } }],
      entry: { timetableVersion: { semesterId: semester.id } },
    },
    select: { localDate: true },
    orderBy: { localDate: "desc" },
  });
  const nextWeek = addDays(weekOf(today), 7);
  const recoveryBoundary = protectedClass ? addDays(weekOf(protectedClass.localDate), 7) : nextWeek;
  const effectiveFrom = nextWeek > recoveryBoundary ? nextWeek : recoveryBoundary;
  if (effectiveFrom > semester.endDate) {
    throw new Error("The demo term has no full future week for the expanded timetable.");
  }

  await seedPresentationRecords(db, {
    departmentId,
    semesterId: semester.id,
    passwordHash: coordinator.passwordHash,
  });
  const { scheduleRevision } = await db.semester.findUniqueOrThrow({
    where: { id: semester.id },
    select: { scheduleRevision: true },
  });
  if (
    previousDraft &&
    (previousDraft.version !== 1 ||
      previousDraft.baseScheduleRevision !== scheduleRevision ||
      previousDraft.effectiveFrom < effectiveFrom)
  ) {
    throw new Error("The saved presentation draft changed. Review and publish it in Timetable.");
  }
  if (!draftId) {
    const proposal = await runGeneration(coordinator.id, {
      semesterId: semester.id,
      expectedRevision: scheduleRevision,
      effectiveFrom,
      seed: 42,
    });
    if (!proposal.ok) throw new Error(proposal.message);
    if (!proposal.token || proposal.summary.placed !== proposal.summary.required) {
      throw new Error("The presentation timetable is incomplete. Review its allocations in Timetable.");
    }
    const imported = await importGeneration(coordinator.id, {
      requestId: draftRequestId,
      token: proposal.token,
    });
    if (!imported.ok || !imported.draftId) throw new Error(imported.message);
    draftId = imported.draftId;
  }
  const target = { semesterId: semester.id, draftId, expectedRevision: scheduleRevision, expectedVersion: 1 };
  const review = await changeTimetable(coordinator.id, {
    ...target,
    requestId: randomUUID(),
    operation: "preview",
  });
  if (!review.ok || !review.preview) throw new Error(review.message);
  const published = await changeTimetable(coordinator.id, {
    ...target,
    requestId: randomUUID(),
    operation: "publish",
    previewFingerprint: review.preview.fingerprint,
  });
  if (!published.ok) throw new Error(published.message);
  console.log(`Expanded presentation timetable: ${published.message}`);
  return review.preview.effectiveFrom;
}
