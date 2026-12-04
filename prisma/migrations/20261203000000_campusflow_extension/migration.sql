-- CreateEnum
CREATE TYPE "RoomKind" AS ENUM ('CLASSROOM', 'LECTURE_HALL', 'COMPUTER_LAB', 'SEMINAR_ROOM');

-- CreateEnum
CREATE TYPE "AcademicStatus" AS ENUM ('HONORS', 'GOOD_STANDING', 'NEEDS_SUPPORT', 'AT_RISK');

-- CreateEnum
CREATE TYPE "SessionType" AS ENUM ('REGULAR_LECTURE', 'PRACTICE_SESSION', 'EXAM', 'EMERGENCY_EVENT');

-- CreateEnum
CREATE TYPE "SessionStatus" AS ENUM ('SCHEDULED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED', 'RESCHEDULED');

-- CreateEnum
CREATE TYPE "ReallocationTrigger" AS ENUM ('MANUAL_RESCHEDULE', 'DAY_BEFORE_LEAVE', 'EXAM_OVERRIDE_AUTO_RELOCATE', 'CLASH_RECOVERY');

-- CreateEnum
CREATE TYPE "AssessmentType" AS ENUM ('CA', 'MID_TERM', 'END_TERM', 'PRACTICE_SESSION', 'QUIZ');

-- CreateEnum
CREATE TYPE "AttendanceStatus" AS ENUM ('PRESENT', 'ABSENT', 'LATE', 'DUTY_LEAVE');


-- AlterTable
ALTER TABLE "Course" ADD COLUMN     "credits" INTEGER,
ADD COLUMN     "defaultRoomKind" "RoomKind";

-- AlterTable
ALTER TABLE "Faculty" ADD COLUMN     "employeeCode" TEXT,
ADD COLUMN     "homeBlock" TEXT,
ADD COLUMN     "maxDailyClasses" INTEGER NOT NULL DEFAULT 5,
ADD COLUMN     "maxWeeklyClasses" INTEGER NOT NULL DEFAULT 22,
ADD COLUMN     "weeklyClassesAssigned" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "Room" ADD COLUMN     "buildingId" TEXT,
ADD COLUMN     "floor" INTEGER,
ADD COLUMN     "hasAC" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "hasProjector" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "hasSmartBoard" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "isAccessible" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "isActive" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "roomKind" "RoomKind",
ADD COLUMN     "roomNumber" TEXT;

-- AlterTable
ALTER TABLE "Section" ADD COLUMN     "avgCgpa" DECIMAL(4,2),
ADD COLUMN     "homeBuildingCode" TEXT,
ADD COLUMN     "semesterNumber" INTEGER,
ADD COLUMN     "studentCount" INTEGER;

-- AlterTable
ALTER TABLE "TimeSlot" ADD COLUMN     "slotNumber" INTEGER;

