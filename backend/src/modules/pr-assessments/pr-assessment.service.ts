import { Prisma } from '@prisma/client';
import { prisma } from '../../config/database';
import { env } from '../../config/env';
import { logger } from '../../config/logger';
import { AppError, NotFoundError, BusinessRuleError } from '../../shared/errors';
import { recomputeStudentReadiness } from '../pr-readiness/pr-readiness.service';
import { loadLatestResets, loadStudentStageState, ruleScore } from '../pr-drives/stage-lock';
import { paperIdsWithCode } from '../pr-drives/drive-paper';
import { notifyStaff, studentName } from '../pr-notifications/pr-notifications.service';
import {
  CODE_FAMILIES,
  allowedLanguages,
  codingConfigGradable,
  normalizeCodingConfig,
  normalizeSqlConfig,
  sqlConfigGradable,
} from '../../shared/code-config';
import {
  CodeRunnerUnavailableError,
  getCodeRunner,
  headOf,
  isCodeLanguage,
  isCompiledLanguage,
  mapLimit,
  outputsMatch,
  sqlProgram,
  type CodeLanguageId,
  type RunResult,
} from '../../shared/code-runner';
import { SlidingWindow } from '../../shared/utils/sliding-window';
import type {
  CreateAssessmentInput,
  QueryAssessmentsInput,
  SubmitAttemptInput,
  ReportViolationInput,
  AnswerCapture,
  StartAttemptInput,
  RunCodeInput,
} from './pr-assessment.schema';

// ---------------------------------------------------------------------------
// Scoring engine (pure helpers) — mirrors the frontend `gradeAsmItem`.
// All functions here are side-effect free and operate on plain values so the
// scoring rules stay unit-testable and independent of Prisma/HTTP.
// ---------------------------------------------------------------------------

/** How a single question resolves at scoring time. `frac` is the 0..1 credit for auto items. */
type GradeKind = 'auto' | 'ai' | 'review';
interface AsmGrade {
  kind: GradeKind;
  frac: number;
}

/** Families that can be scored deterministically when an answer key is present. */
const AUTO_FAMILIES = new Set(['single', 'multi', 'short', 'code', 'sql', 'hotspot', 'passage']);

/** Clamp a number into the inclusive [lo, hi] range. */
function clamp(n: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, n));
}

/** Case/space-insensitive text normalization for short-answer key matching. */
function normalizeText(value: unknown): string {
  return String(value ?? '')
    .trim()
    .toLowerCase();
}

/** Coerce a config/response scalar to a number (NaN when absent/non-numeric). */
function toNum(value: unknown): number {
  return typeof value === 'number' ? value : Number(value);
}

/**
 * True when an auto-capable family actually carries the key it needs to be scored.
 * Without a key the question is ungradeable and falls through to manual review.
 * Code/SQL (SR 17) need test cases (resp. a schema + expected output) — graded by the code runner,
 * never by the generic `scoreAutoFrac`.
 */
function hasAnswerKey(family: string, cfg: Record<string, unknown>): boolean {
  switch (family) {
    case 'single':
      return typeof cfg.correct === 'number';
    case 'multi':
      return Array.isArray(cfg.correctMulti);
    case 'hotspot':
      return typeof cfg.hotspotCorrect === 'number';
    case 'passage':
      return typeof cfg.subCorrect === 'number';
    case 'short':
      return typeof cfg.answerKey === 'string' && cfg.answerKey.trim() !== '';
    case 'code':
      return codingConfigGradable(normalizeCodingConfig(cfg));
    case 'sql':
      return sqlConfigGradable(normalizeSqlConfig(cfg));
    default:
      return false;
  }
}

/**
 * Deterministic 0..1 credit for an auto family. Assumes the family is auto-capable
 * and (except code/sql) that a key exists — callers gate with hasAnswerKey first.
 */
function scoreAutoFrac(family: string, cfg: Record<string, unknown>, resp: AnswerCapture): number {
  switch (family) {
    case 'single':
      // 1 iff the picked option index equals the correct index.
      return toNum(resp.v) === cfg.correct ? 1 : 0;
    case 'multi': {
      // Marks-partial: (#correct picked − #wrong picked) / #wanted, clamped to 0..1.
      const want = (cfg.correctMulti as number[]) ?? [];
      const picked = resp.multi ?? [];
      const wantSet = new Set(want);
      const nCorrect = picked.filter((p) => wantSet.has(p)).length;
      const nWrong = picked.filter((p) => !wantSet.has(p)).length;
      const denom = want.length || 1;
      return clamp((nCorrect - nWrong) / denom, 0, 1);
    }
    case 'hotspot':
      // 1 iff the clicked region index equals the correct region index.
      return toNum(resp.spot) === cfg.hotspotCorrect ? 1 : 0;
    case 'passage':
      // 1 iff the sub-question pick equals the correct index.
      return toNum(resp.v) === cfg.subCorrect ? 1 : 0;
    case 'short':
      // 1 iff normalized free text equals the normalized answer key.
      return normalizeText(resp.v) === normalizeText(cfg.answerKey) ? 1 : 0;
    default:
      // code / sql are graded by the runner (`gradeCodeAnswers`), never here.
      return 0;
  }
}

/**
 * Classify + score a single question. `ai` and `manual` eval modes always defer
 * (frac 0, pending); otherwise auto-capable families with a key are scored,
 * everything else falls to review.
 */
function gradeQuestion(
  family: string,
  evalMode: string,
  cfg: Record<string, unknown>,
  resp: AnswerCapture,
): AsmGrade {
  if (evalMode === 'ai') return { kind: 'ai', frac: 0 };
  if (evalMode === 'manual') return { kind: 'review', frac: 0 };
  if (AUTO_FAMILIES.has(family) && !CODE_FAMILIES.has(family) && hasAnswerKey(family, cfg)) {
    return { kind: 'auto', frac: scoreAutoFrac(family, cfg, resp) };
  }
  return { kind: 'review', frac: 0 };
}

/** 5-tier readiness band from the marks-weighted auto percentage. */
function bandFor(pct: number): string {
  if (pct >= 91) return 'Highly Recommended';
  if (pct >= 76) return 'Placement Ready';
  if (pct >= 61) return 'Job Ready';
  if (pct >= 41) return 'Developing';
  return 'Beginner';
}

/** Answer-key fields that must never be sent to a student in a question's config. */
const ANSWER_KEY_FIELDS = ['correct', 'correctMulti', 'answerKey', 'hotspotCorrect', 'subCorrect', 'reference_query', 'expected_output'];

/**
 * Student-safe view of a question config: correctness fields removed; for coding questions only the
 * visible sample tests go out (hidden ones become a count); SQL keeps its schema (the student must see
 * the tables) and the expected output only when the author chose to show it (SR 17).
 */
