import { Prisma } from '@prisma/client';
import { prisma } from '../../config/database';
import { AppError, AuthorizationError, BusinessRuleError, ConflictError, NotFoundError } from '../../shared/errors';
import { writeAudit } from '../../shared/utils/audit';
import { paginate, buildPrismaQuery } from '../../shared/utils/pagination';
import { souGetEvent, souGetPosting, souGetAdminStudent } from '../../shared/utils/sou-client';
import { logger } from '../../config/logger';
import {
  bankIdsWithCode,
  checkModuleSupply,
  ensureDrivePapers,
  moduleBankSources,
  moduleWebOnly,
  paperIdsWithCode,
  type BankSource,
  type SupplyIssue,
  type SupplyModule,
} from './drive-paper';
import { env } from '../../config/env';
import { buildStudentStages, loadLatestResets, loadUnlocks, needsManualUnlock, normalizeScoreRule } from './stage-lock';
import { driveReadinessMap } from './my-drive-report';
import { pillarFor } from '../pr-readiness/pr-readiness.service';
import { applyManualGrades, attemptsAllowed, reopenManualGrades, violationLog, type CodeRunResults, type ProctorViolation } from '../pr-assessments/pr-assessment.service';
import { notifyStudents } from '../pr-notifications/pr-notifications.service';
import { languageOptions } from '../../shared/interview-languages';
import { resolveDriveProgram } from './drive-program';
import type {
  QueryDrivesInput,
  CreateDriveInput,
  UpdateDriveInput,
  MatrixQueryInput,
  GradingQueryInput,
  EligibilityQueryInput,
  UnlockStagesInput,
  ResetAttemptsInput,
  EligibilityDecisionInput,
  SubmitGradingInput,
  GdScoreInput,
  JdExtractInput,
  BuilderModuleInput,
} from './pr-drive.schema';

// PrStageResult.status → matrix cell state + human label. `passed`/`completed` count as cleared.
const CELL_STATE: Record<string, { state: string; label: string }> = {
  passed: { state: 'passed', label: 'Cleared' },
  completed: { state: 'passed', label: 'Cleared' },
  active: { state: 'active', label: 'In progress' },
  readonly: { state: 'active', label: 'In progress' },
  // Test with written answers submitted, waiting for the grader — not cleared (holds a gate).
  pending_review: { state: 'active', label: 'Awaiting review' },
  failed: { state: 'dropped', label: 'Dropped off' },
  dropped: { state: 'dropped', label: 'Dropped off' },
  locked: { state: 'locked', label: 'Not started' },
  notStarted: { state: 'locked', label: 'Not started' },
};

const MATRIX_BUCKETS = ['inprogress', 'cleared', 'dropped', 'notstarted'] as const;
const ELIGIBILITY_BUCKETS = ['eligible', 'borderline', 'notEligible', 'decided'] as const;
const ELIGIBILITY_MARGIN = 8; // % below the threshold that still counts as "borderline".
const FUNNEL_DECAY = 0.74; // monotonic fallback factor used when no stage results exist yet.

type DriveWithModules = Prisma.PrDriveGetPayload<{ include: { modules: true } }>;

/**
 * Normalized SOU student shape consumed by the drive views. PlaceReady owns no Student/AcademicProfile
 * tables — these rows are fetched from the SOU backend over HTTP (souGetAdminStudent) and normalized
 * here to the field names the matrix/eligibility/grading/GD-roster views already use, so the row-building
 * code below is unchanged.
 */
type StudentRow = {
  full_name: string;
  enrollment_number: string;
  branch: string | null;
  department: string | null;
  institute: string | null;
  batch: string | null;
  academic_profile: { cgpa: number | null } | null;
};

/** Raw SOU admin student payload (GET /admin/students/:id) — only the fields we consume. */
interface SouAdminStudent {
  student_id: string;
  full_name?: string | null;
  enrollment_number?: string | null;
  roll_number?: string | null;
  branch?: string | null;
  department?: string | null;
  institute_name?: string | null;
  batch_year?: string | null;
  academicProfile?: { cgpa?: number | null } | null;
}

/**
 * Deterministic 4-digit anonymised candidate code from a student id (stable across requests).
 * @param studentId SOU student id
 * @returns zero-padded 4-digit string
 */
function candidateCode(studentId: string): string {
  let hash = 0;
  for (let i = 0; i < studentId.length; i += 1) {
    hash = (hash * 31 + studentId.charCodeAt(i)) >>> 0;
  }
  return String(hash % 10000).padStart(4, '0');
}

/**
 * Load a drive (with ordered modules) scoped to the tenant, or throw.
 * @throws NotFoundError PR_DRIVE_NOT_FOUND
 */
async function requireDrive(id: string, tenantId: string): Promise<DriveWithModules> {
  const drive = await prisma.prDrive.findFirst({
    where: { id, tenant_id: tenantId },
    include: { modules: { orderBy: { sort_order: 'asc' } } },
  });
  if (!drive) throw new NotFoundError('Drive', 'PR_DRIVE_NOT_FOUND');
  return drive;
}

/** Count of non-excluded registrations for a drive. */
async function countRegistered(driveId: string): Promise<number> {
  return prisma.prDriveRegistration.count({ where: { drive_id: driveId, excluded: false } });
}

/** Ordered stage keys + gate-threshold map for a drive's modules. */
function stagesAndGates(modules: DriveWithModules['modules']) {
  const ordered = [...modules].sort((a, b) => a.sort_order - b.sort_order);
  const stages = ordered.map((m) => m.key);
  const gates: Record<string, number> = {};
  ordered.forEach((m) => {
    if (m.is_gate) gates[m.key] = m.gate_threshold;
  });
  return { stages, gates };
}

/**
 * Validate that every auto module carrying a difficulty mix sums to exactly 100.
 * @throws BusinessRuleError PR_DRIVE_MIX_INVALID
 */
function assertMixValid(modules: BuilderModuleInput[]): void {
  for (const m of modules) {
    if (m.kind === 'auto' && m.mix) {
      const sum = m.mix.easy + m.mix.medium + m.mix.hard;
      if (sum !== 100) {
        throw new BusinessRuleError(
          `Difficulty mix for module "${m.key}" must sum to 100 (got ${sum})`,
          'PR_DRIVE_MIX_INVALID',
        );
      }
    }
  }
}

/** Ordered bank sources of a builder module (legacy bank_id + num_questions map to one source). */
function builderBankSources(m: BuilderModuleInput): BankSource[] {
  if (m.kind !== 'auto') return [];
  if (m.bank_sources?.length) return m.bank_sources;
  return m.bank_id ? [{ bank_id: m.bank_id, num_questions: m.num_questions && m.num_questions > 0 ? m.num_questions : 10 }] : [];
}

/** Enabled auto modules → what paper supply depends on. */
function supplyModules(modules: BuilderModuleInput[]): SupplyModule[] {
  return modules
    .filter((m) => m.kind === 'auto' && m.enabled)
    .map((m) => ({
      key: m.key,
      auto_only: m.auto_only,
      sources: builderBankSources(m),
      mix: m.mix ?? { easy: 0, medium: 0, hard: 0 },
    }));
}

/** Live supply check for the builder (SR 12): issues per module/bank, empty when all papers can be built. */
export async function checkSupply(tenantId: string, modules: BuilderModuleInput[]): Promise<{ issues: SupplyIssue[] }> {
  return { issues: await checkModuleSupply(tenantId, supplyModules(modules)) };
}

/**
 * Publishing is refused while any module's banks can't supply its paper (SR 12).
 * @throws AppError 422 PR_DRIVE_PAPER_SHORTFALL with one detail per issue
 */
function assertNoShortfall(issues: SupplyIssue[]) {
  if (!issues.length) return;
  const first = issues[0];
  const where = first.bank_name ? `"${first.module}" · ${first.bank_name}` : `"${first.module}"`;
  throw new AppError(
    `Can't publish — ${where}: ${first.message}${issues.length > 1 ? ` (+${issues.length - 1} more)` : ''}`,
    422,
    'PR_DRIVE_PAPER_SHORTFALL',
    issues.map((i) => ({ field: i.bank_name ? `${i.module} · ${i.bank_name}` : i.module, message: i.message })),
  );
}

/**
 * SR 54: a TPO Communication Practice stage always scores into the Communication readiness pillar, which is
 * decided by the stage key's text — so its key is prefixed when the test name alone wouldn't match.
 */
export function mockStageKey(key: string): string {
  const k = key.trim();
  return pillarFor(k).key === 'communication' ? k : `Communication · ${k}`.slice(0, 60).trim();
}

/** Builder modules with their final stage keys (mock stages normalized by mockStageKey). */
function normalizeModules(modules: BuilderModuleInput[]): BuilderModuleInput[] {
  return modules.map((m) => (m.kind === 'mock' ? { ...m, key: mockStageKey(m.key) } : m));
}

/**
 * SR 54: check the communication tests picked for mock stages — each must be this tenant's, of type
 * communication, not closed and not a stage of another drive. Publishing also needs every mock stage to have
 * a test, and each test to be published (students can't start a draft test).
 * @throws BusinessRuleError PR_MOCK_STAGE_NO_TEST / PR_MOCK_NOT_FOUND / PR_MOCK_NOT_COMMUNICATION / PR_MOCK_CLOSED / PR_MOCK_NOT_PUBLISHED
 * @throws ConflictError PR_MOCK_ALREADY_LINKED
 */
async function assertMockModules(tenantId: string, driveId: string | null, modules: BuilderModuleInput[], publish: boolean) {
  const mocks = modules.filter((m) => m.kind === 'mock');
  if (!mocks.length) return;
  if (publish) {
    const missing = mocks.find((m) => m.enabled && !m.mock_interview_id);
    if (missing) throw new BusinessRuleError(`Pick a TPO Communication Practice test for "${missing.key}" before publishing.`, 'PR_MOCK_STAGE_NO_TEST');
  }
  const ids = mocks.map((m) => m.mock_interview_id).filter((x): x is string => !!x);
  if (new Set(ids).size !== ids.length) throw new BusinessRuleError('A communication test can be added only once per drive.', 'PR_MOCK_DUPLICATE');
  if (!ids.length) return;
  const tests = await prisma.prMockInterview.findMany({
    where: { tenant_id: tenantId, id: { in: ids } },
    select: { id: true, name: true, type: true, status: true, drive_id: true },
  });
  const byId = new Map(tests.map((t) => [t.id, t]));
  const otherDriveIds = [...new Set(tests.map((t) => t.drive_id).filter((d): d is string => !!d && d !== driveId))];
  // A link to a drive that no longer has the test as a stage is stale — it doesn't block reuse.
  const liveLinks = otherDriveIds.length
    ? await prisma.prDriveModule.findMany({
        where: { tenant_id: tenantId, drive_id: { in: otherDriveIds }, kind: 'mock', mock_interview_id: { in: ids } },
        select: { mock_interview_id: true, drive: { select: { name: true } } },
      })
    : [];
  for (const id of ids) {
    const t = byId.get(id);
    if (!t) throw new BusinessRuleError('A selected communication test no longer exists.', 'PR_MOCK_NOT_FOUND');
    if (t.type !== 'communication') throw new BusinessRuleError(`"${t.name}" is a practice interview, not a TPO Communication Practice test.`, 'PR_MOCK_NOT_COMMUNICATION');
    if (t.status === 'Closed') throw new BusinessRuleError(`"${t.name}" is closed — reopen it or pick another test.`, 'PR_MOCK_CLOSED');
    if (publish && t.status !== 'Published') throw new BusinessRuleError(`Publish the communication test "${t.name}" (Mock Interviews) before publishing the drive.`, 'PR_MOCK_NOT_PUBLISHED');
    const taken = liveLinks.find((l) => l.mock_interview_id === id);
    if (taken) throw new ConflictError(`"${t.name}" is already a stage of the drive "${taken.drive.name}".`, 'PR_MOCK_ALREADY_LINKED');
  }
}

