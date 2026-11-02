import { Prisma } from '@prisma/client';
import { prisma } from '../../config/database';
import { AppError, BusinessRuleError, NotFoundError, ValidationError } from '../../shared/errors';
import { assertSkillIdsValid } from '../pr-skills/pr-skill.service';
import { ensureTenantPlaceReadySeeded } from '../pr-test-types/pr-test-type.service';
import { CODE_TYPE_KEYS, QUESTION_TYPE_CATALOG, getQuestionType } from './question-type-catalog';
import { codeConfigIssues, isNewSqlConfig } from '../../shared/code-config';
import {
  CODE_LANGUAGES,
  CodeRunnerUnavailableError,
  getCodeRunner,
  headOf,
  mapLimit,
  sqlProgram,
  type CodeLanguageId,
} from '../../shared/code-runner';
import { SlidingWindow } from '../../shared/utils/sliding-window';
import type {
  CreateBankInput,
  UpdateBankInput,
  QueryBanksInput,
  CreateQuestionInput,
  UpdateQuestionInput,
  BulkImportInput,
  CopyQuestionsInput,
  MandatoryOrderInput,
  CodeRunInput,
} from './pr-question-bank.schema';

export function getQuestionTypeCatalog() {
  return { data: QUESTION_TYPE_CATALOG };
}

// ---- Banks ----

export async function listBanks(tenantId: string, query: QueryBanksInput) {
  await ensureTenantPlaceReadySeeded(tenantId);
  const where: Prisma.PrQuestionBankWhereInput = { tenant_id: tenantId };
  if (query.test_type_id) where.test_type_id = query.test_type_id;
  if (query.search) where.name = { contains: query.search, mode: 'insensitive' };

  const rows = await prisma.prQuestionBank.findMany({
    where,
    include: {
      test_type: { select: { id: true, name: true, label: true } },
      _count: { select: { questions: true } },
    },
    orderBy: { updated_at: 'desc' },
  });
  // SR 17 — coding / SQL questions per bank (a stage drawing from such a bank is web-only).
  const codeCounts = rows.length
    ? await prisma.prQuestion.groupBy({
        by: ['bank_id'],
        where: { tenant_id: tenantId, bank_id: { in: rows.map((b) => b.id) }, question_type_key: { in: [...CODE_TYPE_KEYS] } },
        _count: { _all: true },
      })
    : [];
  const codeCountByBank = new Map(codeCounts.map((c) => [c.bank_id, c._count._all]));
  return {
    data: rows.map((b) => ({
      id: b.id,
      name: b.name,
      tags: b.tags,
      test_type: b.test_type,
      questions_count: b._count.questions,
      code_count: codeCountByBank.get(b.id) ?? 0,
      created_at: b.created_at,
      updated_at: b.updated_at,
    })),
  };
}

async function requireTestType(testTypeId: string, tenantId: string) {
  const tt = await prisma.prTestType.findFirst({ where: { id: testTypeId, tenant_id: tenantId } });
  if (!tt) throw new NotFoundError('Test type', 'PR_TEST_TYPE_NOT_FOUND');
  return tt;
}

async function requireBank(id: string, tenantId: string) {
  const bank = await prisma.prQuestionBank.findFirst({ where: { id, tenant_id: tenantId } });
  if (!bank) throw new NotFoundError('Question bank', 'PR_QUESTION_BANK_NOT_FOUND');
  return bank;
}

export async function createBank(tenantId: string, userId: string, data: CreateBankInput) {
  await requireTestType(data.test_type_id, tenantId);
  const bank = await prisma.prQuestionBank.create({
    data: {
      tenant_id: tenantId,
      name: data.name,
      test_type_id: data.test_type_id,
      tags: data.tags ?? [],
      created_by: userId,
    },
    include: { test_type: { select: { id: true, name: true, label: true } }, _count: { select: { questions: true } } },
  });
  return {
    id: bank.id,
    name: bank.name,
    tags: bank.tags,
    test_type: bank.test_type,
    questions_count: bank._count.questions,
    created_at: bank.created_at,
    updated_at: bank.updated_at,
  };
}