function studentConfig(family: string, config: Prisma.JsonValue): Record<string, unknown> {
  const cfg = { ...((config ?? {}) as unknown as Record<string, unknown>) };
  const showExpected = family === 'sql' && cfg.show_expected === true ? cfg.expected_output : undefined;
  for (const field of ANSWER_KEY_FIELDS) delete cfg[field];
  if (family === 'code') {
    const c = normalizeCodingConfig(config);
    return {
      ...cfg,
      languages: c.languages,
      starter: c.starter,
      time_limit_sec: c.time_limit_sec,
      memory_mb: c.memory_mb,
      test_cases: c.test_cases.filter((t) => !t.hidden).map((t) => ({ input: t.input, expected_output: t.expected_output })),
      hidden_tests: c.test_cases.filter((t) => t.hidden).length,
    };
  }
  if (family === 'sql') {
    const c = normalizeSqlConfig(config);
    return {
      ...cfg,
      schema_sql: c.schema_sql,
      show_expected: c.show_expected,
      order_insensitive: c.order_insensitive,
      ...(showExpected !== undefined ? { expected_output: showExpected } : {}),
    };
  }
  return cfg;
}

/** SR 17 — a paper is web-only when it holds any coding / SQL question. */
async function isWebOnlyPaper(assessmentId: string): Promise<boolean> {
  return (await paperIdsWithCode([assessmentId])).has(assessmentId);
}

// ---------------------------------------------------------------------------
// Assessments (definition CRUD-lite)
// ---------------------------------------------------------------------------

/** Load a tenant-scoped assessment or throw a 404. */
async function requireAssessment(id: string, tenantId: string) {
  const assessment = await prisma.prAssessment.findFirst({ where: { id, tenant_id: tenantId } });
  if (!assessment) throw new NotFoundError('Assessment', 'PR_ASSESSMENT_NOT_FOUND');
  return assessment;
}

/** List assessments for a tenant, optionally filtered by drive/module, with lightweight counts. */
export async function listAssessments(tenantId: string, query: QueryAssessmentsInput) {
  const where: Prisma.PrAssessmentWhereInput = { tenant_id: tenantId };
  if (query.drive_id) where.drive_id = query.drive_id;
  if (query.module_key) where.module_key = query.module_key;

  const rows = await prisma.prAssessment.findMany({
    where,
    include: { _count: { select: { sections: true, attempts: true } } },
    orderBy: { updated_at: 'desc' },
  });
  return {
    data: rows.map((a) => ({
      id: a.id,
      name: a.name,
      drive_id: a.drive_id,
      module_key: a.module_key,
      duration_min: a.duration_min,
      cutoff: a.cutoff,
      sections_count: a._count.sections,
      attempts_count: a._count.attempts,
      created_at: a.created_at,
      updated_at: a.updated_at,
    })),
  };
}

/**
 * Student practice catalog: standalone assessments (not tied to any drive).
 * A `drive_id: null` assessment is self-serve practice — fully scored on submit but, by design,
 * it never writes a `PrStageResult` so it stays out of the TPO/faculty readiness model.
 * `module_key` doubles as the practice category label (set via the web builder's Category field).
 */
export async function listPracticeAssessments(tenantId: string) {
  const rows = await prisma.prAssessment.findMany({
    where: { tenant_id: tenantId, drive_id: null },
    include: { _count: { select: { sections: true } }, sections: { select: { _count: { select: { questions: true } } } } },
    orderBy: { updated_at: 'desc' },
  });
  const codePapers = await paperIdsWithCode(rows.map((a) => a.id));
  return {
    data: rows.map((a) => ({
      id: a.id,
      name: a.name,
      category: a.module_key ?? 'General Practice',
      duration_min: a.duration_min,
      cutoff: a.cutoff,
      sections_count: a._count.sections,
      question_count: a.sections.reduce((n, s) => n + s._count.questions, 0),
      // SR 17 — coding / SQL practice tests run in the web app only.
      web_only: codePapers.has(a.id),
      web_url: env.studentWebUrl || null,
    })),
  };
}

/** A student's own completed practice attempts (standalone — drive-linked attempts are excluded). */
export async function listMyPracticeAttempts(tenantId: string, studentId: string) {
  const attempts = await prisma.prAttempt.findMany({
    where: { tenant_id: tenantId, student_id: studentId, drive_id: null, status: { in: ['submitted', 'graded'] } },
    orderBy: { submitted_at: 'desc' },
    select: { id: true, assessment_id: true, pct: true, band: true, passed: true, submitted_at: true },
  });
  const assessmentIds = [...new Set(attempts.map((a) => a.assessment_id))];
  const assessments = assessmentIds.length
    ? await prisma.prAssessment.findMany({ where: { id: { in: assessmentIds } }, select: { id: true, name: true, module_key: true } })
    : [];
  const meta = new Map(assessments.map((a) => [a.id, a]));
  return {
    data: attempts.map((a) => {
      const m = meta.get(a.assessment_id);
      return {
        attempt_id: a.id,
        assessment_id: a.assessment_id,
        name: m?.name ?? 'Practice test',
        category: m?.module_key ?? 'General Practice',
        pct: a.pct ?? 0,
        band: a.band ?? null,
        passed: a.passed ?? false,
        submitted_at: a.submitted_at,
      };
    }),
  };
}

/**
 * Create an assessment with its sections + questions in one interactive transaction.
 * Questions carry a scalar `assessment_id` (no Prisma relation on that column), so the
 * assessment must exist before its section ids are known — hence the sequential writes.
 */
export async function createAssessment(tenantId: string, userId: string, data: CreateAssessmentInput) {
  return prisma.$transaction(async (tx) => {
    const assessment = await tx.prAssessment.create({
      data: {
        tenant_id: tenantId,
        name: data.name,
        drive_id: data.drive_id ?? null,
        module_key: data.module_key ?? null,
        duration_min: data.duration_min,
        cutoff: data.cutoff,
        max_violations: data.max_violations,
        created_by: userId,
      },
    });

    for (const section of data.sections) {
      const createdSection = await tx.prAssessmentSection.create({
        data: {
          tenant_id: tenantId,
          assessment_id: assessment.id,
          name: section.name,
          sort_order: section.sort_order,
        },
      });
      if (section.questions.length) {
        await tx.prAssessmentQuestion.createMany({
          data: section.questions.map((q) => ({
            tenant_id: tenantId,
            assessment_id: assessment.id,
            section_id: createdSection.id,
            source_question_id: q.source_question_id ?? null,
            family: q.family,
            eval: q.eval,
            prompt: q.prompt,
            marks: q.marks,
            config: (q.config ?? {}) as Prisma.InputJsonValue,
            sort_order: q.sort_order,
          })),
        });
      }
    }

    return { id: assessment.id, name: assessment.name };
  });
}

/**
 * Return the student-facing assessment definition.
 * Correctness fields are stripped from every question's config — answer keys are
 * needed only server-side at scoring time and must never reach the client.
 */
