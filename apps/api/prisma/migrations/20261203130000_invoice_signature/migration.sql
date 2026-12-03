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

-- The guard of issued invoices (lot 16) named adeli_rpps: same rule, on the new copies too
CREATE OR REPLACE FUNCTION invoice_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF current_setting('app.allow_invoice_delete', true) = 'on' THEN
      RETURN OLD;
    END IF;
    RAISE EXCEPTION 'An issued invoice cannot be deleted (%)', OLD.number;
  END IF;
  IF (NEW.practitioner_id, NEW.type, NEW.recipient, NEW.year, NEW.sequence, NEW.number, NEW.issued_at,
      NEW.amount_cents, NEW.payment_method, NEW.service_label, NEW.service_date,
      NEW.price_cents, NEW.discount_cents, NEW.discount_reason, NEW.payer_cents, NEW.payer_name,
      NEW.payer_address, NEW.payer_zip_code, NEW.payer_city, NEW.payer_contact,
      NEW.convention_reference, NEW.period_start, NEW.period_end,
      NEW.practice_name, NEW.practice_address, NEW.practice_zip_code, NEW.practice_city,
      NEW.practice_phone, NEW.siret, NEW.adeli, NEW.rpps, NEW.vat_mention, NEW.invoice_footer,
      NEW.signature_id, NEW.patient_first_name, NEW.patient_last_name, NEW.patient_address,
      NEW.patient_zip_code, NEW.patient_city)
     IS DISTINCT FROM
     (OLD.practitioner_id, OLD.type, OLD.recipient, OLD.year, OLD.sequence, OLD.number, OLD.issued_at,
      OLD.amount_cents, OLD.payment_method, OLD.service_label, OLD.service_date,
      OLD.price_cents, OLD.discount_cents, OLD.discount_reason, OLD.payer_cents, OLD.payer_name,
      OLD.payer_address, OLD.payer_zip_code, OLD.payer_city, OLD.payer_contact,
      OLD.convention_reference, OLD.period_start, OLD.period_end,
      OLD.practice_name, OLD.practice_address, OLD.practice_zip_code, OLD.practice_city,
      OLD.practice_phone, OLD.siret, OLD.adeli, OLD.rpps, OLD.vat_mention, OLD.invoice_footer,
      OLD.signature_id, OLD.patient_first_name, OLD.patient_last_name, OLD.patient_address,
      OLD.patient_zip_code, OLD.patient_city)
     OR (OLD.cancelled_at IS NOT NULL AND NEW.cancelled_at IS DISTINCT FROM OLD.cancelled_at)
     OR (OLD.credit_note_id IS NOT NULL AND NEW.credit_note_id IS DISTINCT FROM OLD.credit_note_id)
     OR (OLD.replaced_by_id IS NOT NULL AND NEW.replaced_by_id IS DISTINCT FROM OLD.replaced_by_id)
  THEN
    RAISE EXCEPTION 'An issued invoice cannot be changed (%)', OLD.number;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
