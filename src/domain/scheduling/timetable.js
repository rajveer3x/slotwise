export const days = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
export function clockTime(n) {
  return `${Math.floor(n / 60)
    .toString()
    .padStart(2, "0")}:${(n % 60).toString().padStart(2, "0")}`;
}
export function overlaps(a, b) {
  return a.startMinute < b.endMinute && b.startMinute < a.endMinute;
}
export const maxDraftEntries = 300;
export function slotSpan(p, data) {
  const slots = data.slots
    .filter(
      (s) =>
        !s.archived &&
        s.weekday === p.weekday &&
        s.startMinute >= p.startMinute &&
        s.endMinute <= p.endMinute,
    )
    .sort((a, b) => a.startMinute - b.startMinute);
  return slots.length &&
    slots[0].startMinute === p.startMinute &&
    slots.at(-1).endMinute === p.endMinute &&
    slots.every((s, i) => !i || slots[i - 1].endMinute === s.startMinute)
    ? slots.length
    : 0;
}
export function validatePlacements(entries, data) {
  return entries.flatMap((p) =>
    placementConflicts(
      p,
      entries.filter((other) => other !== p),
      data,
    ),
  );
}
/** Validate one proposed placement against the other assignments. */
export function placementConflicts(p, others, data) {
  const conflicts = [];
  const add = (rule, message) =>
    conflicts.push({
      rule,
      seriesId: p.seriesId,
      message: `${days[p.weekday] ?? "Invalid day"} ${clockTime(p.startMinute)}–${clockTime(p.endMinute)}: ${message}`,
    });
  const a = data.allocations.find((a) => a.id === p.allocationId),
    room = data.rooms.find((r) => r.id === p.roomId);
  const course = data.courses.find((c) => c.id === a?.courseId),
    section = data.sections.find((s) => s.id === a?.sectionId),
    faculty = data.faculty.find((f) => f.id === a?.facultyId);
  if (
    !a ||
    a.archived ||
    !room ||
    room.archived ||
    !course ||
    course.archived ||
    !section ||
    section.archived ||
    !faculty ||
    faculty.archived ||
    !faculty.active
  ) {
    add("RESOURCE", "Choose available allocation, course, section, teacher and room records.");
    return conflicts;
  }
  if (p.weekday < 1 || p.weekday > 5) add("DAY", "Initial timetables allow Monday–Friday only.");
  const count = slotSpan(p, data);
  if (!count || p.endMinute <= p.startMinute)
    add("SLOTS", "Use complete, consecutive teaching slots without a break.");
  if (course.type === "LAB" && (room.type !== "LAB" || count < 2))
    add("LAB", `${course.code} needs a laboratory and at least two consecutive slots.`);
  if (room.capacity < section.strength)
    add(
      "CAPACITY",
      `Room ${room.code} holds ${room.capacity}; section ${section.code} needs ${section.strength}.`,
    );
  if (!data.qualifications.some((q) => !q.archived && q.facultyId === faculty.id && q.courseId === course.id))
    add("QUALIFICATION", `${faculty.name} is not qualified for ${course.code}.`);
  let coveredUntil = p.startMinute;
  for (const interval of data.availability
    .filter((v) => !v.archived && v.facultyId === faculty.id && v.weekday === p.weekday)
    .sort((a, b) => a.startMinute - b.startMinute)) {
    if (interval.startMinute <= coveredUntil && interval.endMinute > coveredUntil)
      coveredUntil = interval.endMinute;
  }
  if (coveredUntil < p.endMinute)
    add("AVAILABILITY", `${faculty.name} is unavailable for the full interval.`);
  for (const other of others) {
    if (other.weekday !== p.weekday || !overlaps(p, other)) continue;
    const oa = data.allocations.find((a) => a.id === other.allocationId);
    for (const [same, label] of [
      [oa?.facultyId === a.facultyId, `Teacher ${faculty.name}`],
      [oa?.sectionId === a.sectionId, `Section ${section.code}`],
      [other.roomId === p.roomId, `Room ${room.code}`],
    ]) {
      if (same)
        add(
          "OVERLAP",
          `${label} overlaps another class at ${clockTime(other.startMinute)}–${clockTime(other.endMinute)}.`,
        );
    }
  }
  const assigned = [
    p,
    ...others.filter((e) => data.allocations.find((a) => a.id === e.allocationId)?.facultyId === faculty.id),
  ];
  const minutes = (es) => es.reduce((sum, e) => sum + e.endMinute - e.startMinute, 0);
  if (minutes(assigned.filter((e) => e.weekday === p.weekday)) > faculty.maxMinutesPerDay)
    add("DAILY_LIMIT", `${faculty.name} exceeds the ${faculty.maxMinutesPerDay}-minute daily limit.`);
  if (minutes(assigned) > faculty.maxMinutesPerWeek)
    add("WEEKLY_LIMIT", `${faculty.name} exceeds the ${faculty.maxMinutesPerWeek}-minute weekly limit.`);
  return conflicts;
}
export function completeness(entries, data, semesterId) {
  return data.allocations
    .filter((a) => a.semesterId === semesterId && !a.archived)
    .flatMap((a) => {
      const placed = entries
        .filter((p) => p.allocationId === a.id)
        .reduce((n, p) => n + slotSpan(p, data), 0);
      return placed === a.weeklyPeriods
        ? []
        : [
            {
              rule: "INCOMPLETE",
              seriesId: "",
              message: `${data.courses.find((c) => c.id === a.courseId)?.code} / ${data.sections.find((s) => s.id === a.sectionId)?.code}: ${placed} of ${a.weeklyPeriods} weekly periods placed.`,
            },
          ];
    });
}
export function alternatives(candidate, entries, data) {
  const result = [],
    duration = candidate.endMinute - candidate.startMinute;
  if (duration <= 0) return result;
  const rest = entries.filter((e) => e.seriesId !== candidate.seriesId);
  for (const slot of [...data.slots]
    .filter((s) => !s.archived && s.weekday >= 1 && s.weekday <= 5)
    .sort((a, b) => a.weekday - b.weekday || a.startMinute - b.startMinute || a.id.localeCompare(b.id))) {
    for (const room of [...data.rooms].filter((r) => !r.archived).sort((a, b) => a.id.localeCompare(b.id))) {
      const p = {
        ...candidate,
        weekday: slot.weekday,
        startMinute: slot.startMinute,
        endMinute: slot.startMinute + duration,
        roomId: room.id,
      };
      if (!validatePlacements([...rest, p], data).length) result.push(p);
      if (result.length === 3) return result;
    }
  }
  return result;
}
export function addDays(date, count) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + count);
  return d.toISOString().slice(0, 10);
}
export function weekday(date) {
  return new Date(`${date}T00:00:00Z`).getUTCDay();
}
export function weekOf(date) {
  return addDays(date, -((weekday(date) + 6) % 7));
}
export function localDate(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}
// The pilot institution is explicitly Asia/Kolkata (no daylight-saving shifts).
export function instant(date, minute) {
  return new Date(new Date(`${date}T00:00:00+05:30`).getTime() + minute * 60_000);
}
export function materialize(entries, from, to, holidays) {
  const result = [];
  for (let date = from; date <= to; date = addDays(date, 1)) {
    if (holidays.includes(date)) continue;
    for (const p of entries.filter((e) => e.weekday === weekday(date)))
      result.push({
        ...p,
        localDate: date,
        startAt: instant(date, p.startMinute),
        endAt: instant(date, p.endMinute),
      });
  }
  return result;
}
