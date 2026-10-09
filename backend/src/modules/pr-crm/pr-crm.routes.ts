import { Router } from 'express';
import * as ctrl from './pr-crm.controller';
import { requireRole } from '../../middleware/role';

const router = Router();

// CRM-backed Institute → Course → Branch cascade, proxied from SOU (staff only; students 403 upstream).
const staff = requireRole('tpo_admin', 'tpo_employee', 'faculty_coordinator', 'super_admin');

router.get('/institutes', staff, ctrl.institutes);
router.get('/courses', staff, ctrl.courses);
router.get('/branches', staff, ctrl.branches);

export default router;
