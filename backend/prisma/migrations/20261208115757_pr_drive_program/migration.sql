-- AlterTable
ALTER TABLE "pr_drives" ADD COLUMN     "academic_year" VARCHAR(20),
ADD COLUMN     "posting_type" VARCHAR(200),
ADD COLUMN     "posting_type_id" TEXT;

-- CreateIndex
CREATE INDEX "pr_drives_tenant_id_academic_year_idx" ON "pr_drives"("tenant_id", "academic_year");

