import { prisma } from '@/lib/prisma';

let semesterSchemaEnsured = false;
let ensurePromise: Promise<void> | null = null;

/**
 * Safely adds semester columns on Assignment & StudentAssignment if they don't exist yet,
 * and backfills existing rows using the students' current semester before promotion happens.
 */
export async function ensureAssignmentSemesterSchema(): Promise<void> {
  if (semesterSchemaEnsured) return;
  if (ensurePromise) return ensurePromise;

  ensurePromise = (async () => {
    try {
      await prisma.$executeRawUnsafe(`
        ALTER TABLE "Assignment"
        ADD COLUMN IF NOT EXISTS "targetSemester" TEXT;
      `);

      await prisma.$executeRawUnsafe(`
        ALTER TABLE "StudentAssignment"
        ADD COLUMN IF NOT EXISTS "semester" TEXT;
      `);

      await prisma.$executeRawUnsafe(`
        CREATE INDEX IF NOT EXISTS "Assignment_targetSemester_idx"
        ON "Assignment"("targetSemester");
      `);

      await prisma.$executeRawUnsafe(`
        CREATE INDEX IF NOT EXISTS "StudentAssignment_studentId_semester_idx"
        ON "StudentAssignment"("studentId", "semester");
      `);

      // One-time backfill for legacy StudentAssignment rows that don't have a semester recorded yet
      await prisma.$executeRawUnsafe(`
        UPDATE "StudentAssignment" sa
        SET "semester" = CASE
          WHEN regexp_replace(COALESCE(s."semester", ''), '[^0-9]', '', 'g') ~ '^[0-9]{1,2}$' THEN
            CASE
              WHEN regexp_replace(s."semester", '[^0-9]', '', 'g') IN ('11','12','13')
                THEN regexp_replace(s."semester", '[^0-9]', '', 'g') || 'th'
              WHEN RIGHT(regexp_replace(s."semester", '[^0-9]', '', 'g'), 1) = '1'
                THEN regexp_replace(s."semester", '[^0-9]', '', 'g') || 'st'
              WHEN RIGHT(regexp_replace(s."semester", '[^0-9]', '', 'g'), 1) = '2'
                THEN regexp_replace(s."semester", '[^0-9]', '', 'g') || 'nd'
              WHEN RIGHT(regexp_replace(s."semester", '[^0-9]', '', 'g'), 1) = '3'
                THEN regexp_replace(s."semester", '[^0-9]', '', 'g') || 'rd'
              ELSE regexp_replace(s."semester", '[^0-9]', '', 'g') || 'th'
            END
          ELSE NULLIF(TRIM(s."semester"), '')
        END
        FROM "Student" s
        WHERE sa."studentId" = s."id"
          AND sa."semester" IS NULL
          AND s."semester" IS NOT NULL
          AND TRIM(s."semester") <> '';
      `);

      // Backfill Assignment.targetSemester where unanimous across assigned students
      await prisma.$executeRawUnsafe(`
        UPDATE "Assignment" a
        SET "targetSemester" = sub."sem"
        FROM (
          SELECT "assignmentId", MIN("semester") AS "sem"
          FROM "StudentAssignment"
          WHERE "semester" IS NOT NULL
          GROUP BY "assignmentId"
          HAVING COUNT(DISTINCT "semester") = 1
        ) sub
        WHERE a."id" = sub."assignmentId"
          AND a."targetSemester" IS NULL;
      `);

      semesterSchemaEnsured = true;
    } catch (err) {
      console.error('Error ensuring assignment semester schema:', err);
      ensurePromise = null;
      throw err;
    }
  })();

  return ensurePromise;
}