export async function getBank(id: string, tenantId: string) {
  const bank = await prisma.prQuestionBank.findFirst({
    where: { id, tenant_id: tenantId },
    include: {
      test_type: { select: { id: true, name: true, label: true } },
      questions: { orderBy: [{ sort_order: 'asc' }, { created_at: 'asc' }] },
    },
  });
  if (!bank) throw new NotFoundError('Question bank', 'PR_QUESTION_BANK_NOT_FOUND');
  return bank;
}

export async function updateBank(id: string, tenantId: string, data: UpdateBankInput) {
  await requireBank(id, tenantId);
  if (data.test_type_id) await requireTestType(data.test_type_id, tenantId);
  const bank = await prisma.prQuestionBank.update({
    where: { id },
    data: {
      ...(data.name !== undefined ? { name: data.name } : {}),
      ...(data.test_type_id !== undefined ? { test_type_id: data.test_type_id } : {}),
      ...(data.tags !== undefined ? { tags: data.tags } : {}),
    },
    include: { test_type: { select: { id: true, name: true, label: true } }, _count: { select: { questions: true } } },
  });
  return {
    id: bank.id,
    name: bank.name,
    tags: bank.tags,
    test_type: bank.test_type,
    questions_count: bank._count.questions,
    created_at: bank.created_at,
    updated_at: bank.updated_at,
  };
}

export async function deleteBank(id: string, tenantId: string) {
  await requireBank(id, tenantId);
  await prisma.prQuestionBank.delete({ where: { id } }); // cascades questions
  return { success: true };
}

// ---- SR 17: code runner (staff side) ----

const staffRunLimiter = new SlidingWindow(30, 60_000);

function runnerUnavailable(err: unknown): never {
  const msg = err instanceof CodeRunnerUnavailableError ? err.message : 'Code runner is not configured';
  throw new AppError(msg, 503, 'PR_CODE_RUNNER_UNAVAILABLE');
}

/** Languages the console can offer on a coding question, with whether the runner can execute them now. */
export async function codeLanguages() {
  const runner = getCodeRunner();
  let available = new Set<CodeLanguageId>();
  let error: string | null = null;
  if (runner) {
    try {
      available = new Set(await runner.listLanguages());
    } catch (err) {
      error = err instanceof Error ? err.message : 'Code runner is not reachable';
    }
  } else {
    error = 'Code runner is not configured (PR_CODE_RUNNER_KIND + PR_CODE_RUNNER_URL for piston / PR_CODE_RUNNER_KEY for onlinecompiler)';
  }
  return {
    configured: !!runner,
    error,
    data: CODE_LANGUAGES.map((l) => ({ id: l.id, label: l.label, available: available.has(l.id) })),
  };
}

/**
 * Run a reference solution for the console: once per test input (coding) or once against a schema (SQL),
 * so the TPO can fill a question's expected outputs from a known-good solution instead of typing them.
 */
export async function runCodeForStaff(userId: string, input: CodeRunInput) {
  if (staffRunLimiter.hit(userId) < 0) throw new AppError('Too many runs — wait a minute', 429, 'PR_CODE_RUN_RATE_LIMITED');
  const runner = getCodeRunner();
  if (!runner) runnerUnavailable(null);
  const inputs = input.language === 'sql' ? [''] : (input.tests?.map((t) => t.input ?? '') ?? [input.stdin ?? '']);
  const source = input.language === 'sql' ? sqlProgram(input.schema_sql ?? '', input.source) : input.source;
  try {
    const results = await mapLimit(inputs, 3, (stdin) => runner.runCode({ language: input.language, source, stdin, limits: { timeMs: 5_000 } }));
    return {
      compile_error: results[0]?.compileError ?? null,
      results: results.map((r, i) => ({
        input: inputs[i],
        stdout: headOf(r.stdout, 16_000),
        stderr: headOf(r.stderr, 4_000),
        exit_code: r.exitCode,
        timed_out: r.timedOut,
        time_ms: r.timeMs,
      })),
    };
  } catch (err) {
    if (err instanceof CodeRunnerUnavailableError) runnerUnavailable(err);
    throw err;
  }
}

