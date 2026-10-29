import { z } from 'zod';
import { paginationSchema } from '../../shared/schemas/common';

export const startInterviewSchema = z.object({
  drive_id: z.string().uuid(),
  module_key: z.string().trim().min(1).max(60),
  // Batch F — the student's interview language (must be one the test type allows; else the first allowed).
  language: z.string().trim().max(10).optional(),
});

export const sessionIdParamSchema = z.object({
  id: z.string().uuid(),
});

export const mineQuerySchema = z.object({
  drive_id: z.string().uuid(),
});

// One transcript turn as the agent reports it. `ts` is ms since epoch.
const transcriptTurnSchema = z.object({
  role: z.enum(['interviewer', 'candidate']),
  text: z.string().max(8000),
  ts: z.number().optional(),
});

export const agentTranscriptSchema = z.object({
  turns: z.array(transcriptTurnSchema).min(1).max(200),
});

export const agentCompleteSchema = z.object({
  transcript: z.array(transcriptTurnSchema).max(1000).optional(),
  duration_sec: z.number().int().min(0).max(36000).optional(),
  reason: z.enum(['finished', 'disconnect', 'timeout', 'error']).default('finished'),
});

export const queryInterviewsSchema = paginationSchema.extend({
  drive_id: z.string().uuid().optional(),
  module_key: z.string().trim().max(60).optional(),
  student_id: z.string().uuid().optional(),
  status: z.string().trim().max(12).optional(),
  search: z.string().trim().max(200).optional(),
});

export type StartInterviewInput = z.infer<typeof startInterviewSchema>;
export type AgentTranscriptInput = z.infer<typeof agentTranscriptSchema>;
export type AgentCompleteInput = z.infer<typeof agentCompleteSchema>;
export type QueryInterviewsInput = z.infer<typeof queryInterviewsSchema>;
export type TranscriptTurn = z.infer<typeof transcriptTurnSchema>;