export async function getDefinition(id: string, tenantId: string) {
  const assessment = await prisma.prAssessment.findFirst({
    where: { id, tenant_id: tenantId },
    include: {
      sections: {
        orderBy: [{ sort_order: 'asc' }],
        include: { questions: { orderBy: [{ sort_order: 'asc' }] } },
      },
    },
  });
  if (!assessment) throw new NotFoundError('Assessment', 'PR_ASSESSMENT_NOT_FOUND');

  let totalMarks = 0;
  let webOnly = false;
  const sections = assessment.sections.map((section) => ({
    name: section.name,
    questions: section.questions.map((q) => {
      totalMarks += q.marks;
      if (CODE_FAMILIES.has(q.family)) webOnly = true;
      return {
        id: q.id,
        family: q.family,
        eval: q.eval,
        prompt: q.prompt,
        marks: q.marks,
        config: studentConfig(q.family, q.config), // answer keys / hidden tests removed
      };
    }),
  }));

  return {
    id: assessment.id,
    name: assessment.name,
    duration_min: assessment.duration_min,
    cutoff: assessment.cutoff,
    proctoring: { max_violations: await resolveMaxViolations(assessment) },
    // SR 17 — coding / SQL papers can only be taken in the web app.
    web_only: webOnly,
    web_url: env.studentWebUrl || null,
    code_runner: !!getCodeRunner(),
    sections,
    total_marks: totalMarks,
  };
}

// ---------------------------------------------------------------------------
// Proctoring (SR 39)
// ---------------------------------------------------------------------------

/** One logged proctoring event on an attempt. */
export interface ProctorViolation {
  type: 'app_switch' | 'paste_blocked';
  at: string;
  away_sec?: number;
}

/**
 * The auto-submit limit for a paper. Drive papers follow their stage's setting, read live so a stage
 * edit applies without rebuilding the paper; standalone/practice tests use their own column.
 */
export async function resolveMaxViolations(assessment: {
  drive_id: string | null;
  module_key: string | null;
  max_violations: number;
}): Promise<number> {
  if (assessment.drive_id && assessment.module_key) {
    const module = await prisma.prDriveModule.findFirst({
      where: { drive_id: assessment.drive_id, key: assessment.module_key },
      select: { max_violations: true },
    });
    if (module) return module.max_violations;
  }
  return assessment.max_violations;
}

/** Normalise the stored JSON log (defensive: legacy rows are `[]`). */
export function violationLog(raw: unknown): ProctorViolation[] {
  return Array.isArray(raw) ? (raw as ProctorViolation[]) : [];
}

/**
 * Log a proctoring event on the student's open attempt. Only app switches count toward the limit;
 * blocked pastes are logged for staff. The server count is authoritative — `auto_submit` tells the
 * player to submit now (it still sends the answers, which live on the device until submit).
 */
export async function reportViolation(
  assessmentId: string,
  attemptId: string,
  tenantId: string,
  studentId: string,
  input: ReportViolationInput,
) {
  const attempt = await prisma.prAttempt.findFirst({
    where: { id: attemptId, tenant_id: tenantId, assessment_id: assessmentId, student_id: studentId },
    include: { assessment: { select: { drive_id: true, module_key: true, max_violations: true } } },
  });
  if (!attempt) throw new NotFoundError('Attempt', 'PR_ATTEMPT_NOT_FOUND');
  if (attempt.status !== 'in_progress') {
    throw new BusinessRuleError('This attempt has already been submitted.', 'PR_ATTEMPT_ALREADY_SUBMITTED');
  }

  const entry: ProctorViolation = {
    type: input.type,
    at: (input.at ?? new Date()).toISOString(),
    ...(input.away_sec !== undefined ? { away_sec: input.away_sec } : {}),
  };
  const counts = input.type === 'app_switch';
  const updated = await prisma.prAttempt.update({
    where: { id: attempt.id },
    data: {
      violations: [...violationLog(attempt.violations), entry] as unknown as Prisma.InputJsonValue,
      ...(counts ? { violation_count: { increment: 1 } } : {}),
    },
    select: { violation_count: true },
  });
  const max = await resolveMaxViolations(attempt.assessment);
  return {
    count: updated.violation_count,
    max,
    auto_submit: max > 0 && updated.violation_count >= max,
  };
}

// ---------------------------------------------------------------------------
// Attempts
// ---------------------------------------------------------------------------

/**
 * Start a new attempt for a student.
 * NOTE: SOU has no PlaceReady student-mapping table wired here, so the caller passes
 * `req.user.id` as the `student_id` reference — treat it as an opaque owner id.
 */
/** Module attempts setting → allowed count (null = unlimited). Mirrors the AI-interview rule: unset = 1, 99 = unlimited. */
export function attemptsAllowed(attempts: number | null | undefined): number | null {
  const n = attempts ?? 1;
  return n >= 99 ? null : n;
}

export async function startAttempt(
  assessmentId: string,
  tenantId: string,
  studentId: string,
  input: StartAttemptInput = { platform: 'android' },
) {
  const assessment = await requireAssessment(assessmentId, tenantId);
  // SR 17 — papers with coding / SQL questions are taken in the web app only; the mobile app shows the link.
  const webOnly = await isWebOnlyPaper(assessment.id);
  if (webOnly && input.platform !== 'web') {
    throw new BusinessRuleError('This test has coding questions and can only be taken on the web.', 'PR_WEB_ONLY_TEST');
  }
  // Drive-linked papers honour the module's attempt budget. Every started attempt counts (an abandoned
  // one too), so a student can't open the paper, read the questions and restart for free.
  if (assessment.drive_id && assessment.module_key) {
    const driveId = assessment.drive_id;
    const moduleKey = assessment.module_key;
    // Lock: an uncleared gate before it, or a manual-unlock stage the admin hasn't unlocked for this student.
    const state = await loadStudentStageState(tenantId, driveId, studentId);
    const stage = state.stages.find((x) => x.key === moduleKey);
    if (stage?.locked) {
      throw new BusinessRuleError(
        stage.lock_reason === 'manual'
          ? 'This test is locked until your TPO unlocks it for you.'
          : 'This test is locked until you clear the gate stage before it.',
        'PR_STAGE_LOCKED',
      );
    }
    // One attempt at a time in review: a paper with written answers must be graded before a retake.
    const inReview = await prisma.prAttempt.count({
      where: { tenant_id: tenantId, assessment_id: assessment.id, student_id: studentId, status: 'submitted', review_pending: { gt: 0 } },
    });
    if (inReview > 0) {
      throw new BusinessRuleError('Your previous attempt is still being graded. You can retake once it is reviewed.', 'PR_ATTEMPT_PENDING_REVIEW');
    }
    const module = await prisma.prDriveModule.findFirst({
      where: { drive_id: driveId, key: moduleKey },
      select: { attempts: true },
    });
    const allowed = attemptsAllowed(module?.attempts);
    if (allowed !== null) {
      // Attempts before an admin reset on this stage don't count against the budget.
      const reset = (await loadLatestResets(tenantId, driveId, studentId)).get(moduleKey);
      const used = await prisma.prAttempt.count({
        where: { tenant_id: tenantId, assessment_id: assessment.id, student_id: studentId, ...(reset ? { started_at: { gt: reset } } : {}) },
      });
      if (used >= allowed) {
        throw new BusinessRuleError(
          `You've used all ${allowed} attempt${allowed === 1 ? '' : 's'} for this test.`,
          'PR_ATTEMPTS_EXHAUSTED',
        );
      }
    }
  }
  const attempt = await prisma.prAttempt.create({
    data: {
      tenant_id: tenantId,
      assessment_id: assessment.id,
      student_id: studentId,
      drive_id: assessment.drive_id ?? null,
      status: 'in_progress',
    },
  });
  return { attempt_id: attempt.id, web_only: webOnly, proctoring: { max_violations: await resolveMaxViolations(assessment) } };
}

