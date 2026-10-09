import { Router } from 'express';
import * as ctrl from './pr-nudges.controller';
import { requirePermission } from '../../middleware/permission';
import { requireRole } from '../../middleware/role';
import { validate } from '../../middleware/validate';
import { audienceQuerySchema, sendNudgeSchema, queryNudgesSchema, nudgeRecipientIdParamSchema } from './pr-nudges.schema';

const router = Router();

const staff = requireRole('tpo_admin', 'tpo_employee', 'super_admin');

// Student inbox (no pr_nudges permission — students have none; role-gated like the drives /mine routes).
router.get('/mine', requireRole('student'), ctrl.mine);
router.post('/mine/:id/read', requireRole('student'), validate(nudgeRecipientIdParamSchema, 'params'), ctrl.markRead);

// Staff compose + audience preview + sent list.
router.get('/drives', staff, requirePermission('pr_nudges', 'view'), ctrl.drives);
router.get('/audience', staff, requirePermission('pr_nudges', 'view'), validate(audienceQuerySchema, 'query'), ctrl.audience);
router.get('/', staff, requirePermission('pr_nudges', 'view'), validate(queryNudgesSchema, 'query'), ctrl.listSent);
router.post('/', staff, requirePermission('pr_nudges', 'create'), validate(sendNudgeSchema), ctrl.send);

export default router;
