import { Router } from 'express';
import * as ctrl from './pr-drive.controller';
import { requirePermission } from '../../middleware/permission';
import { requireRole } from '../../middleware/role';
import { validate } from '../../middleware/validate';
import {
  queryDrivesSchema,
  createDriveSchema,
  updateDriveSchema,
  matrixQuerySchema,
  gradingQuerySchema,
  eligibilityQuerySchema,
  unlockStagesSchema,
  resetAttemptsSchema,
  driveStudentStageParamSchema,
  eligibilityDecisionSchema,
  submitGradingSchema,
  gdScoreSchema,
  jdExtractSchema,
  checkSupplySchema,
  driveIdParamSchema,
  driveStudentParamSchema,
  gradingModuleParamSchema,
} from './pr-drive.schema';

// Mounted at /api/pr/drives — the PlaceReady drive-tests domain.
const router = Router();

const M = 'pr_drive_tests';
// Staff roles allowed on the authoring/monitoring drive routes. Students are restricted to the
// student-scoped /mine + /:id/mine reads below (which never return tenant-wide data).
const staff = requireRole('tpo_admin', 'tpo_employee', 'faculty_coordinator', 'super_admin');

// -----------------------------------------------------------------------------
// Student-scoped reads (registered above /:id so "mine" is never parsed as a drive id).
// Both derive the caller's SOU Student.id from the token; no role gate (students + staff carry view,
// staff simply resolve to an empty set). Never call souGetAdminStudent.
// -----------------------------------------------------------------------------
router.get('/mine', requirePermission(M, 'view'), ctrl.getMyDrives);
router.get('/:id/mine', requirePermission(M, 'view'), validate(driveIdParamSchema, 'params'), ctrl.getMyDriveDetail);
router.get('/:id/gd/mine', requirePermission(M, 'view'), validate(driveIdParamSchema, 'params'), ctrl.getMyGdFeedback);
router.get('/:id/my-report', requirePermission(M, 'view'), validate(driveIdParamSchema, 'params'), ctrl.getMyDriveReport);

// -----------------------------------------------------------------------------
// Staff authoring/monitoring (role-gated to staff — students use /mine).
// -----------------------------------------------------------------------------

// JD mock extraction (kept above /:id so "jd" is never read as a drive id).
router.post('/check-supply', staff, requirePermission(M, 'view'), validate(checkSupplySchema), ctrl.checkSupply);
router.post('/jd/extract', staff, requirePermission(M, 'create'), validate(jdExtractSchema), ctrl.extractJd);

// Drive CRUD
router.get('/', staff, requirePermission(M, 'view'), validate(queryDrivesSchema, 'query'), ctrl.listDrives);
router.post('/', staff, requirePermission(M, 'create'), validate(createDriveSchema), ctrl.createDrive);
router.get('/:id', staff, requirePermission(M, 'view'), validate(driveIdParamSchema, 'params'), ctrl.getDrive);
router.put(
  '/:id',
  staff,
  requirePermission(M, 'edit'),
  validate(driveIdParamSchema, 'params'),
  validate(updateDriveSchema),
  ctrl.updateDrive,
);
router.post(
  '/:id/duplicate',
  staff,
  requirePermission(M, 'create'),
  validate(driveIdParamSchema, 'params'),
  ctrl.duplicateDrive,
);
router.post('/:id/close', staff, requirePermission(M, 'edit'), validate(driveIdParamSchema, 'params'), ctrl.closeDrive);

// Funnel + student matrix
router.get('/:id/funnel', staff, requirePermission(M, 'view'), validate(driveIdParamSchema, 'params'), ctrl.getFunnel);
router.get('/:id/overview', staff, requirePermission(M, 'view'), validate(driveIdParamSchema, 'params'), ctrl.getDriveOverview);
router.get(
  '/:id/students',
  staff,
  requirePermission(M, 'view'),
  validate(driveIdParamSchema, 'params'),
  validate(matrixQuerySchema, 'query'),
  ctrl.getStudentsMatrix,
);
// Stage unlocks (manual-unlock stages incl. every AI round; letting students past a gate) + attempt
// resets. AI rounds are additionally TPO-Head-only (checked in the service — pr_overrides:approve).
router.post(
  '/:id/students/unlock',
  staff,
  requirePermission(M, 'edit'),
  validate(driveIdParamSchema, 'params'),
  validate(unlockStagesSchema),
  ctrl.unlockStages,
);
router.delete(
  '/:id/students/:studentId/unlock/:stageKey',
  staff,
  requirePermission(M, 'edit'),
  validate(driveStudentStageParamSchema, 'params'),
  ctrl.revokeUnlock,
);
router.post(
  '/:id/students/:studentId/stages/:stageKey/reset-attempts',
  staff,
  requirePermission(M, 'edit'),
  validate(driveStudentStageParamSchema, 'params'),
  validate(resetAttemptsSchema),
  ctrl.resetAttempts,
);
router.get(
  '/:id/students/:studentId/attempts',
  staff,
  requirePermission(M, 'view'),
  validate(driveStudentParamSchema, 'params'),
  ctrl.getStudentAttempts,
);

// Eligibility & approvals (approval semantics → 'approve')
router.get(
  '/:id/eligibility',
  staff,
  requirePermission(M, 'view'),
  validate(driveIdParamSchema, 'params'),
  validate(eligibilityQuerySchema, 'query'),
  ctrl.getEligibility,
);
router.put(
  '/:id/eligibility/:studentId',
  staff,
  requirePermission(M, 'approve'),
  validate(driveStudentParamSchema, 'params'),
  validate(eligibilityDecisionSchema),
  ctrl.decideEligibility,
);

// Manual grading
router.get(
  '/:id/grading',
  staff,
  requirePermission(M, 'view'),
  validate(driveIdParamSchema, 'params'),
  validate(gradingQuerySchema, 'query'),
  ctrl.getGrading,
);
router.post(
  '/:id/grading/:studentId/:moduleKey/submit',
  staff,
  requirePermission(M, 'edit'),
  validate(gradingModuleParamSchema, 'params'),
  validate(submitGradingSchema),
  ctrl.submitGrading,
);
router.post(
  '/:id/grading/:studentId/:moduleKey/reopen',
  staff,
  requirePermission(M, 'edit'),
  validate(gradingModuleParamSchema, 'params'),
  ctrl.reopenGrading,
);
router.post(
  '/:id/grading/release',
  staff,
  requirePermission(M, 'approve'),
  validate(driveIdParamSchema, 'params'),
  ctrl.releaseGrading,
);

// Group discussion
router.get('/:id/gd-roster', staff, requirePermission(M, 'view'), validate(driveIdParamSchema, 'params'), ctrl.getGdRoster);
router.post(
  '/:id/gd/:studentId',
  staff,
  requirePermission(M, 'edit'),
  validate(driveStudentParamSchema, 'params'),
  validate(gdScoreSchema),
  ctrl.upsertGdScore,
);

// Videos
router.get('/:id/videos', staff, requirePermission(M, 'view'), validate(driveIdParamSchema, 'params'), ctrl.getVideos);

export default router;
