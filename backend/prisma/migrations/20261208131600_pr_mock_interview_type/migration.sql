-- AlterTable
ALTER TABLE "pr_drive_modules" ADD COLUMN     "mock_interview_id" TEXT;

-- AlterTable
ALTER TABLE "pr_mock_interviews" ADD COLUMN     "type" VARCHAR(20) NOT NULL DEFAULT 'practice';