/**
 * SR 54: point each mock stage's communication test at this drive (drive_id + module_key = the stage key,
 * so reviews write the right stage result) and release tests this drive no longer uses.
 */
async function syncMockLinks(tenantId: string, driveId: string, souEventId: string | null) {
  const mocks = await prisma.prDriveModule.findMany({
    where: { tenant_id: tenantId, drive_id: driveId, kind: 'mock', mock_interview_id: { not: null } },
    select: { key: true, mock_interview_id: true },
  });
  const keep = mocks.map((m) => m.mock_interview_id as string);
  await prisma.$transaction([
    prisma.prMockInterview.updateMany({
      where: { tenant_id: tenantId, drive_id: driveId, type: 'communication', ...(keep.length ? { id: { notIn: keep } } : {}) },
      data: { drive_id: null, sou_event_id: null },
    }),
    ...mocks.map((m) =>
      prisma.prMockInterview.updateMany({
        where: { tenant_id: tenantId, id: m.mock_interview_id as string, type: 'communication' },
        data: { drive_id: driveId, module_key: m.key, sou_event_id: souEventId },
      }),
    ),
  ]);
}

/**
 * SR 54: id → the communication test behind mock stages (name, status, question count, per-question time)
 * plus, when a student is given, that student's latest attempt and attempt budget on the stage.
 */
async function loadMockTests(tenantId: string, ids: (string | null | undefined)[], studentId?: string) {
  const unique = [...new Set(ids.filter((x): x is string => !!x))];
  if (!unique.length) return new Map<string, MockStageInfo>();
  const [tests, sessions, modules] = await Promise.all([
    prisma.prMockInterview.findMany({
      where: { tenant_id: tenantId, id: { in: unique } },
      select: { id: true, name: true, status: true, time_limit_sec: true, _count: { select: { questions: true } } },
    }),
    studentId
      ? prisma.prMockSession.findMany({
          where: { tenant_id: tenantId, student_id: studentId, interview_id: { in: unique } },
          orderBy: { attempt_no: 'desc' },
          select: { id: true, interview_id: true, status: true, overall_score: true, attempt_no: true, started_at: true },
        })
      : Promise.resolve([]),
    studentId
      ? prisma.prDriveModule.findMany({
          where: { tenant_id: tenantId, kind: 'mock', mock_interview_id: { in: unique } },
          select: { mock_interview_id: true, drive_id: true, key: true, attempts: true },
        })
      : Promise.resolve([]),
  ]);
  const resets = studentId && modules.length
    ? await prisma.prAttemptReset.findMany({
        where: { tenant_id: tenantId, student_id: studentId, drive_id: { in: [...new Set(modules.map((m) => m.drive_id))] } },
        select: { drive_id: true, stage_key: true, created_at: true },
      })
    : [];
  return new Map<string, MockStageInfo>(
    tests.map((t) => {
      const mineAll = sessions.filter((x) => x.interview_id === t.id);
      const mine = mineAll[0];
      const mod = modules.find((m) => m.mock_interview_id === t.id);
      const lastReset = mod
        ? resets.filter((r) => r.drive_id === mod.drive_id && r.stage_key === mod.key).reduce<Date | null>((a, r) => (!a || r.created_at > a ? r.created_at : a), null)
        : null;
      const allowed = attemptsAllowed(mod?.attempts);
      const used = mineAll.filter((x) => !lastReset || x.started_at > lastReset).length;
      const busy = mineAll.some((x) => x.status === 'in_progress' || x.status === 'submitted');
      return [
        t.id,
        {
          id: t.id,
          name: t.name,
          status: t.status,
          question_count: t._count.questions,
          time_limit_sec: t.time_limit_sec,
          // Students see their score only once reviewed (mirrors getMySession).
          session: mine
            ? { id: mine.id, status: mine.status, attempt_no: mine.attempt_no, overall_score: mine.status === 'reviewed' ? mine.overall_score : null }
            : null,
          ...(studentId
            ? {
                attempts_allowed: allowed, // null = unlimited
                attempts_used: used,
                can_retake: !!mine && !busy && t.status === 'Published' && (allowed === null || used < allowed),
              }
            : {}),
        },
      ];
    }),
  );
}
type MockStageInfo = {
  id: string;
  name: string;
  status: string;
  question_count: number;
  time_limit_sec: number;
  session: { id: string; status: string; attempt_no: number; overall_score: number | null } | null;
  attempts_allowed?: number | null;
  attempts_used?: number;
  can_retake?: boolean;
};

/** Map builder module input → PrDriveModule create data (drive_id supplied by caller). */
function moduleCreateData(tenantId: string, driveId: string, m: BuilderModuleInput, index: number) {
  const sources = builderBankSources(m);
  const mock = m.kind === 'mock';
  return {
    tenant_id: tenantId,
    drive_id: driveId,
    key: mock ? mockStageKey(m.key) : m.key,
    kind: m.kind,
    enabled: m.enabled,
    is_gate: m.is_gate,
    gate_threshold: m.gate_threshold,
    // Legacy mirrors of bank_sources: first bank + total question count.
    num_questions: sources.length ? sources.reduce((n, s) => n + s.num_questions, 0) : m.num_questions ?? null,
    time_min: mock ? null : m.time_min ?? null,
    bank_id: sources[0]?.bank_id ?? null,
    bank_sources: sources as unknown as Prisma.InputJsonValue,
    // SR 54: a communication test's attempts = how many times a student may re-record it.
    attempts: m.attempts ?? null,
    mix_easy: m.mix?.easy ?? null,
    mix_medium: m.mix?.medium ?? null,
    mix_hard: m.mix?.hard ?? null,
    auto_only: m.auto_only,
    // AI rounds always need a manual unlock (saves AI credits); stored so the setting reads back truthfully.
    unlock_mode: m.kind === 'ai' ? 'manual' : m.unlock_mode,
    score_rule: m.score_rule,
    max_violations: m.max_violations,
    sort_order: m.sort_order ?? index,
    test_type_id: m.test_type_id ?? null,
    mock_interview_id: mock ? m.mock_interview_id ?? null : null,
  };
}

/** Shape a drive for the list endpoint (adds registered/eligible_count/stages/gates). */
function mapDriveListItem(
  drive: DriveWithModules,
  registered: number,
) {
  const { stages, gates } = stagesAndGates(drive.modules);
  return {
    id: drive.id,
    name: drive.name,
    company: drive.company,
    company_id: drive.company_id,
    sou_event_id: drive.sou_event_id,
    type: drive.type,
    status: drive.status,
    cgpa_min: drive.cgpa_min,
    threshold: drive.threshold,
    eligible: drive.eligible,
    eligible_count: drive.eligible_count,
    registered,
    close_date: drive.close_date,
    publish_from: drive.publish_from,
    visibility_ends: drive.visibility_ends,
    overall_time_on: drive.overall_time_on,
    overall_time_min: drive.overall_time_min,
    jd_attached: drive.jd_attached,
    stages,
    gates,
    created_at: drive.created_at,
    updated_at: drive.updated_at,
  };
}

/**
 * List drives with pagination + search (name/company) + type + status filters.
 * @returns { data, pagination }
 */
export async function listDrives(tenantId: string, query: QueryDrivesInput) {
  const where: Prisma.PrDriveWhereInput = { tenant_id: tenantId };
  if (query.type) where.type = query.type;
  if (query.status) where.status = query.status;
  if (query.search) {
    where.OR = [
      { name: { contains: query.search, mode: 'insensitive' } },
      { company: { contains: query.search, mode: 'insensitive' } },
    ];
  }

  const { skip, take } = buildPrismaQuery(query.page, query.limit);
  const [total, rows] = await prisma.$transaction([
    prisma.prDrive.count({ where }),
    prisma.prDrive.findMany({
      where,
      include: {
        modules: { orderBy: { sort_order: 'asc' } },
        _count: { select: { registrations: { where: { excluded: false } } } },
      },
      orderBy: { updated_at: 'desc' },
      skip,
      take,
    }),
  ]);

  return {
    data: rows.map((r) => mapDriveListItem(r, r._count.registrations)),
    pagination: paginate(query.page, query.limit, total),
  };
}

/**
 * Create a drive with its modules, audience registrations and attached videos, in one transaction.
 * Status = "Published" when publish is true, else "Draft".
 * @throws BusinessRuleError PR_DRIVE_MIX_INVALID when an auto module's mix does not sum to 100
 * @returns the created drive detail (see getDrive)
 */
export async function createDrive(tenantId: string, userId: string, input: CreateDriveInput) {
  const data = { ...input, modules: normalizeModules(input.modules) };
  assertMixValid(data.modules);
  await assertMockModules(tenantId, null, data.modules, data.publish);
  const supplyIssues = (await checkSupply(tenantId, data.modules)).issues;
  if (data.publish) assertNoShortfall(supplyIssues);

  const excluded = new Set(data.audience.excluded_ids);
  const uniqueStudentIds = Array.from(new Set(data.audience.student_ids));
  const nonExcludedCount = uniqueStudentIds.filter((sid) => !excluded.has(sid)).length;
  const uniqueVideoIds = Array.from(new Set(data.video_ids));
  const program = await resolveDriveProgram(data.sou_event_id);

  const created = await prisma.$transaction(async (tx) => {
    const drive = await tx.prDrive.create({
      data: {
        tenant_id: tenantId,
        name: data.name,
        company: data.company,
        company_id: data.company_id ?? null,
        sou_event_id: data.sou_event_id ?? null,
        ...program,
        type: data.type,
        status: data.publish ? 'Published' : 'Draft',
        cgpa_min: data.cgpa_min,
        threshold: data.threshold,
        eligible: data.eligible,
        eligible_count: data.eligible_count ?? nonExcludedCount,
        close_date: data.close_date ?? null,
        publish_from: data.publish_from ?? null,
        visibility_ends: data.visibility_ends ?? null,
        overall_time_on: data.overall_time_on,
        overall_time_min: data.overall_time_min ?? null,
        jd: data.jd as unknown as Prisma.InputJsonValue,
        jd_attached: data.jd_attached,
        created_by: userId,
      },
    });

    if (data.modules.length) {
      await tx.prDriveModule.createMany({
        data: data.modules.map((m, i) => moduleCreateData(tenantId, drive.id, m, i)),
      });
    }

    if (uniqueStudentIds.length) {
      await tx.prDriveRegistration.createMany({
        data: uniqueStudentIds.map((sid) => ({
          tenant_id: tenantId,
          drive_id: drive.id,
          student_id: sid,
          excluded: excluded.has(sid),
          confirmed: data.audience.confirmed,
        })),
        skipDuplicates: true,
      });
    }

    if (uniqueVideoIds.length) {
      await tx.prDriveVideo.createMany({
        data: uniqueVideoIds.map((vid, i) => ({
          tenant_id: tenantId,
          drive_id: drive.id,
          video_id: vid,
          sort_order: i,
        })),
        skipDuplicates: true,
      });
    }

    return drive;
  });
  if (data.modules.some((m) => m.kind === 'mock')) await syncMockLinks(tenantId, created.id, created.sou_event_id);

  // Batch J: a drive published at create time tells its audience (best-effort, never blocks the save).
  if (data.publish) {
    const audience = uniqueStudentIds.filter((sid) => !excluded.has(sid));
    void notifyStudents({
      tenantId,
      studentIds: audience,
      type: 'drive',
      title: `New drive: ${created.name}`,
      body: created.company ? `${created.company} — open the drive to see your stages.` : 'Open the drive to see your stages.',
      data: { route: 'drive', drive_id: created.id },
    });
  }

  // Draft saves go through with the shortfall reported as warnings.
  return { ...(await getDrive(created.id, tenantId)), supply_warnings: supplyIssues };
}