/**
 * SQL questions: when the TPO gave a reference query but no expected output, compute it now by running
 * schema + reference on the runner. Coding questions are stored as given (expected outputs come from
 * the console's "run reference solution" or by hand).
 */
async function prepareCorrect(questionTypeKey: string, correct: unknown): Promise<unknown> {
  const type = getQuestionType(questionTypeKey);
  if (!type) return correct;
  // The Zod refine only runs when the request carries `question_type_key`; an update that sends just
  // `correct` is checked here against the stored type (an empty test-case list must not slip through).
  const issues = codeConfigIssues(type.family, correct);
  if (issues.length) throw new ValidationError(issues.join('; '), [{ field: 'correct', message: issues[0] }]);
  if (type.family !== 'sql' || !isNewSqlConfig(correct)) return correct;
  const cfg = correct as Record<string, unknown>;
  const reference = typeof cfg.reference_query === 'string' ? cfg.reference_query.trim() : '';
  if (typeof cfg.expected_output === 'string' || !reference) return correct;
  const runner = getCodeRunner();
  if (!runner) {
    throw new BusinessRuleError('Code runner is not configured — enter the expected output manually', 'PR_CODE_RUNNER_UNAVAILABLE');
  }
  let result;
  try {
    result = await runner.runCode({ language: 'sql', source: sqlProgram(String(cfg.schema_sql ?? ''), reference), limits: { timeMs: 5_000 } });
  } catch (err) {
    throw new BusinessRuleError(
      err instanceof CodeRunnerUnavailableError ? `${err.message} — enter the expected output manually` : 'Could not run the reference query',
      'PR_CODE_RUNNER_UNAVAILABLE',
    );
  }
  if (result.timedOut || result.exitCode !== 0) {
    throw new BusinessRuleError(`The reference query failed: ${(result.stderr || 'timed out').slice(0, 300)}`, 'PR_SQL_REFERENCE_FAILED');
  }
  return { ...cfg, expected_output: result.stdout };
}

// ---- Questions ----

function questionData(tenantId: string, bankId: string, data: CreateQuestionInput, mandatoryOrder: number | null = null) {
  return {
    tenant_id: tenantId,
    bank_id: bankId,
    text: data.text,
    question_type_key: data.question_type_key,
    difficulty: data.difficulty,
    options: (data.options ?? []) as Prisma.InputJsonValue,
    correct: (data.correct ?? Prisma.JsonNull) as Prisma.InputJsonValue,
    marks: data.marks ?? 1,
    reference_answer: data.reference_answer ?? null,
    sort_order: data.sort_order ?? 0,
    skill_ids: Array.from(new Set(data.skill_ids ?? [])),
    mandatory_order: mandatoryOrder,
  };
}

/** Highest mandatory_order in a bank (0 when it has none). */
async function maxMandatoryOrder(bankId: string, db: Prisma.TransactionClient = prisma): Promise<number> {
  const top = await db.prQuestion.findFirst({
    where: { bank_id: bankId, mandatory_order: { not: null } },
    orderBy: { mandatory_order: 'desc' },
    select: { mandatory_order: true },
  });
  return top?.mandatory_order ?? 0;
}

/** Renumber a bank's mandatory questions 1..n, keeping their current relative order. */
async function renumberMandatory(bankId: string, db: Prisma.TransactionClient) {
  const rows = await db.prQuestion.findMany({
    where: { bank_id: bankId, mandatory_order: { not: null } },
    orderBy: [{ mandatory_order: 'asc' }, { sort_order: 'asc' }],
    select: { id: true, mandatory_order: true },
  });
  for (let i = 0; i < rows.length; i++) {
    if (rows[i].mandatory_order !== i + 1) await db.prQuestion.update({ where: { id: rows[i].id }, data: { mandatory_order: i + 1 } });
  }
}

export async function listQuestions(bankId: string, tenantId: string) {
  await requireBank(bankId, tenantId);
  const rows = await prisma.prQuestion.findMany({
    where: { bank_id: bankId },
    orderBy: [{ sort_order: 'asc' }, { created_at: 'asc' }],
  });
  return { data: rows };
}

