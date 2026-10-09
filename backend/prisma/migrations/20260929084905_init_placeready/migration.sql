-- CreateTable
CREATE TABLE "pr_test_types" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "label" VARCHAR(120) NOT NULL,
    "description" TEXT,
    "is_standard" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "is_ai" BOOLEAN NOT NULL DEFAULT false,
    "ai_prompt" TEXT,
    "ai_reference_docs" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "created_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "pr_test_types_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pr_question_banks" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "test_type_id" TEXT NOT NULL,
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "created_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "pr_question_banks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pr_questions" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "bank_id" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "question_type_key" VARCHAR(60) NOT NULL,
    "difficulty" VARCHAR(20) NOT NULL,
    "options" JSONB NOT NULL DEFAULT '[]',
    "correct" JSONB,
    "marks" INTEGER NOT NULL DEFAULT 1,
    "reference_answer" TEXT,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "pr_questions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pr_video_categories" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "pr_video_categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pr_video_subcategories" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "category_id" TEXT NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "pr_video_subcategories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pr_practice_videos" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "title" VARCHAR(300) NOT NULL,
    "url" TEXT NOT NULL,
    "source" VARCHAR(40) NOT NULL DEFAULT 'youtube',
    "duration" VARCHAR(40),
    "category_id" TEXT,
    "sub_category_id" TEXT,
    "note" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "pr_practice_videos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pr_drives" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "company" VARCHAR(200) NOT NULL,
    "company_id" TEXT,
    "sou_event_id" TEXT,
    "type" VARCHAR(20) NOT NULL DEFAULT 'Graded',
    "status" VARCHAR(30) NOT NULL DEFAULT 'Draft',
    "cgpa_min" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "threshold" INTEGER NOT NULL DEFAULT 0,
    "eligible" VARCHAR(300) NOT NULL DEFAULT '',
    "eligible_count" INTEGER NOT NULL DEFAULT 0,
    "close_date" TIMESTAMP(3),
    "publish_from" TIMESTAMP(3),
    "visibility_ends" TIMESTAMP(3),
    "overall_time_on" BOOLEAN NOT NULL DEFAULT false,
    "overall_time_min" INTEGER,
    "jd" JSONB NOT NULL DEFAULT '{}',
    "jd_attached" BOOLEAN NOT NULL DEFAULT false,
    "created_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "pr_drives_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pr_drive_modules" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "drive_id" TEXT NOT NULL,
    "key" VARCHAR(60) NOT NULL,
    "kind" VARCHAR(10) NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "is_gate" BOOLEAN NOT NULL DEFAULT false,
    "gate_threshold" INTEGER NOT NULL DEFAULT 60,
    "num_questions" INTEGER,
    "time_min" INTEGER,
    "bank_id" TEXT,
    "attempts" INTEGER,
    "mix_easy" INTEGER,
    "mix_medium" INTEGER,
    "mix_hard" INTEGER,
    "auto_only" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "pr_drive_modules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pr_drive_registrations" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "drive_id" TEXT NOT NULL,
    "student_id" TEXT NOT NULL,
    "excluded" BOOLEAN NOT NULL DEFAULT false,
    "confirmed" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pr_drive_registrations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pr_drive_videos" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "drive_id" TEXT NOT NULL,
    "video_id" TEXT NOT NULL,
    "clicks" INTEGER NOT NULL DEFAULT 0,
    "watched" INTEGER NOT NULL DEFAULT 0,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pr_drive_videos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pr_gate_overrides" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "drive_id" TEXT NOT NULL,
    "student_id" TEXT NOT NULL,
    "reason" VARCHAR(300) NOT NULL,
    "granted_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pr_gate_overrides_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pr_eligibility_decisions" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "drive_id" TEXT NOT NULL,
    "student_id" TEXT NOT NULL,
    "action" VARCHAR(20) NOT NULL,
    "decided_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "pr_eligibility_decisions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pr_gd_scores" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "drive_id" TEXT NOT NULL,
    "student_id" TEXT NOT NULL,
    "scores" JSONB NOT NULL DEFAULT '{}',
    "absent" BOOLEAN NOT NULL DEFAULT false,
    "notes" TEXT,
    "scored_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "pr_gd_scores_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pr_grade_submissions" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "drive_id" TEXT NOT NULL,
    "student_id" TEXT NOT NULL,
    "module_key" VARCHAR(60) NOT NULL,
    "scores" JSONB NOT NULL DEFAULT '{}',
    "done" BOOLEAN NOT NULL DEFAULT false,
    "released" BOOLEAN NOT NULL DEFAULT false,
    "graded_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "pr_grade_submissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pr_assessments" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "drive_id" TEXT,
    "module_key" VARCHAR(60),
    "duration_min" INTEGER NOT NULL DEFAULT 20,
    "cutoff" INTEGER NOT NULL DEFAULT 60,
    "created_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "pr_assessments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pr_assessment_sections" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "assessment_id" TEXT NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "pr_assessment_sections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pr_assessment_questions" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "assessment_id" TEXT NOT NULL,
    "section_id" TEXT NOT NULL,
    "source_question_id" TEXT,
    "family" VARCHAR(20) NOT NULL,
    "eval" VARCHAR(10) NOT NULL DEFAULT 'auto',
    "prompt" TEXT NOT NULL,
    "marks" INTEGER NOT NULL DEFAULT 1,
    "config" JSONB NOT NULL DEFAULT '{}',
    "sort_order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "pr_assessment_questions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pr_attempts" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "assessment_id" TEXT NOT NULL,
    "student_id" TEXT NOT NULL,
    "drive_id" TEXT,
    "status" VARCHAR(20) NOT NULL DEFAULT 'in_progress',
    "started_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "submitted_at" TIMESTAMP(3),
    "earned" INTEGER,
    "possible" INTEGER,
    "pct" INTEGER,
    "band" VARCHAR(40),
    "passed" BOOLEAN,
    "ai_pending" INTEGER NOT NULL DEFAULT 0,
    "review_pending" INTEGER NOT NULL DEFAULT 0,
    "section_breakdown" JSONB NOT NULL DEFAULT '{}',

    CONSTRAINT "pr_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pr_answers" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "attempt_id" TEXT NOT NULL,
    "question_id" TEXT NOT NULL,
    "response" JSONB NOT NULL DEFAULT '{}',
    "auto_frac" DOUBLE PRECISION,
    "awarded" INTEGER,
    "graded" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pr_answers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pr_stage_results" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "drive_id" TEXT NOT NULL,
    "student_id" TEXT NOT NULL,
    "stage_key" VARCHAR(60) NOT NULL,
    "status" VARCHAR(20) NOT NULL,
    "score" INTEGER,
    "attempt_id" TEXT,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pr_stage_results_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "pr_test_types_tenant_id_is_active_idx" ON "pr_test_types"("tenant_id", "is_active");

