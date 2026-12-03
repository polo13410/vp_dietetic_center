-- Measurements and medical file versions written in a session take the session's day. Until
-- now, moving a session to another day left them on the old one, and a measurement took the
-- UTC day of the session (the day before for a session between midnight and 1 or 2 am).
-- The day is read in Paris, as the API does (dayOf, TZ=Europe/Paris): "date" is a timestamp
-- without time zone holding UTC, so it is read as UTC, then converted to Paris time.
-- Data only. Life events keep their own date; invoices keep theirs (never changed).

UPDATE "measurement" m
SET "measured_at" = (c."date" AT TIME ZONE 'UTC' AT TIME ZONE 'Europe/Paris')::date
FROM "consultation" c
WHERE m."consultation_id" = c."id"
  AND m."measured_at" <> (c."date" AT TIME ZONE 'UTC' AT TIME ZONE 'Europe/Paris')::date;

UPDATE "file_entry" f
SET "date" = (c."date" AT TIME ZONE 'UTC' AT TIME ZONE 'Europe/Paris')::date,
    "updated_at" = CURRENT_TIMESTAMP
FROM "consultation" c
WHERE f."consultation_id" = c."id"
  AND f."date" <> (c."date" AT TIME ZONE 'UTC' AT TIME ZONE 'Europe/Paris')::date;
