import { describe, expect, it } from "vitest";
import {
  computeAttendanceRecovery,
  detectLackingSignals,
} from "@/domain/analytics/student-metrics";
import {
  bulkMarksUploadSchema,
  parseMarksCsvText,
} from "@/features/analytics/schema";

describe("Phase 5 Student Metrics & Attendance Calculator", () => {
  it("computes exact 75% recovery classes needed and safe skip margins", () => {
    // 8/12 = 66.7%; (8+4)/(12+4) = 12/16 = 75.0%
    expect(computeAttendanceRecovery(8, 12)).toEqual({
      presentCount: 8,
      totalSessions: 12,
      attendancePct: 66.7,
      meetsThreshold: false,
      classesNeededFor75: 4,
      safeSkipsRemaining: 0,
    });

    // 9/12 = 75.0%; exact threshold
    expect(computeAttendanceRecovery(9, 12)).toEqual({
      presentCount: 9,
      totalSessions: 12,
      attendancePct: 75,
      meetsThreshold: true,
      classesNeededFor75: 0,
      safeSkipsRemaining: 0,
    });

    // 12/12 = 100%; can skip 4 -> 12/16 = 75.0%
    expect(computeAttendanceRecovery(12, 12)).toEqual({
      presentCount: 12,
      totalSessions: 12,
      attendancePct: 100,
      meetsThreshold: true,
      classesNeededFor75: 0,
      safeSkipsRemaining: 4,
    });
  });

  it("flags lacking students for attendance < 75%, CA drop >= 18%, or low CGPA", () => {
    expect(
      detectLackingSignals({
        attendancePct: 83.3,
        overallScorePct: 78,
        ca1Pct: 80,
        ca2Pct: 76,
        cgpa: 8.1,
      })
    ).toEqual({ isLacking: false, severity: "ON_TRACK", reasons: [] });

    const critical = detectLackingSignals({
      attendancePct: 66.7,
      overallScorePct: 60,
      ca1Pct: 85,
      ca2Pct: 55,
      cgpa: 6.4,
    });
    expect(critical.isLacking).toBe(true);
    expect(critical.severity).toBe("CRITICAL");
    expect(critical.reasons.length).toBe(2);
  });

  it("parses and validates CSV marks text cleanly", () => {
    const rows = parseMarksCsvText("regNo,marksObtained\n12404352,27.5\n12404353,24");
    expect(rows).toEqual([
      { regNo: "12404352", marksObtained: "27.5" },
      { regNo: "12404353", marksObtained: "24" },
    ]);

    expect(
      bulkMarksUploadSchema.safeParse({
        assessmentId: "a1",
        sectionCode: "K24CB",
        rows,
      }).success
    ).toBe(true);

    expect(
      bulkMarksUploadSchema.safeParse({
        assessmentId: "a1",
        sectionCode: "K24CB",
        rows: [{ regNo: "12404352", marksObtained: "-5" }],
      }).success
    ).toBe(false);
  });
});
