import { z } from 'zod';
import { QUESTION_DIFFICULTIES, getQuestionType, isValidQuestionTypeKey } from './question-type-catalog';
import { codeConfigIssues } from '../../shared/code-config';
import { CODE_LANGUAGE_IDS } from '../../shared/code-runner';

// ---- Banks ----
export const createBankSchema = z.object({
  name: z.string().trim().min(1).max(200),
  test_type_id: z.string().uuid(),
  tags: z.array(z.string().trim().min(1).max(60)).optional().default([]),
});

export const updateBankSchema = createBankSchema.partial();

export const queryBanksSchema = z.object({
  test_type_id: z.string().uuid().optional(),
  search: z.string().trim().max(200).optional(),
});

// ---- Questions ----
const optionSchema = z.object({
  text: z.string().trim().min(1).max(2000),
  is_correct: z.boolean().optional().default(false),
});

const questionFields = z.object({
  text: z.string().trim().min(1).max(8000),
  question_type_key: z
    .string()
    .trim()
    .refine(isValidQuestionTypeKey, { message: 'Unknown question type' }),
  difficulty: z.enum(QUESTION_DIFFICULTIES),
  options: z.array(optionSchema).max(20).optional().default([]),
  correct: z.any().optional().nullable(),
  marks: z.number().int().min(0).max(1000).optional().default(1),
  reference_answer: z.string().trim().max(8000).optional().nullable(),
  sort_order: z.number().int().min(0).optional().default(0),
  // Skill master ids (SR 38).
  skill_ids: z.array(z.string().uuid()).max(10).optional().default([]),
  // Mandatory = always included in tests / interviews drawing from this bank (SR 29). The order among the
  // bank's mandatory questions is assigned by the server (append) — `mandatory_order` is only honoured on
  // bulk import, as the relative order of the imported mandatory rows.
  mandatory: z.boolean().optional(),
  mandatory_order: z.number().int().min(1).max(100000).optional().nullable(),
});

/** SR 17 — a coding/SQL question's `correct` must be a complete runner config when it uses the new fields. */
function refineCodeConfig(d: { question_type_key?: string; correct?: unknown }, ctx: z.RefinementCtx) {
  if (!d.question_type_key || d.correct === undefined) return;
  const type = getQuestionType(d.question_type_key);
  if (!type) return;
  for (const message of codeConfigIssues(type.family, d.correct)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['correct'], message });
  }
}

export const createQuestionSchema = questionFields.superRefine(refineCodeConfig);

export const updateQuestionSchema = questionFields.partial().superRefine(refineCodeConfig);

/** SR 17 — staff "run this code" (fill expected outputs / compute a SQL result) from the console. */
export const codeRunSchema = z.object({
  language: z.enum(CODE_LANGUAGE_IDS),
  source: z.string().max(65_536),
  stdin: z.string().max(16_000).optional(),
  // Run the same source once per test input (coding questions).
  tests: z.array(z.object({ input: z.string().max(16_000).optional().default('') })).max(50).optional(),
  // SQL: the schema the query runs against.
  schema_sql: z.string().max(64_000).optional(),
});

export const bulkImportSchema = z.object({
  questions: z.array(createQuestionSchema).min(1).max(1000),
});

/** Copy questions (by id, from any other bank of the tenant) into a bank — e.g. building a subset bank. */
export const copyQuestionsSchema = z.object({
  question_ids: z.array(z.string().uuid()).min(1).max(1000),
});

/** Rewrite the order of a bank's mandatory questions (SR 30). Ids listed first, in this order. */
export const mandatoryOrderSchema = z.object({
  question_ids: z.array(z.string().uuid()).max(1000),
});

// ---- Params ----
export const bankIdParamSchema = z.object({ id: z.string().uuid() });
export const questionIdParamSchema = z.object({ questionId: z.string().uuid() });

export type CreateBankInput = z.infer<typeof createBankSchema>;
export type UpdateBankInput = z.infer<typeof updateBankSchema>;
export type QueryBanksInput = z.infer<typeof queryBanksSchema>;
export type CreateQuestionInput = z.infer<typeof createQuestionSchema>;
export type UpdateQuestionInput = z.infer<typeof updateQuestionSchema>;
export type BulkImportInput = z.infer<typeof bulkImportSchema>;
export type CopyQuestionsInput = z.infer<typeof copyQuestionsSchema>;
export type MandatoryOrderInput = z.infer<typeof mandatoryOrderSchema>;
export type CodeRunInput = z.infer<typeof codeRunSchema>;
