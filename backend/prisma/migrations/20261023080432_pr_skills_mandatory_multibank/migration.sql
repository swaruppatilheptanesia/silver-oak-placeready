-- AlterTable
ALTER TABLE "pr_drive_modules" ADD COLUMN     "bank_sources" JSONB NOT NULL DEFAULT '[]';

-- AlterTable
ALTER TABLE "pr_questions" ADD COLUMN     "mandatory_order" INTEGER,
ADD COLUMN     "skill_ids" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "pr_test_types" ADD COLUMN     "ai_source_bank_ids" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- CreateTable
CREATE TABLE "pr_skills" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "pr_skills_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "pr_skills_tenant_id_idx" ON "pr_skills"("tenant_id");

-- CreateIndex
CREATE UNIQUE INDEX "pr_skills_tenant_id_name_key" ON "pr_skills"("tenant_id", "name");