/** The scored result payload returned by both submit and get-result. */
interface AttemptResult {
  attempt_id: string;
  earned: number;
  possible: number;
  pct: number;
  band: string;
  passed: boolean;
  cutoff: number;
  auto_n: number;
  correct_n: number;
  ai_n: number;
  review_n: number;
  has_pending: boolean;
  sections: { name: string; earned: number; possible: number; pct: number }[];
  violation_count: number;
  violations: ProctorViolation[];
  submit_reason: string | null;
}

// ---------------------------------------------------------------------------
// SR 17 — coding / SQL answers run on the code runner
// ---------------------------------------------------------------------------

export interface CodeTestResult {
  index: number;
  hidden: boolean;
  passed: boolean;
  timed_out: boolean;
  exit_code: number | null;
  time_ms: number;
  stdout_head: string;
  stderr_head: string;
  skipped?: boolean;
}

/** Stored on `PrAnswer.run_results` for every coding / SQL answer. */
export interface CodeRunResults {
  language: string | null;
  status: 'graded' | 'compile_error' | 'runner_error' | 'budget_exceeded' | 'not_configured' | 'invalid_language' | 'empty';
  passed: number;
  total: number;
  weight_passed: number;
  weight_total: number;
  tests: CodeTestResult[];
  compile_error: string | null;
  error: string | null;
  graded_at: string;
}

interface CodeGrade {
  grade: AsmGrade;
  run_results: CodeRunResults;
}

type CodeQuestion = { id: string; family: string; config: Prisma.JsonValue };

const CODE_RUN_CONCURRENCY = 3;

function testResultOf(index: number, hidden: boolean, r: RunResult, passed: boolean): CodeTestResult {
  return {
    index,
    hidden,
    passed,
    timed_out: r.timedOut,
    exit_code: r.exitCode,
    time_ms: r.timeMs,
    stdout_head: headOf(r.stdout),
    stderr_head: headOf(r.stderr),
  };
}

function skippedTest(index: number, hidden: boolean): CodeTestResult {
  return { index, hidden, passed: false, timed_out: false, exit_code: null, time_ms: 0, stdout_head: '', stderr_head: '', skipped: true };
}

/**
 * Grade one coding / SQL answer: every test case (visible + hidden) runs on the code runner; credit is the
 * weighted share of passed tests. Anything that stops the tests from running (runner down, budget spent,
 * unknown language) sends the answer to manual review instead of failing the submission.
 */
async function gradeCodeAnswer(q: CodeQuestion, resp: AnswerCapture, deadline: number): Promise<CodeGrade> {
  const now = () => new Date().toISOString();
  const source = typeof resp.v === 'string' ? resp.v : '';
  const review = (status: CodeRunResults['status'], error: string, language: string | null, tests: CodeTestResult[] = []): CodeGrade => ({
    grade: { kind: 'review', frac: 0 },
    run_results: { language, status, passed: 0, total: tests.length, weight_passed: 0, weight_total: 0, tests, compile_error: null, error, graded_at: now() },
  });

  const allowed = allowedLanguages(q.family, q.config);
  const language = q.family === 'sql' ? 'sql' : typeof resp.lang === 'string' ? resp.lang : allowed.length === 1 ? allowed[0] : null;
  if (!language || !isCodeLanguage(language) || !allowed.includes(language)) {
    return review('invalid_language', `Language "${language ?? ''}" is not allowed on this question`, language);
  }
  if (!source.trim()) {
    return {
      grade: { kind: 'auto', frac: 0 },
      run_results: { language, status: 'empty', passed: 0, total: 0, weight_passed: 0, weight_total: 0, tests: [], compile_error: null, error: null, graded_at: now() },
    };
  }
  const runner = getCodeRunner();
  if (!runner) return review('not_configured', 'Code runner is not configured', language);

  try {
    if (q.family === 'sql') {
      const cfg = normalizeSqlConfig(q.config);
      if (Date.now() > deadline) return review('budget_exceeded', 'Grading budget exhausted before this answer ran', language, [skippedTest(0, false)]);
      const r = await runner.runCode({ language: 'sql', source: sqlProgram(cfg.schema_sql, source), limits: { timeMs: 5_000 } });
      const passed = !r.timedOut && r.exitCode === 0 && outputsMatch(r.stdout, cfg.expected_output ?? '', { orderInsensitive: cfg.order_insensitive });
      return {
        grade: { kind: 'auto', frac: passed ? 1 : 0 },
        run_results: {
          language,
          status: 'graded',
          passed: passed ? 1 : 0,
          total: 1,
          weight_passed: passed ? 1 : 0,
          weight_total: 1,
          tests: [testResultOf(0, false, r, passed)],
          compile_error: null,
          error: null,
          graded_at: now(),
        },
      };
    }

    const cfg = normalizeCodingConfig(q.config);
    const tests = cfg.test_cases;
    const limits = { timeMs: cfg.time_limit_sec * 1000, memoryMb: cfg.memory_mb };
    const results: CodeTestResult[] = new Array(tests.length);
    let compileError: string | null = null;

    const runTest = async (i: number) => {
      if (Date.now() > deadline) {
        results[i] = skippedTest(i, tests[i].hidden);
        return;
      }
      const r = await runner.runCode({ language, source, stdin: tests[i].input, limits });
      if (r.compileError) {
        compileError = r.compileError;
        results[i] = testResultOf(i, tests[i].hidden, r, false);
        return;
      }
      const passed = !r.timedOut && r.exitCode === 0 && outputsMatch(r.stdout, tests[i].expected_output);
      results[i] = testResultOf(i, tests[i].hidden, r, passed);
    };

    // Compiled languages: run the first test alone so a compile error short-circuits the rest.
    let from = 0;
    if (isCompiledLanguage(language) && tests.length) {
      await runTest(0);
      from = 1;
      if (compileError) {
        for (let i = 1; i < tests.length; i++) results[i] = skippedTest(i, tests[i].hidden);
      }
    }
    if (!compileError) {
      await mapLimit(tests.slice(from).map((_, k) => k + from), CODE_RUN_CONCURRENCY, runTest);
    }

    const skipped = results.some((r) => r.skipped);
    if (skipped && !compileError) {
      return review('budget_exceeded', 'Grading budget exhausted — some tests did not run', language, results);
    }
    const weightTotal = tests.reduce((n, t) => n + t.marks_weight, 0) || 1;
    const weightPassed = tests.reduce((n, t, i) => n + (results[i]?.passed ? t.marks_weight : 0), 0);
    return {
      grade: { kind: 'auto', frac: compileError ? 0 : clamp(weightPassed / weightTotal, 0, 1) },
      run_results: {
        language,
        status: compileError ? 'compile_error' : 'graded',
        passed: results.filter((r) => r.passed).length,
        total: tests.length,
        weight_passed: compileError ? 0 : weightPassed,
        weight_total: weightTotal,
        tests: results,
        compile_error: compileError,
        error: null,
        graded_at: now(),
      },
    };
  } catch (err) {
    if (err instanceof CodeRunnerUnavailableError) return review('runner_error', err.message, language);
    logger.error({ err, questionId: q.id }, 'Code grading failed');
    return review('runner_error', err instanceof Error ? err.message : 'Code grading failed', language);
  }
}

