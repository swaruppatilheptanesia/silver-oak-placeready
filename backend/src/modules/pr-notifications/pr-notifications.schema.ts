import { z } from 'zod';

export const queryNotificationsSchema = z.object({
  page: z.coerce.number().int().min(1).optional().default(1),
  limit: z.coerce.number().int().min(1).max(100).optional().default(20),
  unread_only: z
    .union([z.boolean(), z.enum(['true', 'false'])])
    .optional()
    .transform((v) => v === true || v === 'true'),
});

export const notificationIdParamSchema = z.object({ id: z.string().uuid() });

export const deviceSchema = z.object({
  token: z.string().trim().min(10).max(512),
  platform: z.enum(['android', 'ios']),
});

export const deviceDeleteSchema = z.object({ token: z.string().trim().min(10).max(512) });

/** SR 36 — payload the SOU portal posts when an event is published / students are assigned. */
export const souEventWebhookSchema = z.object({
  tenant_slug: z.string().trim().min(1).max(50),
  kind: z.enum(['published', 'assigned']),
  event: z.object({
    id: z.string().trim().min(1).max(120),
    title: z.string().trim().max(300).default(''),
    date: z.string().trim().max(40).optional().nullable(),
    venue: z.string().trim().max(300).optional().nullable(),
    type: z.string().trim().max(150).optional().nullable(),
  }),
  students: z
    .array(
      z.object({
        id: z.string().trim().max(120).optional().nullable(),
        enrollment_number: z.string().trim().max(60).optional().nullable(),
      }),
    )
    .max(5000)
    .default([]),
});

export type QueryNotificationsInput = z.infer<typeof queryNotificationsSchema>;
export type DeviceInput = z.infer<typeof deviceSchema>;
export type SouEventWebhookInput = z.infer<typeof souEventWebhookSchema>;
