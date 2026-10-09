import { z } from 'zod';

export const FEATURE_FLAG_KEYS = [
  'voice_practice_enabled',
  'ai_assessments_enabled',
  'auto_jd_extract_enabled',
  'notifications_send_enabled',
] as const;
export type FeatureFlagKey = (typeof FEATURE_FLAG_KEYS)[number];

export const updateConfigSchema = z.object({
  feature_flags: z
    .object({
      voice_practice_enabled: z.boolean().optional(),
      ai_assessments_enabled: z.boolean().optional(),
      auto_jd_extract_enabled: z.boolean().optional(),
      notifications_send_enabled: z.boolean().optional(),
    })
    .strict(),
});

export type UpdateConfigInput = z.infer<typeof updateConfigSchema>;
