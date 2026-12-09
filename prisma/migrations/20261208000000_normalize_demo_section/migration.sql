-- Preserve the demo section's ID and every related student and schedule row.
UPDATE "Section"
SET "code" = 'K24TZ', "name" = 'Section K24TZ'
WHERE "departmentId" = 'cse'
  AND "semesterId" = 'cse-2026-autumn'
  AND "code" = 'sched'
  AND NOT EXISTS (
    SELECT 1 FROM "Section"
    WHERE "departmentId" = 'cse' AND "semesterId" = 'cse-2026-autumn'
      AND "code" = 'K24TZ'
  );
