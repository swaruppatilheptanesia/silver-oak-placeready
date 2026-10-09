import { z } from 'zod';

export const queryUsersSchema = z.object({
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  role: z.string().trim().max(40).optional(),
  search: z.string().trim().max(120).optional(),
  is_active: z.string().trim().optional(),
});

export const queryAuditSchema = z.object({
  page: z.coerce.number().int().min(1).optional().default(1),
  limit: z.coerce.number().int().min(1).max(100).optional().default(20),
  search: z.string().trim().max(120).optional(),
  tier: z.enum(['standard', 'privileged']).optional(),
});

export const queryDeletionSchema = z.object({
  status: z.enum(['requested', 'approved', 'rejected', 'executed']).optional(),
});

export const createDeletionSchema = z.object({
  reason: z.string().trim().min(1).max(2000),
});

export const reviewDeletionSchema = z.object({
  note: z.string().trim().max(2000).optional(),
});

export const idParamSchema = z.object({ id: z.string().trim().min(1) });

export type QueryUsersInput = z.infer<typeof queryUsersSchema>;
export type QueryAuditInput = z.infer<typeof queryAuditSchema>;
export type QueryDeletionInput = z.infer<typeof queryDeletionSchema>;
export type CreateDeletionInput = z.infer<typeof createDeletionSchema>;
export type ReviewDeletionInput = z.infer<typeof reviewDeletionSchema>;