/**
 * Full drive detail: drive fields + ordered modules + counts + attached video ids + stages/gates.
 * @throws NotFoundError PR_DRIVE_NOT_FOUND
 */
export async function getDrive(id: string, tenantId: string) {
  const drive = await requireDrive(id, tenantId);
  const [registered, videos, papers] = await Promise.all([
    countRegistered(id),
    prisma.prDriveVideo.findMany({ where: { drive_id: id }, orderBy: { sort_order: 'asc' } }),
    prisma.prAssessment.findMany({ where: { tenant_id: tenantId, drive_id: id }, select: { id: true, module_key: true }, orderBy: { created_at: 'asc' } }),
  ]);
  // SR 17 — flag stages that contain coding / SQL questions (web only).
  const paperByModule = new Map<string, string>();
  papers.forEach((p) => {
    if (p.module_key && !paperByModule.has(p.module_key)) paperByModule.set(p.module_key, p.id);
  });
  const [codeBanks, codePapers] = await Promise.all([
    bankIdsWithCode(tenantId, drive.modules.flatMap((m) => moduleBankSources(m).map((x) => x.bank_id))),
    paperIdsWithCode([...paperByModule.values()]),
  ]);
  const mockTests = await loadMockTests(tenantId, drive.modules.map((m) => m.mock_interview_id));
  return {
    ...mapDriveListItem(drive, registered),
    jd: drive.jd,
    modules: [...drive.modules]
      .sort((a, b) => a.sort_order - b.sort_order)
      .map((m) => {
        const t = m.mock_interview_id ? mockTests.get(m.mock_interview_id) : undefined;
        return {
          ...m,
          web_only: moduleWebOnly(m, paperByModule.get(m.key), codePapers, codeBanks),
          mock_interview: t ? { id: t.id, name: t.name, status: t.status, question_count: t.question_count, time_limit_sec: t.time_limit_sec } : null,
        };
      }),
    video_ids: videos.map((v) => v.video_id),
  };
}

/**
 * Partial update of a drive's basics; when `modules` is supplied the whole module set is replaced.
 * Editable only while the drive is still a Draft — once Published/Closed it is locked (editing modules
 * on a live drive would orphan student stage results, which key off the loose module `key` string).
 * @throws NotFoundError PR_DRIVE_NOT_FOUND
 * @throws BusinessRuleError PR_DRIVE_LOCKED when the drive is no longer a Draft
 * @throws BusinessRuleError PR_DRIVE_MIX_INVALID
 */
export async function updateDrive(id: string, tenantId: string, input: UpdateDriveInput) {
  const drive = await requireDrive(id, tenantId);
  if (drive.status !== 'Draft') {
    throw new BusinessRuleError('This drive is published and can no longer be edited', 'PR_DRIVE_LOCKED');
  }
  const data = input.modules ? { ...input, modules: normalizeModules(input.modules) } : input;
  if (data.modules) {
    assertMixValid(data.modules);
    await assertMockModules(tenantId, id, data.modules, false);
  }
  // Drafts only (published drives are locked above) — the shortfall is reported, not enforced.
  const supplyIssues = data.modules ? (await checkSupply(tenantId, data.modules)).issues : [];

  const basics: Prisma.PrDriveUpdateInput = {};
  if (data.name !== undefined) basics.name = data.name;
  if (data.company !== undefined) basics.company = data.company;
  if (data.company_id !== undefined) basics.company_id = data.company_id ?? null;
  if (data.sou_event_id !== undefined) basics.sou_event_id = data.sou_event_id ?? null;
  // Re-resolve the drive's program when the campus drive changes, or when it was never resolved.
  const nextEventId = data.sou_event_id !== undefined ? data.sou_event_id ?? null : drive.sou_event_id;
  if (nextEventId !== drive.sou_event_id || (nextEventId && !drive.academic_year && !drive.posting_type_id)) {
    Object.assign(basics, await resolveDriveProgram(nextEventId));
  }
  if (data.type !== undefined) basics.type = data.type;
  if (data.cgpa_min !== undefined) basics.cgpa_min = data.cgpa_min;
  if (data.threshold !== undefined) basics.threshold = data.threshold;
  if (data.eligible !== undefined) basics.eligible = data.eligible;
  if (data.eligible_count !== undefined) basics.eligible_count = data.eligible_count;
  if (data.close_date !== undefined) basics.close_date = data.close_date ?? null;
  if (data.publish_from !== undefined) basics.publish_from = data.publish_from ?? null;
  if (data.visibility_ends !== undefined) basics.visibility_ends = data.visibility_ends ?? null;
  if (data.overall_time_on !== undefined) basics.overall_time_on = data.overall_time_on;
  if (data.overall_time_min !== undefined) basics.overall_time_min = data.overall_time_min ?? null;
  if (data.jd !== undefined) basics.jd = data.jd as unknown as Prisma.InputJsonValue;
  if (data.jd_attached !== undefined) basics.jd_attached = data.jd_attached;

  await prisma.$transaction(async (tx) => {
    await tx.prDrive.update({ where: { id }, data: basics });
    if (data.modules) {
      await tx.prDriveModule.deleteMany({ where: { drive_id: id } });
      if (data.modules.length) {
        await tx.prDriveModule.createMany({
          data: data.modules.map((m, i) => moduleCreateData(tenantId, id, m, i)),
        });
      }
    }
  });
  // SR 54: re-link the communication tests (also when only the campus drive changed).
  if (data.modules || data.sou_event_id !== undefined) await syncMockLinks(tenantId, id, nextEventId ?? null);

  return { ...(await getDrive(id, tenantId)), supply_warnings: supplyIssues };
}

/**
 * Deep-copy a drive + its modules + attached videos as a new Draft named "<name> (copy)".
 * Registrations/results are NOT copied.
 * @throws NotFoundError PR_DRIVE_NOT_FOUND
 * @returns the new drive detail
 */
export async function duplicateDrive(id: string, tenantId: string, userId: string) {
  const source = await requireDrive(id, tenantId);
  const videos = await prisma.prDriveVideo.findMany({ where: { drive_id: id }, orderBy: { sort_order: 'asc' } });

  const clone = await prisma.$transaction(async (tx) => {
    const drive = await tx.prDrive.create({
      data: {
        tenant_id: tenantId,
        name: `${source.name} (copy)`,
        company: source.company,
        company_id: source.company_id,
        sou_event_id: source.sou_event_id,
        academic_year: source.academic_year,
        posting_type_id: source.posting_type_id,
        posting_type: source.posting_type,
        type: source.type,
        status: 'Draft',
        cgpa_min: source.cgpa_min,
        threshold: source.threshold,
        eligible: source.eligible,
        eligible_count: source.eligible_count,
        close_date: source.close_date,
        publish_from: source.publish_from,
        visibility_ends: source.visibility_ends,
        overall_time_on: source.overall_time_on,
        overall_time_min: source.overall_time_min,
        jd: source.jd as unknown as Prisma.InputJsonValue,
        jd_attached: source.jd_attached,
        created_by: userId,
      },
    });

    if (source.modules.length) {
      await tx.prDriveModule.createMany({
        data: source.modules.map((m) => ({
          tenant_id: tenantId,
          drive_id: drive.id,
          key: m.key,
          kind: m.kind,
          enabled: m.enabled,
          is_gate: m.is_gate,
          gate_threshold: m.gate_threshold,
          num_questions: m.num_questions,
          time_min: m.time_min,
          bank_id: m.bank_id,
          bank_sources: (m.bank_sources ?? []) as Prisma.InputJsonValue,
          attempts: m.attempts,
          mix_easy: m.mix_easy,
          mix_medium: m.mix_medium,
          mix_hard: m.mix_hard,
          auto_only: m.auto_only,
          unlock_mode: m.unlock_mode,
          score_rule: m.score_rule,
          max_violations: m.max_violations,
          sort_order: m.sort_order,
          test_type_id: m.test_type_id,
          // SR 54: a communication test belongs to one drive — the copy's mock stages need a new test.
          mock_interview_id: null,
        })),
      });
    }

    if (videos.length) {
      await tx.prDriveVideo.createMany({
        data: videos.map((v) => ({
          tenant_id: tenantId,
          drive_id: drive.id,
          video_id: v.video_id,
          sort_order: v.sort_order,
        })),
      });
    }

    return drive;
  });

  return getDrive(clone.id, tenantId);
}

/**
 * Close a drive (status = "Closed").
 * @throws NotFoundError PR_DRIVE_NOT_FOUND
 */
export async function closeDrive(id: string, tenantId: string) {
  await requireDrive(id, tenantId);
  await prisma.prDrive.update({ where: { id }, data: { status: 'Closed' } });
  return getDrive(id, tenantId);
}

/**
 * Ordered funnel stages with { name, count, pct }. `count` = students at/after that stage
 * (PrStageResult status passed/completed). When NO stage results exist yet, falls back to a
 * monotonic derivation from the registered pool (registered * 0.74^index, min 3) so the funnel
 * still renders. `pct` is relative to registered.
 * @throws NotFoundError PR_DRIVE_NOT_FOUND
 */
export async function getFunnel(id: string, tenantId: string) {
  const drive = await requireDrive(id, tenantId);
  const { stages } = stagesAndGates(drive.modules);
  const registered = await countRegistered(id);

  const results = await prisma.prStageResult.findMany({
    where: { tenant_id: tenantId, drive_id: id, status: { in: ['passed', 'completed'] } },
    select: { stage_key: true },
  });

  const clearedByStage = new Map<string, number>();
  results.forEach((r) => clearedByStage.set(r.stage_key, (clearedByStage.get(r.stage_key) ?? 0) + 1));

  const hasResults = results.length > 0;
  const funnel = stages.map((name, index) => {
    const count = hasResults
      ? clearedByStage.get(name) ?? 0
      : Math.max(3, Math.round(registered * Math.pow(FUNNEL_DECAY, index)));
    const pct = registered > 0 ? Math.round((count / registered) * 100) : 0;
    return { key: name, name, count, pct };
  });

  return { registered, derived: !hasResults, stages: funnel };
}

/**
 * Hydrate a set of SOU student ids → their details, keyed by id, normalized to the field names the
 * matrix/eligibility/grading/GD-roster views use. Sourced from SOU (`GET /admin/students/:id`) via the
 * service account, since the authoritative roster lives in SOU/CRM (the local `Student` table only
 * holds mobile-app signups). Resolved per-id with `Promise.allSettled` so a missing/failed id is simply
 * omitted (its row renders "Unknown"). Note: one SOU call per id — fine for drive-sized cohorts; a batch
 * endpoint would be needed for very large rosters.
 */
async function fetchStudents(ids: string[]): Promise<Map<string, StudentRow>> {
  if (!ids.length) return new Map();
  const results = await Promise.allSettled(ids.map((id) => souGetAdminStudent(id)));
  const map = new Map<string, StudentRow>();
  results.forEach((res, i) => {
    if (res.status !== 'fulfilled') {
      logger.warn({ studentId: ids[i] }, 'fetchStudents: SOU student lookup failed');
      return;
    }
    const s = res.value as SouAdminStudent;
    map.set(ids[i], {
      full_name: s.full_name ?? 'Unknown',
      enrollment_number: s.enrollment_number ?? s.roll_number ?? '',
      branch: s.branch ?? null,
      department: s.department ?? null,
      institute: s.institute_name ?? null,
      batch: s.batch_year ?? null,
      academic_profile: { cgpa: s.academicProfile?.cgpa ?? null },
    } satisfies StudentRow);
  });
  return map;
}

/** CGPA for a student, preferring the academic profile, else 0. */
function studentCgpa(student: StudentRow | undefined): number {
  const cgpa = student?.academic_profile?.cgpa;
  return cgpa != null ? Number(cgpa) : 0;
}

/**
 * Per-student × per-stage matrix. One row per non-excluded registration, joining SOU student data,
 * PrStageResult cells and the student's stage unlocks (PrStageUnlock). Supports search + bucket filter.
 * @returns { data, pagination, bucket_counts }
 * @throws NotFoundError PR_DRIVE_NOT_FOUND
 */
