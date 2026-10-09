-- CreateTable
CREATE TABLE "pr_settings" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "key" VARCHAR(80) NOT NULL,
    "value" JSONB NOT NULL DEFAULT '{}',
    "updated_by" TEXT,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "pr_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pr_audit_logs" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "actor_id" TEXT,
    "actor_email" VARCHAR(200),
    "actor_role" VARCHAR(40),
    "action" VARCHAR(80) NOT NULL,
    "target" TEXT,
    "target_type" VARCHAR(40),
    "reason" TEXT,
    "tier" VARCHAR(16) NOT NULL DEFAULT 'standard',
    "meta" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pr_audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pr_deletion_requests" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "student_id" TEXT NOT NULL,
    "student_label" VARCHAR(200),
    "reason" TEXT NOT NULL,
    "status" VARCHAR(16) NOT NULL DEFAULT 'requested',
    "requested_by" TEXT,
    "requested_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewed_by" TEXT,
    "reviewed_by_name" VARCHAR(200),
    "reviewed_at" TIMESTAMP(3),
    "review_note" TEXT,
    "executed_by" TEXT,
    "executed_at" TIMESTAMP(3),

    CONSTRAINT "pr_deletion_requests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "pr_settings_tenant_id_idx" ON "pr_settings"("tenant_id");

-- CreateIndex
CREATE UNIQUE INDEX "pr_settings_tenant_id_key_key" ON "pr_settings"("tenant_id", "key");

-- CreateIndex
CREATE INDEX "pr_audit_logs_tenant_id_created_at_idx" ON "pr_audit_logs"("tenant_id", "created_at");

-- CreateIndex
CREATE INDEX "pr_deletion_requests_tenant_id_status_idx" ON "pr_deletion_requests"("tenant_id", "status");

-- CreateIndex
CREATE INDEX "pr_deletion_requests_tenant_id_student_id_idx" ON "pr_deletion_requests"("tenant_id", "student_id");
