import { z } from 'zod';

export const employabilityReportQuerySchema = z.object({
  institute: z.string().trim().max(200).optional(),
  course: z.string().trim().max(200).optional(),
  branch: z.string().trim().max(200).optional(),
  batch: z.string().trim().max(40).optional(),
  passing_year: z.coerce.number().int().min(1990).max(2100).optional(),
  drive_id: z.string().uuid().optional(),
  // SR 47/50: with no drive_id, narrow the cohort to students registered to drives of this program.
  academic_year: z.string().trim().max(20).optional(),
  posting_type_id: z.string().trim().max(60).optional(),
  // `download` writes an audit row; `preview` (the live on-screen summary) never does.
  purpose: z.enum(['preview', 'download']).default('preview'),
});

export type EmployabilityReportQuery = z.infer<typeof employabilityReportQuerySchema>;

export const practiceReportQuerySchema = employabilityReportQuerySchema.omit({ drive_id: true, academic_year: true, posting_type_id: true }).extend({
  category: z.string().trim().max(120).optional(),
});

export type PracticeReportQuery = z.infer<typeof practiceReportQuerySchema>;

export const employabilityPdfQuerySchema = employabilityReportQuerySchema.omit({ purpose: true }).extend({
  mode: z.enum(['cohort', 'cards', 'full']).default('full'),
  student_id: z.string().trim().min(1).max(60).optional(), // one student's card only
});
export type EmployabilityPdfQuery = z.infer<typeof employabilityPdfQuerySchema>;

export const practicePdfQuerySchema = practiceReportQuerySchema.omit({ purpose: true });
export type PracticePdfQuery = z.infer<typeof practicePdfQuerySchema>;

export const reportStudentParamSchema = z.object({ studentId: z.string().trim().min(1).max(60) });

export const aiSummaryJobSchema = employabilityReportQuerySchema.omit({ purpose: true }).extend({
  student_ids: z.array(z.string().trim().min(1).max(60)).max(2000).optional(),
  force: z.boolean().optional(),
});
export type AiSummaryJobInput = z.infer<typeof aiSummaryJobSchema>;

export const aiSummaryStatusQuerySchema = employabilityReportQuerySchema.omit({ purpose: true });
export const aiSummaryJobParamSchema = z.object({ jobId: z.string().uuid() });