export async function getStudentsMatrix(id: string, tenantId: string, query: MatrixQueryInput) {
  const drive = await requireDrive(id, tenantId);
  const { stages, gates } = stagesAndGates(drive.modules);

  const registrations = await prisma.prDriveRegistration.findMany({
    where: { drive_id: id, excluded: false },
    orderBy: { created_at: 'asc' },
  });
  const studentIds = registrations.map((r) => r.student_id);

  const [students, stageResults, unlockRows] = await Promise.all([
    fetchStudents(studentIds),
    prisma.prStageResult.findMany({ where: { tenant_id: tenantId, drive_id: id } }),
    prisma.prStageUnlock.findMany({ where: { tenant_id: tenantId, drive_id: id }, orderBy: { created_at: 'asc' } }),
  ]);
  const moduleByKey = new Map(drive.modules.map((m) => [m.key, m]));

  const resultByKey = new Map<string, string>(); // `${student}::${stage}` -> status
  stageResults.forEach((r) => resultByKey.set(`${r.student_id}::${r.stage_key}`, r.status));
  const unlocksByStudent = new Map<string, typeof unlockRows>();
  unlockRows.forEach((u) => unlocksByStudent.set(u.student_id, [...(unlocksByStudent.get(u.student_id) ?? []), u]));

  const n = stages.length;
  const rows = registrations.map((reg) => {
    const student = students.get(reg.student_id);
    const myUnlocks = unlocksByStudent.get(reg.student_id) ?? [];
    const cells = stages.map((stage) => {
      const status = resultByKey.get(`${reg.student_id}::${stage}`);
      const mapped = status ? CELL_STATE[status] ?? CELL_STATE.locked : CELL_STATE.locked;
      const m = moduleByKey.get(stage);
      const manual = m ? needsManualUnlock(m) : false;
      const unlocked = myUnlocks.some((u) => u.stage_key === stage);
      // Not attempted yet: say whether it is waiting for an admin unlock or already unlocked.
      const label = status ? mapped.label : unlocked ? 'Unlocked' : manual ? 'Awaiting unlock' : mapped.label;
      return { stage, kind: m?.kind ?? 'auto', gate: gates[stage] ?? null, state: mapped.state, label, manual, unlocked };
    });
    const depth = cells.filter((c) => c.state === 'passed').length;
    const hasDropped = cells.some((c) => c.state === 'dropped');
    const hasActive = cells.some((c) => c.state === 'active');
    let bucket: (typeof MATRIX_BUCKETS)[number];
    if (hasDropped) bucket = 'dropped';
    else if (n > 0 && depth === n) bucket = 'cleared';
    else if (hasActive || depth > 0) bucket = 'inprogress';
    else bucket = 'notstarted';
    const statusLabel =
      bucket === 'cleared'
        ? 'Cleared'
        : bucket === 'dropped'
          ? 'Dropped off'
          : bucket === 'inprogress'
            ? 'In progress'
            : 'Not started';
    return {
      student_id: reg.student_id,
      name: student?.full_name ?? 'Unknown',
      roll: student?.enrollment_number ?? '',
      branch: student?.branch ?? student?.department ?? '',
      cohort: student?.batch ?? '',
      cells,
      bucket,
      depth,
      cleared: `${depth}/${n}`,
      statusLabel,
      granted: myUnlocks.length > 0,
      grantReason: myUnlocks.length ? myUnlocks[myUnlocks.length - 1].reason : null,
      unlocks: myUnlocks.map((u) => ({ stage: u.stage_key, reason: u.reason, by: u.granted_by_name, at: u.created_at })),
    };
  });

  const branches = [...new Set(rows.map((r) => r.branch).filter(Boolean))].sort();
  const term = query.search?.trim().toLowerCase();
  const searched = rows.filter(
    (r) =>
      (!query.branch || r.branch === query.branch) &&
      (!term ||
        r.name.toLowerCase().includes(term) ||
        r.roll.toLowerCase().includes(term) ||
        r.cohort.toLowerCase().includes(term)),
  );

  const bucket_counts = MATRIX_BUCKETS.reduce(
    (acc, b) => ({ ...acc, [b]: searched.filter((r) => r.bucket === b).length }),
    { all: searched.length } as Record<string, number>,
  );

  const filtered = query.bucket === 'all' ? searched : searched.filter((r) => r.bucket === query.bucket);
  const { skip, take } = buildPrismaQuery(query.page, query.limit);
  return {
    data: filtered.slice(skip, skip + take),
    pagination: paginate(query.page, query.limit, filtered.length),
    bucket_counts,
    branches,
  };
}

/** The staff member acting on stage unlocks / resets (audited, and Head-only checks for AI rounds). */
export interface StaffActor {
  id: string;
  name?: string | null;
  email?: string | null;
  role: string;
}

/**
 * AI rounds cost AI credits, so only the Super Admin approves (unlocks), revokes or resets them — SR 48
 * moved this from the TPO Head (SR 40) to the Super Admin's "AI Round Approvals" section.
 */
export function canManageAiRounds(role: string): boolean {
  return role === 'super_admin';
}

async function auditBestEffort(tenantId: string, actor: StaffActor, action: string, target: string, reason: string, meta: Record<string, unknown>) {
  try {
    await writeAudit(tenantId, { id: actor.id, email: actor.email ?? undefined, role: actor.role }, {
      action,
      target,
      target_type: 'drive',
      reason,
      tier: 'privileged',
      meta,
    });
  } catch {
    /* best-effort */
  }
}

/**
 * Unlock a stage for each supplied student (PrStageUnlock upsert). With `stage_key` every student gets that
 * stage; without it each student's NEXT LOCKED stage is unlocked ("Allow to next gate") and students with
 * nothing locked are skipped. An unlock also lets the student past an uncleared gate before it.
 * AI stages need the Super Admin (`canManageAiRounds`): an explicit AI `stage_key` is rejected with 403;
 * in "next locked stage" mode a non-Head's AI targets are skipped and counted in `skipped_ai`.
 * @throws NotFoundError PR_DRIVE_NOT_FOUND / PR_STAGE_NOT_FOUND
 * @throws AuthorizationError PR_AI_UNLOCK_HEAD_ONLY
 */
export async function unlockStages(id: string, tenantId: string, actor: StaffActor, data: UnlockStagesInput) {
  const drive = await requireDrive(id, tenantId);
  const moduleByKey = new Map(drive.modules.map((m) => [m.key, m]));
  const headOk = canManageAiRounds(actor.role);
  if (data.stage_key) {
    const m = moduleByKey.get(data.stage_key);
    if (!m) throw new NotFoundError('Stage', 'PR_STAGE_NOT_FOUND');
    if (m.kind === 'ai' && !headOk) {
      throw new AuthorizationError('AI rounds are approved by the Super Admin (AI Round Approvals).', 'PR_AI_UNLOCK_HEAD_ONLY');
    }
  }

  const ids = Array.from(new Set(data.student_ids));
  const [registrations, results, unlockRows] = await Promise.all([
    prisma.prDriveRegistration.findMany({ where: { drive_id: id, excluded: false, student_id: { in: ids } }, select: { student_id: true } }),
    prisma.prStageResult.findMany({ where: { tenant_id: tenantId, drive_id: id, student_id: { in: ids } } }),
    prisma.prStageUnlock.findMany({ where: { tenant_id: tenantId, drive_id: id, student_id: { in: ids } }, select: { student_id: true, stage_key: true } }),
  ]);
  const registered = new Set(registrations.map((r) => r.student_id));

  const targets: { student_id: string; stage_key: string }[] = [];
  let skippedAi = 0;
  for (const sid of ids) {
    if (!registered.has(sid)) continue;
    if (data.stage_key) {
      targets.push({ student_id: sid, stage_key: data.stage_key });
      continue;
    }
    const resultMap = new Map<string, StudentStageResult>(
      results.filter((r) => r.student_id === sid).map((r) => [r.stage_key, { status: r.status, score: r.score }]),
    );
    const unlocks = new Set(unlockRows.filter((u) => u.student_id === sid).map((u) => u.stage_key));
    const next = buildStudentStages(drive.modules.filter((m) => m.enabled), resultMap, undefined, unlocks).stages.find((st) => st.locked);
    if (!next) continue;
    if (next.kind === 'ai' && !headOk) {
      skippedAi += 1;
      continue;
    }
    targets.push({ student_id: sid, stage_key: next.key });
  }

  if (targets.length) {
    await prisma.$transaction(
      targets.map((t) =>
        prisma.prStageUnlock.upsert({
          where: { drive_id_student_id_stage_key: { drive_id: id, student_id: t.student_id, stage_key: t.stage_key } },
          create: { tenant_id: tenantId, drive_id: id, student_id: t.student_id, stage_key: t.stage_key, reason: data.reason, granted_by: actor.id, granted_by_name: actor.name ?? null },
          update: { reason: data.reason, granted_by: actor.id, granted_by_name: actor.name ?? null },
        }),
      ),
    );
    await auditBestEffort(tenantId, actor, 'stage.unlock', id, data.reason, { stage_key: data.stage_key ?? 'next_locked', targets });
    // Batch J: tell each student which stage opened (grouped so one message per stage).
    const byStage = new Map<string, string[]>();
    targets.forEach((t) => byStage.set(t.stage_key, [...(byStage.get(t.stage_key) ?? []), t.student_id]));
    for (const [stageKey, studentIds] of byStage) {
      void notifyStudents({
        tenantId,
        studentIds,
        type: 'stage',
        title: `${stageKey} is unlocked`,
        body: `${drive.name} — you can start ${stageKey} now.`,
        data: { route: 'drive', drive_id: id, stage: stageKey },
      });
    }
  }
  return { unlocked: targets.length, skipped: ids.length - targets.length - skippedAi, skipped_ai: skippedAi };
}

/**
 * Revoke a student's unlock on one stage (the stage re-locks if it needs a manual unlock or sits behind
 * an uncleared gate). AI stages are Head-only.
 * @throws NotFoundError PR_DRIVE_NOT_FOUND
 * @throws AuthorizationError PR_AI_UNLOCK_HEAD_ONLY
 */
export async function revokeUnlock(id: string, studentId: string, stageKey: string, tenantId: string, actor: StaffActor) {
  const drive = await requireDrive(id, tenantId);
  const m = drive.modules.find((x) => x.key === stageKey);
  if (m?.kind === 'ai' && !canManageAiRounds(actor.role)) {
    throw new AuthorizationError('AI round approvals are managed by the Super Admin.', 'PR_AI_UNLOCK_HEAD_ONLY');
  }
  const res = await prisma.prStageUnlock.deleteMany({ where: { tenant_id: tenantId, drive_id: id, student_id: studentId, stage_key: stageKey } });
  if (res.count) await auditBestEffort(tenantId, actor, 'stage.unlock_revoke', id, 'Unlock revoked', { student_id: studentId, stage_key: stageKey });
  return { success: true, revoked: res.count };
}

/**
 * Reset a student's attempt budget on a test / AI stage: only attempts started after the reset count, so
 * they get the full module budget again. Earlier attempts stay as history (and still feed the score rule).
 * AI stages are Head-only.
 * @throws NotFoundError PR_DRIVE_NOT_FOUND / PR_STAGE_NOT_FOUND
 * @throws BusinessRuleError PR_STAGE_NO_ATTEMPTS (manual/GD stages have no attempts)
 * @throws AuthorizationError PR_AI_UNLOCK_HEAD_ONLY
 */
