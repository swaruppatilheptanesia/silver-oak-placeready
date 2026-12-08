import { Router } from 'express';
import * as ctrl from './pr-sou.controller';
import { requireRole } from '../../middleware/role';

// Mounted at /api/pr/sou — staff-only reads backing the TPO Drives page:
//   GET /events   — campus-drive picker (proxied from SOU via the service account; ?posting_type_master_id)
//   GET /posting-types — SOU posting-type masters for the picker's filter
//   GET /students — drive student-assignment pool (local PlaceReady Student table)
const router = Router();
const staff = requireRole('tpo_admin', 'tpo_employee', 'faculty_coordinator', 'super_admin');

router.get('/events', staff, ctrl.events);
router.get('/posting-types', staff, ctrl.postingTypes);
router.get('/events/:eventId/students', staff, ctrl.eventStudents);
router.get('/students', staff, ctrl.students);

export default router;