/** Grade every coding / SQL answer of a submission within one overall time budget. */
async function gradeCodeAnswers(questions: CodeQuestion[], responses: Record<string, AnswerCapture>, budgetMs: number) {
  const deadline = Date.now() + budgetMs;
  const out = new Map<string, CodeGrade>();
  for (const q of questions) {
    out.set(q.id, await gradeCodeAnswer(q, (responses[q.id] ?? {}) as AnswerCapture, deadline));
  }
  return out;
}

/** Coding / SQL questions of a paper that can be auto-graded (have test cases / expected output). */
function gradableCodeQuestions(questions: { id: string; family: string; eval: string; config: Prisma.JsonValue }[]): CodeQuestion[] {
  return questions.filter((q) => CODE_FAMILIES.has(q.family) && q.eval === 'auto' && hasAnswerKey(q.family, (q.config ?? {}) as unknown as Record<string, unknown>));
}

const studentRunLimiter = new SlidingWindow(env.codeRunPerMin, 60_000);

/**
 * Run a coding / SQL answer against the question's VISIBLE sample tests (and an optional custom input)
 * while the attempt is open — the "Run" button. Hidden tests never run here. Per-attempt rate-limited.
 */
export async function runCodeForAttempt(
  assessmentId: string,
  attemptId: string,
  tenantId: string,
  studentId: string,
  input: RunCodeInput,
) {
  const attempt = await prisma.prAttempt.findFirst({
    where: { id: attemptId, tenant_id: tenantId, assessment_id: assessmentId, student_id: studentId },
    select: { id: true, status: true },
  });
  if (!attempt) throw new NotFoundError('Attempt', 'PR_ATTEMPT_NOT_FOUND');
  if (attempt.status !== 'in_progress') {
    throw new BusinessRuleError('This attempt has already been submitted.', 'PR_ATTEMPT_ALREADY_SUBMITTED');
  }
  const q = await prisma.prAssessmentQuestion.findFirst({
    where: { id: input.question_id, assessment_id: assessmentId },
    select: { id: true, family: true, config: true },
  });
  if (!q) throw new NotFoundError('Question', 'PR_QUESTION_NOT_FOUND');
  if (!CODE_FAMILIES.has(q.family)) throw new BusinessRuleError('This question is not a coding question.', 'PR_NOT_CODE_QUESTION');
  const language = q.family === 'sql' ? 'sql' : input.language;
  if (!allowedLanguages(q.family, q.config).includes(language)) {
    throw new BusinessRuleError('This language is not allowed on this question.', 'PR_LANGUAGE_NOT_ALLOWED');
  }
  const runner = getCodeRunner();
  if (!runner) throw new AppError('Code runner is not available right now.', 503, 'PR_CODE_RUNNER_UNAVAILABLE');
  const left = studentRunLimiter.hit(attempt.id);
  if (left < 0) throw new AppError('Too many runs — wait a minute and try again.', 429, 'PR_CODE_RUN_RATE_LIMITED');

  try {
    if (q.family === 'sql') {
      const cfg = normalizeSqlConfig(q.config);
      const r = await runner.runCode({ language: 'sql', source: sqlProgram(cfg.schema_sql, input.source), limits: { timeMs: 5_000 } });
      const ok = !r.timedOut && r.exitCode === 0;
      const passed = ok && typeof cfg.expected_output === 'string' && outputsMatch(r.stdout, cfg.expected_output, { orderInsensitive: cfg.order_insensitive });
      return {
        language,
        compile_error: null,
        tests: [
          {
            index: 0,
            input: '',
            expected: cfg.show_expected ? cfg.expected_output : null,
            stdout: headOf(r.stdout, 16_000),
            stderr: headOf(r.stderr, 4_000),
            passed,
            timed_out: r.timedOut,
            time_ms: r.timeMs,
          },
        ],
        custom: null,
        runs_left: left,
      };
    }
    const cfg = normalizeCodingConfig(q.config);
    const visible = cfg.test_cases.map((t, index) => ({ ...t, index })).filter((t) => !t.hidden);
    const limits = { timeMs: cfg.time_limit_sec * 1000, memoryMb: cfg.memory_mb };
    const stdinGiven = typeof input.stdin === 'string';
    const jobs: { kind: 'test' | 'custom'; stdin: string; index: number; expected: string }[] = [
      ...visible.map((t) => ({ kind: 'test' as const, stdin: t.input, index: t.index, expected: t.expected_output })),
      ...(stdinGiven || !visible.length ? [{ kind: 'custom' as const, stdin: input.stdin ?? '', index: -1, expected: '' }] : []),
    ];
    const results = await mapLimit(jobs, CODE_RUN_CONCURRENCY, (j) => runner.runCode({ language, source: input.source, stdin: j.stdin, limits }));
    const compileError = results.find((r) => r.compileError)?.compileError ?? null;
    const tests = jobs
      .map((j, i) => ({ j, r: results[i] }))
      .filter(({ j }) => j.kind === 'test')
      .map(({ j, r }) => ({
        index: j.index,
        input: j.stdin,
        expected: j.expected,
        stdout: headOf(r.stdout, 16_000),
        stderr: headOf(r.stderr, 4_000),
        passed: !r.compileError && !r.timedOut && r.exitCode === 0 && outputsMatch(r.stdout, j.expected),
        timed_out: r.timedOut,
        time_ms: r.timeMs,
      }));
    const customIdx = jobs.findIndex((j) => j.kind === 'custom');
    const c = customIdx >= 0 ? results[customIdx] : null;
    return {
      language,
      compile_error: compileError,
      tests,
      custom: c ? { stdout: headOf(c.stdout, 16_000), stderr: headOf(c.stderr, 4_000), exit_code: c.exitCode, timed_out: c.timedOut, time_ms: c.timeMs } : null,
      runs_left: left,
    };
  } catch (err) {
    if (err instanceof CodeRunnerUnavailableError) throw new AppError(err.message, 503, 'PR_CODE_RUNNER_UNAVAILABLE');
    throw err;
  }
}

/**
 * Persist every answer and score the attempt.
 * Scoring is marks-weighted over AUTO questions only; `ai`/`manual` questions are
 * counted as pending and left ungraded. Coding / SQL answers run on the code runner first (SR 17);
 * while that happens the attempt is `grading`, so a double submit is rejected and the student can't
 * keep reporting violations. Answer writes + the attempt update run in a single transaction so a
 * submission never lands half-persisted.
 */
