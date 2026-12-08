-- DropIndex
DROP INDEX "pr_mock_sessions_interview_id_student_id_key";

-- AlterTable
ALTER TABLE "pr_mock_sessions" ADD COLUMN     "attempt_no" INTEGER NOT NULL DEFAULT 1;

-- CreateIndex
CREATE INDEX "pr_mock_sessions_tenant_id_interview_id_student_id_idx" ON "pr_mock_sessions"("tenant_id", "interview_id", "student_id");

-- CreateIndex
CREATE UNIQUE INDEX "pr_mock_sessions_interview_id_student_id_attempt_no_key" ON "pr_mock_sessions"("interview_id", "student_id", "attempt_no");

