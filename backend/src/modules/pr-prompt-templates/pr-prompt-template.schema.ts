import { z } from 'zod';
import { PROMPT_CATEGORIES } from './builtin-prompts';

export const createPromptSchema = z.object({
  name: z.string().trim().min(1).max(120),
  category: z.enum(PROMPT_CATEGORIES as [string, ...string[]]).default('other'),
  body: z.string().trim().min(1).max(8000),
});

export const updatePromptSchema = createPromptSchema.partial();

export const promptIdParamSchema = z.object({ id: z.string().uuid() });

export type CreatePromptInput = z.infer<typeof createPromptSchema>;
export type UpdatePromptInput = z.infer<typeof updatePromptSchema>;
