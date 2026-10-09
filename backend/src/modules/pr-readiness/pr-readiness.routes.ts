import { Router } from 'express';
import * as ctrl from './pr-readiness.controller';
import { requirePermission } from '../../middleware/permission';
import { requireRole } from '../../middleware/role';
import { validate } from '../../middleware/validate';
import { queryReadinessStudentsSchema, readinessStudentIdParamSchema } from './pr-readiness.schema';

const router = Router();

// Staff-only readiness dashboards (students use GET /mine below).
const staff = requireRole('tpo_admin', 'tpo_employee', 'faculty_coordinator', 'management', 'super_admin');

// Student self-readiness (mobile). No staff role gate — the `student` role has pr_readiness:view.
// Registered before /students/:studentId so the literal `mine`-style routes stay unambiguous.
router.get('/mine', requirePermission('pr_readiness', 'view'), ctrl.mine);

router.get('/overview', staff, requirePermission('pr_readiness', 'view'), ctrl.overview);

router.get('/students', staff, requirePermission('pr_readiness', 'view'), validate(queryReadinessStudentsSchema, 'query'), ctrl.students);

router.get(
  '/students/:studentId',
  staff,
  requirePermission('pr_readiness', 'view'),
  validate(readinessStudentIdParamSchema, 'params'),
  ctrl.student,
);

export default router;
