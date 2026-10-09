-- CreateTable
CREATE TABLE "pr_nudges" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "title" VARCHAR(160),
    "message" TEXT NOT NULL,
    "audience_kind" VARCHAR(20) NOT NULL,
    "audience_ref" VARCHAR(120),
    "audience_branch" VARCHAR(120),
    "audience_label" VARCHAR(200) NOT NULL,
    "recipient_count" INTEGER NOT NULL DEFAULT 0,
    "created_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pr_nudges_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pr_nudge_recipients" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "nudge_id" TEXT NOT NULL,
    "student_id" TEXT NOT NULL,
    "read" BOOLEAN NOT NULL DEFAULT false,
    "read_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pr_nudge_recipients_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "pr_nudges_tenant_id_idx" ON "pr_nudges"("tenant_id");

-- CreateIndex
CREATE INDEX "pr_nudge_recipients_tenant_id_student_id_read_idx" ON "pr_nudge_recipients"("tenant_id", "student_id", "read");

-- CreateIndex
CREATE UNIQUE INDEX "pr_nudge_recipients_nudge_id_student_id_key" ON "pr_nudge_recipients"("nudge_id", "student_id");

-- AddForeignKey
ALTER TABLE "pr_nudge_recipients" ADD CONSTRAINT "pr_nudge_recipients_nudge_id_fkey" FOREIGN KEY ("nudge_id") REFERENCES "pr_nudges"("id") ON DELETE CASCADE ON UPDATE CASCADE;
