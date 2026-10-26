-- CreateTable
CREATE TABLE "pr_prompt_templates" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "category" VARCHAR(20) NOT NULL DEFAULT 'other',
    "body" TEXT NOT NULL,
    "created_by" TEXT,
    "created_by_name" VARCHAR(200),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "pr_prompt_templates_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "pr_prompt_templates_tenant_id_idx" ON "pr_prompt_templates"("tenant_id");
