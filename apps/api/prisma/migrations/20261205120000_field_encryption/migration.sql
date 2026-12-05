-- Field encryption of the clinical texts (src/common/crypto): the data keys, wrapped by Cloud KMS.
CREATE TABLE "data_key" (
    "id" TEXT NOT NULL,
    "wrapped_key" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "data_key_pkey" PRIMARY KEY ("id")
);

-- The database refuses a clinical text in clear. NOT VALID: the rows written before are encrypted
-- by the migration job right after (src/scripts/encrypt-backfill.ts), which then validates these.
ALTER TABLE "patient" ADD CONSTRAINT "patient_consultation_reason_encrypted" CHECK ("consultation_reason" LIKE 'enc1.%') NOT VALID;
ALTER TABLE "patient" ADD CONSTRAINT "patient_family_situation_encrypted" CHECK ("family_situation" LIKE 'enc1.%') NOT VALID;
ALTER TABLE "appointment" ADD CONSTRAINT "appointment_reason_encrypted" CHECK ("reason" LIKE 'enc1.%') NOT VALID;
ALTER TABLE "consultation" ADD CONSTRAINT "consultation_habits_encrypted" CHECK ("habits" LIKE 'enc1.%') NOT VALID;
ALTER TABLE "consultation" ADD CONSTRAINT "consultation_session_work_encrypted" CHECK ("session_work" LIKE 'enc1.%') NOT VALID;
ALTER TABLE "consultation" ADD CONSTRAINT "consultation_advice_encrypted" CHECK ("advice" LIKE 'enc1.%') NOT VALID;
ALTER TABLE "measurement" ADD CONSTRAINT "measurement_note_encrypted" CHECK ("note" LIKE 'enc1.%') NOT VALID;
ALTER TABLE "file_entry" ADD CONSTRAINT "file_entry_content_encrypted" CHECK ("content" LIKE 'enc1.%') NOT VALID;
ALTER TABLE "life_event" ADD CONSTRAINT "life_event_title_encrypted" CHECK ("title" LIKE 'enc1.%') NOT VALID;
ALTER TABLE "gp_report" ADD CONSTRAINT "gp_report_content_encrypted" CHECK ("content" LIKE 'enc1.%') NOT VALID;
ALTER TABLE "task" ADD CONSTRAINT "task_description_encrypted" CHECK ("description" LIKE 'enc1.%') NOT VALID;
ALTER TABLE "document" ADD CONSTRAINT "document_description_encrypted" CHECK ("description" LIKE 'enc1.%') NOT VALID;
ALTER TABLE "consent" ADD CONSTRAINT "consent_evidence_encrypted" CHECK ("evidence" LIKE 'enc1.%') NOT VALID;
