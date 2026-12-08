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

export const reviewSchema = z.object({
  overall_score: z.coerce.number().int().min(0).max(100),
});

// Multipart metadata for a student's per-question recording (the file itself is handled by multer).
export const answerMetaSchema = z.object({
  question_id: z.string().trim().min(1).max(120),
  duration_sec: z.coerce.number().int().min(0).max(3600).optional(),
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
