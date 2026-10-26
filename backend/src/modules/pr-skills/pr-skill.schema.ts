import { z } from 'zod';

export const createSkillSchema = z.object({
  name: z.string().trim().min(1).max(80),
});

export const updateSkillSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  is_active: z.boolean().optional(),
});

export const skillIdParamSchema = z.object({ id: z.string().uuid() });

export type CreateSkillInput = z.infer<typeof createSkillSchema>;
export type UpdateSkillInput = z.infer<typeof updateSkillSchema>;
