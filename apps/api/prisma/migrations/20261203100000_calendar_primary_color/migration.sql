-- Colour of her appointments in Google Calendar (event colour id "1".."11", null: the calendar's)
ALTER TABLE "google_calendar_connection" ADD COLUMN "color_id" TEXT;

-- Her appointments always go to her main calendar: in another one, Google makes that calendar
-- (xxx@group.calendar.google.com) the organizer of the patient's invitation
UPDATE "google_calendar_connection" SET "calendar_id" = 'primary' WHERE "calendar_id" <> 'primary';

-- Upcoming events still in another calendar move to her main one at the next sync
-- (« Synchroniser mes rendez-vous »): events.move, then an update, both without e-mail. Past ones
-- stay where they are.
UPDATE "appointment"
SET "calendar_sync_status" = 'PENDING', "calendar_sync_attempts" = 0, "calendar_sync_error" = NULL
WHERE "google_event_id" IS NOT NULL
  AND "google_calendar_id" IS NOT NULL
  AND "google_calendar_id" <> 'primary'
  AND "start_at" >= NOW()
  AND "status" <> 'CANCELLED';
