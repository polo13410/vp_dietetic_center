-- The calendar holding each Google event, so it can be moved when she picks another calendar
ALTER TABLE "appointment" ADD COLUMN "google_calendar_id" TEXT;

-- Events sent until now are in the calendar of their practitioner's connection
UPDATE "appointment" a
SET "google_calendar_id" = c."calendar_id"
FROM "google_calendar_connection" c
WHERE a."google_event_id" IS NOT NULL AND c."user_id" = a."google_event_owner_id";
