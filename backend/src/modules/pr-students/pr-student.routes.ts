import { Router } from 'express';
import * as ctrl from './pr-student.controller';

// Mounted at /api/pr/students — student self-service reads (keyed on req.user.student_id).
const router = Router();

router.get('/me', ctrl.me);

export default router;
