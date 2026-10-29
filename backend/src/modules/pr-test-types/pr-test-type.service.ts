import fs from 'fs';
import path from 'path';
import { Prisma } from '@prisma/client';
import { PDFParse } from 'pdf-parse';
import { prisma } from '../../config/database';
import { env } from '../../config/env';
import { logger } from '../../config/logger';
import { BusinessRuleError, ConflictError, NotFoundError } from '../../shared/errors';
import { getAiModel } from '../../shared/ai-models';
import { STANDARD_TEST_TYPES, PLACEREADY_SEED_VERSION } from './standard-test-types';
import type { CreateTestTypeInput, UpdateTestTypeInput, QueryTestTypesInput } from './pr-test-type.schema';

const seededTenants = new Map<string, number>();

/**
 * Lazily seed the standard Test Types for a tenant (idempotent, version-guarded) so existing
 * tenants auto-get them on first PlaceReady access. Mirrors masters.service ensureTenant*Seeded.
 */
export async function ensureTenantPlaceReadySeeded(tenantId: string): Promise<void> {
  if (seededTenants.get(tenantId) === PLACEREADY_SEED_VERSION) return;
  await prisma.prTestType.createMany({
    data: STANDARD_TEST_TYPES.map((t) => ({
      tenant_id: tenantId,
      name: t.name,
      label: t.label,
      is_standard: true,
      is_ai: t.is_ai ?? false,
      evaluation: t.evaluation ?? (t.is_ai ? 'ai' : 'auto'),
    })),
    skipDuplicates: true,
  });
  seededTenants.set(tenantId, PLACEREADY_SEED_VERSION);
}

// Docs are listed without extracted_text (it can be tens of KB per PDF; only the prompt builder reads it).
const testTypeInclude = {
  _count: { select: { question_banks: true } },
  ai_docs: {
    select: { id: true, name: true, file_url: true, size_bytes: true, created_at: true },
    orderBy: { created_at: 'asc' as const },
  },
} satisfies Prisma.PrTestTypeInclude;