export async function resetAttempts(
  id: string,
  studentId: string,
  stageKey: string,
  tenantId: string,
  actor: StaffActor,
  data: ResetAttemptsInput,
) {
  const drive = await requireDrive(id, tenantId);
  const m = drive.modules.find((x) => x.key === stageKey);
  if (!m) throw new NotFoundError('Stage', 'PR_STAGE_NOT_FOUND');
  if (m.kind === 'manual') throw new BusinessRuleError('This stage is scored manually and has no attempts.', 'PR_STAGE_NO_ATTEMPTS');
  if (m.kind === 'ai' && !canManageAiRounds(actor.role)) {
    throw new AuthorizationError('Only the Super Admin can reset AI round attempts.', 'PR_AI_UNLOCK_HEAD_ONLY');
  }
  const registration = await prisma.prDriveRegistration.findFirst({ where: { drive_id: id, student_id: studentId, excluded: false }, select: { id: true } });
  if (!registration) throw new NotFoundError('Student', 'PR_STUDENT_NOT_IN_DRIVE');
  const reset = await prisma.prAttemptReset.create({
    data: { tenant_id: tenantId, drive_id: id, student_id: studentId, stage_key: stageKey, reason: data.reason, reset_by: actor.id, reset_by_name: actor.name ?? null },
  });
  await auditBestEffort(tenantId, actor, 'stage.attempts_reset', id, data.reason, { student_id: studentId, stage_key: stageKey });
  void notifyStudents({
    tenantId,
    studentIds: [studentId],
    type: 'stage',
    title: `Your ${stageKey} attempts were reset`,
    body: `${drive.name} — you can take ${stageKey} again.`,
    data: { route: 'drive', drive_id: id, stage: stageKey },
  });
  return { id: reset.id, reset_at: reset.created_at };
}

/**
 * One student's full attempt history on a drive, per stage: budget (used since the latest reset), score
 * rule + stage score/status, unlock, resets and every attempt (tests: PrAttempt; AI: interview sessions).
 * @throws NotFoundError PR_DRIVE_NOT_FOUND / PR_STUDENT_NOT_IN_DRIVE
 */
export async function getStudentAttempts(id: string, studentId: string, tenantId: string) {
  const drive = await requireDrive(id, tenantId);
  const registration = await prisma.prDriveRegistration.findFirst({ where: { drive_id: id, student_id: studentId, excluded: false }, select: { id: true } });
  if (!registration) throw new NotFoundError('Student', 'PR_STUDENT_NOT_IN_DRIVE');

  const [students, results, unlocks, resets, papers, sessions] = await Promise.all([
    fetchStudents([studentId]),
    prisma.prStageResult.findMany({ where: { tenant_id: tenantId, drive_id: id, student_id: studentId } }),
    prisma.prStageUnlock.findMany({ where: { tenant_id: tenantId, drive_id: id, student_id: studentId } }),
    prisma.prAttemptReset.findMany({ where: { tenant_id: tenantId, drive_id: id, student_id: studentId }, orderBy: { created_at: 'asc' } }),
    prisma.prAssessment.findMany({ where: { tenant_id: tenantId, drive_id: id }, select: { id: true, module_key: true } }),
    prisma.prInterviewSession.findMany({
      where: { tenant_id: tenantId, drive_id: id, student_id: studentId },
      orderBy: { created_at: 'asc' },
      select: { id: true, module_key: true, status: true, score: true, created_at: true, scored_at: true },
    }),
  ]);
  // SR 54: communication-test attempts (one recorded session each) of the drive's mock stages.
  const mockIds = drive.modules.map((m) => m.mock_interview_id).filter((x): x is string => !!x);
  const mockSessions = mockIds.length
    ? await prisma.prMockSession.findMany({
        where: { tenant_id: tenantId, student_id: studentId, interview_id: { in: mockIds } },
        orderBy: { attempt_no: 'asc' },
        select: { id: true, interview_id: true, attempt_no: true, status: true, overall_score: true, started_at: true, submitted_at: true },
      })
    : [];
  const paperByModule = new Map(papers.filter((p) => p.module_key).map((p) => [p.module_key as string, p.id]));
  const attempts = papers.length
    ? await prisma.prAttempt.findMany({
        where: { tenant_id: tenantId, student_id: studentId, assessment_id: { in: papers.map((p) => p.id) } },
        orderBy: { started_at: 'asc' },
        select: {
          id: true,
          assessment_id: true,
          status: true,
          pct: true,
          started_at: true,
          submitted_at: true,
          review_pending: true,
          violation_count: true,
          violations: true,
          submit_reason: true,
        },
      })
    : [];
  // SR 17 — per-test results of coding / SQL answers (staff view + "re-run grading").
  const codeAnswerRows = attempts.length
    ? (
        await prisma.prAnswer.findMany({
          where: { attempt_id: { in: attempts.map((a) => a.id) } },
          select: { attempt_id: true, question_id: true, response: true, awarded: true, graded: true, run_results: true },
        })
      ).filter((a) => a.run_results !== null)
    : [];
  const codeQuestionById = new Map(
    codeAnswerRows.length
      ? (
          await prisma.prAssessmentQuestion.findMany({
            where: { id: { in: [...new Set(codeAnswerRows.map((a) => a.question_id))] } },
            select: { id: true, prompt: true, marks: true, family: true },
          })
        ).map((q) => [q.id, q])
      : [],
  );
  const codeAnswersFor = (attemptId: string) =>
    codeAnswerRows
      .filter((a) => a.attempt_id === attemptId)
      .map((a) => {
        const q = codeQuestionById.get(a.question_id);
        const resp = (a.response ?? {}) as { v?: unknown; lang?: unknown };
        return {
          question_id: a.question_id,
          prompt: q?.prompt ?? '',
          family: q?.family ?? 'code',
          marks: q?.marks ?? 0,
          awarded: a.awarded,
          graded: a.graded,
          language: typeof resp.lang === 'string' ? resp.lang : q?.family === 'sql' ? 'sql' : null,
          source: typeof resp.v === 'string' ? resp.v : '',
          run_results: a.run_results as unknown as CodeRunResults,
        };
      });
  const INTERVIEW_CONSUMING = new Set(['active', 'completed', 'scored', 'expired']);

  const stages = [...drive.modules]
    .filter((m) => m.enabled)
    .sort((a, b) => a.sort_order - b.sort_order)
    .map((m) => {
      const result = results.find((r) => r.stage_key === m.key);
      const unlock = unlocks.find((u) => u.stage_key === m.key);
      const stageResets = resets.filter((r) => r.stage_key === m.key);
      const lastReset = stageResets.length ? stageResets[stageResets.length - 1].created_at : null;
      const counts = (at: Date) => !lastReset || at > lastReset;

      let rows: {
        id: string;
        no: number;
        started_at: Date;
        finished_at: Date | null;
        score: number | null;
        status: string;
        counted: boolean;
        // SR 39 proctoring (test stages only)
        violation_count?: number;
        violations?: ProctorViolation[];
        submit_reason?: string | null;
        // SR 17 coding answers (test stages only)
        code_answers?: ReturnType<typeof codeAnswersFor>;
      }[] = [];
      if (m.kind === 'ai') {
        rows = sessions
          .filter((x) => x.module_key === m.key && INTERVIEW_CONSUMING.has(x.status))
          .map((x, i) => ({ id: x.id, no: i + 1, started_at: x.created_at, finished_at: x.scored_at, score: x.score, status: x.status, counted: counts(x.created_at) }));
      } else if (m.kind === 'mock') {
        rows = mockSessions
          .filter((x) => x.interview_id === m.mock_interview_id)
          .map((x) => ({
            id: x.id,
            no: x.attempt_no,
            started_at: x.started_at,
            finished_at: x.submitted_at,
            score: x.status === 'reviewed' ? x.overall_score : null,
            status: x.status === 'submitted' ? 'pending_review' : x.status,
            counted: counts(x.started_at),
          }));
      } else if (m.kind === 'auto') {
        const paperId = paperByModule.get(m.key);
        rows = attempts
          .filter((a) => a.assessment_id === paperId)
          .map((a, i) => ({
            id: a.id,
            no: i + 1,
            started_at: a.started_at,
            finished_at: a.submitted_at,
            score: a.status === 'graded' ? a.pct : null,
            status: a.status === 'submitted' && a.review_pending > 0 ? 'pending_review' : a.status,
            counted: counts(a.started_at),
            violation_count: a.violation_count,
            violations: violationLog(a.violations),
            submit_reason: a.submit_reason,
            code_answers: codeAnswersFor(a.id),
          }));
      }
      return {
        stage_key: m.key,
        kind: m.kind,
        manual_unlock: needsManualUnlock(m),
        score_rule: normalizeScoreRule(m.score_rule),
        attempts_allowed: m.kind === 'manual' ? null : attemptsAllowed(m.attempts),
        attempts_used: rows.filter((r) => r.counted).length,
        max_violations: m.kind === 'auto' ? m.max_violations : null,
        status: result?.status ?? 'notStarted',
        score: result?.score ?? null,
        unlock: unlock ? { reason: unlock.reason, by: unlock.granted_by_name, at: unlock.created_at } : null,
        resets: stageResets.map((r) => ({ reason: r.reason, by: r.reset_by_name, at: r.created_at })),
        attempts: rows,
      };
    });

  const student = students.get(studentId);
  return {
    student_id: studentId,
    name: student?.full_name ?? 'Unknown',
    roll: student?.enrollment_number ?? '',
    stages,
  };
}

/** Readiness for a student = avg of their non-null stage scores on this drive, rounded; 0 if none. */
function readinessFrom(scores: number[]): number {
  if (!scores.length) return 0;
  return Math.round(scores.reduce((a, b) => a + b, 0) / scores.length);
}

/**
 * Eligibility & Approvals list (meaningful for Graded drives). Rows are ranked by readiness DESC.
 * Readiness is derived from PrStageResult scores (avg, else 0). Bucket = eligible / borderline /
 * notEligible against `drive.threshold` (margin 8); a row with a PrEligibilityDecision → decided.
 * @returns { type, threshold, rows, bucket_counts }
 * @throws NotFoundError PR_DRIVE_NOT_FOUND
 */
