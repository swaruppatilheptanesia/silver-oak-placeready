import { Router } from 'express';
import * as ctrl from './pr-config.controller';
import { requirePermission } from '../../middleware/permission';
import { requireRole } from '../../middleware/role';
import { validate } from '../../middleware/validate';
import { updateConfigSchema } from './pr-config.schema';

const router = Router();
const admin = requireRole('tpo_admin', 'super_admin');

router.get('/', admin, requirePermission('pr_config', 'view'), ctrl.get);
router.put('/', admin, requirePermission('pr_config', 'edit'), validate(updateConfigSchema), ctrl.update);

export default router;
