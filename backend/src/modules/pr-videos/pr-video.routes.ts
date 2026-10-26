import { Router } from 'express';
import * as ctrl from './pr-video.controller';
import { requirePermission } from '../../middleware/permission';
import { requireRole } from '../../middleware/role';
import { validate } from '../../middleware/validate';
import {
  createCategorySchema,
  updateCategorySchema,
  createSubCategorySchema,
  updateSubCategorySchema,
  createVideoSchema,
  updateVideoSchema,
  queryVideosSchema,
  categoryIdParamSchema,
  subCategoryIdParamSchema,
  videoIdParamSchema,
  videoProgressSchema,
} from './pr-video.schema';

const M = 'pr_practice_videos';
const router = Router();

// Categories
router.get('/categories', requirePermission(M, 'view'), ctrl.listCategories);
router.post('/categories', requirePermission(M, 'create'), validate(createCategorySchema), ctrl.createCategory);
router.put(
  '/categories/:categoryId',
  requirePermission(M, 'edit'),
  validate(categoryIdParamSchema, 'params'),
  validate(updateCategorySchema),
  ctrl.updateCategory,
);
router.delete(
  '/categories/:categoryId',
  requirePermission(M, 'delete'),
  validate(categoryIdParamSchema, 'params'),
  ctrl.deleteCategory,
);

// Sub-categories
router.post('/subcategories', requirePermission(M, 'create'), validate(createSubCategorySchema), ctrl.createSubCategory);
router.put(
  '/subcategories/:subCategoryId',
  requirePermission(M, 'edit'),
  validate(subCategoryIdParamSchema, 'params'),
  validate(updateSubCategorySchema),
  ctrl.updateSubCategory,
);
router.delete(
  '/subcategories/:subCategoryId',
  requirePermission(M, 'delete'),
  validate(subCategoryIdParamSchema, 'params'),
  ctrl.deleteSubCategory,
);

// Videos
router.get('/', requirePermission(M, 'view'), validate(queryVideosSchema, 'query'), ctrl.listVideos);
router.post('/', requirePermission(M, 'create'), validate(createVideoSchema), ctrl.createVideo);
router.post(
  '/:videoId/progress',
  requireRole('student'),
  requirePermission(M, 'view'),
  validate(videoIdParamSchema, 'params'),
  validate(videoProgressSchema),
  ctrl.recordProgress,
);
router.put('/:videoId', requirePermission(M, 'edit'), validate(videoIdParamSchema, 'params'), validate(updateVideoSchema), ctrl.updateVideo);
router.delete('/:videoId', requirePermission(M, 'delete'), validate(videoIdParamSchema, 'params'), ctrl.deleteVideo);

export default router;
