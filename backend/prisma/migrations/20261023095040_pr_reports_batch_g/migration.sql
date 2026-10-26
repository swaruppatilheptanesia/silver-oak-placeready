-- CreateTable
CREATE TABLE "pr_readiness_snapshots" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "student_id" TEXT NOT NULL,
    "overall" INTEGER NOT NULL,
    "band" VARCHAR(40) NOT NULL,
    "pillars" JSONB NOT NULL DEFAULT '{}',
    "computed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pr_readiness_snapshots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pr_ai_summaries" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "kind" VARCHAR(10) NOT NULL,
    "scope_key" VARCHAR(300) NOT NULL,
    "student_id" TEXT NOT NULL DEFAULT '',
    "input_hash" VARCHAR(64) NOT NULL,
    "model" VARCHAR(60) NOT NULL,
    "content" JSONB NOT NULL,
    "generated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pr_ai_summaries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pr_video_views" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "student_id" TEXT NOT NULL,
    "video_id" TEXT NOT NULL,
    "progress_pct" INTEGER NOT NULL DEFAULT 0,
    "completed" BOOLEAN NOT NULL DEFAULT false,
    "views" INTEGER NOT NULL DEFAULT 1,
    "first_viewed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_viewed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pr_video_views_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "pr_readiness_snapshots_tenant_id_student_id_computed_at_idx" ON "pr_readiness_snapshots"("tenant_id", "student_id", "computed_at");

-- CreateIndex
CREATE INDEX "pr_ai_summaries_tenant_id_student_id_idx" ON "pr_ai_summaries"("tenant_id", "student_id");

-- CreateIndex
CREATE UNIQUE INDEX "pr_ai_summaries_tenant_id_kind_scope_key_student_id_key" ON "pr_ai_summaries"("tenant_id", "kind", "scope_key", "student_id");

-- CreateIndex
CREATE INDEX "pr_video_views_tenant_id_student_id_idx" ON "pr_video_views"("tenant_id", "student_id");

-- CreateIndex
CREATE INDEX "pr_video_views_tenant_id_video_id_idx" ON "pr_video_views"("tenant_id", "video_id");

-- CreateIndex
CREATE UNIQUE INDEX "pr_video_views_student_id_video_id_key" ON "pr_video_views"("student_id", "video_id");