-- CreateIndex
CREATE UNIQUE INDEX "pr_test_types_tenant_id_name_key" ON "pr_test_types"("tenant_id", "name");

-- CreateIndex
CREATE INDEX "pr_question_banks_tenant_id_idx" ON "pr_question_banks"("tenant_id");

-- CreateIndex
CREATE INDEX "pr_question_banks_test_type_id_idx" ON "pr_question_banks"("test_type_id");

-- CreateIndex
CREATE INDEX "pr_questions_tenant_id_idx" ON "pr_questions"("tenant_id");

-- CreateIndex
CREATE INDEX "pr_questions_bank_id_idx" ON "pr_questions"("bank_id");

-- CreateIndex
CREATE INDEX "pr_video_categories_tenant_id_idx" ON "pr_video_categories"("tenant_id");

-- CreateIndex
CREATE UNIQUE INDEX "pr_video_categories_tenant_id_name_key" ON "pr_video_categories"("tenant_id", "name");

-- CreateIndex
CREATE INDEX "pr_video_subcategories_tenant_id_idx" ON "pr_video_subcategories"("tenant_id");

-- CreateIndex
CREATE INDEX "pr_video_subcategories_category_id_idx" ON "pr_video_subcategories"("category_id");

-- CreateIndex
CREATE UNIQUE INDEX "pr_video_subcategories_category_id_name_key" ON "pr_video_subcategories"("category_id", "name");

-- CreateIndex
CREATE INDEX "pr_practice_videos_tenant_id_is_active_idx" ON "pr_practice_videos"("tenant_id", "is_active");

-- CreateIndex
CREATE INDEX "pr_practice_videos_category_id_idx" ON "pr_practice_videos"("category_id");

-- CreateIndex
CREATE INDEX "pr_drives_tenant_id_status_idx" ON "pr_drives"("tenant_id", "status");

-- CreateIndex
CREATE INDEX "pr_drives_tenant_id_type_idx" ON "pr_drives"("tenant_id", "type");

-- CreateIndex
CREATE INDEX "pr_drive_modules_drive_id_idx" ON "pr_drive_modules"("drive_id");

-- CreateIndex
CREATE INDEX "pr_drive_modules_tenant_id_idx" ON "pr_drive_modules"("tenant_id");

-- CreateIndex
CREATE INDEX "pr_drive_registrations_drive_id_idx" ON "pr_drive_registrations"("drive_id");

-- CreateIndex
CREATE INDEX "pr_drive_registrations_tenant_id_idx" ON "pr_drive_registrations"("tenant_id");

-- CreateIndex
CREATE UNIQUE INDEX "pr_drive_registrations_drive_id_student_id_key" ON "pr_drive_registrations"("drive_id", "student_id");

-- CreateIndex
CREATE INDEX "pr_drive_videos_drive_id_idx" ON "pr_drive_videos"("drive_id");

-- CreateIndex
CREATE UNIQUE INDEX "pr_drive_videos_drive_id_video_id_key" ON "pr_drive_videos"("drive_id", "video_id");

-- CreateIndex
CREATE INDEX "pr_gate_overrides_tenant_id_drive_id_idx" ON "pr_gate_overrides"("tenant_id", "drive_id");

