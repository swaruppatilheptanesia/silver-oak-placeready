-- AlterTable
ALTER TABLE "pr_mock_sessions" ADD COLUMN     "av_limited" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "duration_sec" INTEGER,
ADD COLUMN     "feedback" TEXT,
ADD COLUMN     "question_order" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN     "rubric" JSONB,
ADD COLUMN     "segments" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN     "video_kind" VARCHAR(10),
ADD COLUMN     "video_url" TEXT;

