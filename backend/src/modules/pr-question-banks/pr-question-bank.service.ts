import { Prisma } from '@prisma/client';
import { prisma } from '../../config/database';
import { NotFoundError } from '../../shared/errors';
import { assertSkillIdsValid } from '../pr-skills/pr-skill.service';
import { ensureTenantPlaceReadySeeded } from '../pr-test-types/pr-test-type.service';
import { QUESTION_TYPE_CATALOG } from './question-type-catalog';
import type {
  CreateBankInput,
  UpdateBankInput,
  QueryBanksInput,
  CreateQuestionInput,
  UpdateQuestionInput,
  BulkImportInput,
  CopyQuestionsInput,
  MandatoryOrderInput,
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
  return {
    data: rows.map((b) => ({
      id: b.id,
      name: b.name,
      tags: b.tags,
      test_type: b.test_type,
      questions_count: b._count.questions,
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

export async function addQuestion(bankId: string, tenantId: string, data: CreateQuestionInput) {
  await requireBank(bankId, tenantId);
  await assertSkillIdsValid(tenantId, data.skill_ids ?? []);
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

export async function updateQuestion(questionId: string, tenantId: string, data: UpdateQuestionInput) {
  const current = await requireQuestion(questionId, tenantId);
  if (data.skill_ids !== undefined) await assertSkillIdsValid(tenantId, data.skill_ids, current.skill_ids);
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

export async function bulkImport(bankId: string, tenantId: string, input: BulkImportInput) {
  await requireBank(bankId, tenantId);
  await assertSkillIdsValid(tenantId, input.questions.flatMap((q) => q.skill_ids ?? []));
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
