-- AlterTable
ALTER TABLE "pr_drive_modules" ADD COLUMN     "score_rule" VARCHAR(10) NOT NULL DEFAULT 'highest',
ADD COLUMN     "unlock_mode" VARCHAR(10) NOT NULL DEFAULT 'auto';

-- CreateTable
CREATE TABLE "pr_stage_unlocks" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "drive_id" TEXT NOT NULL,
    "student_id" TEXT NOT NULL,
    "stage_key" VARCHAR(60) NOT NULL,
    "reason" VARCHAR(300) NOT NULL,
    "granted_by" TEXT,
    "granted_by_name" VARCHAR(200),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pr_stage_unlocks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pr_attempt_resets" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "drive_id" TEXT NOT NULL,
    "student_id" TEXT NOT NULL,
    "stage_key" VARCHAR(60) NOT NULL,
    "reason" VARCHAR(300) NOT NULL,
    "reset_by" TEXT,
    "reset_by_name" VARCHAR(200),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pr_attempt_resets_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "pr_stage_unlocks_tenant_id_drive_id_idx" ON "pr_stage_unlocks"("tenant_id", "drive_id");

-- CreateIndex
CREATE UNIQUE INDEX "pr_stage_unlocks_drive_id_student_id_stage_key_key" ON "pr_stage_unlocks"("drive_id", "student_id", "stage_key");

-- CreateIndex
CREATE INDEX "pr_attempt_resets_drive_id_student_id_stage_key_idx" ON "pr_attempt_resets"("drive_id", "student_id", "stage_key");

-- CreateIndex
CREATE INDEX "pr_attempt_resets_tenant_id_idx" ON "pr_attempt_resets"("tenant_id");
