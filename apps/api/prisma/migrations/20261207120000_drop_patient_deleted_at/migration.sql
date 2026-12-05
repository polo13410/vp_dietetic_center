-- Patient.deleted_at was never written (a patient is purged for good): drop it.
-- Refuses to run if a row holds a value, so nothing is lost silently.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "patient" WHERE "deleted_at" IS NOT NULL) THEN
    RAISE EXCEPTION 'patient.deleted_at holds values: check them before dropping the column';
  END IF;
END $$;

-- AlterTable
ALTER TABLE "patient" DROP COLUMN "deleted_at";
