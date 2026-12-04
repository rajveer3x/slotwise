import { z } from "zod";
import { AttendanceStatus } from "@/generated/prisma/enums";

const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;

export const studentSearchQuerySchema = z.object({
  q: z.string().trim().max(80).default(""),
});

export const markAttendanceSchema = z.object({
  studentId: z.string().trim().min(1),
  sectionCode: z.string().trim().min(1),
  courseId: z.string().trim().min(1),
  date: z.string().regex(isoDateRegex, "Date must be YYYY-MM-DD."),
  status: z.nativeEnum(AttendanceStatus),
});

export const bulkMarksRowSchema = z.object({
  regNo: z.string().trim().min(1, "Registration number is required."),
  marksObtained: z.coerce.number().min(0, "Marks cannot be negative.").max(500),
});

export const bulkMarksUploadSchema = z.object({
  assessmentId: z.string().trim().min(1, "Select an assessment."),
  sectionCode: z.string().trim().min(1),
  rows: z.array(bulkMarksRowSchema).min(1, "Include at least one student mark row.").max(200),
});

export function parseMarksCsvText(csvText: string): Array<{ regNo: string; marksObtained: string }> {
  const lines = csvText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  const parsed: Array<{ regNo: string; marksObtained: string }> = [];
  for (let i = 0; i < lines.length; i++) {
    const parts = lines[i].split(",").map((p) => p.trim());
    if (parts.length < 2) continue;
    // Skip optional CSV header row like "regNo,marksObtained"
    if (
      i === 0 &&
      (parts[0].toLowerCase().includes("reg") || parts[1].toLowerCase().includes("mark"))
    ) {
      continue;
    }
    parsed.push({ regNo: parts[0], marksObtained: parts[1] });
  }
  return parsed;
}
