-- AlterTable
ALTER TABLE "pr_practice_videos" ADD COLUMN     "company_id" TEXT;

-- CreateTable
CREATE TABLE "pr_video_companies" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "pr_video_companies_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "pr_video_companies_tenant_id_idx" ON "pr_video_companies"("tenant_id");

-- CreateIndex
CREATE UNIQUE INDEX "pr_video_companies_tenant_id_name_key" ON "pr_video_companies"("tenant_id", "name");

-- CreateIndex
CREATE INDEX "pr_practice_videos_company_id_idx" ON "pr_practice_videos"("company_id");

-- AddForeignKey
ALTER TABLE "pr_practice_videos" ADD CONSTRAINT "pr_practice_videos_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "pr_video_companies"("id") ON DELETE SET NULL ON UPDATE CASCADE;

