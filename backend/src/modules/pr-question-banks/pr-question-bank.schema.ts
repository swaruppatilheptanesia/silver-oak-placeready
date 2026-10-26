import { z } from 'zod';
import { QUESTION_DIFFICULTIES, isValidQuestionTypeKey } from './question-type-catalog';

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

export const createQuestionSchema = z.object({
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

export const updateQuestionSchema = createQuestionSchema.partial();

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
