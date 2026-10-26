-- AlterTable
ALTER TABLE "pr_assessments" ADD COLUMN     "max_violations" INTEGER NOT NULL DEFAULT 3;

-- AlterTable
ALTER TABLE "pr_attempts" ADD COLUMN     "submit_reason" VARCHAR(20),
ADD COLUMN     "violation_count" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "violations" JSONB NOT NULL DEFAULT '[]';

-- AlterTable
ALTER TABLE "pr_drive_modules" ADD COLUMN     "max_violations" INTEGER NOT NULL DEFAULT 3;
