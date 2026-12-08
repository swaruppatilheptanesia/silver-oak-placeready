import { Router } from 'express';
import * as ctrl from './pr-ai-approvals.controller';
import { requireRole } from '../../middleware/role';
import { validate } from '../../middleware/validate';
import { queryAiApprovalsSchema, approveAiRoundsSchema, revokeAiRoundSchema } from './pr-ai-approvals.schema';

// SR 48: AI-round approval is a Super Admin action (AI rounds spend AI credits).
const router = Router();
const superAdmin = requireRole('super_admin');

router.get('/', superAdmin, validate(queryAiApprovalsSchema, 'query'), ctrl.list);
router.post('/approve', superAdmin, validate(approveAiRoundsSchema), ctrl.approve);
router.post('/revoke', superAdmin, validate(revokeAiRoundSchema), ctrl.revoke);

export default router;
