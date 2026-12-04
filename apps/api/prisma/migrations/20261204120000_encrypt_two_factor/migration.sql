-- The secrets of the authenticator apps are now stored encrypted (TOKEN_ENCRYPTION_KEY). Those
-- saved in clear until now cannot be encrypted in SQL: every enrolment is cleared, and each person
-- sets up her app again at her next sign-in (only staging had accounts).
UPDATE "user"
SET "two_factor_secret" = NULL,
    "two_factor_enabled_at" = NULL,
    "two_factor_last_step" = NULL,
    "two_factor_recovery_codes" = '{}';
