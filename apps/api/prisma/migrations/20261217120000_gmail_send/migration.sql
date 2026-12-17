-- Patient invoices: last sent from her Gmail. invoice_guard does not list it: it stays settable.
ALTER TABLE "invoice" ADD COLUMN "sent_at" TIMESTAMP(3);

-- Her Gmail, to send her invoices (gmail.send only)
CREATE TABLE "google_mail_connection" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "google_email" TEXT NOT NULL,
    "refresh_token_encrypted" TEXT NOT NULL,
    "scopes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "connected_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revoked_at" TIMESTAMP(3),
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "google_mail_connection_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "google_mail_connection_user_id_key" ON "google_mail_connection"("user_id");

ALTER TABLE "google_mail_connection" ADD CONSTRAINT "google_mail_connection_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;
