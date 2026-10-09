import { Router } from 'express';
import * as ctrl from './pr-admin.controller';
import { requirePermission } from '../../middleware/permission';
import { requireRole } from '../../middleware/role';
import { validate } from '../../middleware/validate';
import { queryUsersSchema, queryAuditSchema, queryDeletionSchema, createDeletionSchema, reviewDeletionSchema, idParamSchema } from './pr-admin.schema';

const router = Router();
const staff = requireRole('tpo_admin', 'super_admin');

// --- Student: request own data deletion + track it ------------------------
router.post('/deletion-requests', requireRole('student'), requirePermission('pr_data_deletion', 'create'), validate(createDeletionSchema), ctrl.createDeletion);
router.get('/deletion-requests/mine', requireRole('student'), ctrl.myDeletions);

// --- Staff: dashboard, read-only users, audit ------------------------------
router.get('/dashboard', staff, requirePermission('pr_config', 'view'), ctrl.dashboard);
router.get('/users', staff, requirePermission('users', 'view'), validate(queryUsersSchema, 'query'), ctrl.users);
router.get('/audit', staff, requirePermission('audit_logs', 'view'), validate(queryAuditSchema, 'query'), ctrl.audit);

// --- Deletion review (TPO Head approves/rejects) + execute (super admin) ---
router.get('/deletion-requests', staff, requirePermission('pr_data_deletion', 'view'), validate(queryDeletionSchema, 'query'), ctrl.listDeletions);
router.post('/deletion-requests/:id/approve', staff, requirePermission('pr_data_deletion', 'approve'), validate(idParamSchema, 'params'), validate(reviewDeletionSchema), ctrl.approveDeletion);
router.post('/deletion-requests/:id/reject', staff, requirePermission('pr_data_deletion', 'approve'), validate(idParamSchema, 'params'), validate(reviewDeletionSchema), ctrl.rejectDeletion);
router.post('/deletion-requests/:id/execute', requireRole('super_admin'), requirePermission('pr_data_deletion', 'approve'), validate(idParamSchema, 'params'), ctrl.executeDeletion);

export default router;
