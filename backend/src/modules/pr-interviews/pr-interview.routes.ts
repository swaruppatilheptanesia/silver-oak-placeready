import { Router } from 'express';
import * as ctrl from './pr-interview.controller';
import { requirePermission } from '../../middleware/permission';
import { requireRole } from '../../middleware/role';
import { validate } from '../../middleware/validate';
import { requireAgentKey } from './agent-auth.middleware';
import {
  startInterviewSchema,
  sessionIdParamSchema,
  mineQuerySchema,
  agentTranscriptSchema,
  agentCompleteSchema,
  queryInterviewsSchema,
} from './pr-interview.schema';

// ---------------------------------------------------------------------------
// /api/pr/interviews — JWT-authenticated (students + staff). Mounted below `authenticate`.
// ---------------------------------------------------------------------------
const router = Router();
const M = 'pr_drive_tests'; // AI interviews are a drive-test stage; reuse its permission module.
const staff = requireRole('tpo_admin', 'tpo_employee', 'faculty_coordinator', 'super_admin');
const student = requireRole('student');

// Student-scoped (registered above /:id so the literal paths never parse as a session id).
router.get('/mine', student, requirePermission(M, 'view'), validate(mineQuerySchema, 'query'), ctrl.getMine);
router.post('/start', student, requirePermission(M, 'view'), validate(startInterviewSchema), ctrl.start);
router.get('/sessions/:id', student, requirePermission(M, 'view'), validate(sessionIdParamSchema, 'params'), ctrl.getMySession);

// Staff monitoring + rescore.
router.get('/', staff, requirePermission(M, 'view'), validate(queryInterviewsSchema, 'query'), ctrl.list);
router.get('/:id', staff, requirePermission(M, 'view'), validate(sessionIdParamSchema, 'params'), ctrl.detail);
router.post('/:id/rescore', staff, requirePermission(M, 'approve'), validate(sessionIdParamSchema, 'params'), ctrl.rescore);

export default router;

// ---------------------------------------------------------------------------
// /api/pr/agent — the LiveKit agent worker's server-to-server surface. Shared-secret auth
// (x-pr-agent-key); mounted ABOVE the blanket JWT `authenticate` in app.ts.
// ---------------------------------------------------------------------------
export const agentRouter = Router();
agentRouter.use(requireAgentKey);
agentRouter.get('/sessions/:id/context', validate(sessionIdParamSchema, 'params'), ctrl.agentContext);
agentRouter.post('/sessions/:id/activate', validate(sessionIdParamSchema, 'params'), ctrl.agentActivate);
agentRouter.post(
  '/sessions/:id/transcript',
  validate(sessionIdParamSchema, 'params'),
  validate(agentTranscriptSchema),
  ctrl.agentTranscript,
);
agentRouter.post(
  '/sessions/:id/complete',
  validate(sessionIdParamSchema, 'params'),
  validate(agentCompleteSchema),
  ctrl.agentComplete,
);

// ---------------------------------------------------------------------------
// /api/pr/ai — small authenticated staff surface (model registry for the admin dropdown).
// ---------------------------------------------------------------------------
export const aiRouter = Router();
aiRouter.get('/models', staff, requirePermission('pr_test_types', 'view'), ctrl.listModels);
