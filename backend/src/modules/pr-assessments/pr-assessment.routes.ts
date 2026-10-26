import { Router } from 'express';
import * as ctrl from './pr-assessment.controller';
import { requirePermission } from '../../middleware/permission';
import { validate } from '../../middleware/validate';
import {
  createAssessmentSchema,
  queryAssessmentsSchema,
  submitAttemptSchema,
  reportViolationSchema,
  assessmentIdParamSchema,
  attemptStartParamSchema,
  attemptSubmitParamSchema,
  attemptResultParamSchema,
} from './pr-assessment.schema';

// Mounted at /api/pr/assessments — assessment definitions + student attempts/scoring.
const router = Router();

// Collection
router.get('/', requirePermission('pr_assessments', 'view'), validate(queryAssessmentsSchema, 'query'), ctrl.listAssessments);
router.post('/', requirePermission('pr_assessments', 'create'), validate(createAssessmentSchema), ctrl.createAssessment);

// Student practice catalog — standalone (non-drive) assessments. Registered before /:id so the
// literal `practice` segment is not captured as an assessment id.
router.get('/practice', requirePermission('pr_assessments', 'view'), ctrl.listPractice);

// The current student's practice attempt history. Registered before /attempts/:attemptId so the
// literal `mine` segment is not parsed as an attempt id.
router.get('/attempts/mine', requirePermission('pr_assessments', 'view'), ctrl.myPracticeAttempts);

// Attempt result (registered before /:id so the literal `attempts` segment is unambiguous).
router.get(
  '/attempts/:attemptId',
  requirePermission('pr_assessments', 'view'),
  validate(attemptResultParamSchema, 'params'),
  ctrl.getAttemptResult,
);

// Assessment definition (student-facing)
router.get(
  '/:id',
  requirePermission('pr_assessments', 'view'),
  validate(assessmentIdParamSchema, 'params'),
  ctrl.getDefinition,
);

// Attempts (taking an assessment is a student action, gated on VIEW — authoring stays :create/staff).
router.post(
  '/:id/attempts',
  requirePermission('pr_assessments', 'view'),
  validate(attemptStartParamSchema, 'params'),
  ctrl.startAttempt,
);
router.post(
  '/:id/attempts/:attemptId/submit',
  requirePermission('pr_assessments', 'view'),
  validate(attemptSubmitParamSchema, 'params'),
  validate(submitAttemptSchema),
  ctrl.submitAttempt,
);
// SR 39 proctoring — the player reports app switches / blocked pastes while the attempt is open.
router.post(
  '/:id/attempts/:attemptId/violations',
  requirePermission('pr_assessments', 'view'),
  validate(attemptSubmitParamSchema, 'params'),
  validate(reportViolationSchema),
  ctrl.reportViolation,
);

export default router;
