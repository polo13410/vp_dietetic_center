-- Invoices as health insurers ask for them: the practitioner's signature, her phone, and both
-- her ADELI and RPPS numbers (one field held either until now).

-- CreateTable
CREATE TABLE "practitioner_signature" (
    "id" TEXT NOT NULL,
    "practitioner_id" TEXT NOT NULL,
    "image" BYTEA NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "practitioner_signature_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "practitioner_signature_practitioner_id_idx" ON "practitioner_signature"("practitioner_id");

-- AddForeignKey
ALTER TABLE "practitioner_signature" ADD CONSTRAINT "practitioner_signature_practitioner_id_fkey" FOREIGN KEY ("practitioner_id") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AlterTable: ADELI and RPPS apart (the stored number goes by its length), and the signature
ALTER TABLE "practitioner_profile" ADD COLUMN "adeli" TEXT,
ADD COLUMN "rpps" TEXT,
ADD COLUMN "signature_id" TEXT;

UPDATE "practitioner_profile" SET "adeli" = "adeli_rpps" WHERE length("adeli_rpps") = 9;
UPDATE "practitioner_profile" SET "rpps" = "adeli_rpps" WHERE length("adeli_rpps") = 11;

ALTER TABLE "practitioner_profile" DROP COLUMN "adeli_rpps";

ALTER TABLE "practitioner_profile" ADD CONSTRAINT "practitioner_profile_signature_id_fkey" FOREIGN KEY ("signature_id") REFERENCES "practitioner_signature"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AlterTable: the same on the invoices, whose copies keep what they printed
ALTER TABLE "invoice" ADD COLUMN "adeli" TEXT,
ADD COLUMN "rpps" TEXT,
ADD COLUMN "practice_phone" TEXT,
ADD COLUMN "signature_id" TEXT;

UPDATE "invoice" SET "adeli" = "adeli_rpps" WHERE length("adeli_rpps") = 9;
UPDATE "invoice" SET "rpps" = "adeli_rpps" WHERE length("adeli_rpps") = 11;

ALTER TABLE "invoice" DROP COLUMN "adeli_rpps";

ALTER TABLE "invoice" ADD CONSTRAINT "invoice_signature_id_fkey" FOREIGN KEY ("signature_id") REFERENCES "practitioner_signature"("id") ON DELETE SET NULL ON UPDATE CASCADE;
