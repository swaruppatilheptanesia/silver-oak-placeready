import { z } from 'zod';

// Composite audience: every dimension is an OPTIONAL filter, combined by intersection (AND).
// cohort defaults to 'all' (no cohort constraint); drive_id is a SOU Event id.
export const audienceSchema = z.object({
  cohort: z
    .enum(['all', 'at_risk', 'placement_ready', 'job_ready', 'gate_pending', 'failed_stage', 'not_started'])
    .optional()
    .default('all'),
  institute: z.string().trim().max(120).optional(),
  course: z.string().trim().max(120).optional(),
  branch: z.string().trim().max(120).optional(),
  drive_id: z.string().trim().max(120).optional(),
});

export const audienceQuerySchema = audienceSchema;

export const sendNudgeSchema = z.object({
  title: z.string().trim().max(160).optional(),
  message: z.string().trim().min(1).max(4000),
  audience: audienceSchema,
});

export const queryNudgesSchema = z.object({
  page: z.coerce.number().int().min(1).optional().default(1),
  limit: z.coerce.number().int().min(1).max(100).optional().default(20),
  search: z.string().trim().max(200).optional(),
});

export const nudgeRecipientIdParamSchema = z.object({ id: z.string().trim().min(1) });

export type AudienceInput = z.infer<typeof audienceSchema>;
export type SendNudgeInput = z.infer<typeof sendNudgeSchema>;
export type QueryNudgesInput = z.infer<typeof queryNudgesSchema>;