export async function addQuestion(bankId: string, tenantId: string, input: CreateQuestionInput) {
  await requireBank(bankId, tenantId);
  await assertSkillIdsValid(tenantId, input.skill_ids ?? []);
  const data = { ...input, correct: await prepareCorrect(input.question_type_key, input.correct) };
  const order = data.mandatory ? (await maxMandatoryOrder(bankId)) + 1 : null;
  const [question] = await prisma.$transaction([
    prisma.prQuestion.create({ data: questionData(tenantId, bankId, data, order) }),
    prisma.prQuestionBank.update({ where: { id: bankId }, data: { updated_at: new Date() } }),
  ]);
  return question;
}

async function requireQuestion(questionId: string, tenantId: string) {
  const q = await prisma.prQuestion.findFirst({ where: { id: questionId, tenant_id: tenantId } });
  if (!q) throw new NotFoundError('Question', 'PR_QUESTION_NOT_FOUND');
  return q;
}

export async function updateQuestion(questionId: string, tenantId: string, input: UpdateQuestionInput) {
  const current = await requireQuestion(questionId, tenantId);
  if (input.skill_ids !== undefined) await assertSkillIdsValid(tenantId, input.skill_ids, current.skill_ids);
  const data =
    input.correct !== undefined
      ? { ...input, correct: await prepareCorrect(input.question_type_key ?? current.question_type_key, input.correct) }
      : input;
  return prisma.$transaction(async (tx) => {
    // Mandatory toggle: on → appended last; off → cleared and the rest renumbered.
    let mandatoryPatch: { mandatory_order: number | null } | Record<string, never> = {};
    const wasMandatory = current.mandatory_order !== null;
    if (data.mandatory === true && !wasMandatory) mandatoryPatch = { mandatory_order: (await maxMandatoryOrder(current.bank_id, tx)) + 1 };
    if (data.mandatory === false && wasMandatory) mandatoryPatch = { mandatory_order: null };
    const updated = await tx.prQuestion.update({
      where: { id: questionId },
      data: {
        ...(data.text !== undefined ? { text: data.text } : {}),
        ...(data.question_type_key !== undefined ? { question_type_key: data.question_type_key } : {}),
        ...(data.difficulty !== undefined ? { difficulty: data.difficulty } : {}),
        ...(data.options !== undefined ? { options: data.options as Prisma.InputJsonValue } : {}),
        ...(data.correct !== undefined
          ? { correct: (data.correct ?? Prisma.JsonNull) as Prisma.InputJsonValue }
          : {}),
        ...(data.marks !== undefined ? { marks: data.marks } : {}),
        ...(data.reference_answer !== undefined ? { reference_answer: data.reference_answer } : {}),
        ...(data.sort_order !== undefined ? { sort_order: data.sort_order } : {}),
        ...(data.skill_ids !== undefined ? { skill_ids: Array.from(new Set(data.skill_ids)) } : {}),
        ...mandatoryPatch,
      },
    });
    if (data.mandatory === false && wasMandatory) await renumberMandatory(current.bank_id, tx);
    return updated;
  });
}

export async function deleteQuestion(questionId: string, tenantId: string) {
  const current = await requireQuestion(questionId, tenantId);
  await prisma.$transaction(async (tx) => {
    await tx.prQuestion.delete({ where: { id: questionId } });
    if (current.mandatory_order !== null) await renumberMandatory(current.bank_id, tx);
  });
  return { success: true };
}

/**
 * Set the order of a bank's mandatory questions (SR 30). Listed ids (must be mandatory questions of this
 * bank) take 1..n in the given order; any mandatory question left out keeps its relative order after them.
 */
