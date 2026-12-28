/**
 * PlaceReady seed — default tenant + staff logins + standard Test Types, plus (outside production) a
 * couple of demo Drives and demo Assessments so every console screen has data on first load.
 * With NODE_ENV=production the demo content is skipped unless PR_SEED_DEMO=true.
 * Idempotent: re-running skips anything already present.
 *
 * Tenant resolution: PlaceReady stores `tenant_id` as an opaque scalar taken from the SOU JWT, so the
 * seed must target the SAME tenant id the logged-in TPO carries. It is resolved in this order:
 *   1. PR_SEED_TENANT_ID env var (explicit — set it to your SOU dev tenant id);
 *   2. the most-common tenant_id already present in pr_test_types (created by the lazy seed the first
 *      time anyone opened the content screens) or pr_drives;
 *   3. otherwise the seed prints guidance and exits without writing.
 *
 * Run:  PR_SEED_TENANT_ID=<sou-tenant-id> npm run db:seed   (or just `npm run db:seed` once you have
 * opened the PlaceReady content screens at least once so a tenant is discoverable).
 */
import { prisma } from '../src/config/database';
import { STANDARD_TEST_TYPES } from '../src/modules/pr-test-types/standard-test-types';
import { hashPassword } from '../src/shared/utils/password';

const IDENTITY_TENANT_SLUG = 'silver-oak-university';
const IDENTITY_DEFAULT_PASSWORD = 'Password@123';

/** Idempotently seed the default Tenant + one User per staff role (login identities). */
async function seedIdentity(): Promise<{ id: string }> {
  const tenant = await prisma.tenant.upsert({
    where: { slug: IDENTITY_TENANT_SLUG },
    update: {},
    create: {
      slug: IDENTITY_TENANT_SLUG,
      name: 'Silver Oak University',
      short_name: 'SOU',
      is_active: true,
    },
    select: { id: true },
  });

  const passwordHash = await hashPassword(IDENTITY_DEFAULT_PASSWORD);
  const staff: { email: string; role: string; name: string; department?: string; designation?: string }[] = [
    { email: 'superadmin@silveroak.ac.in', role: 'super_admin', name: 'System Administrator', designation: 'Super Admin' },
    { email: 'tpoadmin@silveroak.ac.in', role: 'tpo_admin', name: 'Dr. Rajesh Patel', department: 'Training & Placement', designation: 'TPO Director' },
    { email: 'tpoemployee@silveroak.ac.in', role: 'tpo_employee', name: 'Priya Shah', department: 'Training & Placement', designation: 'Placement Coordinator' },
    { email: 'faculty@silveroak.ac.in', role: 'faculty_coordinator', name: 'Prof. Amit Desai', department: 'Computer Science', designation: 'Faculty Coordinator' },
    { email: 'management@silveroak.ac.in', role: 'management', name: 'Dr. Vikas Modi', designation: 'Dean - Academics' },
  ];

  for (const u of staff) {
    await prisma.user.upsert({
      where: { tenant_id_email: { tenant_id: tenant.id, email: u.email } },
      update: {},
      create: {
        tenant_id: tenant.id,
        email: u.email,
        password_hash: passwordHash,
        role: u.role,
        name: u.name,
        department: u.department,
        designation: u.designation,
        is_active: true,
      },
    });
  }
  console.log(`Identity: tenant ${IDENTITY_TENANT_SLUG} (${tenant.id}) + ${staff.length} staff users (password: ${IDENTITY_DEFAULT_PASSWORD})`);
  return tenant;
}

/** Resolve the tenant id to seed under (see file header). Returns null when none can be determined. */
async function resolveTenantId(): Promise<string | null> {
  const fromEnv = process.env.PR_SEED_TENANT_ID?.trim();
  if (fromEnv) return fromEnv;

  // Fall back to a tenant already present in the PR DB (lazy-seeded test types, or prior drives).
  const existingType = await prisma.prTestType.findFirst({ select: { tenant_id: true }, orderBy: { created_at: 'asc' } });
  if (existingType) return existingType.tenant_id;
  const existingDrive = await prisma.prDrive.findFirst({ select: { tenant_id: true }, orderBy: { created_at: 'asc' } });
  if (existingDrive) return existingDrive.tenant_id;

  return null;
}

