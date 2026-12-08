import { z } from 'zod';

// A mock interview is authored with either an explicit list of prompts OR a bank + count to snapshot.
export const createInterviewSchema = z
  .object({
    name: z.string().trim().min(1).max(200),
    // SR 54: practice (students take it from Practice) | communication (added to a drive as a stage).
    type: z.enum(['practice', 'communication']).default('practice'),
    drive_id: z.string().trim().max(120).optional(),
    sou_event_id: z.string().trim().max(120).optional(),
    module_key: z.string().trim().max(60).optional(),
    bank_id: z.string().trim().max(120).optional(),
    num_questions: z.coerce.number().int().min(1).max(50).optional(),
    questions: z.array(z.string().trim().min(1).max(2000)).max(50).optional(),
    time_limit_sec: z.coerce.number().int().min(15).max(600).optional().default(120),
  })
  .refine((v) => (v.questions && v.questions.length > 0) || (v.bank_id && v.num_questions), {
    message: 'Provide either an explicit questions[] list or a bank_id + num_questions',
  });

export const updateInterviewSchema = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  status: z.enum(['Draft', 'Published', 'Closed']).optional(),
  time_limit_sec: z.coerce.number().int().min(15).max(600).optional(),
  module_key: z.string().trim().max(60).optional(),
});

export const listInterviewsSchema = z.object({
  type: z.enum(['practice', 'communication']).optional(),
});

export const commentSchema = z.object({
  answer_id: z.string().trim().max(120).optional(),
  body: z.string().trim().min(1).max(4000),
});

/**
 * The one rubric a reviewer scores a whole mock-interview video on — 5 criteria, each 1–10. Total /50;
 * the session's overall_score (0–100, the readiness %) = total × 2. Mirrored by label only in the clients
 * (they read it back from the session payload).
 */
export const MOCK_RUBRIC = [
  { key: 'soft_skills', label: 'Soft Skills', hint: 'Communication, clarity, fluency' },
  { key: 'role_knowledge', label: 'Role Knowledge · Answer Accuracy', hint: 'Correctness vs JD / Resume / Role' },
  { key: 'company_knowledge', label: 'Knowledge about Company', hint: 'Products, values and work of the company' },
  { key: 'job_role_knowledge', label: 'Knowledge about Job Role', hint: 'Responsibilities and skills required' },
  { key: 'confidence', label: 'Confidence & Professionalism', hint: 'Composure, attitude, etiquette' },
] as const;
export type MockRubricKey = (typeof MOCK_RUBRIC)[number]['key'];

const rubricScore = z.coerce.number().int().min(1).max(10);
export const reviewSchema = z.union([
  // Whole-video rubric (current console).
  z.object({
    rubric: z.object({
      soft_skills: rubricScore,
      role_knowledge: rubricScore,
      company_knowledge: rubricScore,
      job_role_knowledge: rubricScore,
      confidence: rubricScore,
    }),
    feedback: z.string().trim().max(4000).optional(),
    av_limited: z.boolean().optional(),
  }),
  // Legacy: a bare 0–100 rating.
  z.object({ overall_score: z.coerce.number().int().min(0).max(100) }),
]);

// Multipart metadata for a student's per-question recording (the file itself is handled by multer).
export const answerMetaSchema = z.object({
  question_id: z.string().trim().min(1).max(120),
  duration_sec: z.coerce.number().int().min(0).max(3600).optional(),
});

// Multipart metadata for the single continuous video: where each question starts (seconds into the video).
export const videoMetaSchema = z.object({
  duration_sec: z.coerce.number().int().min(1).max(4 * 3600),
  segments: z.preprocess(
    (v) => {
      if (typeof v !== 'string') return v;
      try {
        return JSON.parse(v);
      } catch {
        return v;
      }
    },
    z
      .array(z.object({ question_id: z.string().trim().min(1).max(120), start_sec: z.coerce.number().int().min(0).max(4 * 3600) }))
      .min(1)
      .max(50),
  ),
});

export const idParamSchema = z.object({ id: z.string().trim().min(1) });
export const sessionParamSchema = z.object({ sid: z.string().trim().min(1) });
export const sessionCommentParamSchema = z.object({ sid: z.string().trim().min(1), cid: z.string().trim().min(1) });

export type ListInterviewsInput = z.infer<typeof listInterviewsSchema>;
export type CreateInterviewInput = z.infer<typeof createInterviewSchema>;
export type UpdateInterviewInput = z.infer<typeof updateInterviewSchema>;
export type CommentInput = z.infer<typeof commentSchema>;
export type ReviewInput = z.infer<typeof reviewSchema>;
export type AnswerMetaInput = z.infer<typeof answerMetaSchema>;
export type VideoMetaInput = z.infer<typeof videoMetaSchema>;
