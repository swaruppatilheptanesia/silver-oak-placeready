import { Router } from 'express';
import { validate } from '../../middleware/validate';
import * as ctrl from './pr-notifications.controller';
import {
  queryNotificationsSchema,
  notificationIdParamSchema,
  deviceSchema,
  deviceDeleteSchema,
  souEventWebhookSchema,
} from './pr-notifications.schema';

// Mounted at /api/pr/notifications (behind `authenticate`). Every signed-in user — student or staff —
// reads and manages only their own notifications and devices.
const router = Router();

router.get('/mine', validate(queryNotificationsSchema, 'query'), ctrl.mine);
router.post('/mine/read-all', ctrl.markAllRead);
router.post('/mine/:id/read', validate(notificationIdParamSchema, 'params'), ctrl.markRead);
router.post('/devices', validate(deviceSchema), ctrl.registerDevice);
router.delete('/devices', validate(deviceDeleteSchema), ctrl.unregisterDevice);

export default router;

// Mounted at /api/pr/integrations ABOVE `authenticate` — server-to-server, shared-secret auth.
export const integrationRouter = Router();
integrationRouter.post('/sou/events', ctrl.requireSouWebhookKey, validate(souEventWebhookSchema), ctrl.souEventWebhook);
