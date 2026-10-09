-- CreateTable
CREATE TABLE "pr_mock_interviews" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "drive_id" TEXT,
    "sou_event_id" TEXT,
    "module_key" VARCHAR(60) NOT NULL DEFAULT 'Mock Interview',
    "bank_id" TEXT,
    "time_limit_sec" INTEGER NOT NULL DEFAULT 120,
    "status" VARCHAR(20) NOT NULL DEFAULT 'Draft',
    "created_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "pr_mock_interviews_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pr_mock_questions" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "interview_id" TEXT NOT NULL,
    "prompt" TEXT NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "pr_mock_questions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pr_mock_sessions" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "interview_id" TEXT NOT NULL,
    "student_id" TEXT NOT NULL,
    "status" VARCHAR(20) NOT NULL DEFAULT 'in_progress',
    "started_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "submitted_at" TIMESTAMP(3),
    "reviewed_at" TIMESTAMP(3),
    "reviewed_by" TEXT,
    "reviewed_by_name" VARCHAR(160),
    "overall_score" INTEGER,

    CONSTRAINT "pr_mock_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pr_mock_answers" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "session_id" TEXT NOT NULL,
    "question_id" TEXT NOT NULL,
    "media_url" TEXT,
    "media_kind" VARCHAR(10) NOT NULL DEFAULT 'video',
    "duration_sec" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pr_mock_answers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pr_mock_comments" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "session_id" TEXT NOT NULL,
    "answer_id" TEXT,
    "body" TEXT NOT NULL,
    "author_id" TEXT,
    "author_name" VARCHAR(160),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pr_mock_comments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "pr_mock_interviews_tenant_id_idx" ON "pr_mock_interviews"("tenant_id");

-- CreateIndex
CREATE INDEX "pr_mock_interviews_drive_id_idx" ON "pr_mock_interviews"("drive_id");

-- CreateIndex
CREATE INDEX "pr_mock_questions_interview_id_idx" ON "pr_mock_questions"("interview_id");

-- CreateIndex
CREATE INDEX "pr_mock_sessions_tenant_id_interview_id_idx" ON "pr_mock_sessions"("tenant_id", "interview_id");

-- CreateIndex
CREATE INDEX "pr_mock_sessions_tenant_id_student_id_idx" ON "pr_mock_sessions"("tenant_id", "student_id");

-- CreateIndex
CREATE UNIQUE INDEX "pr_mock_sessions_interview_id_student_id_key" ON "pr_mock_sessions"("interview_id", "student_id");

-- CreateIndex
CREATE INDEX "pr_mock_answers_session_id_idx" ON "pr_mock_answers"("session_id");

-- CreateIndex
CREATE UNIQUE INDEX "pr_mock_answers_session_id_question_id_key" ON "pr_mock_answers"("session_id", "question_id");

-- CreateIndex
CREATE INDEX "pr_mock_comments_session_id_idx" ON "pr_mock_comments"("session_id");

-- AddForeignKey
ALTER TABLE "pr_mock_questions" ADD CONSTRAINT "pr_mock_questions_interview_id_fkey" FOREIGN KEY ("interview_id") REFERENCES "pr_mock_interviews"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pr_mock_sessions" ADD CONSTRAINT "pr_mock_sessions_interview_id_fkey" FOREIGN KEY ("interview_id") REFERENCES "pr_mock_interviews"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pr_mock_answers" ADD CONSTRAINT "pr_mock_answers_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "pr_mock_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pr_mock_answers" ADD CONSTRAINT "pr_mock_answers_question_id_fkey" FOREIGN KEY ("question_id") REFERENCES "pr_mock_questions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pr_mock_comments" ADD CONSTRAINT "pr_mock_comments_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "pr_mock_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