-- CreateIndex
CREATE UNIQUE INDEX "pr_gate_overrides_drive_id_student_id_key" ON "pr_gate_overrides"("drive_id", "student_id");

-- CreateIndex
CREATE INDEX "pr_eligibility_decisions_tenant_id_drive_id_idx" ON "pr_eligibility_decisions"("tenant_id", "drive_id");

-- CreateIndex
CREATE UNIQUE INDEX "pr_eligibility_decisions_drive_id_student_id_key" ON "pr_eligibility_decisions"("drive_id", "student_id");

-- CreateIndex
CREATE INDEX "pr_gd_scores_tenant_id_drive_id_idx" ON "pr_gd_scores"("tenant_id", "drive_id");

-- CreateIndex
CREATE UNIQUE INDEX "pr_gd_scores_drive_id_student_id_key" ON "pr_gd_scores"("drive_id", "student_id");

-- CreateIndex
CREATE INDEX "pr_grade_submissions_tenant_id_drive_id_idx" ON "pr_grade_submissions"("tenant_id", "drive_id");

-- CreateIndex
CREATE UNIQUE INDEX "pr_grade_submissions_drive_id_student_id_module_key_key" ON "pr_grade_submissions"("drive_id", "student_id", "module_key");

-- CreateIndex
CREATE INDEX "pr_assessments_tenant_id_idx" ON "pr_assessments"("tenant_id");

-- CreateIndex
CREATE INDEX "pr_assessments_drive_id_idx" ON "pr_assessments"("drive_id");

-- CreateIndex
CREATE INDEX "pr_assessment_sections_assessment_id_idx" ON "pr_assessment_sections"("assessment_id");

-- CreateIndex
CREATE INDEX "pr_assessment_questions_assessment_id_idx" ON "pr_assessment_questions"("assessment_id");

-- CreateIndex
CREATE INDEX "pr_assessment_questions_section_id_idx" ON "pr_assessment_questions"("section_id");

-- CreateIndex
CREATE INDEX "pr_attempts_assessment_id_idx" ON "pr_attempts"("assessment_id");

-- CreateIndex
CREATE INDEX "pr_attempts_tenant_id_student_id_idx" ON "pr_attempts"("tenant_id", "student_id");

-- CreateIndex
CREATE INDEX "pr_answers_attempt_id_idx" ON "pr_answers"("attempt_id");

-- CreateIndex
CREATE UNIQUE INDEX "pr_answers_attempt_id_question_id_key" ON "pr_answers"("attempt_id", "question_id");

-- CreateIndex
CREATE INDEX "pr_stage_results_tenant_id_drive_id_idx" ON "pr_stage_results"("tenant_id", "drive_id");

-- CreateIndex
CREATE INDEX "pr_stage_results_tenant_id_student_id_idx" ON "pr_stage_results"("tenant_id", "student_id");

-- CreateIndex
CREATE UNIQUE INDEX "pr_stage_results_drive_id_student_id_stage_key_key" ON "pr_stage_results"("drive_id", "student_id", "stage_key");

-- AddForeignKey
ALTER TABLE "pr_question_banks" ADD CONSTRAINT "pr_question_banks_test_type_id_fkey" FOREIGN KEY ("test_type_id") REFERENCES "pr_test_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pr_questions" ADD CONSTRAINT "pr_questions_bank_id_fkey" FOREIGN KEY ("bank_id") REFERENCES "pr_question_banks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pr_video_subcategories" ADD CONSTRAINT "pr_video_subcategories_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "pr_video_categories"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pr_practice_videos" ADD CONSTRAINT "pr_practice_videos_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "pr_video_categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pr_practice_videos" ADD CONSTRAINT "pr_practice_videos_sub_category_id_fkey" FOREIGN KEY ("sub_category_id") REFERENCES "pr_video_subcategories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pr_drive_modules" ADD CONSTRAINT "pr_drive_modules_drive_id_fkey" FOREIGN KEY ("drive_id") REFERENCES "pr_drives"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pr_drive_registrations" ADD CONSTRAINT "pr_drive_registrations_drive_id_fkey" FOREIGN KEY ("drive_id") REFERENCES "pr_drives"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pr_drive_videos" ADD CONSTRAINT "pr_drive_videos_drive_id_fkey" FOREIGN KEY ("drive_id") REFERENCES "pr_drives"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pr_assessment_sections" ADD CONSTRAINT "pr_assessment_sections_assessment_id_fkey" FOREIGN KEY ("assessment_id") REFERENCES "pr_assessments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pr_assessment_questions" ADD CONSTRAINT "pr_assessment_questions_section_id_fkey" FOREIGN KEY ("section_id") REFERENCES "pr_assessment_sections"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pr_attempts" ADD CONSTRAINT "pr_attempts_assessment_id_fkey" FOREIGN KEY ("assessment_id") REFERENCES "pr_assessments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pr_answers" ADD CONSTRAINT "pr_answers_attempt_id_fkey" FOREIGN KEY ("attempt_id") REFERENCES "pr_attempts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
