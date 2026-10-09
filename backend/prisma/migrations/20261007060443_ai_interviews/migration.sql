-- AlterTable
ALTER TABLE "pr_drive_modules" ADD COLUMN     "test_type_id" TEXT;

-- AlterTable
ALTER TABLE "pr_test_types" ADD COLUMN     "ai_model" VARCHAR(60),
ADD COLUMN     "ai_source_bank_id" TEXT;

-- CreateTable
CREATE TABLE "pr_ai_docs" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "test_type_id" TEXT NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "file_url" TEXT NOT NULL,
    "size_bytes" INTEGER NOT NULL DEFAULT 0,
    "extracted_text" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pr_ai_docs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pr_interview_sessions" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "drive_id" TEXT NOT NULL,
    "module_key" VARCHAR(60) NOT NULL,
    "student_id" TEXT NOT NULL,
    "test_type_id" TEXT,
    "attempt_no" INTEGER NOT NULL DEFAULT 1,
    "status" VARCHAR(12) NOT NULL DEFAULT 'created',
    "room_name" VARCHAR(80) NOT NULL,
    "config_snapshot" JSONB NOT NULL,
    "started_at" TIMESTAMP(3),
    "ends_at" TIMESTAMP(3) NOT NULL,
    "ended_at" TIMESTAMP(3),
    "transcript" JSONB NOT NULL DEFAULT '[]',
    "duration_sec" INTEGER,
    "model_used" VARCHAR(60),
    "score" INTEGER,
    "score_breakdown" JSONB,
    "scored_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "pr_interview_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "pr_ai_docs_test_type_id_idx" ON "pr_ai_docs"("test_type_id");

-- CreateIndex
CREATE INDEX "pr_ai_docs_tenant_id_idx" ON "pr_ai_docs"("tenant_id");

-- CreateIndex
CREATE INDEX "pr_interview_sessions_tenant_id_drive_id_module_key_student_idx" ON "pr_interview_sessions"("tenant_id", "drive_id", "module_key", "student_id");

-- CreateIndex
CREATE INDEX "pr_interview_sessions_tenant_id_status_idx" ON "pr_interview_sessions"("tenant_id", "status");

-- AddForeignKey
ALTER TABLE "pr_ai_docs" ADD CONSTRAINT "pr_ai_docs_test_type_id_fkey" FOREIGN KEY ("test_type_id") REFERENCES "pr_test_types"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Hand-added (Prisma cannot express a partial unique index): a student can never hold two LIVE
-- sessions for the same drive stage.
CREATE UNIQUE INDEX "pr_interview_sessions_one_live" ON "pr_interview_sessions" ("drive_id", "module_key", "student_id") WHERE status IN ('created','active');
