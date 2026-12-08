import { z } from 'zod';

export const createCategorySchema = z.object({
  name: z.string().trim().min(1).max(120),
  sort_order: z.number().int().min(0).optional().default(0),
});
export const updateCategorySchema = createCategorySchema.partial();

export const createSubCategorySchema = z.object({
  category_id: z.string().uuid(),
  name: z.string().trim().min(1).max(120),
  sort_order: z.number().int().min(0).optional().default(0),
});
export const updateSubCategorySchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  sort_order: z.number().int().min(0).optional(),
});

// SR 46: companies group videos the same way categories do (flat, no sub-level).
export const createCompanySchema = z.object({
  name: z.string().trim().min(1).max(120),
  sort_order: z.number().int().min(0).optional().default(0),
});
export const updateCompanySchema = createCompanySchema.partial();

export const createVideoSchema = z.object({
  title: z.string().trim().min(1).max(300),
  url: z.string().trim().url().max(2000),
  source: z.string().trim().max(40).optional().default('youtube'),
  duration: z.string().trim().max(40).optional().nullable(),
  category_id: z.string().uuid().optional().nullable(),
  sub_category_id: z.string().uuid().optional().nullable(),
  company_id: z.string().uuid().optional().nullable(),
  note: z.string().trim().max(2000).optional().nullable(),
  is_active: z.boolean().optional().default(true),
});
export const updateVideoSchema = createVideoSchema.partial();

export const queryVideosSchema = z.object({
  category_id: z.string().uuid().optional(),
  sub_category_id: z.string().uuid().optional(),
  company_id: z.string().uuid().optional(),
  search: z.string().trim().max(200).optional(),
  active: z.enum(['true', 'false']).optional(),
  // Pagination is OPT-IN: when `limit` is omitted the endpoint returns every row
  // (the web console relies on this), alongside a `pagination` envelope describing the full set.
  page: z.coerce.number().int().min(1).optional().default(1),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

export const categoryIdParamSchema = z.object({ categoryId: z.string().uuid() });
export const subCategoryIdParamSchema = z.object({ subCategoryId: z.string().uuid() });
export const companyIdParamSchema = z.object({ companyId: z.string().uuid() });
export const videoIdParamSchema = z.object({ videoId: z.string().uuid() });

// Student app → how far into a practice video the student got (SR 44 Practice report).
export const videoProgressSchema = z.object({
  progress_pct: z.coerce.number().int().min(0).max(100).default(0),
  completed: z.boolean().optional(),
});
export type VideoProgressInput = z.infer<typeof videoProgressSchema>;

export type CreateCategoryInput = z.infer<typeof createCategorySchema>;
export type UpdateCategoryInput = z.infer<typeof updateCategorySchema>;
export type CreateSubCategoryInput = z.infer<typeof createSubCategorySchema>;
export type UpdateSubCategoryInput = z.infer<typeof updateSubCategorySchema>;
export type CreateCompanyInput = z.infer<typeof createCompanySchema>;
export type UpdateCompanyInput = z.infer<typeof updateCompanySchema>;
export type CreateVideoInput = z.infer<typeof createVideoSchema>;
export type UpdateVideoInput = z.infer<typeof updateVideoSchema>;
export type QueryVideosInput = z.infer<typeof queryVideosSchema>;
