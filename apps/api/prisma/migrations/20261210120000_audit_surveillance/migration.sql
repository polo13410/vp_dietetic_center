-- AlterEnum
ALTER TYPE "AuditAction" ADD VALUE 'LOGIN_FAILED';

-- DropIndex
DROP INDEX "audit_log_user_id_idx";

-- AlterTable
ALTER TABLE "user" ADD COLUMN     "sessions_revoked_at" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "refresh_token" ADD COLUMN     "device_id" TEXT;

-- AlterTable
ALTER TABLE "audit_log" ADD COLUMN     "device_id" TEXT;

-- CreateIndex
CREATE INDEX "audit_log_user_id_created_at_idx" ON "audit_log"("user_id", "created_at");

