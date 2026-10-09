-- CreateTable
CREATE TABLE "pr_readiness" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "student_id" TEXT NOT NULL,
    "overall" INTEGER NOT NULL,
    "band" VARCHAR(40) NOT NULL,
    "pillars" JSONB NOT NULL DEFAULT '{}',
    "stages_total" INTEGER NOT NULL DEFAULT 0,
    "drives_total" INTEGER NOT NULL DEFAULT 0,
    "computed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pr_readiness_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "pr_readiness_tenant_id_idx" ON "pr_readiness"("tenant_id");

-- CreateIndex
CREATE UNIQUE INDEX "pr_readiness_tenant_id_student_id_key" ON "pr_readiness"("tenant_id", "student_id");
