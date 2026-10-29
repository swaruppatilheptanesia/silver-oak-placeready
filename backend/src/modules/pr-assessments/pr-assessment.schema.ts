import { z } from 'zod';
import { codeConfigIssues } from '../../shared/code-config';
import { CODE_LANGUAGE_IDS } from '../../shared/code-runner';

/**
 * The 15 QFamily values. `family` is stored as a plain string on
 * PrAssessmentQuestion; this tuple is the authoring/validation allow-list.
 */
export const Q_FAMILIES = [
  'single',
  'multi',
  'short',
  'long',
  'match',
  'order',
  'code',
  'sql',
  'upload',
  'record',
  'dragdrop',
  'hotspot',
  'matrix',
  'rating',
  'passage',
] as const;

/** How a question is graded: `auto` (deterministic), `ai` (LLM-pending), `manual` (human review). */
export const Q_EVALS = ['auto', 'ai', 'manual'] as const;

// ---- Authoring (create assessment) ----

/** One question inside a section. `config` carries the family-specific fields (options/correct/...). */
const questionInputSchema = z
  .object({
    source_question_id: z.string().uuid().optional().nullable(),
    family: z.enum(Q_FAMILIES),
    eval: z.enum(Q_EVALS).optional().default('auto'),
    prompt: z.string().trim().min(1).max(20000),
    marks: z.number().int().min(0).max(1000).optional().default(1),
    config: z.record(z.string(), z.any()).optional().default({}),
    sort_order: z.number().int().min(0).optional().default(0),
  })
  // SR 17 — code/sql configs carrying the runner fields must be complete (legacy shapes pass → review).
  .superRefine((q, ctx) => {
    for (const message of codeConfigIssues(q.family, q.config)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['config'], message });
    }
  });

/** One section (a named group of questions). */
const sectionInputSchema = z.object({
  name: z.string().trim().min(1).max(120),
  sort_order: z.number().int().min(0).optional().default(0),
  questions: z.array(questionInputSchema).max(500).optional().default([]),
});

export const createAssessmentSchema = z.object({
  name: z.string().trim().min(1).max(200),
  drive_id: z.string().uuid().optional().nullable(),
  module_key: z.string().trim().max(60).optional().nullable(),
  duration_min: z.number().int().min(1).max(600).optional().default(20),
  cutoff: z.number().int().min(0).max(100).optional().default(60),
  // SR 39 proctoring: auto-submit after N app switches (0 = warn + log only).
  max_violations: z.number().int().min(0).max(20).optional().default(3),
  sections: z.array(sectionInputSchema).min(1),
});

export const queryAssessmentsSchema = z.object({
  drive_id: z.string().uuid().optional(),
  module_key: z.string().trim().max(60).optional(),
});

// ---- Attempts ----

/**
 * A single question's answer-capture map. Keys are family-specific:
 *  v (single int / short|long|code|sql string / rating int / passage-sub int / dropdown int),
 *  multi (int[]), match (Map<int,string>), order (string[]), matrix (Map<int,int>),
 *  assign (Map<int,string> dragdrop), spot (int hotspot), rec (bool record), file (string upload).
 * JSON object keys are always strings, so Map<int,*> captures arrive as Record<string,*>.
 * `.passthrough()` keeps any future/extra capture keys instead of stripping them.
 */
const answerCaptureSchema = z
  .object({
    v: z.union([z.number(), z.string()]).optional(),
    multi: z.array(z.number()).optional(),
    match: z.record(z.string(), z.string()).optional(),
    order: z.array(z.string()).optional(),
    matrix: z.record(z.string(), z.number()).optional(),
    assign: z.record(z.string(), z.string()).optional(),
    spot: z.number().optional(),
    rec: z.boolean().optional(),
    file: z.string().optional(),
    // SR 17 — the language a code answer (`v`) is written in.
    lang: z.string().max(20).optional(),
  })
  .passthrough();

/** SR 17 — where the player runs. Missing = a pre-SR-17 mobile build → treated as mobile. */
export const startAttemptSchema = z.object({
  platform: z.enum(['android', 'ios', 'web']).optional().default('android'),
});

/** SR 17 — run a code/SQL answer against the question's visible sample tests (and an optional custom input). */
export const runCodeSchema = z.object({
  question_id: z.string().uuid(),
  language: z.enum(CODE_LANGUAGE_IDS),
  source: z.string().max(65_536),
  stdin: z.string().max(16_000).optional(),
});

export const submitAttemptSchema = z.object({
  // { [questionId]: <answer-capture map> }
  responses: z.record(z.string(), answerCaptureSchema).optional().default({}),
  // Why the player submitted (SR 39). The server forces `violations` once the limit is reached.
  submit_reason: z.enum(['manual', 'timeout', 'violations']).optional(),
});

/** SR 39 — a proctoring event from the player. Only `app_switch` counts toward the limit. */
export const VIOLATION_TYPES = ['app_switch', 'paste_blocked'] as const;
export const reportViolationSchema = z.object({
  type: z.enum(VIOLATION_TYPES),
  at: z.coerce.date().optional(),
  away_sec: z.number().int().min(0).max(86400).optional(),
});

// ---- Params ----
export const assessmentIdParamSchema = z.object({ id: z.string().uuid() });
export const attemptStartParamSchema = z.object({ id: z.string().uuid() });
export const attemptSubmitParamSchema = z.object({
  id: z.string().uuid(),
  attemptId: z.string().uuid(),
});
export const attemptResultParamSchema = z.object({ attemptId: z.string().uuid() });

// ---- Exported input types ----
export type CreateAssessmentInput = z.infer<typeof createAssessmentSchema>;
export type QueryAssessmentsInput = z.infer<typeof queryAssessmentsSchema>;
export type SubmitAttemptInput = z.infer<typeof submitAttemptSchema>;
export type ReportViolationInput = z.infer<typeof reportViolationSchema>;
export type AnswerCapture = z.infer<typeof answerCaptureSchema>;
export type StartAttemptInput = z.infer<typeof startAttemptSchema>;
export type RunCodeInput = z.infer<typeof runCodeSchema>;