export async function submitAttempt(
  assessmentId: string,
  attemptId: string,
  tenantId: string,
  studentId: string,
  input: SubmitAttemptInput,
): Promise<AttemptResult> {
  // Scope to owner + tenant + assessment; a mismatch reads as "not found" (no leak).
  const attempt = await prisma.prAttempt.findFirst({
    where: { id: attemptId, tenant_id: tenantId, assessment_id: assessmentId, student_id: studentId },
  });
  if (!attempt) throw new NotFoundError('Attempt', 'PR_ATTEMPT_NOT_FOUND');
  // Claim the attempt atomically: only an in-progress attempt can be submitted, exactly once.
  const claimed = await prisma.prAttempt.updateMany({ where: { id: attempt.id, status: 'in_progress' }, data: { status: 'grading' } });
  if (claimed.count === 0) {
    throw new BusinessRuleError('This attempt has already been submitted.', 'PR_ATTEMPT_ALREADY_SUBMITTED');
  }
  try {
    return await scoreAndPersist(assessmentId, attempt, tenantId, studentId, input);
  } catch (err) {
    // Grading failed before anything was written — hand the attempt back so the student can retry.
    await prisma.prAttempt.updateMany({ where: { id: attempt.id, status: 'grading' }, data: { status: 'in_progress' } }).catch(() => undefined);
    throw err;
  }
}

async function scoreAndPersist(
  assessmentId: string,
  attempt: { id: string; drive_id: string | null; violation_count: number; violations: Prisma.JsonValue },
  tenantId: string,
  studentId: string,
  input: SubmitAttemptInput,
): Promise<AttemptResult> {
  const attemptId = attempt.id;
  const assessment = await prisma.prAssessment.findFirst({
    where: { id: assessmentId, tenant_id: tenantId },
    include: {
      sections: {
        orderBy: [{ sort_order: 'asc' }],
        include: { questions: { orderBy: [{ sort_order: 'asc' }] } },
      },
    },
  });
  if (!assessment) throw new NotFoundError('Assessment', 'PR_ASSESSMENT_NOT_FOUND');

  const responses = input.responses ?? {};
  // Once the violation limit is reached the submission is recorded as auto-submitted, whatever the client says.
  const maxViolations = await resolveMaxViolations(assessment);
  const submitReason =
    maxViolations > 0 && attempt.violation_count >= maxViolations ? 'violations' : input.submit_reason ?? 'manual';

  // SR 17 — coding / SQL answers run on the code runner (visible + hidden tests) before the fold below.
  const codeGrades = await gradeCodeAnswers(
    gradableCodeQuestions(assessment.sections.flatMap((sec) => sec.questions)),
    responses as Record<string, AnswerCapture>,
    env.codeGradeBudgetMs,
  );

  let earned = 0;
  let possible = 0;
  let aiPending = 0;
  let reviewPending = 0;
  const sectionBreakdown: Record<string, { earned: number; possible: number }> = {};
  const sectionsPayload: AttemptResult['sections'] = [];
  const answerRows: Prisma.PrAnswerCreateManyInput[] = [];

  for (const section of assessment.sections) {
    let secEarned = 0;
    let secPossible = 0;

    for (const q of section.questions) {
      const resp = (responses[q.id] ?? {}) as AnswerCapture;
      const cfg = (q.config ?? {}) as unknown as Record<string, unknown>;
      const code = codeGrades.get(q.id);
      const grade = code ? code.grade : gradeQuestion(q.family, q.eval, cfg, resp);

      let autoFrac: number | null = null;
      let awarded: number | null = null;
      let graded = false;

      if (grade.kind === 'auto') {
        autoFrac = grade.frac;
        awarded = Math.round(grade.frac * q.marks);
        graded = true;
        earned += awarded;
        possible += q.marks;
        secEarned += awarded;
        secPossible += q.marks;
      } else if (grade.kind === 'ai') {
        aiPending += 1;
      } else {
        reviewPending += 1;
      }

      answerRows.push({
        tenant_id: tenantId,
        attempt_id: attemptId,
        question_id: q.id,
        response: resp as unknown as Prisma.InputJsonValue,
        auto_frac: autoFrac,
        awarded,
        graded,
        ...(code ? { run_results: code.run_results as unknown as Prisma.InputJsonValue } : {}),
      });
    }

    // Auto-only section totals (a section with no auto questions has possible 0).
    sectionBreakdown[section.name] = { earned: secEarned, possible: secPossible };
    sectionsPayload.push({
      name: section.name,
      earned: secEarned,
      possible: secPossible,
      pct: secPossible ? Math.round((secEarned / secPossible) * 100) : 0,
    });
  }

  const pct = possible ? Math.round((earned / possible) * 100) : 0;
  const band = bandFor(pct);
  const passed = pct >= assessment.cutoff;
  const hasPending = aiPending + reviewPending > 0;
  const status = hasPending ? 'submitted' : 'graded';

  // deleteMany guards a rare re-submit (attempt/question is uniquely constrained).
  const ops: Prisma.PrismaPromise<unknown>[] = [
    prisma.prAnswer.deleteMany({ where: { attempt_id: attemptId } }),
    prisma.prAnswer.createMany({ data: answerRows }),
    prisma.prAttempt.update({
      where: { id: attemptId },
      data: {
        status,
        submitted_at: new Date(),
        earned,
        possible,
        pct,
        band,
        passed,
        ai_pending: aiPending,
        review_pending: reviewPending,
        section_breakdown: sectionBreakdown as unknown as Prisma.InputJsonValue,
        submit_reason: submitReason,
      },
    }),
  ];

  await prisma.$transaction(ops);

  // Drive paper → recompute the student's stage result from ALL their attempts (module score rule), then
  // refresh global readiness (best-effort — a readiness failure must never break submission).
  if (attempt.drive_id && assessment.module_key) {
    await recomputeTestStage(tenantId, attempt.drive_id, studentId, assessment.module_key);
    try {
      await recomputeStudentReadiness(tenantId, studentId);
    } catch {
      /* best-effort */
    }
    // Batch J: written answers wait in the drive's Grading tab → tell TPO + faculty whose scope covers the student.
    if (reviewPending > 0) {
      const driveId = attempt.drive_id;
      const moduleKey = assessment.module_key;
      void (async () => {
        const [name, drive] = await Promise.all([
          studentName(tenantId, studentId),
          prisma.prDrive.findFirst({ where: { id: driveId, tenant_id: tenantId }, select: { name: true } }),
        ]);
        await notifyStaff({
          tenantId,
          facultyFor: studentId,
          type: 'review',
          title: `${name}: ${moduleKey} needs grading`,
          body: `${drive?.name ?? 'Drive'} — ${reviewPending} written answer${reviewPending === 1 ? '' : 's'} to grade.`,
          data: { route: 'grading', drive_id: driveId, student_id: studentId, stage: moduleKey },
        });
      })().catch(() => undefined);
    }
  }

  const autoN = answerRows.filter((a) => a.auto_frac !== null).length;
  const correctN = answerRows.filter((a) => a.auto_frac === 1).length;

  return {
    attempt_id: attemptId,
    earned,
    possible,
    pct,
    band,
    passed,
    cutoff: assessment.cutoff,
    auto_n: autoN,
    correct_n: correctN,
    ai_n: aiPending,
    review_n: reviewPending,
    has_pending: hasPending,
    sections: sectionsPayload,
    violation_count: attempt.violation_count,
    violations: violationLog(attempt.violations),
    submit_reason: submitReason,
  };
}