function mapTestType(row: Prisma.PrTestTypeGetPayload<{ include: typeof testTypeInclude }>) {
  return {
    id: row.id,
    name: row.name,
    label: row.label,
    description: row.description,
    is_standard: row.is_standard,
    is_active: row.is_active,
    is_ai: row.is_ai,
    evaluation: row.evaluation,
    ai_prompt: row.ai_prompt,
    ai_reference_docs: row.ai_reference_docs,
    ai_model: row.ai_model,
    ai_source_bank_id: row.ai_source_bank_id,
    ai_source_bank_ids: sourceBankIdsOf(row),
    ai_languages: row.ai_languages,
    docs: row.ai_docs,
    banks_count: row._count.question_banks,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

/** Ordered AI source banks of a test type (legacy single bank → one-element list). */
export function sourceBankIdsOf(row: { ai_source_bank_ids: string[]; ai_source_bank_id: string | null }): string[] {
  if (row.ai_source_bank_ids?.length) return row.ai_source_bank_ids;
  return row.ai_source_bank_id ? [row.ai_source_bank_id] : [];
}

/**
 * The source-bank columns to write for a payload: `ai_source_bank_ids` wins; a legacy `ai_source_bank_id`
 * alone maps to a one-element list. The single column is kept as a mirror of the first bank.
 * Returns {} when the payload doesn't touch the source banks.
 */
function sourceBankPatch(data: { ai_source_bank_id?: string | null; ai_source_bank_ids?: string[] }) {
  const ids = data.ai_source_bank_ids !== undefined
    ? data.ai_source_bank_ids
    : data.ai_source_bank_id !== undefined
      ? (data.ai_source_bank_id ? [data.ai_source_bank_id] : [])
      : undefined;
  if (ids === undefined) return {};
  return { ai_source_bank_ids: ids, ai_source_bank_id: ids[0] ?? null };
}

/** Reject an unknown model id / a bank outside the tenant before they're persisted. */
async function assertAiConfigValid(tenantId: string, data: { ai_model?: string | null; ai_source_bank_id?: string | null; ai_source_bank_ids?: string[] }) {
  if (data.ai_model != null && !getAiModel(data.ai_model)) {
    throw new BusinessRuleError(`Unknown AI model "${data.ai_model}"`, 'PR_AI_MODEL_UNKNOWN');
  }
  const ids = Array.from(new Set([...(data.ai_source_bank_ids ?? []), ...(data.ai_source_bank_id ? [data.ai_source_bank_id] : [])]));
  if (ids.length) {
    const found = await prisma.prQuestionBank.count({ where: { id: { in: ids }, tenant_id: tenantId } });
    if (found !== ids.length) throw new NotFoundError('Question bank', 'PR_QUESTION_BANK_NOT_FOUND');
  }
}

export async function listTestTypes(tenantId: string, query: QueryTestTypesInput) {
  await ensureTenantPlaceReadySeeded(tenantId);

  const where: Prisma.PrTestTypeWhereInput = { tenant_id: tenantId };
  if (query.active === 'true') where.is_active = true;
  if (query.active === 'false') where.is_active = false;
  if (query.search) where.name = { contains: query.search, mode: 'insensitive' };

  const rows = await prisma.prTestType.findMany({
    where,
    include: testTypeInclude,
    orderBy: [{ is_standard: 'desc' }, { name: 'asc' }],
  });
  return { data: rows.map(mapTestType) };
}

export async function createTestType(tenantId: string, userId: string, data: CreateTestTypeInput) {
  // `evaluation` is the authoritative module-kind; keep the legacy `is_ai` flag consistent with it.
  const evaluation = data.evaluation ?? (data.is_ai ? 'ai' : 'auto');
  await assertAiConfigValid(tenantId, data);
  try {
    const row = await prisma.prTestType.create({
      data: {
        tenant_id: tenantId,
        name: data.name,
        label: data.label,
        description: data.description ?? null,
        evaluation,
        is_ai: evaluation === 'ai',
        ai_prompt: data.ai_prompt ?? null,
        ai_reference_docs: data.ai_reference_docs ?? [],
        ai_model: data.ai_model ?? null,
        ai_source_bank_id: null,
        ...sourceBankPatch(data),
        ...(data.ai_languages ? { ai_languages: data.ai_languages } : {}),
        is_standard: false,
        created_by: userId,
      },
      include: testTypeInclude,
    });
    return mapTestType(row);
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      throw new ConflictError('A test type with this name already exists.', 'PR_TEST_TYPE_EXISTS');
    }
    throw err;
  }
}

async function requireOwned(id: string, tenantId: string) {
  const existing = await prisma.prTestType.findFirst({ where: { id, tenant_id: tenantId } });
  if (!existing) throw new NotFoundError('Test type', 'PR_TEST_TYPE_NOT_FOUND');
  return existing;
}

export async function updateTestType(id: string, tenantId: string, data: UpdateTestTypeInput) {
  await requireOwned(id, tenantId);
  await assertAiConfigValid(tenantId, data);
  try {
    const row = await prisma.prTestType.update({
      where: { id },
      data: {
        ...(data.name !== undefined ? { name: data.name } : {}),
        ...(data.label !== undefined ? { label: data.label } : {}),
        ...(data.description !== undefined ? { description: data.description } : {}),
        // When evaluation changes, keep the legacy is_ai flag in lockstep.
        ...(data.evaluation !== undefined ? { evaluation: data.evaluation, is_ai: data.evaluation === 'ai' } : {}),
        ...(data.evaluation === undefined && data.is_ai !== undefined ? { is_ai: data.is_ai } : {}),
        ...(data.ai_prompt !== undefined ? { ai_prompt: data.ai_prompt } : {}),
        ...(data.ai_reference_docs !== undefined ? { ai_reference_docs: data.ai_reference_docs } : {}),
        ...(data.ai_model !== undefined ? { ai_model: data.ai_model } : {}),
        ...sourceBankPatch(data),
        ...(data.ai_languages !== undefined ? { ai_languages: data.ai_languages } : {}),
      },
      include: testTypeInclude,
    });
    return mapTestType(row);
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      throw new ConflictError('A test type with this name already exists.', 'PR_TEST_TYPE_EXISTS');
    }
    throw err;
  }
}

