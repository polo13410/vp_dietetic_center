-- Appointments in the practitioner's Google Calendar (docs/AGENDA_GOOGLE.md, lot 17)
CREATE TYPE "CalendarSyncStatus" AS ENUM ('NONE', 'PENDING', 'SYNCED', 'FAILED');

CREATE TABLE "google_calendar_connection" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "google_email" TEXT NOT NULL,
    "calendar_id" TEXT NOT NULL DEFAULT 'primary',
    "refresh_token_encrypted" TEXT NOT NULL,
    "scopes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "invite_by_default" BOOLEAN NOT NULL DEFAULT true,
    "connected_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revoked_at" TIMESTAMP(3),
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "google_calendar_connection_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "google_calendar_connection_user_id_key" ON "google_calendar_connection"("user_id");

ALTER TABLE "google_calendar_connection" ADD CONSTRAINT "google_calendar_connection_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "appointment"
  ADD COLUMN "invite_patient" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "google_event_id" TEXT,
  ADD COLUMN "google_event_owner_id" TEXT,
  ADD COLUMN "calendar_sync_status" "CalendarSyncStatus" NOT NULL DEFAULT 'NONE',
  ADD COLUMN "calendar_sync_attempts" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "calendar_sync_error" TEXT,
  ADD COLUMN "calendar_synced_at" TIMESTAMP(3);

CREATE INDEX "appointment_calendar_sync_status_idx" ON "appointment"("calendar_sync_status");
