-- Swiss practitioners: their country (identifiers and currency), GLN and RCC numbers, and the
-- currency of each invoice. Existing rows are French practitioners and euro invoices.
CREATE TYPE "Country" AS ENUM ('FR', 'CH');

ALTER TABLE "practitioner_profile"
  ADD COLUMN "country" "Country" NOT NULL DEFAULT 'FR',
  ADD COLUMN "gln" TEXT,
  ADD COLUMN "rcc" TEXT;

ALTER TABLE "invoice"
  ADD COLUMN "currency" CHAR(3) NOT NULL DEFAULT 'EUR',
  ADD COLUMN "gln" TEXT,
  ADD COLUMN "rcc" TEXT;
