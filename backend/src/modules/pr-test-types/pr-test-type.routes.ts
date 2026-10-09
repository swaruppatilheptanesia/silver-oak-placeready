import { Router } from 'express';
import * as ctrl from './pr-test-type.controller';
import { requirePermission } from '../../middleware/permission';
import { validate } from '../../middleware/validate';
import {
  createTestTypeSchema,
  updateTestTypeSchema,
  toggleActiveSchema,
  queryTestTypesSchema,
  testTypeIdParamSchema,
  testTypeDocParamSchema,
} from './pr-test-type.schema';

const router = Router();

router.get('/', requirePermission('pr_test_types', 'view'), validate(queryTestTypesSchema, 'query'), ctrl.list);

router.post('/', requirePermission('pr_test_types', 'create'), validate(createTestTypeSchema), ctrl.create);

router.put(
  '/:id',
  requirePermission('pr_test_types', 'edit'),
  validate(testTypeIdParamSchema, 'params'),
  validate(updateTestTypeSchema),
  ctrl.update,
);

router.patch(
  '/:id/active',
  requirePermission('pr_test_types', 'edit'),
  validate(testTypeIdParamSchema, 'params'),
  validate(toggleActiveSchema),
  ctrl.setActive,
);

router.delete(
  '/:id',
  requirePermission('pr_test_types', 'delete'),
  validate(testTypeIdParamSchema, 'params'),
  ctrl.remove,
);

// AI reference PDFs — multipart upload (field "file"), delete, authenticated download.
router.post(
  '/:id/docs',
  requirePermission('pr_test_types', 'edit'),
  validate(testTypeIdParamSchema, 'params'),
  ctrl.uploadAiDoc,
  ctrl.addDoc,
);

router.delete(
  '/:id/docs/:docId',
  requirePermission('pr_test_types', 'edit'),
  validate(testTypeDocParamSchema, 'params'),
  ctrl.removeDoc,
);

router.get(
  '/:id/docs/:docId/file',
  requirePermission('pr_test_types', 'view'),
  validate(testTypeDocParamSchema, 'params'),
  ctrl.downloadDoc,
);

export default router;
