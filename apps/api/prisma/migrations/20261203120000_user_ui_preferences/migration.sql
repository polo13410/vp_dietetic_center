-- Display preferences: the sort of each table, kept across sign-ins ({ "tables": { … } })
ALTER TABLE "user_preferences" ADD COLUMN "ui" JSONB NOT NULL DEFAULT '{}';

-- The patients list: her patients, sorted by name by default
CREATE INDEX "patient_practitioner_id_last_name_first_name_idx" ON "patient"("practitioner_id", "last_name", "first_name");

-- The access journal filtered by action, newest first
CREATE INDEX "audit_log_action_created_at_idx" ON "audit_log"("action", "created_at");