/** Ensure the 7 standard Test Types exist for the tenant (idempotent). */
async function seedTestTypes(tenantId: string): Promise<void> {
  const result = await prisma.prTestType.createMany({
    data: STANDARD_TEST_TYPES.map((t) => ({
      tenant_id: tenantId,
      name: t.name,
      label: t.label,
      is_standard: true,
      is_ai: t.is_ai ?? false,
      // Without this the column default ("auto") would make Group Discussion and the AI types auto-graded.
      evaluation: t.evaluation ?? (t.is_ai ? 'ai' : 'auto'),
    })),
    skipDuplicates: true,
  });
  console.log(`  Test Types: +${result.count} (of ${STANDARD_TEST_TYPES.length})`);
}

/** One builder module definition used by the demo drives. */
interface SeedModule {
  key: string;
  kind: 'auto' | 'ai' | 'manual';
  is_gate?: boolean;
  gate_threshold?: number;
  num_questions?: number;
  time_min?: number;
  attempts?: number;
  mix?: { easy: number; medium: number; hard: number };
  auto_only?: boolean;
}

/** Create a demo drive (with modules) if one with the same name doesn't already exist. */
async function seedDrive(
  tenantId: string,
  drive: {
    name: string;
    company: string;
    threshold: number;
    eligible: string;
    cgpa_min: number;
    jd: Record<string, string>;
    modules: SeedModule[];
  },
): Promise<string | null> {
  const existing = await prisma.prDrive.findFirst({ where: { tenant_id: tenantId, name: drive.name }, select: { id: true } });
  if (existing) {
    console.log(`  Drive "${drive.name}": already exists (skipped)`);
    return existing.id;
  }
  const created = await prisma.prDrive.create({
    data: {
      tenant_id: tenantId,
      name: drive.name,
      company: drive.company,
      type: 'Graded',
      status: 'Published',
      cgpa_min: drive.cgpa_min,
      threshold: drive.threshold,
      eligible: drive.eligible,
      eligible_count: 0,
      overall_time_on: true,
      overall_time_min: 120,
      jd: drive.jd,
      jd_attached: true,
      modules: {
        create: drive.modules.map((m, i) => ({
          tenant_id: tenantId,
          key: m.key,
          kind: m.kind,
          enabled: true,
          is_gate: m.is_gate ?? false,
          gate_threshold: m.gate_threshold ?? 60,
          num_questions: m.num_questions ?? null,
          time_min: m.time_min ?? null,
          attempts: m.attempts ?? null,
          mix_easy: m.mix?.easy ?? null,
          mix_medium: m.mix?.medium ?? null,
          mix_hard: m.mix?.hard ?? null,
          auto_only: m.auto_only ?? true,
          sort_order: i,
        })),
      },
    },
    select: { id: true },
  });
  console.log(`  Drive "${drive.name}": created`);
  return created.id;
}

/** One demo question spec. */
interface SeedQuestion { family: string; eval: 'auto' | 'ai' | 'manual'; prompt: string; marks: number; config?: Record<string, unknown>; }

/** Create a demo assessment (sections + questions) if one with the same name doesn't already exist. */
async function seedAssessment(
  tenantId: string,
  spec: {
    name: string;
    drive_id?: string | null;
    module_key?: string | null;
    duration_min: number;
    cutoff: number;
    sections: { name: string; questions: SeedQuestion[] }[];
  },
): Promise<void> {
  const existing = await prisma.prAssessment.findFirst({ where: { tenant_id: tenantId, name: spec.name }, select: { id: true } });
  if (existing) {
    console.log(`  Assessment "${spec.name}": already exists (skipped)`);
    return;
  }
  const assessment = await prisma.prAssessment.create({
    data: {
      tenant_id: tenantId,
      name: spec.name,
      drive_id: spec.drive_id ?? null,
      module_key: spec.module_key ?? null,
      duration_min: spec.duration_min,
      cutoff: spec.cutoff,
    },
    select: { id: true },
  });
  for (const [si, section] of spec.sections.entries()) {
    const createdSection = await prisma.prAssessmentSection.create({
      data: { tenant_id: tenantId, assessment_id: assessment.id, name: section.name, sort_order: si },
      select: { id: true },
    });
    if (section.questions.length) {
      await prisma.prAssessmentQuestion.createMany({
        data: section.questions.map((q, qi) => ({
          tenant_id: tenantId,
          assessment_id: assessment.id,
          section_id: createdSection.id,
          family: q.family,
          eval: q.eval,
          prompt: q.prompt,
          marks: q.marks,
          config: (q.config ?? {}) as object,
          sort_order: qi,
        })),
      });
    }
  }
  console.log(`  Assessment "${spec.name}": created`);
}