export async function setTestTypeActive(id: string, tenantId: string, isActive: boolean) {
  await requireOwned(id, tenantId);
  const row = await prisma.prTestType.update({
    where: { id },
    data: { is_active: isActive },
    include: testTypeInclude,
  });
  return mapTestType(row);
}

export async function deleteTestType(id: string, tenantId: string) {
  await requireOwned(id, tenantId);
  const bankCount = await prisma.prQuestionBank.count({ where: { test_type_id: id } });
  if (bankCount > 0) {
    throw new ConflictError(
      `This test type is used by ${bankCount} question bank(s). Reassign or delete them first.`,
      'PR_TEST_TYPE_IN_USE',
    );
  }
  await prisma.prTestType.delete({ where: { id } });
  return { success: true };
}

// ---------------------------------------------------------------------------
// AI reference PDFs (PrAiDoc) — uploaded per test type, text-extracted once at upload.
// Files live in env.aiDocsDir and are served ONLY through the authenticated file route
// (they contain question material — deliberately NOT on the public /api/pr/media mount).
// ---------------------------------------------------------------------------

const MAX_AI_DOCS_PER_TYPE = 5;

export async function addTestTypeDoc(
  id: string,
  tenantId: string,
  file: { originalname: string; filename: string; path: string; size: number },
) {
  await requireOwned(id, tenantId);
  const docCount = await prisma.prAiDoc.count({ where: { test_type_id: id } });
  if (docCount >= MAX_AI_DOCS_PER_TYPE) {
    fs.unlink(file.path, () => {});
    throw new BusinessRuleError(`At most ${MAX_AI_DOCS_PER_TYPE} reference PDFs per test type.`, 'PR_AI_DOCS_LIMIT');
  }

  let text = '';
  try {
    const parser = new PDFParse({ data: new Uint8Array(fs.readFileSync(file.path)) });
    try {
      text = ((await parser.getText()).text ?? '').trim();
    } finally {
      await parser.destroy();
    }
  } catch (err) {
    fs.unlink(file.path, () => {});
    throw new BusinessRuleError('Could not read this PDF. Please upload a valid PDF file.', 'PR_AI_DOC_UNREADABLE');
  }
  if (!text) {
    // Scanned/image-only PDFs have no extractable text, so the AI could never follow them.
    fs.unlink(file.path, () => {});
    throw new BusinessRuleError(
      'No extractable text in this PDF (scanned/image-only files are not supported).',
      'PR_AI_DOC_NO_TEXT',
    );
  }

  const doc = await prisma.prAiDoc.create({
    data: {
      tenant_id: tenantId,
      test_type_id: id,
      name: file.originalname.slice(0, 200),
      // file_url stores the stored FILENAME; the authenticated route resolves it inside aiDocsDir.
      file_url: file.filename,
      size_bytes: file.size,
      extracted_text: text,
    },
    select: { id: true, name: true, file_url: true, size_bytes: true, created_at: true },
  });
  return doc;
}

async function requireOwnedDoc(testTypeId: string, docId: string, tenantId: string) {
  const doc = await prisma.prAiDoc.findFirst({ where: { id: docId, test_type_id: testTypeId, tenant_id: tenantId } });
  if (!doc) throw new NotFoundError('Reference document', 'PR_AI_DOC_NOT_FOUND');
  return doc;
}

export async function deleteTestTypeDoc(testTypeId: string, docId: string, tenantId: string) {
  const doc = await requireOwnedDoc(testTypeId, docId, tenantId);
  await prisma.prAiDoc.delete({ where: { id: doc.id } });
  fs.unlink(path.join(env.aiDocsDir, path.basename(doc.file_url)), (err) => {
    if (err) logger.warn({ err, docId }, 'pr-ai-doc file unlink failed');
  });
  return { success: true };
}

/** Absolute file path + display name for the authenticated download route. */
export async function getTestTypeDocFile(testTypeId: string, docId: string, tenantId: string) {
  const doc = await requireOwnedDoc(testTypeId, docId, tenantId);
  const filePath = path.join(env.aiDocsDir, path.basename(doc.file_url));
  if (!fs.existsSync(filePath)) throw new NotFoundError('Reference document file', 'PR_AI_DOC_FILE_MISSING');
  return { filePath, name: doc.name };
}