/**
 * SR 17 — staff: re-run the code grading of a submitted attempt for the coding / SQL answers that could
 * not be graded (runner down, budget spent, not configured). Successfully graded answers are left alone.
 * Totals, pending counts, the stage result and readiness are recomputed afterwards.
 */
export async function regradeCodeAnswers(attemptId: string, tenantId: string) {
  const attempt = await prisma.prAttempt.findFirst({
    where: { id: attemptId, tenant_id: tenantId, status: { in: ['submitted', 'graded'] } },
    include: {
      answers: true,
      assessment: { include: { sections: { orderBy: [{ sort_order: 'asc' }], include: { questions: true } } } },
    },
  });
  if (!attempt) throw new NotFoundError('Attempt', 'PR_ATTEMPT_NOT_FOUND');
  const questions = attempt.assessment.sections.flatMap((sec) => sec.questions.map((q) => ({ ...q, section: sec.name })));
  const questionById = new Map(questions.map((q) => [q.id, q]));
  const answerByQuestion = new Map(attempt.answers.map((a) => [a.question_id, a]));

  const todo = gradableCodeQuestions(questions).filter((q) => {
    const a = answerByQuestion.get(q.id);
    const rr = (a?.run_results ?? null) as CodeRunResults | null;
    return !!a && (!a.graded || !rr || rr.status !== 'graded');
  });
  const responses: Record<string, AnswerCapture> = {};
  for (const q of todo) responses[q.id] = (answerByQuestion.get(q.id)!.response ?? {}) as AnswerCapture;
  const grades = await gradeCodeAnswers(todo, responses, env.codeGradeBudgetMs);

  const updates: Prisma.PrismaPromise<unknown>[] = [];
  for (const [qid, g] of grades) {
    const a = answerByQuestion.get(qid)!;
    const q = questionById.get(qid)!;
    const graded = g.grade.kind === 'auto';
    const patch = {
      auto_frac: graded ? g.grade.frac : null,
      awarded: graded ? Math.round(g.grade.frac * q.marks) : null,
      graded,
      run_results: g.run_results as unknown as Prisma.InputJsonValue,
    };
    Object.assign(a, patch);
    updates.push(prisma.prAnswer.update({ where: { id: a.id }, data: patch }));
  }

  // Fold the totals again over every answer (auto + already manually graded).
  let earned = 0;
  let possible = 0;
  let aiPending = 0;
  let reviewPending = 0;
  const breakdown: Record<string, { earned: number; possible: number }> = {};
  for (const q of questions) {
    const a = answerByQuestion.get(q.id);
    if (!a) continue;
    if (a.graded) {
      earned += a.awarded ?? 0;
      possible += q.marks;
      if (a.auto_frac !== null) {
        const sec = (breakdown[q.section] ??= { earned: 0, possible: 0 });
        sec.earned += a.awarded ?? 0;
        sec.possible += q.marks;
      }
    } else if (q.eval === 'ai') {
      aiPending += 1;
    } else {
      reviewPending += 1;
    }
  }
  const pct = possible ? Math.round((earned / possible) * 100) : 0;
  const status = aiPending + reviewPending > 0 ? 'submitted' : 'graded';
  updates.push(
    prisma.prAttempt.update({
      where: { id: attempt.id },
      data: { status, earned, possible, pct, band: bandFor(pct), passed: pct >= attempt.assessment.cutoff, ai_pending: aiPending, review_pending: reviewPending, section_breakdown: breakdown as unknown as Prisma.InputJsonValue },
    }),
  );
  await prisma.$transaction(updates);

  if (attempt.drive_id && attempt.assessment.module_key) {
    await recomputeTestStage(tenantId, attempt.drive_id, attempt.student_id, attempt.assessment.module_key);
    try {
      await recomputeStudentReadiness(tenantId, attempt.student_id);
    } catch {
      /* best-effort */
    }
  }
  return { regraded: grades.size, graded: [...grades.values()].filter((g) => g.grade.kind === 'auto').length, pct, status };
}

/**
 * Recompute a drive test stage from ALL the student's submitted attempts on the module's paper, using the
 * module's score rule (highest / average / latest — attempts before a reset still count):
 *  - score = rule over graded attempts' %;
 *  - passed when score ≥ the paper cutoff (= the module's gate %);
 *  - otherwise `pending_review` while an attempt with written answers awaits grading (not a cleared
 *    status, so a gate holds); otherwise failed.
 * Returns the written stage, or null when there's nothing to record yet.
 */
export async function recomputeTestStage(tenantId: string, driveId: string, studentId: string, moduleKey: string) {
  const [assessment, module] = await Promise.all([
    prisma.prAssessment.findFirst({
      where: { tenant_id: tenantId, drive_id: driveId, module_key: moduleKey },
      orderBy: { created_at: 'asc' },
      select: { id: true, cutoff: true },
    }),
    prisma.prDriveModule.findFirst({ where: { drive_id: driveId, key: moduleKey }, select: { score_rule: true } }),
  ]);
  if (!assessment) return null;
  const attempts = await prisma.prAttempt.findMany({
    where: { tenant_id: tenantId, assessment_id: assessment.id, student_id: studentId, status: { in: ['submitted', 'graded'] } },
    orderBy: { submitted_at: 'asc' },
    select: { id: true, status: true, pct: true },
  });
  const final = attempts.filter((a): a is typeof a & { pct: number } => a.status === 'graded' && a.pct !== null);
  const pending = attempts.some((a) => a.status === 'submitted');
  if (!final.length && !pending) return null;

  const score = ruleScore(module?.score_rule, final.map((a) => a.pct));
  const passed = score !== null && score >= assessment.cutoff;
  const status = passed ? 'passed' : pending ? 'pending_review' : 'failed';
  // The attempt behind the score: the best one for "highest", otherwise the latest graded (or pending) one.
  const source =
    module?.score_rule === 'highest' || !module?.score_rule
      ? final.reduce<(typeof final)[number] | null>((best, a) => (!best || a.pct > best.pct ? a : best), null)
      : final[final.length - 1] ?? null;
  const attemptId = source?.id ?? attempts[attempts.length - 1]?.id ?? null;

  await prisma.prStageResult.upsert({
    where: { drive_id_student_id_stage_key: { drive_id: driveId, student_id: studentId, stage_key: moduleKey } },
    create: { tenant_id: tenantId, drive_id: driveId, student_id: studentId, stage_key: moduleKey, status, score, attempt_id: attemptId },
    update: { status, score, attempt_id: attemptId },
  });
  return { status, score };
}