async function main(): Promise<void> {
  // Identity (tenant + staff logins) is always seeded first.
  const identityTenant = await seedIdentity();

  // Pr* demo data targets PR_SEED_TENANT_ID / a pr-row-discovered tenant if present, else the
  // just-seeded identity tenant so the content screens have data out of the box.
  const tenantId = (await resolveTenantId()) ?? identityTenant.id;
  console.log(`Seeding PlaceReady data for tenant ${tenantId}…`);

  await seedTestTypes(tenantId);

  // Demo drives / assessments are for development only. A production install (NODE_ENV=production) gets just
  // the tenant, staff logins and standard test types, unless PR_SEED_DEMO=true asks for the demo content.
  const seedDemo = process.env.NODE_ENV !== 'production' || process.env.PR_SEED_DEMO === 'true';
  if (!seedDemo) {
    console.log('  Demo drives and assessments skipped (NODE_ENV=production; set PR_SEED_DEMO=true to add them).');
    console.log('Done.');
    return;
  }

  const tcsId = await seedDrive(tenantId, {
    name: 'TCS Digital — Demo',
    company: 'Tata Consultancy Services',
    threshold: 65,
    cgpa_min: 6.5,
    eligible: 'B.Tech CSE/IT · 2026 · CGPA ≥ 6.5',
    jd: {
      company: 'Tata Consultancy Services',
      role: 'Digital Software Engineer',
      skills: 'DSA, DBMS, OOP, System Design basics',
      eligibility: 'B.Tech CSE/IT 2026, CGPA ≥ 6.5, no active backlogs',
      ctc: '7.0 LPA',
      location: 'Pan-India',
      competencies: 'Problem solving, communication, ownership',
    },
    modules: [
      { key: 'Aptitude', kind: 'auto', is_gate: true, gate_threshold: 60, num_questions: 20, time_min: 30, attempts: 1, mix: { easy: 40, medium: 40, hard: 20 }, auto_only: true },
      { key: 'Technical', kind: 'auto', num_questions: 25, time_min: 40, attempts: 1, mix: { easy: 30, medium: 50, hard: 20 }, auto_only: true },
      { key: 'Coding', kind: 'auto', num_questions: 2, time_min: 45, attempts: 2, mix: { easy: 0, medium: 50, hard: 50 }, auto_only: false },
      { key: 'HR', kind: 'ai', time_min: 15 },
    ],
  });

  const infosysId = await seedDrive(tenantId, {
    name: 'Infosys SP — Demo',
    company: 'Infosys',
    threshold: 60,
    cgpa_min: 6.0,
    eligible: 'All branches · 2026 · CGPA ≥ 6.0',
    jd: {
      company: 'Infosys',
      role: 'Systems Engineer (Specialist Programmer)',
      skills: 'Programming fundamentals, SQL, aptitude',
      eligibility: 'All branches 2026, CGPA ≥ 6.0',
      ctc: '9.0 LPA',
      location: 'Bengaluru / Pune / Hyderabad',
      competencies: 'Logical reasoning, coding, communication',
    },
    modules: [
      { key: 'Aptitude', kind: 'auto', is_gate: true, gate_threshold: 55, num_questions: 20, time_min: 25, attempts: 1, mix: { easy: 50, medium: 35, hard: 15 }, auto_only: true },
      { key: 'Group Discussion', kind: 'manual', auto_only: false },
    ],
  });

  // A demo assessment attached to the TCS "Coding" module — surfaces in the drive's manual-grading tab.
  if (tcsId) {
    await seedAssessment(tenantId, {
      name: 'TCS Coding Round — Demo',
      drive_id: tcsId,
      module_key: 'Coding',
      duration_min: 45,
      cutoff: 50,
      sections: [
        {
          name: 'Coding',
          questions: [
            { family: 'code', eval: 'manual', prompt: 'Given an array of integers, return the indices of the two numbers that add up to a target. Explain your approach and write the solution.', marks: 10 },
            { family: 'long', eval: 'ai', prompt: 'Describe the time and space complexity of your solution and how you would optimise it further.', marks: 5 },
          ],
        },
      ],
    });

    // An auto-scored Aptitude paper attached to the TCS "Aptitude" module so the funnel has an
    // instantly-graded launchable stage (the mobile student journey lands here first).
    await seedAssessment(tenantId, {
      name: 'TCS Aptitude Round — Demo',
      drive_id: tcsId,
      module_key: 'Aptitude',
      duration_min: 20,
      cutoff: 60,
      sections: [
        {
          name: 'Quantitative',
          questions: [
            { family: 'single', eval: 'auto', prompt: 'If a train travels 60 km in 45 minutes, what is its speed in km/h?', marks: 2, config: { options: ['60', '75', '80', '90'], correct: 2, difficulty: 'Easy' } },
            { family: 'single', eval: 'auto', prompt: 'What is 15% of 240?', marks: 2, config: { options: ['30', '36', '40', '48'], correct: 1, difficulty: 'Easy' } },
            { family: 'multi', eval: 'auto', prompt: 'Which of the following are prime numbers?', marks: 3, config: { options: ['2', '9', '11', '15'], correctMulti: [0, 2], difficulty: 'Medium' } },
          ],
        },
        {
          name: 'Logical',
          questions: [
            { family: 'single', eval: 'auto', prompt: 'Find the next number: 2, 6, 12, 20, ?', marks: 3, config: { options: ['28', '30', '32', '36'], correct: 1, difficulty: 'Medium' } },
          ],
        },
      ],
    });
  }

  // Register a demo student to the drives so the mobile journey (GET /pr/drives/mine) is non-empty.
  const studentId = process.env.PR_SEED_STUDENT_ID?.trim();
  if (studentId) {
    const driveIds = [tcsId, infosysId].filter((x): x is string => !!x);
    for (const driveId of driveIds) {
      await prisma.prDriveRegistration.upsert({
        where: { drive_id_student_id: { drive_id: driveId, student_id: studentId } },
        create: { tenant_id: tenantId, drive_id: driveId, student_id: studentId, excluded: false, confirmed: true },
        update: { excluded: false, confirmed: true },
      });
    }
    console.log(`  Registered student ${studentId} to ${driveIds.length} drive(s).`);
  } else {
    console.log('  (Set PR_SEED_STUDENT_ID=<SOU Student.id> to register a demo student to the drives.)');
  }

  // A standalone demo assessment for the Assessment Builder list.
  await seedAssessment(tenantId, {
    name: 'Aptitude — Demo Paper',
    duration_min: 30,
    cutoff: 40,
    sections: [
      {
        name: 'Quantitative',
        questions: [
          { family: 'single', eval: 'auto', prompt: 'If a train travels 60 km in 45 minutes, what is its speed in km/h?', marks: 2, config: { options: ['60', '75', '80', '90'], correct: 2, difficulty: 'Easy' } },
          { family: 'single', eval: 'auto', prompt: 'A prime number is divisible only by 1 and itself.', marks: 1, config: { options: ['True', 'False'], correct: 0, difficulty: 'Easy' } },
        ],
      },
      {
        name: 'Verbal',
        questions: [
          { family: 'short', eval: 'auto', prompt: 'Fill in the blank: The antonym of "expand" is ______.', marks: 1, config: { answerKey: 'contract', difficulty: 'Medium' } },
        ],
      },
    ],
  });

  console.log('Done.');
}

main()
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
