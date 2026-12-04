export interface AttendanceRecovery {
  presentCount: number;
  totalSessions: number;
  attendancePct: number;
  meetsThreshold: boolean;
  classesNeededFor75: number;
  safeSkipsRemaining: number;
}

export interface LackingSignalResult {
  isLacking: boolean;
  severity: "CRITICAL" | "WATCH" | "ON_TRACK";
  reasons: string[];
}

export function computeAttendanceRecovery(
  presentOrLateCount: number,
  totalSessions: number,
  threshold = 0.75
): AttendanceRecovery {
  if (totalSessions <= 0) {
    return {
      presentCount: 0,
      totalSessions: 0,
      attendancePct: 100,
      meetsThreshold: true,
      classesNeededFor75: 0,
      safeSkipsRemaining: 0,
    };
  }

  const clampedPresent = Math.max(0, Math.min(presentOrLateCount, totalSessions));
  const pct = Math.round((clampedPresent / totalSessions) * 1000) / 10;
  const meetsThreshold = clampedPresent / totalSessions >= threshold;

  if (!meetsThreshold) {
    // Solve (present + x) / (total + x) >= threshold  =>  x >= (threshold * total - present) / (1 - threshold)
    const numerator = threshold * totalSessions - clampedPresent;
    const denominator = 1 - threshold;
    const classesNeededFor75 = Math.max(1, Math.ceil(numerator / denominator - 1e-9));
    return {
      presentCount: clampedPresent,
      totalSessions,
      attendancePct: pct,
      meetsThreshold: false,
      classesNeededFor75,
      safeSkipsRemaining: 0,
    };
  }

  // Solve present / (total + s) >= threshold  =>  s <= present / threshold - total
  const maxTotal = Math.floor(clampedPresent / threshold + 1e-9);
  const safeSkipsRemaining = Math.max(0, maxTotal - totalSessions);
  return {
    presentCount: clampedPresent,
    totalSessions,
    attendancePct: pct,
    meetsThreshold: true,
    classesNeededFor75: 0,
    safeSkipsRemaining,
  };
}

export function detectLackingSignals(input: {
  attendancePct: number;
  overallScorePct: number | null;
  ca1Pct: number | null;
  ca2Pct: number | null;
  cgpa: number;
}): LackingSignalResult {
  const reasons: string[] = [];

  if (input.attendancePct < 75) {
    reasons.push(`Attendance ${input.attendancePct.toFixed(1)}% (< 75%)`);
  }

  if (
    input.ca1Pct !== null &&
    input.ca2Pct !== null &&
    input.ca1Pct - input.ca2Pct >= 18
  ) {
    const drop = (input.ca1Pct - input.ca2Pct).toFixed(1);
    reasons.push(`CA-1 -> CA-2 drop of -${drop}%`);
  }

  if (input.cgpa < 5.0) {
    reasons.push(`Low CGPA (${input.cgpa.toFixed(2)})`);
  } else if (input.overallScorePct !== null && input.overallScorePct < 45) {
    reasons.push(`Low assessment average (${input.overallScorePct.toFixed(1)}%)`);
  }

  if (reasons.length === 0) {
    return { isLacking: false, severity: "ON_TRACK", reasons: [] };
  }

  const severe =
    reasons.length >= 2 ||
    input.attendancePct < 65 ||
    input.cgpa < 4.5 ||
    (input.ca1Pct !== null && input.ca2Pct !== null && input.ca1Pct - input.ca2Pct >= 25);

  return {
    isLacking: true,
    severity: severe ? "CRITICAL" : "WATCH",
    reasons,
  };
}
