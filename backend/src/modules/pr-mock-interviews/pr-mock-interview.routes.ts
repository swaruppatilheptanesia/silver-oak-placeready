import { Router } from 'express';
import * as ctrl from './pr-mock-interview.controller';
import { requirePermission } from '../../middleware/permission';
import { requireRole } from '../../middleware/role';
import { validate } from '../../middleware/validate';
import {
  createInterviewSchema,
  updateInterviewSchema,
  commentSchema,
  reviewSchema,
  listInterviewsSchema,
  idParamSchema,
  sessionParamSchema,
  sessionCommentParamSchema,
} from './pr-mock-interview.schema';

const router = Router();

const staff = requireRole('tpo_admin', 'tpo_employee', 'faculty_coordinator', 'super_admin');
const student = requireRole('student');

// --- Student (role-gated, like the nudges/assessments /mine routes) --------
router.get('/mine', student, ctrl.mine);
router.post('/:id/sessions', student, validate(idParamSchema, 'params'), ctrl.start);
router.post('/sessions/:sid/answers', student, validate(sessionParamSchema, 'params'), ctrl.uploadMedia, ctrl.answer);
router.post('/sessions/:sid/video', student, validate(sessionParamSchema, 'params'), ctrl.uploadVideo, ctrl.video);
router.post('/sessions/:sid/submit', student, validate(sessionParamSchema, 'params'), ctrl.submit);
router.get('/sessions/:sid/mine', student, validate(sessionParamSchema, 'params'), ctrl.mySession);

// --- Staff: review (specific /sessions paths before the generic /:id) ------
router.get('/review-queue', staff, requirePermission('pr_mock_interviews', 'view'), ctrl.reviewQueue);
router.get('/sessions/:sid', staff, requirePermission('pr_mock_interviews', 'view'), validate(sessionParamSchema, 'params'), ctrl.session);
router.post('/sessions/:sid/comments', staff, requirePermission('pr_mock_interviews', 'edit'), validate(sessionParamSchema, 'params'), validate(commentSchema), ctrl.addComment);
router.delete('/sessions/:sid/comments/:cid', staff, requirePermission('pr_mock_interviews', 'edit'), validate(sessionCommentParamSchema, 'params'), ctrl.deleteComment);
router.post('/sessions/:sid/review', staff, requirePermission('pr_mock_interviews', 'approve'), validate(sessionParamSchema, 'params'), validate(reviewSchema), ctrl.review);

// --- Staff: authoring ------------------------------------------------------
router.get('/', staff, requirePermission('pr_mock_interviews', 'view'), validate(listInterviewsSchema, 'query'), ctrl.list);
router.post('/', staff, requirePermission('pr_mock_interviews', 'create'), validate(createInterviewSchema), ctrl.create);
router.put('/:id', staff, requirePermission('pr_mock_interviews', 'edit'), validate(idParamSchema, 'params'), validate(updateInterviewSchema), ctrl.update);
router.get('/:id/sessions', staff, requirePermission('pr_mock_interviews', 'view'), validate(idParamSchema, 'params'), ctrl.sessions);

export default router;
