-- CreateTable
CREATE TABLE "pr_tenants" (
    "id" TEXT NOT NULL,
    "slug" VARCHAR(50) NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "short_name" VARCHAR(100),
    "logo_url" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "config" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "pr_tenants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pr_users" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "email" VARCHAR(255) NOT NULL,
    "password_hash" VARCHAR(255) NOT NULL,
    "role" VARCHAR(30) NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "phone" VARCHAR(20),
    "department" VARCHAR(200),
    "designation" VARCHAR(100),
    "crm_employee_code" VARCHAR(50),
    "institutes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "courses" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "branches" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "last_login_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "pr_users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pr_refresh_tokens" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "token" VARCHAR(500) NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "revoked" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pr_refresh_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pr_students" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "enrollment_number" VARCHAR(50) NOT NULL,
    "roll_number" TEXT,
    "temporary_enrolment_no" TEXT,
    "full_name" VARCHAR(200) NOT NULL,
    "email" TEXT,
    "mobile" TEXT,
    "date_of_birth" TIMESTAMP(3),
    "gender" TEXT,
    "category" TEXT,
    "aadhaar_number" TEXT,
    "department" TEXT,
    "batch" TEXT,
    "course" TEXT,
    "branch" TEXT,
    "institute" TEXT,
    "parent_name" TEXT,
    "parent_contact_no" TEXT,
    "blood_group" TEXT,
    "program_name" TEXT,
    "admission_year" INTEGER,
    "current_semester" TEXT,
    "current_semester_spi" DOUBLE PRECISION,
    "current_semester_cpi" DOUBLE PRECISION,
    "current_semester_cgpa" DOUBLE PRECISION,
    "exam_form_status" TEXT,
    "overall_attendance_percentage" DOUBLE PRECISION,
    "board10" TEXT,
    "passing_year10" INTEGER,
    "board12_or_diploma" TEXT,
    "passing_year12_or_diploma" INTEGER,
    "pass_out_date" TEXT,
    "residential_address" TEXT,
    "permanent_address" TEXT,
    "profile_photo_url" TEXT,
    "skills" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "verification_status" VARCHAR(16) NOT NULL DEFAULT 'pending',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "pr_students_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "pr_tenants_slug_key" ON "pr_tenants"("slug");

-- CreateIndex
CREATE INDEX "pr_users_tenant_id_role_idx" ON "pr_users"("tenant_id", "role");

-- CreateIndex
CREATE UNIQUE INDEX "pr_users_tenant_id_email_key" ON "pr_users"("tenant_id", "email");

-- CreateIndex
CREATE UNIQUE INDEX "pr_refresh_tokens_token_key" ON "pr_refresh_tokens"("token");

-- CreateIndex
CREATE INDEX "pr_refresh_tokens_user_id_idx" ON "pr_refresh_tokens"("user_id");

-- CreateIndex
CREATE INDEX "pr_refresh_tokens_token_idx" ON "pr_refresh_tokens"("token");

-- CreateIndex
CREATE UNIQUE INDEX "pr_students_user_id_key" ON "pr_students"("user_id");

-- CreateIndex
CREATE INDEX "pr_students_tenant_id_idx" ON "pr_students"("tenant_id");

-- CreateIndex
CREATE UNIQUE INDEX "pr_students_tenant_id_enrollment_number_key" ON "pr_students"("tenant_id", "enrollment_number");

-- AddForeignKey
ALTER TABLE "pr_users" ADD CONSTRAINT "pr_users_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "pr_tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pr_refresh_tokens" ADD CONSTRAINT "pr_refresh_tokens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "pr_users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pr_students" ADD CONSTRAINT "pr_students_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "pr_users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
