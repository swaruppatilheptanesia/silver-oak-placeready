-- AlterTable
ALTER TABLE "pr_interview_sessions" ADD COLUMN     "language" VARCHAR(10);

-- AlterTable
ALTER TABLE "pr_test_types" ADD COLUMN     "ai_languages" TEXT[] DEFAULT ARRAY['en-IN', 'hi-IN', 'gu-IN']::TEXT[];
