import { z } from 'zod';

export const employabilityReportQuerySchema = z.object({
  institute: z.string().trim().max(200).optional(),
  course: z.string().trim().max(200).optional(),
  branch: z.string().trim().max(200).optional(),
  batch: z.string().trim().max(40).optional(),
  drive_id: z.string().uuid().optional(),
  // `download` writes an audit row; `preview` (the live on-screen summary) never does.
  purpose: z.enum(['preview', 'download']).default('preview'),
});

export type EmployabilityReportQuery = z.infer<typeof employabilityReportQuerySchema>;
