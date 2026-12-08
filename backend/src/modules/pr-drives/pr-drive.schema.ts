import { z } from 'zod';
import { paginationSchema, searchSchema, uuidSchema } from '../../shared/schemas/common';

// ---- Shared building blocks ----

// The 7-field JD payload snapshotted on a drive (Json column). All strings, each defaulting to ''.
const jdSchema = z.object({
  company: z.string().max(300).default(''),
  role: z.string().max(300).default(''),
  skills: z.string().max(4000).default(''),
  eligibility: z.string().max(2000).default(''),
  ctc: z.string().max(200).default(''),
  location: z.string().max(300).default(''),
  competencies: z.string().max(4000).default(''),
});

// Difficulty mix for an auto module (must sum to 100 when present — enforced in the service).
const mixSchema = z.object({
  easy: z.number().int().min(0).max(100),
  medium: z.number().int().min(0).max(100),
  hard: z.number().int().min(0).max(100),
});

// One bank a module draws from, with its own question count (SR 31). Rows are in section order (SR 32).
const bankSourceSchema = z.object({
  bank_id: z.string().uuid(),
  num_questions: z.number().int().min(1).max(10000),
});

// One builder module (stage) in the create/update payload.
const builderModuleSchema = z.object({
  key: z.string().trim().min(1).max(60),
  // SR 54: 'mock' = a TPO Communication Practice test (recorded answers, reviewed by staff) run as a stage.
  kind: z.enum(['auto', 'ai', 'manual', 'mock']),
  enabled: z.boolean().default(true),
  is_gate: z.boolean().default(false),
  gate_threshold: z.number().int().min(0).max(100).default(60),
  num_questions: z.number().int().min(0).max(10000).optional().nullable(),
  time_min: z.number().int().min(0).max(1000).optional().nullable(),
  bank_id: z.string().uuid().optional().nullable(), // legacy single bank — superseded by bank_sources
  bank_sources: z
    .array(bankSourceSchema)
    .max(10)
    .optional()
    .default([])
    .refine((rows) => new Set(rows.map((r) => r.bank_id)).size === rows.length, { message: 'A bank can be added only once per module' }),
  attempts: z.number().int().min(1).max(99).optional().nullable(),
  mix: mixSchema.optional().nullable(),
  auto_only: z.boolean().default(true),
  // auto = opens when the gates before it are cleared; manual = admin unlocks per student (AI is always manual).
  unlock_mode: z.enum(['auto', 'manual']).default('auto'),
  // How the stage score is derived from a student's attempts.
  score_rule: z.enum(['highest', 'average', 'latest']).default('highest'),
  // SR 39 proctoring (auto stages): auto-submit after N app switches; 0 = warn + log only.
  max_violations: z.number().int().min(0).max(20).default(3),
  sort_order: z.number().int().min(0).default(0),
  // Source test type (AI modules resolve their model/prompt/reference config through it).
  test_type_id: z.string().uuid().optional().nullable(),
  // SR 54: the communication test a 'mock' stage runs (one test belongs to one drive). Required to publish.
  mock_interview_id: z.string().uuid().optional().nullable(),
});

// Audience selection captured at build time (SOU student ids + which were excluded).
const audienceSchema = z.object({
  student_ids: z.array(uuidSchema).default([]),
  excluded_ids: z.array(uuidSchema).default([]),
  confirmed: z.boolean().default(false),
});

// ---- Drive CRUD ----

export const queryDrivesSchema = paginationSchema.merge(searchSchema).extend({
  type: z.enum(['Graded', 'Practice']).optional(),
  status: z.string().trim().max(30).optional(),
});

export const createDriveSchema = z.object({
  name: z.string().trim().min(1).max(200),
  sou_event_id: z.string().uuid().optional().nullable(),
  company: z.string().trim().max(200).default(''),
  company_id: z.string().uuid().optional().nullable(),
  type: z.enum(['Graded', 'Practice']).default('Graded'),
  cgpa_min: z.number().min(0).max(10).default(0),
  threshold: z.number().int().min(0).max(100).default(0),
  eligible: z.string().max(300).default(''),
  eligible_count: z.number().int().min(0).optional(),
  close_date: z.coerce.date().optional().nullable(),
  publish_from: z.coerce.date().optional().nullable(),
  visibility_ends: z.coerce.date().optional().nullable(),
  overall_time_on: z.boolean().default(false),
  overall_time_min: z.number().int().min(0).max(100000).optional().nullable(),
  jd: jdSchema.default({
    company: '',
    role: '',
    skills: '',
    eligibility: '',
    ctc: '',
    location: '',
    competencies: '',
  }),
  jd_attached: z.boolean().default(false),
  modules: z.array(builderModuleSchema).max(50).default([]),
  audience: audienceSchema.default({ student_ids: [], excluded_ids: [], confirmed: false }),
  video_ids: z.array(z.string().uuid()).max(200).default([]),
  publish: z.boolean().default(false),
});

