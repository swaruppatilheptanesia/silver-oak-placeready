import { z } from 'zod';
import { isInterviewLanguage } from '../../shared/interview-languages';

export const createTestTypeSchema = z.object({
  name: z.string().trim().min(1).max(120),
  label: z.string().trim().min(1).max(120),
  description: z.string().trim().max(2000).optional().nullable(),
  evaluation: z.enum(['auto', 'ai', 'manual']).optional().default('auto'),
  is_ai: z.boolean().optional().default(false),
  ai_prompt: z.string().trim().max(8000).optional().nullable(),
  ai_reference_docs: z.array(z.string().trim().min(1)).optional().default([]),
  ai_model: z.string().trim().max(60).optional().nullable(),
  ai_source_bank_id: z.string().uuid().optional().nullable(), // legacy single bank — superseded by ai_source_bank_ids
  // AI only — question banks feeding the interview, in order (SR 31/32).
  ai_source_bank_ids: z
    .array(z.string().uuid())
    .max(10)
    .optional()
    .refine((ids) => !ids || new Set(ids).size === ids.length, { message: 'A bank can be added only once' }),
  // AI only — interview languages the student may choose from (Batch F). Codes from shared/interview-languages.
  ai_languages: z
    .array(z.string().trim().refine(isInterviewLanguage, { message: 'Unknown interview language' }))
    .min(1)
    .max(10)
    .optional()
    .transform((codes) => (codes ? [...new Set(codes)] : codes)),
});

export const updateTestTypeSchema = createTestTypeSchema.partial();

export const toggleActiveSchema = z.object({
  is_active: z.boolean(),
});

export const queryTestTypesSchema = z.object({
  active: z.enum(['true', 'false']).optional(),
  search: z.string().trim().max(200).optional(),
});

export const testTypeIdParamSchema = z.object({
  id: z.string().uuid(),
});

export const testTypeDocParamSchema = z.object({
  id: z.string().uuid(),
  docId: z.string().uuid(),
});

export type CreateTestTypeInput = z.infer<typeof createTestTypeSchema>;
export type UpdateTestTypeInput = z.infer<typeof updateTestTypeSchema>;
export type QueryTestTypesInput = z.infer<typeof queryTestTypesSchema>;
