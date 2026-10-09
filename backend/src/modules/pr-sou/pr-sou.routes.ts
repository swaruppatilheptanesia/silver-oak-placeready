import { Router } from 'express';
import * as ctrl from './pr-sou.controller';
import { requireRole } from '../../middleware/role';

// Mounted at /api/pr/sou — staff-only reads backing the TPO Drives page:
//   GET /events   — campus-drive picker (proxied from SOU via the service account)
//   GET /students — drive student-assignment pool (local PlaceReady Student table)
const router = Router();
const staff = requireRole('tpo_admin', 'tpo_employee', 'faculty_coordinator', 'super_admin');

router.get('/events', staff, ctrl.events);
router.get('/events/:eventId/students', staff, ctrl.eventStudents);
router.get('/students', staff, ctrl.students);

export default router;