// Partial update of basics + optional full module-set replacement. Audience/videos/publish are
// build-time only and not part of the update surface.
export const updateDriveSchema = createDriveSchema
  .omit({ audience: true, video_ids: true, publish: true })
  .partial();

// ---- Matrix / grading / eligibility queries ----

export const matrixQuerySchema = paginationSchema.merge(searchSchema).extend({
  bucket: z.enum(['all', 'inprogress', 'cleared', 'dropped', 'notstarted']).default('all'),
  branch: z.string().trim().max(200).optional(),
});

export const gradingQuerySchema = paginationSchema.merge(searchSchema).extend({
  status: z.enum(['pending', 'graded', 'all']).default('all'),
  module: z.string().trim().max(60).default('all'),
  blind: z.coerce.boolean().default(false),
});

// Without `limit` the full ranked list is returned (back-compat); with it, the page is sliced.
export const eligibilityQuerySchema = searchSchema.extend({
  bucket: z.enum(['all', 'eligible', 'borderline', 'notEligible', 'decided']).default('all'),
  branch: z.string().trim().max(200).optional(),
  page: z.coerce.number().int().min(1).optional().default(1),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

// ---- Body payloads ----

/** Unlock a stage for students. No stage_key = each student's next locked stage ("Allow to next gate"). */
export const unlockStagesSchema = z.object({
  student_ids: z.array(uuidSchema).min(1).max(1000),
  stage_key: z.string().trim().min(1).max(60).optional().nullable(),
  reason: z.string().trim().min(1).max(300),
});

export const resetAttemptsSchema = z.object({
  reason: z.string().trim().min(1).max(300),
});

export const eligibilityDecisionSchema = z.object({
  action: z.enum(['approved', 'hold', 'reeval', 'rejected']),
});

export const submitGradingSchema = z.object({
  scores: z.record(z.string(), z.number().min(0).max(1000)).default({}),
});

export const gdScoreSchema = z.object({
  scores: z.record(z.string(), z.number().min(1).max(5)).default({}),
  absent: z.boolean().default(false),
  notes: z.string().trim().max(2000).optional().nullable(),
});

/** Live paper-supply check for the builder (SR 12) — the modules as they stand in the form. */
export const checkSupplySchema = z.object({
  modules: z.array(builderModuleSchema).max(50).default([]),
});

export const jdExtractSchema = z
  .object({
    text: z.string().max(20000).optional(),
    sou_event_id: z.string().uuid().optional(),
  })
  .refine((v) => !!(v.text?.trim() || v.sou_event_id), {
    message: 'Provide text or sou_event_id',
  });

// ---- Params ----

export const driveIdParamSchema = z.object({ id: uuidSchema });
export const driveStudentParamSchema = z.object({ id: uuidSchema, studentId: uuidSchema });
export const driveStudentStageParamSchema = z.object({
  id: uuidSchema,
  studentId: uuidSchema,
  stageKey: z.string().trim().min(1).max(60),
});
export const gradingModuleParamSchema = z.object({
  id: uuidSchema,
  studentId: uuidSchema,
  moduleKey: z.string().trim().min(1).max(60),
});

// ---- Exported input types ----

export type QueryDrivesInput = z.infer<typeof queryDrivesSchema>;
export type CreateDriveInput = z.infer<typeof createDriveSchema>;
export type UpdateDriveInput = z.infer<typeof updateDriveSchema>;
export type MatrixQueryInput = z.infer<typeof matrixQuerySchema>;
export type GradingQueryInput = z.infer<typeof gradingQuerySchema>;
export type EligibilityQueryInput = z.infer<typeof eligibilityQuerySchema>;
export type UnlockStagesInput = z.infer<typeof unlockStagesSchema>;
export type ResetAttemptsInput = z.infer<typeof resetAttemptsSchema>;
export type EligibilityDecisionInput = z.infer<typeof eligibilityDecisionSchema>;
export type SubmitGradingInput = z.infer<typeof submitGradingSchema>;
export type GdScoreInput = z.infer<typeof gdScoreSchema>;
export type JdExtractInput = z.infer<typeof jdExtractSchema>;
export type CheckSupplyInput = z.infer<typeof checkSupplySchema>;
export type BuilderModuleInput = z.infer<typeof builderModuleSchema>;