export async function reorderMandatory(bankId: string, tenantId: string, input: MandatoryOrderInput) {
  await requireBank(bankId, tenantId);
  const rows = await prisma.prQuestion.findMany({
    where: { bank_id: bankId, mandatory_order: { not: null } },
    orderBy: [{ mandatory_order: 'asc' }, { sort_order: 'asc' }],
    select: { id: true },
  });
  const mandatoryIds = new Set(rows.map((r) => r.id));
  const listed = Array.from(new Set(input.question_ids)).filter((id) => mandatoryIds.has(id));
  const listedSet = new Set(listed);
  const finalOrder = [...listed, ...rows.map((r) => r.id).filter((id) => !listedSet.has(id))];
  await prisma.$transaction(finalOrder.map((id, i) => prisma.prQuestion.update({ where: { id }, data: { mandatory_order: i + 1 } })));
  return { data: finalOrder.map((id, i) => ({ id, mandatory_order: i + 1 })) };
}

export async function bulkImport(bankId: string, tenantId: string, raw: BulkImportInput) {
  await requireBank(bankId, tenantId);
  await assertSkillIdsValid(tenantId, raw.questions.flatMap((q) => q.skill_ids ?? []));
  const input = {
    ...raw,
    questions: await mapLimit(raw.questions, 3, async (q) => ({ ...q, correct: await prepareCorrect(q.question_type_key, q.correct) })),
  };
  // Imported mandatory rows are appended after the bank's existing mandatory questions, in the relative
  // order of their `mandatory_order` (row order breaks ties / when only `mandatory: true` is given).
  const base = await maxMandatoryOrder(bankId);
  const mandatoryRows = input.questions
    .map((q, i) => ({ i, key: q.mandatory_order ?? (q.mandatory ? Number.MAX_SAFE_INTEGER : null) }))
    .filter((r): r is { i: number; key: number } => r.key !== null)
    .sort((a, b) => a.key - b.key || a.i - b.i);
  const orderByRow = new Map(mandatoryRows.map((r, n) => [r.i, base + n + 1]));
  const result = await prisma.prQuestion.createMany({
    data: input.questions.map((q, i) => questionData(tenantId, bankId, q, orderByRow.get(i) ?? null)),
  });
  await prisma.prQuestionBank.update({ where: { id: bankId }, data: { updated_at: new Date() } });
  return { created: result.count };
}

/**
 * Copy questions from other banks of the tenant into `bankId` (independent copies — editing one never
 * touches the source). Ids already in the target bank or outside the tenant are ignored. Copies are
 * appended after the bank's current last question; skill tags are kept, and mandatory copies are appended
 * after the target bank's own mandatory questions in their source order.
 */
export async function copyQuestions(bankId: string, tenantId: string, input: CopyQuestionsInput) {
  await requireBank(bankId, tenantId);
  const ids = Array.from(new Set(input.question_ids));
  const [sources, last, mandatoryBase] = await Promise.all([
    prisma.prQuestion.findMany({
      where: { tenant_id: tenantId, id: { in: ids }, bank_id: { not: bankId } },
      orderBy: [{ sort_order: 'asc' }, { created_at: 'asc' }],
    }),
    prisma.prQuestion.findFirst({ where: { bank_id: bankId }, orderBy: { sort_order: 'desc' }, select: { sort_order: true } }),
    maxMandatoryOrder(bankId),
  ]);
  if (!sources.length) return { created: 0 };
  const base = (last?.sort_order ?? 0) + 1;
  const mandatoryOrder = new Map(
    sources
      .filter((q) => q.mandatory_order !== null)
      .sort((a, b) => a.mandatory_order! - b.mandatory_order!)
      .map((q, n) => [q.id, mandatoryBase + n + 1]),
  );
  const result = await prisma.prQuestion.createMany({
    data: sources.map((q, i) =>
      questionData(
        tenantId,
        bankId,
        {
          text: q.text,
          question_type_key: q.question_type_key,
          difficulty: q.difficulty as CreateQuestionInput['difficulty'],
          options: (Array.isArray(q.options) ? q.options : []) as CreateQuestionInput['options'],
          correct: q.correct,
          marks: q.marks,
          reference_answer: q.reference_answer,
          sort_order: base + i,
          skill_ids: q.skill_ids,
        },
        mandatoryOrder.get(q.id) ?? null,
      ),
    ),
  });
  await prisma.prQuestionBank.update({ where: { id: bankId }, data: { updated_at: new Date() } });
  return { created: result.count };
}
