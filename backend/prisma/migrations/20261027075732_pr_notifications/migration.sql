-- CreateTable
CREATE TABLE "pr_notifications" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "type" VARCHAR(30) NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "body" TEXT,
    "data" JSONB NOT NULL DEFAULT '{}',
    "read" BOOLEAN NOT NULL DEFAULT false,
    "read_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pr_notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pr_device_tokens" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "token" VARCHAR(512) NOT NULL,
    "platform" VARCHAR(10) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "pr_device_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "pr_notifications_tenant_id_user_id_read_idx" ON "pr_notifications"("tenant_id", "user_id", "read");

-- CreateIndex
CREATE INDEX "pr_notifications_user_id_created_at_idx" ON "pr_notifications"("user_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "pr_device_tokens_token_key" ON "pr_device_tokens"("token");

-- CreateIndex
CREATE INDEX "pr_device_tokens_user_id_idx" ON "pr_device_tokens"("user_id");
