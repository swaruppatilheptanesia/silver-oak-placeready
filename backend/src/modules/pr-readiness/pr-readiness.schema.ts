import { z } from 'zod';

export const queryReadinessStudentsSchema = z.object({
  search: z.string().trim().max(200).optional(),
  band: z.string().trim().max(40).optional(),
  institute: z.string().trim().max(200).optional(),
  course: z.string().trim().max(200).optional(),
  branch: z.string().trim().max(200).optional(),
  page: z.coerce.number().int().min(1).optional().default(1),
  limit: z.coerce.number().int().min(1).max(100).optional().default(20),
});

export const readinessStudentIdParamSchema = z.object({
  studentId: z.string().trim().min(1),
});

export type QueryReadinessStudentsInput = z.infer<typeof queryReadinessStudentsSchema>;