export async function getEligibility(id: string, tenantId: string, query: EligibilityQueryInput) {
  const drive = await requireDrive(id, tenantId);
  const { stages, gates } = stagesAndGates(drive.modules); // ordered module keys + gate thresholds
  const registrations = await prisma.prDriveRegistration.findMany({
    where: { drive_id: id, excluded: false },
    select: { student_id: true },
  });
  const studentIds = registrations.map((r) => r.student_id);

  const [students, stageResults, decisions] = await Promise.all([
    fetchStudents(studentIds),
    // All stage results (not just scored ones) so the per-module breakdown can also show status.
    prisma.prStageResult.findMany({
      where: { tenant_id: tenantId, drive_id: id },
      select: { student_id: true, stage_key: true, score: true, status: true },
    }),
    prisma.prEligibilityDecision.findMany({ where: { tenant_id: tenantId, drive_id: id } }),
  ]);

  // Per student: stage_key -> { score, status } for the per-module score columns.
  const resultByStudent = new Map<string, Map<string, { score: number | null; status: string }>>();
  stageResults.forEach((r) => {
    const map = resultByStudent.get(r.student_id) ?? new Map();
    map.set(r.stage_key, { score: r.score, status: r.status });
    resultByStudent.set(r.student_id, map);
  });
  const decisionByStudent = new Map(decisions.map((d) => [d.student_id, d.action]));

  const unranked = studentIds.map((sid) => {
    const student = students.get(sid);
    const byStage = resultByStudent.get(sid);
    // Per-module scores in drive order (null score = not attempted / no numeric score yet).
    const stage_scores = stages.map((key) => {
      const r = byStage?.get(key);
      return { stage: key, score: r?.score ?? null, status: r?.status ?? 'notStarted', gate: gates[key] ?? null };
    });
    const numericScores = stage_scores.map((s) => s.score).filter((s): s is number => s != null);
    const readiness = readinessFrom(numericScores);
    const decision = decisionByStudent.get(sid) ?? null;
    let bucket: (typeof ELIGIBILITY_BUCKETS)[number];
    if (decision) bucket = 'decided';
    else if (readiness >= drive.threshold) bucket = 'eligible';
    else if (readiness >= drive.threshold - ELIGIBILITY_MARGIN) bucket = 'borderline';
    else bucket = 'notEligible';
    return {
      student_id: sid,
      name: student?.full_name ?? 'Unknown',
      roll: student?.enrollment_number ?? '',
      college: student?.institute ?? '',
      stream: student?.branch ?? student?.department ?? '',
      batch: student?.batch ?? '',
      readiness,
      stage_scores,
      bucket,
      decision,
    };
  });

  unranked.sort((a, b) => b.readiness - a.readiness);
  const ranked = unranked.map((r, i) => ({ rank: i + 1, ...r }));

  const bucket_counts = ELIGIBILITY_BUCKETS.reduce(
    (acc, b) => ({ ...acc, [b]: ranked.filter((r) => r.bucket === b).length }),
    { all: ranked.length } as Record<string, number>,
  );

  // Ranks + KPI bucket_counts are over the WHOLE drive; search/branch/bucket only narrow the list.
  const branches = [...new Set(ranked.map((r) => r.stream).filter(Boolean))].sort();
  const term = query.search?.trim().toLowerCase();
  const filtered = ranked.filter(
    (r) =>
      (query.bucket === 'all' || r.bucket === query.bucket) &&
      (!query.branch || r.stream === query.branch) &&
      (!term || r.name.toLowerCase().includes(term) || r.roll.toLowerCase().includes(term)),
  );
  const page = query.page ?? 1;
  const limit = query.limit ?? Math.max(filtered.length, 1);
  const rows = query.limit ? filtered.slice((page - 1) * limit, page * limit) : filtered;
  return {
    type: drive.type,
    threshold: drive.threshold,
    stages,
    gates,
    rows,
    bucket_counts,
    branches,
    pagination: paginate(page, limit, filtered.length),
  };
}

/**
 * Record (upsert) an eligibility decision for a student on a drive.
 * @throws NotFoundError PR_DRIVE_NOT_FOUND
 */
export async function decideEligibility(
  id: string,
  studentId: string,
  tenantId: string,
  userId: string,
  data: EligibilityDecisionInput,
) {
  const drive = await requireDrive(id, tenantId);
  const decision = await prisma.prEligibilityDecision.upsert({
    where: { drive_id_student_id: { drive_id: id, student_id: studentId } },
    create: { tenant_id: tenantId, drive_id: id, student_id: studentId, action: data.action, decided_by: userId },
    update: { action: data.action, decided_by: userId },
  });
  // Batch J: approvals / rejections / holds reach the student (a re-evaluation is internal — no message).
  const ELIGIBILITY_MESSAGE: Record<string, string> = {
    approved: "You've been approved for this drive.",
    rejected: "You haven't been shortlisted for this drive.",
    hold: 'Your eligibility is on hold — your TPO will update you.',
  };
  const message = ELIGIBILITY_MESSAGE[data.action];
  if (message) {
    void notifyStudents({
      tenantId,
      studentIds: [studentId],
      type: 'eligibility',
      title: `Eligibility update — ${drive.name}`,
      body: message,
      data: { route: 'drive', drive_id: id },
    });
  }
  return decision;
}

/**
 * Manual-grading workspace. Grading students = non-excluded registrations; gradeable stages =
 * modules with auto_only=false. Per student per gradeable module returns the assessment questions
 * + the student's answers (sourced from PrAttempt/PrAnswer where present, else an empty question
 * set) and the PrGradeSubmission (scores/done/released). Blind mode hides name/roll. Supports
 * search (name/roll/candidate code), status (pending|graded|all) and module (all|<key>) filters.
 * @returns { data, pagination, progress, note? }
 * @throws NotFoundError PR_DRIVE_NOT_FOUND
 */
export async function getGrading(id: string, tenantId: string, query: GradingQueryInput) {
  const drive = await requireDrive(id, tenantId);
  const manualModules = drive.modules
    .filter((m) => m.enabled && m.auto_only === false)
    .filter((m) => query.module === 'all' || m.key === query.module)
    .sort((a, b) => a.sort_order - b.sort_order);

  const registrations = await prisma.prDriveRegistration.findMany({
    where: { drive_id: id, excluded: false },
    orderBy: { created_at: 'asc' },
    select: { student_id: true },
  });
  const studentIds = registrations.map((r) => r.student_id);

  const [students, submissions, assessments, attempts] = await Promise.all([
    fetchStudents(studentIds),
    prisma.prGradeSubmission.findMany({ where: { tenant_id: tenantId, drive_id: id } }),
    prisma.prAssessment.findMany({
      where: { tenant_id: tenantId, drive_id: id },
      include: { sections: { include: { questions: { orderBy: { sort_order: 'asc' } } } } },
    }),
    prisma.prAttempt.findMany({
      where: { tenant_id: tenantId, drive_id: id, student_id: { in: studentIds.length ? studentIds : ['__none__'] } },
      include: { answers: true, assessment: { select: { module_key: true } } },
    }),
  ]);

  // Questions to grade per module = the paper's written ones (eval manual/ai). Auto-scored questions are
  // already marked by the engine — the grader only sees their total (auto_earned / auto_possible).
  const questionsByModule = new Map<string, { id: string; prompt: string; marks: number }[]>();
  const marksByQuestion = new Map<string, number>();
  assessments.forEach((a) => {
    if (!a.module_key) return;
    a.sections.forEach((s) => s.questions.forEach((q) => marksByQuestion.set(q.id, q.marks)));
    const qs = a.sections.flatMap((s) => s.questions.filter((q) => q.eval !== 'auto').map((q) => ({ id: q.id, prompt: q.prompt, marks: q.marks })));
    questionsByModule.set(a.module_key, (questionsByModule.get(a.module_key) ?? []).concat(qs));
  });

  // answer response per (student, module, questionId) + the auto-scored part — from the student's LATEST
  // submitted attempt (oldest first so the newest overwrites).
  const answersByStudentModule = new Map<string, Map<string, Prisma.JsonValue>>();
  const autoByStudentModule = new Map<string, { earned: number; possible: number }>();
  attempts
    .filter((att) => att.status === 'submitted' || att.status === 'graded')
    .sort((a, b) => (a.submitted_at?.getTime() ?? 0) - (b.submitted_at?.getTime() ?? 0))
    .forEach((att) => {
      const key = `${att.student_id}::${att.assessment.module_key ?? ''}`;
      const map = new Map<string, Prisma.JsonValue>();
      const auto = { earned: 0, possible: 0 };
      att.answers.forEach((ans) => {
        map.set(ans.question_id, ans.response);
        if (ans.auto_frac !== null) {
          auto.earned += ans.awarded ?? 0;
          auto.possible += marksByQuestion.get(ans.question_id) ?? 0;
        }
      });
      answersByStudentModule.set(key, map);
      autoByStudentModule.set(key, auto);
    });

  const subByKey = new Map(submissions.map((s) => [`${s.student_id}::${s.module_key}`, s]));

  let anyQuestions = false;
  const allRows = studentIds.map((sid) => {
    const student = students.get(sid);
    const modules = manualModules.map((m) => {
      const sub = subByKey.get(`${sid}::${m.key}`);
      const scores = (sub?.scores as Record<string, number> | undefined) ?? {};
      const answers = answersByStudentModule.get(`${sid}::${m.key}`);
      const qs = questionsByModule.get(m.key) ?? [];
      if (qs.length) anyQuestions = true;
      return {
        module_key: m.key,
        done: sub?.done ?? false,
        released: sub?.released ?? false,
        scores,
        questions_available: qs.length > 0,
        submitted: answers !== undefined,
        auto: autoByStudentModule.get(`${sid}::${m.key}`) ?? null,
        questions: qs.map((q) => ({
          id: q.id,
          prompt: q.prompt,
          marks: q.marks,
          answer: answers?.get(q.id) ?? null,
          awarded: scores[q.id] ?? null,
        })),
      };
    });
    const done = modules.length > 0 && modules.every((m) => m.done);
    return {
      student_id: sid,
      candidate_code: candidateCode(sid),
      name: query.blind ? null : student?.full_name ?? 'Unknown',
      roll: query.blind ? null : student?.enrollment_number ?? '',
      status: done ? 'graded' : 'pending',
      modules,
    };
  });

  const term = query.search?.trim().toLowerCase();
  let rows = term
    ? allRows.filter(
        (r) =>
          r.candidate_code.includes(term) ||
          (r.name ?? '').toLowerCase().includes(term) ||
          (r.roll ?? '').toLowerCase().includes(term),
      )
    : allRows;
  if (query.status !== 'all') rows = rows.filter((r) => r.status === query.status);

  const totalSlots = allRows.length * (manualModules.length || 1);
  const doneCount = submissions.filter(
    (s) => s.done && manualModules.some((m) => m.key === s.module_key),
  ).length;

  const { skip, take } = buildPrismaQuery(query.page, query.limit);
  const response: Record<string, unknown> = {
    data: rows.slice(skip, skip + take),
    pagination: paginate(query.page, query.limit, rows.length),
    progress: { done_count: doneCount, total: totalSlots, pending: Math.max(0, totalSlots - doneCount) },
  };
  if (!anyQuestions) {
    response.note = 'No assessment questions/answers found for these modules; grading source is empty.';
  }
  return response;
}

/**
 * Submit (upsert, done=true) a manual grading for a student's module. Each score must be >= 0
 * (max validation skipped when the per-question max is unavailable).
 * @throws NotFoundError PR_DRIVE_NOT_FOUND
 * @throws BusinessRuleError PR_GRADING_SCORE_INVALID
 */
export async function submitGrading(
  id: string,
  studentId: string,
  moduleKey: string,
  tenantId: string,
  userId: string,
  data: SubmitGradingInput,
) {
  const drive = await requireDrive(id, tenantId);
  for (const [qid, score] of Object.entries(data.scores)) {
    if (typeof score !== 'number' || score < 0) {
      throw new BusinessRuleError(`Invalid score for question ${qid}`, 'PR_GRADING_SCORE_INVALID');
    }
  }
  // Test papers with written questions: fold the marks into the attempt + stage result (passed/failed vs
  // the gate). Runs first so an invalid score / missing attempt rejects before the sheet is marked done.
  await applyManualGrades(tenantId, id, studentId, moduleKey, data.scores);
  const submission = await prisma.prGradeSubmission.upsert({
    where: { drive_id_student_id_module_key: { drive_id: id, student_id: studentId, module_key: moduleKey } },
    create: {
      tenant_id: tenantId,
      drive_id: id,
      student_id: studentId,
      module_key: moduleKey,
      scores: data.scores as Prisma.InputJsonValue,
      done: true,
      graded_by: userId,
    },
    update: { scores: data.scores as Prisma.InputJsonValue, done: true, graded_by: userId },
  });
  void notifyStudents({
    tenantId,
    studentIds: [studentId],
    type: 'result',
    title: `Your ${moduleKey} result is ready`,
    body: `${drive.name} — your written answers have been graded.`,
    data: { route: 'drive_report', drive_id: id, stage: moduleKey },
  });
  return submission;
}

/**
 * Reopen a submitted grading (done=false) for a student's module.
 * @throws NotFoundError PR_DRIVE_NOT_FOUND
 */
export async function reopenGrading(
  id: string,
  studentId: string,
  moduleKey: string,
  tenantId: string,
  userId: string,
) {
  await requireDrive(id, tenantId);
  const submission = await prisma.prGradeSubmission.upsert({
    where: { drive_id_student_id_module_key: { drive_id: id, student_id: studentId, module_key: moduleKey } },
    create: {
      tenant_id: tenantId,
      drive_id: id,
      student_id: studentId,
      module_key: moduleKey,
      scores: {} as Prisma.InputJsonValue,
      done: false,
      graded_by: userId,
    },
    update: { done: false, released: false, graded_by: userId },
  });
  await reopenManualGrades(tenantId, id, studentId, moduleKey);
  return submission;
}

