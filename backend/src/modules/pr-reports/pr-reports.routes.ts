import { Router } from 'express';
import * as ctrl from './pr-reports.controller';
import { requirePermission } from '../../middleware/permission';
import { requireRole } from '../../middleware/role';
import { validate } from '../../middleware/validate';
import { employabilityReportQuerySchema } from './pr-reports.schema';

const router = Router();

// Same staff list as the readiness dashboards; the export flag decides who can actually pull a report
// (faculty / management have pr_readiness:view only → 403 here).
const staff = requireRole('tpo_admin', 'tpo_employee', 'faculty_coordinator', 'management', 'super_admin');
const canExport = requirePermission('pr_readiness', 'export');

router.get('/employability/filters', staff, canExport, ctrl.filters);
router.get('/employability', staff, canExport, validate(employabilityReportQuerySchema, 'query'), ctrl.employability);

export default router;