-- CreateTable
CREATE TABLE "Building" (
    "id" TEXT NOT NULL,
    "departmentId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "campusZone" TEXT NOT NULL,
    "floors" INTEGER NOT NULL,
    "roomsPerFloor" INTEGER NOT NULL,
    "totalRooms" INTEGER NOT NULL,
    "totalCapacity" INTEGER NOT NULL,
    "roomRange" TEXT NOT NULL,
    "latitude" DOUBLE PRECISION NOT NULL,
    "longitude" DOUBLE PRECISION NOT NULL,

    CONSTRAINT "Building_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BuildingDistance" (
    "id" TEXT NOT NULL,
    "departmentId" TEXT NOT NULL,
    "fromBuildingId" TEXT NOT NULL,
    "toBuildingId" TEXT NOT NULL,
    "distanceMeters" INTEGER NOT NULL,
    "walkingMinutes" INTEGER NOT NULL,

    CONSTRAINT "BuildingDistance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Student" (
    "id" TEXT NOT NULL,
    "departmentId" TEXT NOT NULL,
    "userId" TEXT,
    "regNo" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "branch" TEXT NOT NULL DEFAULT 'B.Tech CSE',
    "rawSection" TEXT,
    "sectionId" TEXT NOT NULL,
    "cgpa" DECIMAL(4,2) NOT NULL,
    "overallRank" INTEGER NOT NULL,
    "sectionRank" INTEGER NOT NULL,
    "academicStatus" "AcademicStatus" NOT NULL,

    CONSTRAINT "Student_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TimetableTemplate" (
    "id" TEXT NOT NULL,
    "departmentId" TEXT NOT NULL,
    "day" INTEGER NOT NULL,
    "slotNumber" INTEGER NOT NULL,
    "timeSlotId" TEXT NOT NULL,
    "sectionId" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "teacherId" TEXT NOT NULL,
    "roomId" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "TimetableTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClassSession" (
    "id" TEXT NOT NULL,
    "departmentId" TEXT NOT NULL,
    "templateId" TEXT,
    "date" DATE NOT NULL,
    "timeSlotId" TEXT NOT NULL,
    "sectionId" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "scheduledTeacherId" TEXT NOT NULL,
    "activeTeacherId" TEXT NOT NULL,
    "roomId" TEXT NOT NULL,
    "sessionType" "SessionType" NOT NULL DEFAULT 'REGULAR_LECTURE',
    "priority" INTEGER NOT NULL DEFAULT 1,
    "status" "SessionStatus" NOT NULL DEFAULT 'SCHEDULED',
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ClassSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReallocationLog" (
    "id" TEXT NOT NULL,
    "departmentId" TEXT NOT NULL,
    "classSessionId" TEXT,
    "action" TEXT NOT NULL,
    "triggerSource" "ReallocationTrigger" NOT NULL,
    "originalRoomId" TEXT,
    "newRoomId" TEXT,
    "originalTeacherId" TEXT,
    "newTeacherId" TEXT,
    "walkingMinutes" INTEGER,
    "aiReasoning" TEXT,
    "isApproved" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReallocationLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Assessment" (
    "id" TEXT NOT NULL,
    "departmentId" TEXT NOT NULL,
    "sectionId" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "type" "AssessmentType" NOT NULL,
    "syllabusUnit" TEXT NOT NULL,
    "maxMarks" DOUBLE PRECISION NOT NULL,
    "weightage" DOUBLE PRECISION NOT NULL,
    "conductedDate" DATE NOT NULL,

    CONSTRAINT "Assessment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AssessmentScore" (
    "id" TEXT NOT NULL,
    "departmentId" TEXT NOT NULL,
    "assessmentId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "marksObtained" DOUBLE PRECISION NOT NULL,

    CONSTRAINT "AssessmentScore_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AttendanceRecord" (
    "id" TEXT NOT NULL,
    "departmentId" TEXT NOT NULL,
    "classSessionId" TEXT,
    "studentId" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "status" "AttendanceStatus" NOT NULL,

    CONSTRAINT "AttendanceRecord_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Building_departmentId_idx" ON "Building"("departmentId");

-- CreateIndex
CREATE UNIQUE INDEX "Building_departmentId_code_key" ON "Building"("departmentId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "Building_id_departmentId_key" ON "Building"("id", "departmentId");

-- CreateIndex
CREATE INDEX "BuildingDistance_fromBuildingId_walkingMinutes_idx" ON "BuildingDistance"("fromBuildingId", "walkingMinutes");

-- CreateIndex
CREATE UNIQUE INDEX "BuildingDistance_departmentId_fromBuildingId_toBuildingId_key" ON "BuildingDistance"("departmentId", "fromBuildingId", "toBuildingId");

-- CreateIndex
CREATE UNIQUE INDEX "BuildingDistance_id_departmentId_key" ON "BuildingDistance"("id", "departmentId");

-- CreateIndex
CREATE UNIQUE INDEX "Student_userId_key" ON "Student"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "Student_regNo_key" ON "Student"("regNo");

-- CreateIndex
CREATE UNIQUE INDEX "Student_email_key" ON "Student"("email");

-- CreateIndex
CREATE INDEX "Student_departmentId_sectionId_overallRank_idx" ON "Student"("departmentId", "sectionId", "overallRank");

-- CreateIndex
CREATE INDEX "Student_departmentId_academicStatus_idx" ON "Student"("departmentId", "academicStatus");

-- CreateIndex
CREATE UNIQUE INDEX "Student_id_departmentId_key" ON "Student"("id", "departmentId");

-- CreateIndex
CREATE UNIQUE INDEX "Student_userId_departmentId_key" ON "Student"("userId", "departmentId");

-- CreateIndex
CREATE INDEX "TimetableTemplate_departmentId_isActive_day_slotNumber_idx" ON "TimetableTemplate"("departmentId", "isActive", "day", "slotNumber");

-- CreateIndex
CREATE UNIQUE INDEX "TimetableTemplate_departmentId_day_slotNumber_sectionId_cou_key" ON "TimetableTemplate"("departmentId", "day", "slotNumber", "sectionId", "courseId");

-- CreateIndex
CREATE UNIQUE INDEX "TimetableTemplate_id_departmentId_key" ON "TimetableTemplate"("id", "departmentId");

-- CreateIndex
CREATE INDEX "ClassSession_departmentId_date_timeSlotId_status_idx" ON "ClassSession"("departmentId", "date", "timeSlotId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "uq_session_active_room" ON "ClassSession"("roomId", "date", "timeSlotId") WHERE ("status" IN ('SCHEDULED', 'IN_PROGRESS', 'RESCHEDULED'));

-- CreateIndex
CREATE UNIQUE INDEX "uq_session_active_section" ON "ClassSession"("sectionId", "date", "timeSlotId") WHERE ("status" IN ('SCHEDULED', 'IN_PROGRESS', 'RESCHEDULED'));

-- CreateIndex
CREATE UNIQUE INDEX "uq_session_active_teacher" ON "ClassSession"("activeTeacherId", "date", "timeSlotId") WHERE ("status" IN ('SCHEDULED', 'IN_PROGRESS', 'RESCHEDULED'));

-- CreateIndex
CREATE UNIQUE INDEX "ClassSession_id_departmentId_key" ON "ClassSession"("id", "departmentId");

-- CreateIndex
CREATE INDEX "ReallocationLog_departmentId_createdAt_idx" ON "ReallocationLog"("departmentId", "createdAt");

-- CreateIndex
CREATE INDEX "Assessment_departmentId_sectionId_courseId_idx" ON "Assessment"("departmentId", "sectionId", "courseId");

-- CreateIndex
CREATE UNIQUE INDEX "Assessment_departmentId_sectionId_courseId_title_key" ON "Assessment"("departmentId", "sectionId", "courseId", "title");

-- CreateIndex
CREATE UNIQUE INDEX "Assessment_id_departmentId_key" ON "Assessment"("id", "departmentId");

-- CreateIndex
CREATE INDEX "AssessmentScore_studentId_idx" ON "AssessmentScore"("studentId");

-- CreateIndex
CREATE UNIQUE INDEX "AssessmentScore_assessmentId_studentId_key" ON "AssessmentScore"("assessmentId", "studentId");

-- CreateIndex
CREATE INDEX "AttendanceRecord_departmentId_studentId_courseId_idx" ON "AttendanceRecord"("departmentId", "studentId", "courseId");

-- CreateIndex
CREATE UNIQUE INDEX "AttendanceRecord_studentId_courseId_date_key" ON "AttendanceRecord"("studentId", "courseId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "Faculty_employeeCode_key" ON "Faculty"("employeeCode");

-- CreateIndex
CREATE UNIQUE INDEX "Room_roomNumber_key" ON "Room"("roomNumber");

-- CreateIndex
CREATE INDEX "Room_buildingId_floor_isActive_idx" ON "Room"("buildingId", "floor", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "TimeSlot_departmentId_slotNumber_key" ON "TimeSlot"("departmentId", "slotNumber");

-- AddForeignKey
ALTER TABLE "Room" ADD CONSTRAINT "Room_buildingId_departmentId_fkey" FOREIGN KEY ("buildingId", "departmentId") REFERENCES "Building"("id", "departmentId") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "Building" ADD CONSTRAINT "Building_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "Department"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "BuildingDistance" ADD CONSTRAINT "BuildingDistance_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "Department"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "BuildingDistance" ADD CONSTRAINT "BuildingDistance_fromBuildingId_departmentId_fkey" FOREIGN KEY ("fromBuildingId", "departmentId") REFERENCES "Building"("id", "departmentId") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "BuildingDistance" ADD CONSTRAINT "BuildingDistance_toBuildingId_departmentId_fkey" FOREIGN KEY ("toBuildingId", "departmentId") REFERENCES "Building"("id", "departmentId") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "Student" ADD CONSTRAINT "Student_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "Department"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "Student" ADD CONSTRAINT "Student_userId_departmentId_fkey" FOREIGN KEY ("userId", "departmentId") REFERENCES "User"("id", "departmentId") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "Student" ADD CONSTRAINT "Student_sectionId_departmentId_fkey" FOREIGN KEY ("sectionId", "departmentId") REFERENCES "Section"("id", "departmentId") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "TimetableTemplate" ADD CONSTRAINT "TimetableTemplate_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "Department"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "TimetableTemplate" ADD CONSTRAINT "TimetableTemplate_timeSlotId_departmentId_fkey" FOREIGN KEY ("timeSlotId", "departmentId") REFERENCES "TimeSlot"("id", "departmentId") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "TimetableTemplate" ADD CONSTRAINT "TimetableTemplate_sectionId_departmentId_fkey" FOREIGN KEY ("sectionId", "departmentId") REFERENCES "Section"("id", "departmentId") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "TimetableTemplate" ADD CONSTRAINT "TimetableTemplate_courseId_departmentId_fkey" FOREIGN KEY ("courseId", "departmentId") REFERENCES "Course"("id", "departmentId") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "TimetableTemplate" ADD CONSTRAINT "TimetableTemplate_teacherId_departmentId_fkey" FOREIGN KEY ("teacherId", "departmentId") REFERENCES "Faculty"("id", "departmentId") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "TimetableTemplate" ADD CONSTRAINT "TimetableTemplate_roomId_departmentId_fkey" FOREIGN KEY ("roomId", "departmentId") REFERENCES "Room"("id", "departmentId") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ClassSession" ADD CONSTRAINT "ClassSession_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "Department"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ClassSession" ADD CONSTRAINT "ClassSession_templateId_departmentId_fkey" FOREIGN KEY ("templateId", "departmentId") REFERENCES "TimetableTemplate"("id", "departmentId") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ClassSession" ADD CONSTRAINT "ClassSession_timeSlotId_departmentId_fkey" FOREIGN KEY ("timeSlotId", "departmentId") REFERENCES "TimeSlot"("id", "departmentId") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ClassSession" ADD CONSTRAINT "ClassSession_sectionId_departmentId_fkey" FOREIGN KEY ("sectionId", "departmentId") REFERENCES "Section"("id", "departmentId") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ClassSession" ADD CONSTRAINT "ClassSession_courseId_departmentId_fkey" FOREIGN KEY ("courseId", "departmentId") REFERENCES "Course"("id", "departmentId") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ClassSession" ADD CONSTRAINT "ClassSession_scheduledTeacherId_departmentId_fkey" FOREIGN KEY ("scheduledTeacherId", "departmentId") REFERENCES "Faculty"("id", "departmentId") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ClassSession" ADD CONSTRAINT "ClassSession_activeTeacherId_departmentId_fkey" FOREIGN KEY ("activeTeacherId", "departmentId") REFERENCES "Faculty"("id", "departmentId") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ClassSession" ADD CONSTRAINT "ClassSession_roomId_departmentId_fkey" FOREIGN KEY ("roomId", "departmentId") REFERENCES "Room"("id", "departmentId") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ReallocationLog" ADD CONSTRAINT "ReallocationLog_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "Department"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ReallocationLog" ADD CONSTRAINT "ReallocationLog_classSessionId_departmentId_fkey" FOREIGN KEY ("classSessionId", "departmentId") REFERENCES "ClassSession"("id", "departmentId") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ReallocationLog" ADD CONSTRAINT "ReallocationLog_originalRoomId_departmentId_fkey" FOREIGN KEY ("originalRoomId", "departmentId") REFERENCES "Room"("id", "departmentId") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ReallocationLog" ADD CONSTRAINT "ReallocationLog_newRoomId_departmentId_fkey" FOREIGN KEY ("newRoomId", "departmentId") REFERENCES "Room"("id", "departmentId") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ReallocationLog" ADD CONSTRAINT "ReallocationLog_originalTeacherId_departmentId_fkey" FOREIGN KEY ("originalTeacherId", "departmentId") REFERENCES "Faculty"("id", "departmentId") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ReallocationLog" ADD CONSTRAINT "ReallocationLog_newTeacherId_departmentId_fkey" FOREIGN KEY ("newTeacherId", "departmentId") REFERENCES "Faculty"("id", "departmentId") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "Assessment" ADD CONSTRAINT "Assessment_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "Department"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "Assessment" ADD CONSTRAINT "Assessment_sectionId_departmentId_fkey" FOREIGN KEY ("sectionId", "departmentId") REFERENCES "Section"("id", "departmentId") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "Assessment" ADD CONSTRAINT "Assessment_courseId_departmentId_fkey" FOREIGN KEY ("courseId", "departmentId") REFERENCES "Course"("id", "departmentId") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "AssessmentScore" ADD CONSTRAINT "AssessmentScore_assessmentId_departmentId_fkey" FOREIGN KEY ("assessmentId", "departmentId") REFERENCES "Assessment"("id", "departmentId") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "AssessmentScore" ADD CONSTRAINT "AssessmentScore_studentId_departmentId_fkey" FOREIGN KEY ("studentId", "departmentId") REFERENCES "Student"("id", "departmentId") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "AttendanceRecord" ADD CONSTRAINT "AttendanceRecord_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "Department"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "AttendanceRecord" ADD CONSTRAINT "AttendanceRecord_classSessionId_departmentId_fkey" FOREIGN KEY ("classSessionId", "departmentId") REFERENCES "ClassSession"("id", "departmentId") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "AttendanceRecord" ADD CONSTRAINT "AttendanceRecord_studentId_departmentId_fkey" FOREIGN KEY ("studentId", "departmentId") REFERENCES "Student"("id", "departmentId") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "AttendanceRecord" ADD CONSTRAINT "AttendanceRecord_courseId_departmentId_fkey" FOREIGN KEY ("courseId", "departmentId") REFERENCES "Course"("id", "departmentId") ON DELETE RESTRICT ON UPDATE NO ACTION;