/**
 * Release all completed (done) grading submissions for a drive to students. Requires that no
 * grading submission is left unfinished and that at least one done submission exists.
 * @throws NotFoundError PR_DRIVE_NOT_FOUND
 * @throws BusinessRuleError PR_GRADING_INCOMPLETE
 */
export async function releaseGrading(id: string, tenantId: string) {
  await requireDrive(id, tenantId);
  const [pending, done] = await Promise.all([
    prisma.prGradeSubmission.count({ where: { tenant_id: tenantId, drive_id: id, done: false } }),
    prisma.prGradeSubmission.count({ where: { tenant_id: tenantId, drive_id: id, done: true } }),
  ]);
  if (pending > 0 || done === 0) {
    throw new BusinessRuleError('All gradings must be completed before release', 'PR_GRADING_INCOMPLETE');
  }
  const result = await prisma.prGradeSubmission.updateMany({
    where: { tenant_id: tenantId, drive_id: id, done: true },
    data: { released: true },
  });
  return { released: result.count };
}

/**
 * GD roster = the first 6 non-excluded registrations joined with SOU student data + any PrGdScore.
 * @throws NotFoundError PR_DRIVE_NOT_FOUND
 */
export async function getGdRoster(id: string, tenantId: string) {
  await requireDrive(id, tenantId);
  const registrations = await prisma.prDriveRegistration.findMany({
    where: { drive_id: id, excluded: false },
    orderBy: { created_at: 'asc' },
    take: 6,
    select: { student_id: true },
  });
  const studentIds = registrations.map((r) => r.student_id);

  const [students, scores] = await Promise.all([
    fetchStudents(studentIds),
    prisma.prGdScore.findMany({ where: { tenant_id: tenantId, drive_id: id, student_id: { in: studentIds.length ? studentIds : ['__none__'] } } }),
  ]);
  const scoreByStudent = new Map(scores.map((s) => [s.student_id, s]));

  return {
    data: studentIds.map((sid) => {
      const student = students.get(sid);
      const gd = scoreByStudent.get(sid);
      return {
        student_id: sid,
        name: student?.full_name ?? 'Unknown',
        roll: student?.enrollment_number ?? '',
        branch: student?.branch ?? student?.department ?? '',
        scores: gd?.scores ?? {},
        absent: gd?.absent ?? false,
        notes: gd?.notes ?? null,
      };
    }),
  };
}

/**
 * Record (upsert) GD rubric scores for a student on a drive.
 * @throws NotFoundError PR_DRIVE_NOT_FOUND
 */
export async function upsertGdScore(
  id: string,
  studentId: string,
  tenantId: string,
  userId: string,
  data: GdScoreInput,
) {
  await requireDrive(id, tenantId);
  const score = await prisma.prGdScore.upsert({
    where: { drive_id_student_id: { drive_id: id, student_id: studentId } },
    create: {
      tenant_id: tenantId,
      drive_id: id,
      student_id: studentId,
      scores: data.scores as Prisma.InputJsonValue,
      absent: data.absent,
      notes: data.notes ?? null,
      scored_by: userId,
    },
    update: {
      scores: data.scores as Prisma.InputJsonValue,
      absent: data.absent,
      notes: data.notes ?? null,
      scored_by: userId,
    },
  });
  return score;
}

/**
 * Attached practice videos with engagement (clicks/watched/pct) + summary tiles. Video title +
 * duration are joined from pr_practice_videos. `pct` = watched / registered.
 * @throws NotFoundError PR_DRIVE_NOT_FOUND
 */
export async function getVideos(id: string, tenantId: string) {
  await requireDrive(id, tenantId);
  const [registered, driveVideos] = await Promise.all([
    countRegistered(id),
    prisma.prDriveVideo.findMany({ where: { drive_id: id }, orderBy: { sort_order: 'asc' } }),
  ]);

  const videoIds = driveVideos.map((v) => v.video_id);
  const practice = videoIds.length
    ? await prisma.prPracticeVideo.findMany({ where: { tenant_id: tenantId, id: { in: videoIds } } })
    : [];
  const metaById = new Map(practice.map((p) => [p.id, p]));

  const rows = driveVideos.map((v) => {
    const meta = metaById.get(v.video_id);
    const pct = registered > 0 ? Math.round((v.watched / registered) * 100) : 0;
    return {
      id: v.id,
      video_id: v.video_id,
      title: meta?.title ?? null,
      duration: meta?.duration ?? null,
      url: meta?.url ?? null,
      clicks: v.clicks,
      watched: v.watched,
      pct,
    };
  });

  const opens = rows.reduce((a, r) => a + r.clicks, 0);
  const watch_throughs = rows.reduce((a, r) => a + r.watched, 0);
  const avg_reach = rows.length ? Math.round(rows.reduce((a, r) => a + r.pct, 0) / rows.length) : 0;

  return {
    data: rows,
    summary: { attached: rows.length, opens, watch_throughs, avg_reach },
  };
}

// ---------------------------------------------------------------------------
// Student-scoped reads (mobile app). Keyed on the SOU Student.id (resolved by the controller from
// the caller's token), never req.user.id. These never call souGetAdminStudent — a student hydrates
// their own name/roll from SOU directly; here we only return drive + their own progress.
// ---------------------------------------------------------------------------

// Stage lock logic (gates + manual unlocks) lives in ./stage-lock (shared with assessments/interviews).
export { buildStudentStages };
type StudentStageResult = { status: string; score: number | null };

/**
 * Drives the student is registered to (non-excluded) + their per-stage progress.
 * @returns { data: [{ id, name, company, type, status, threshold, eligible, stages, cleared_count,
 *   total_stages, gate_cleared, drive_readiness: { overall, band } | null }] }
 */
export async function getMyDrives(tenantId: string, studentId: string) {
  const registrations = await prisma.prDriveRegistration.findMany({
    where: { tenant_id: tenantId, student_id: studentId, excluded: false },
    select: { drive_id: true },
  });
  const driveIds = registrations.map((r) => r.drive_id);
  if (!driveIds.length) return { data: [] };

  const [drives, results] = await Promise.all([
    prisma.prDrive.findMany({
      where: { tenant_id: tenantId, id: { in: driveIds } },
      include: { modules: { orderBy: { sort_order: 'asc' } } },
      orderBy: { updated_at: 'desc' },
    }),
    prisma.prStageResult.findMany({ where: { tenant_id: tenantId, student_id: studentId, drive_id: { in: driveIds } } }),
  ]);
  const unlockRows = await prisma.prStageUnlock.findMany({
    where: { tenant_id: tenantId, student_id: studentId, drive_id: { in: driveIds } },
    select: { drive_id: true, stage_key: true },
  });
  const unlocksByDrive = new Map<string, Set<string>>();
  unlockRows.forEach((u) => unlocksByDrive.set(u.drive_id, (unlocksByDrive.get(u.drive_id) ?? new Set<string>()).add(u.stage_key)));

  const resultsByDrive = new Map<string, Map<string, StudentStageResult>>();
  results.forEach((r) => {
    const map = resultsByDrive.get(r.drive_id) ?? new Map<string, StudentStageResult>();
    map.set(r.stage_key, { status: r.status, score: r.score });
    resultsByDrive.set(r.drive_id, map);
  });

  // Per-drive readiness (SR 22): the weighted-pillar score over that drive's stages only.
  const readinessByDrive = driveReadinessMap(results);

  // SR 17 — stages with coding / SQL questions are web-only (paper decides once built, else the banks).
  const papers = await prisma.prAssessment.findMany({
    where: { tenant_id: tenantId, drive_id: { in: driveIds } },
    select: { id: true, drive_id: true, module_key: true },
    orderBy: { created_at: 'asc' },
  });
  const paperByDriveModule = new Map<string, string>();
  papers.forEach((p) => {
    const key = `${p.drive_id}:${p.module_key ?? ''}`;
    if (p.module_key && !paperByDriveModule.has(key)) paperByDriveModule.set(key, p.id);
  });
  const [codeBanks, codePapers] = await Promise.all([
    bankIdsWithCode(tenantId, drives.flatMap((d) => d.modules.flatMap((m) => moduleBankSources(m).map((x) => x.bank_id)))),
    paperIdsWithCode([...paperByDriveModule.values()]),
  ]);
  const webUrl = env.studentWebUrl || null;
  const mockTests = await loadMockTests(tenantId, drives.flatMap((d) => d.modules.map((m) => m.mock_interview_id)), studentId);

  return {
    data: drives.map((d) => {
      const built = buildStudentStages(d.modules, resultsByDrive.get(d.id) ?? new Map(), undefined, unlocksByDrive.get(d.id));
      const moduleByKey = new Map(d.modules.map((m) => [m.key, m]));
      return {
        id: d.id,
        name: d.name,
        company: d.company,
        type: d.type,
        status: d.status,
        threshold: d.threshold,
        eligible: d.eligible,
        stages: built.stages.map((s) => {
          const m = moduleByKey.get(s.key);
          return {
            ...s,
            web_only: m ? moduleWebOnly(m, paperByDriveModule.get(`${d.id}:${s.key}`), codePapers, codeBanks) : false,
            web_url: webUrl,
            mock_interview: m?.mock_interview_id ? mockTests.get(m.mock_interview_id) ?? null : null,
          };
        }),
        cleared_count: built.cleared,
        total_stages: built.total,
        gate_cleared: built.gateCleared,
        drive_readiness: readinessByDrive.get(d.id) ?? null,
      };
    }),
  };
}

/**
 * A drive's attached practice videos, student-safe (no engagement counts). Title/url/source/duration/
 * note are joined from pr_practice_videos; ordered by the drive's sort_order.
 */
async function loadStudentDriveVideos(driveId: string, tenantId: string) {
  const driveVideos = await prisma.prDriveVideo.findMany({ where: { drive_id: driveId }, orderBy: { sort_order: 'asc' } });
  const videoIds = driveVideos.map((v) => v.video_id);
  if (!videoIds.length) return [];
  const practice = await prisma.prPracticeVideo.findMany({ where: { tenant_id: tenantId, id: { in: videoIds }, is_active: true } });
  const metaById = new Map(practice.map((p) => [p.id, p]));
  return driveVideos
    .map((v) => {
      const meta = metaById.get(v.video_id);
      if (!meta) return null;
      return { id: v.id, video_id: v.video_id, title: meta.title, url: meta.url, source: meta.source, duration: meta.duration, note: meta.note };
    })
    .filter((v): v is NonNullable<typeof v> => v !== null);
}

/**
 * One drive scoped to the calling student: modules + the student's stage result per module + the
 * assessment id to launch per module (from PrAssessment drive_id+module_key), gate/lock state,
 * plus the drive's attached practice videos.
 * @throws NotFoundError PR_DRIVE_NOT_FOUND when the student has no registration on this drive.
 */