/**
 * Drive test papers with written (manual / AI-evaluated) questions are scored in the drive's Grading tab.
 * Folds the grader's marks into the student's latest submitted attempt for that module:
 * final % = (auto marks earned + manual marks awarded) / (auto possible + manual possible), passed vs the
 * paper cutoff (= the module's gate %). Writes the attempt as `graded` and the stage result as
 * passed/failed, then refreshes readiness. Returns `applied: false` when the module has no paper or no
 * written questions (e.g. GD modules), so the caller keeps its plain grade-sheet behaviour.
 * @throws BusinessRuleError PR_GRADING_SCORE_INVALID when a score exceeds the question's marks
 * @throws BusinessRuleError PR_GRADING_NO_ATTEMPT when the student hasn't submitted the paper
 */
export async function applyManualGrades(
  tenantId: string,
  driveId: string,
  studentId: string,
  moduleKey: string,
  scores: Record<string, number>,
): Promise<{ applied: boolean; pct?: number; status?: string }> {
  const assessment = await prisma.prAssessment.findFirst({
    where: { tenant_id: tenantId, drive_id: driveId, module_key: moduleKey },
    include: { sections: { include: { questions: true } } },
    orderBy: { created_at: 'asc' },
  });
  if (!assessment) return { applied: false };
  const questions = assessment.sections.flatMap((sec) => sec.questions);
  const written = questions.filter((q) => q.eval !== 'auto');
  if (!written.length) return { applied: false };

  for (const q of written) {
    const v = scores[q.id];
    if (typeof v === 'number' && v > q.marks) {
      throw new BusinessRuleError(`A score exceeds the question's ${q.marks} mark${q.marks === 1 ? '' : 's'}`, 'PR_GRADING_SCORE_INVALID');
    }
  }

  const attempt = await prisma.prAttempt.findFirst({
    where: { tenant_id: tenantId, assessment_id: assessment.id, student_id: studentId, status: { in: ['submitted', 'graded'] } },
    orderBy: { submitted_at: 'desc' },
    include: { answers: true },
  });
  if (!attempt) throw new BusinessRuleError('This student has not submitted the test yet', 'PR_GRADING_NO_ATTEMPT');

  const marksById = new Map(questions.map((q) => [q.id, q.marks]));
  let autoEarned = 0;
  let autoPossible = 0;
  for (const ans of attempt.answers) {
    if (ans.auto_frac === null) continue;
    autoEarned += ans.awarded ?? 0;
    autoPossible += marksById.get(ans.question_id) ?? 0;
  }
  const awardedById = new Map(written.map((q) => [q.id, Math.max(0, Math.min(q.marks, Math.round(scores[q.id] ?? 0)))]));
  const manualEarned = [...awardedById.values()].reduce((a, b) => a + b, 0);
  const manualPossible = written.reduce((a, q) => a + q.marks, 0);

  const earned = autoEarned + manualEarned;
  const possible = autoPossible + manualPossible;
  const pct = possible ? Math.round((earned / possible) * 100) : 0;
  const passed = pct >= assessment.cutoff;

  await prisma.$transaction([
    ...written.map((q) =>
      prisma.prAnswer.updateMany({ where: { attempt_id: attempt.id, question_id: q.id }, data: { awarded: awardedById.get(q.id) ?? 0, graded: true } }),
    ),
    prisma.prAttempt.update({
      where: { id: attempt.id },
      data: { status: 'graded', earned, possible, pct, band: bandFor(pct), passed, ai_pending: 0, review_pending: 0 },
    }),
  ]);
  const stage = await recomputeTestStage(tenantId, driveId, studentId, moduleKey);
  try {
    await recomputeStudentReadiness(tenantId, studentId);
  } catch {
    /* best-effort */
  }
  return { applied: true, pct, status: stage?.status ?? (passed ? 'passed' : 'failed') };
}

/**
 * Reopening a graded written paper puts its attempt back in review; the stage is recomputed (it is
 * `pending_review` unless another graded attempt already passes). No-op for modules without written questions.
 */
export async function reopenManualGrades(tenantId: string, driveId: string, studentId: string, moduleKey: string): Promise<void> {
  const assessment = await prisma.prAssessment.findFirst({
    where: { tenant_id: tenantId, drive_id: driveId, module_key: moduleKey },
    include: { sections: { include: { questions: { select: { eval: true } } } } },
    orderBy: { created_at: 'asc' },
  });
  const writtenCount = assessment?.sections.reduce((n, sec) => n + sec.questions.filter((q) => q.eval !== 'auto').length, 0) ?? 0;
  if (!assessment || writtenCount === 0) return;
  const attempt = await prisma.prAttempt.findFirst({
    where: { tenant_id: tenantId, assessment_id: assessment.id, student_id: studentId, status: 'graded' },
    orderBy: { submitted_at: 'desc' },
    select: { id: true },
  });
  if (!attempt) return;
  await prisma.prAttempt.update({ where: { id: attempt.id }, data: { status: 'submitted', review_pending: writtenCount } });
  await recomputeTestStage(tenantId, driveId, studentId, moduleKey);
  try {
    await recomputeStudentReadiness(tenantId, studentId);
  } catch {
    /* best-effort */
  }
}

/**
 * Return a stored attempt's result in the same shape as submit.
 * `auto_n`/`correct_n` are recomputed from persisted answer `auto_frac`s (not stored
 * on the attempt), and sections are rebuilt from the stored `section_breakdown`.
 */
export async function getAttemptResult(attemptId: string, tenantId: string, studentId?: string): Promise<AttemptResult> {
  const attempt = await prisma.prAttempt.findFirst({
    // A student may only read their own attempt (studentId set for the student role); staff read any.
    where: { id: attemptId, tenant_id: tenantId, ...(studentId ? { student_id: studentId } : {}) },
    include: {
      assessment: { select: { cutoff: true } },
      answers: { select: { auto_frac: true } },
    },
  });
  if (!attempt) throw new NotFoundError('Attempt', 'PR_ATTEMPT_NOT_FOUND');
  if (attempt.status === 'in_progress' || attempt.status === 'grading') {
    throw new BusinessRuleError('This attempt has not been submitted yet.', 'PR_ATTEMPT_NOT_SUBMITTED');
  }

  const breakdown = (attempt.section_breakdown ?? {}) as unknown as Record<
    string,
    { earned: number; possible: number }
  >;
  const sections = Object.entries(breakdown).map(([name, v]) => ({
    name,
    earned: v.earned,
    possible: v.possible,
    pct: v.possible ? Math.round((v.earned / v.possible) * 100) : 0,
  }));

  const autoN = attempt.answers.filter((a) => a.auto_frac !== null).length;
  const correctN = attempt.answers.filter((a) => a.auto_frac === 1).length;

  return {
    attempt_id: attempt.id,
    earned: attempt.earned ?? 0,
    possible: attempt.possible ?? 0,
    pct: attempt.pct ?? 0,
    band: attempt.band ?? bandFor(0),
    passed: attempt.passed ?? false,
    cutoff: attempt.assessment.cutoff,
    auto_n: autoN,
    correct_n: correctN,
    ai_n: attempt.ai_pending,
    review_n: attempt.review_pending,
    has_pending: attempt.ai_pending + attempt.review_pending > 0,
    sections,
    violation_count: attempt.violation_count,
    violations: violationLog(attempt.violations),
    submit_reason: attempt.submit_reason,
  };
}
