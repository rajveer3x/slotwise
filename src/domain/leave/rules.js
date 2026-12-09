import { localDate } from "#slotwise/domain/scheduling/timetable.js";
export function leaveDateError(startDate, endDate, semester, now = new Date()) {
  if (startDate > endDate) return { field: "endDate", message: "End date must be on or after start date." };
  if (startDate < localDate(now))
    return {
      field: "startDate",
      message: "Past leave is not supported. Choose today or a future date in Asia/Kolkata.",
    };
  if (startDate < semester.startDate || endDate > semester.endDate)
    return { field: "endDate", message: "Both inclusive dates must be within the selected semester." };
  return null;
}
export function leaveOverlaps(a, b) {
  return a.startDate <= b.endDate && b.startDate <= a.endDate;
}
