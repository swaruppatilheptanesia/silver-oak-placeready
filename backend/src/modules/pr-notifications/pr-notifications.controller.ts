import { timingSafeEqual } from 'crypto';
import { NextFunction, Request, Response } from 'express';
import { env } from '../../config/env';
import { AppError, AuthenticationError } from '../../shared/errors';
import * as service from './pr-notifications.service';
import type { DeviceInput, QueryNotificationsInput, SouEventWebhookInput } from './pr-notifications.schema';

function param(req: Request, key: string) {
  const v = req.params[key];
  return Array.isArray(v) ? v[0] : v;
}

/** GET /pr/notifications/mine — the caller's notifications (newest first) + unread count. */
export async function mine(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await service.getMine(req.user!.tenant_id, req.user!.id, req.validated!.query as QueryNotificationsInput));
  } catch (err) {
    next(err);
  }
}

/** POST /pr/notifications/mine/:id/read */
export async function markRead(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await service.markRead(req.user!.tenant_id, req.user!.id, param(req, 'id')!));
  } catch (err) {
    next(err);
  }
}

/** POST /pr/notifications/mine/read-all */
export async function markAllRead(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await service.markAllRead(req.user!.tenant_id, req.user!.id));
  } catch (err) {
    next(err);
  }
}

/** POST /pr/notifications/devices — register this device's FCM token for push. */
export async function registerDevice(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await service.registerDevice(req.user!.tenant_id, req.user!.id, req.validated!.body as DeviceInput));
  } catch (err) {
    next(err);
  }
}

/** DELETE /pr/notifications/devices — stop push to this device (logout). */
export async function unregisterDevice(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await service.unregisterDevice(req.user!.id, (req.validated!.body as { token: string }).token));
  } catch (err) {
    next(err);
  }
}

/**
 * Server-to-server auth for the SOU portal webhook (header x-sou-webhook-key, constant-time compare).
 * Mounted ABOVE the blanket JWT `authenticate`. With no secret configured the route answers 503 (fail closed).
 */
export function requireSouWebhookKey(req: Request, _res: Response, next: NextFunction): void {
  if (!env.prSouWebhookSecret) {
    next(new AppError('SOU webhook is not configured', 503, 'PR_SOU_WEBHOOK_DISABLED'));
    return;
  }
  const given = Buffer.from(String(req.headers['x-sou-webhook-key'] ?? ''));
  const expected = Buffer.from(env.prSouWebhookSecret);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    next(new AuthenticationError('Invalid webhook key', 'PR_SOU_WEBHOOK_KEY_INVALID'));
    return;
  }
  next();
}

/** POST /pr/integrations/sou/events — SOU event published / students assigned (SR 36). */
export async function souEventWebhook(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await service.handleSouEventWebhook(req.validated!.body as SouEventWebhookInput));
  } catch (err) {
    next(err);
  }
}
