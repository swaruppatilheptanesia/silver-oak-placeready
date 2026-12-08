import { z } from 'zod';

// SR 48: Super Admin "AI Round Approvals".
export const queryAiApprovalsSchema = z.object({
  status: z.enum(['pending', 'approved']).optional().default('pending'),
  drive_id: z.string().uuid().optional(),
  search: z.string().trim().max(200).optional(),
  page: z.coerce.number().int().min(1).optional().default(1),
  limit: z.coerce.number().int().min(1).max(100).optional().default(20),
});

const approvalItemSchema = z.object({
  drive_id: z.string().uuid(),
  student_id: z.string().trim().min(1).max(100),
  stage_key: z.string().trim().min(1).max(60),
});

export const approveAiRoundsSchema = z.object({
  items: z.array(approvalItemSchema).min(1).max(500),
  reason: z.string().trim().max(300).optional(),
});

export const revokeAiRoundSchema = approvalItemSchema;

export type QueryAiApprovalsInput = z.infer<typeof queryAiApprovalsSchema>;
export type ApproveAiRoundsInput = z.infer<typeof approveAiRoundsSchema>;
export type RevokeAiRoundInput = z.infer<typeof revokeAiRoundSchema>;