export async function getMyDriveDetail(id: string, tenantId: string, studentId: string) {
  const registration = await prisma.prDriveRegistration.findFirst({
    where: { tenant_id: tenantId, drive_id: id, student_id: studentId, excluded: false },
    select: { id: true },
  });
  if (!registration) throw new NotFoundError('Drive', 'PR_DRIVE_NOT_FOUND');

  const drive = await requireDrive(id, tenantId);
  const aiTypeIds = drive.modules.filter((m) => m.kind === 'ai' && m.test_type_id).map((m) => m.test_type_id as string);
  const testTypeLanguages = new Map(
    aiTypeIds.length
      ? (await prisma.prTestType.findMany({ where: { id: { in: aiTypeIds } }, select: { id: true, ai_languages: true } })).map((t) => [t.id, t.ai_languages])
      : [],
  );
  const [results, assessments, videos, interviewSessions, unlocks, latestResets] = await Promise.all([
    prisma.prStageResult.findMany({ where: { tenant_id: tenantId, student_id: studentId, drive_id: id } }),
    prisma.prAssessment.findMany({
      where: { tenant_id: tenantId, drive_id: id },
      select: { id: true, module_key: true },
      orderBy: { created_at: 'asc' },
    }),
    loadStudentDriveVideos(id, tenantId),
    prisma.prInterviewSession.findMany({
      where: { tenant_id: tenantId, drive_id: id, student_id: studentId },
      orderBy: { created_at: 'desc' },
      select: { module_key: true, status: true, created_at: true },
    }),
    loadUnlocks(tenantId, id, studentId),
    loadLatestResets(tenantId, id, studentId),
  ]);

  const resultsMap = new Map<string, StudentStageResult>(results.map((r) => [r.stage_key, { status: r.status, score: r.score }]));
  const assessmentByModule = new Map<string, string>();
  assessments.forEach((a) => {
    if (a.module_key && !assessmentByModule.has(a.module_key)) assessmentByModule.set(a.module_key, a.id);
  });
  // Bank-backed test stages with no paper yet get one built from the module's bank config (shared by all
  // students). Only for live drives so a Draft's config can still change before anyone sits the test.
  if (drive.status === 'Published') {
    const builtPapers = await ensureDrivePapers(tenantId, drive, new Set(assessmentByModule.keys()));
    builtPapers.forEach((aid, key) => assessmentByModule.set(key, aid));
  }

  const built = buildStudentStages(drive.modules, resultsMap, assessmentByModule, unlocks);

  // SR 17 — stages with coding / SQL questions are web-only; the mobile app shows "Open on web" instead.
  const [codeBanks, codePapers] = await Promise.all([
    bankIdsWithCode(tenantId, drive.modules.flatMap((m) => moduleBankSources(m).map((x) => x.bank_id))),
    paperIdsWithCode([...assessmentByModule.values()]),
  ]);
  const webUrl = env.studentWebUrl || null;

  // AI stages carry their interview launch info (time + attempts budget) so the mobile app can launch
  // a voice interview without an assessment_id. No resume — every launch is a fresh attempt.
  const ATTEMPT_CONSUMING = new Set(['active', 'completed', 'scored', 'expired']);
  const moduleByKey = new Map(drive.modules.map((m) => [m.key, m]));
  // Test stages carry their attempt budget too (every started attempt counts — see startAttempt).
  const paperIds = [...new Set(built.stages.map((s) => s.assessment_id).filter((x): x is string => !!x))];
  // Every started attempt counts — except those before an admin attempt reset on that stage.
  const paperAttempts = paperIds.length
    ? await prisma.prAttempt.findMany({
        where: { tenant_id: tenantId, student_id: studentId, assessment_id: { in: paperIds } },
        select: { assessment_id: true, started_at: true },
      })
    : [];
  const sinceReset = (stageKey: string, at: Date) => {
    const reset = latestResets.get(stageKey);
    return !reset || at > reset;
  };
  const mockTests = await loadMockTests(tenantId, drive.modules.map((m) => m.mock_interview_id), studentId);
  const stages = built.stages.map((s0) => {
    const m0 = moduleByKey.get(s0.key);
    const s = {
      ...s0,
      web_only: m0 ? moduleWebOnly(m0, s0.assessment_id, codePapers, codeBanks) : false,
      web_url: webUrl,
      // SR 54: a TPO Communication Practice stage launches its recorded interview (one session per student).
      mock_interview: m0?.mock_interview_id ? mockTests.get(m0.mock_interview_id) ?? null : null,
    };
    if (s.kind !== 'ai') {
      if (!s.assessment_id) return s;
      const m = moduleByKey.get(s.key);
      return {
        ...s,
        attempts: {
          attempts_allowed: attemptsAllowed(m?.attempts),
          attempts_used: paperAttempts.filter((a) => a.assessment_id === s.assessment_id && sinceReset(s.key, a.started_at)).length,
        },
      };
    }
    const m = moduleByKey.get(s.key);
    const mine = interviewSessions.filter((x) => x.module_key === s.key);
    const allowed = (m?.attempts ?? 1) === 99 ? null : m?.attempts ?? 1;
    return {
      ...s,
      interview: {
        time_min: m?.time_min ?? 15,
        // Batch F — languages the student may pick for this AI round (from the module's test type).
        languages: languageOptions(testTypeLanguages.get(m?.test_type_id ?? '')),
        attempts_allowed: allowed, // null = unlimited
        attempts_used: mine.filter((x) => ATTEMPT_CONSUMING.has(x.status) && sinceReset(s.key, x.created_at)).length,
      },
    };
  });

  return {
    id: drive.id,
    name: drive.name,
    company: drive.company,
    type: drive.type,
    status: drive.status,
    threshold: drive.threshold,
    eligible: drive.eligible,
    jd: drive.jd,
    overall_time_on: drive.overall_time_on,
    overall_time_min: drive.overall_time_min,
    stages,
    cleared_count: built.cleared,
    total_stages: built.total,
    gate_cleared: built.gateCleared,
    drive_readiness: driveReadinessMap(results).get(id) ?? null,
    videos,
  };
}

/**
 * The calling student's own Group Discussion feedback for a drive (dimension scores + coordinator
 * notes + a derived overall). Read-only — GD does NOT feed the readiness model. `scored:false` when
 * the coordinator hasn't scored this student yet.
 */
export async function getMyGdFeedback(id: string, tenantId: string, studentId: string) {
  const registration = await prisma.prDriveRegistration.findFirst({
    where: { tenant_id: tenantId, drive_id: id, student_id: studentId, excluded: false },
    select: { id: true },
  });
  if (!registration) throw new NotFoundError('Drive', 'PR_DRIVE_NOT_FOUND');

  const gd = await prisma.prGdScore.findUnique({
    where: { drive_id_student_id: { drive_id: id, student_id: studentId } },
  });
  if (!gd) return { scored: false, dimensions: [], overall: null, notes: null, absent: false };

  const raw = (gd.scores ?? {}) as Record<string, number>;
  const dimensions = Object.entries(raw).map(([label, score]) => ({ label, score: Number(score) || 0 }));
  const overall = dimensions.length
    ? Math.round((dimensions.reduce((a, d) => a + d.score, 0) / dimensions.length) * 10) / 10
    : null;
  return { scored: true, dimensions, overall, notes: gd.notes ?? null, absent: gd.absent };
}

const JD_CONFIDENCE: Record<string, 'High' | 'Medium' | 'Low'> = {
  company: 'High',
  role: 'High',
  skills: 'Medium',
  eligibility: 'Medium',
  ctc: 'Medium',
  location: 'High',
  competencies: 'Low',
};

/**
 * MOCK JD extraction. Returns the 7 JD fields with fixed per-field confidence + a fixed overall
 * score (mirrors the frontend's fixed-confidence mock — no real NLP). When sou_event_id is given,
 * company/role/ctc/location are prefilled from the SOU event and its first linked posting.
 * @returns { fields, confidence, overall }
 * @throws NotFoundError PR_DRIVE_EVENT_NOT_FOUND when sou_event_id does not resolve in the tenant
 */
export async function extractJd(tenantId: string, data: JdExtractInput) {
  const fields = {
    company: '',
    role: '',
    skills: '',
    eligibility: '',
    ctc: '',
    location: '',
    competencies: '',
  };

  if (data.sou_event_id) {
    // Prefill from the SOU event (read with the PlaceReady service account).
    // A missing/out-of-scope event surfaces as SOU's own 404 AppError, which propagates.
    // Note: the SOU event detail endpoint exposes company.name + posting.title only; ctc/location
    // are not returned by it, so those fields stay blank here.
    const event = (await souGetEvent(data.sou_event_id)) as {
      title?: string | null;
      company?: { name?: string | null } | null;
      posting?: { title?: string | null; ctc?: string | null; location?: string | null } | null;
    };
    fields.company = event.company?.name ?? '';
    fields.role = event.posting?.title ?? event.title ?? '';
    fields.ctc = event.posting?.ctc ?? '';
    fields.location = event.posting?.location ?? '';
  }

  return { fields, confidence: JD_CONFIDENCE, overall: 94 };
}

// ---------------------------------------------------------------------------
// Drive Overview (TPO detail page). Merges the drive's stored fields with the linked SOU posting's
// CTC / stipend / eligibility, which live only in the SOU postings API — the SOU events API exposes
// just posting id/title. Two hops with the service-account bearer: drive.sou_event_id → souGetEvent
// → posting_id → souGetPosting. Best-effort: any SOU failure returns sou_available:false + the drive's
// own stored fallbacks (jd.ctc, cgpa_min, eligible label) so the card always renders.
// ---------------------------------------------------------------------------

/** Minimal shapes we read off the SOU event + posting responses. */
interface SouEventRef {
  posting_id?: string | null;
  posting_ids?: string[] | null;
}
interface SouPostingRef {
  title?: string | null;
  ctc?: string | null;
  stipend?: string | null;
  duration?: string | null;
  bond_details?: string | null;
  min_cgpa?: number | string | null;
  max_backlogs?: number | null;
  eligible_branches?: string[] | null;
  target_branches?: string[] | null;
  target_courses?: string[] | null;
  skill_requirements?: string | null;
  location?: string | null;
  locations?: string[] | null;
  company?: { name?: string | null } | null;
}

/** The drive's `jd` Json blob, as far as the overview reads it. */
interface DriveJd {
  role?: string | null;
  ctc?: string | null;
  skills?: string | null;
  location?: string | null;
}

function toNumberOrNull(v: number | string | null | undefined): number | null {
  if (v == null) return null;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}

/**
 * Drive overview for the TPO detail page: company/role/eligibility/CTC band merged from the linked SOU
 * posting (preferred) and the drive's stored values (fallback), plus registered/eligible counts.
 * @throws NotFoundError PR_DRIVE_NOT_FOUND
 */
export async function getDriveOverview(id: string, tenantId: string) {
  const drive = await requireDrive(id, tenantId);
  const registered = await countRegistered(id);
  const jd = (drive.jd ?? {}) as DriveJd;

  let souAvailable = false;
  let posting: SouPostingRef | null = null;

  if (drive.sou_event_id) {
    try {
      const event = (await souGetEvent(drive.sou_event_id)) as SouEventRef;
      const postingId = event.posting_id ?? event.posting_ids?.[0] ?? null;
      if (postingId) {
        posting = (await souGetPosting(postingId)) as SouPostingRef;
        souAvailable = true;
      }
    } catch (err) {
      // SOU is optional enrichment — never fail the drive overview on an upstream hiccup.
      logger.warn({ err, driveId: id, souEventId: drive.sou_event_id }, 'Drive overview: SOU posting lookup failed');
    }
  }

  const location = posting?.location ?? posting?.locations?.[0] ?? jd.location ?? null;

  return {
    sou_available: souAvailable,
    company: drive.company || posting?.company?.name || null,
    role: jd.role || posting?.title || null,
    type: drive.type,
    status: drive.status,
    // money
    ctc: posting?.ctc ?? jd.ctc ?? null,
    stipend: posting?.stipend ?? null,
    duration: posting?.duration ?? null,
    bond_details: posting?.bond_details ?? null,
    // eligibility
    min_cgpa: toNumberOrNull(posting?.min_cgpa) ?? drive.cgpa_min ?? null,
    max_backlogs: posting?.max_backlogs ?? null,
    threshold: drive.threshold,
    eligible_label: drive.eligible || null,
    eligible_branches: posting?.eligible_branches ?? [],
    target_branches: posting?.target_branches ?? [],
    target_courses: posting?.target_courses ?? [],
    skill_requirements: posting?.skill_requirements ?? jd.skills ?? null,
    location,
    // counts
    registered,
    eligible_count: drive.eligible_count,
  };
}
