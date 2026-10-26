import { Router } from 'express';
import * as ctrl from './pr-prompt-template.controller';
import { requirePermission } from '../../middleware/permission';
import { validate } from '../../middleware/validate';
import { createPromptSchema, updatePromptSchema, promptIdParamSchema } from './pr-prompt-template.schema';

// Mounted at /api/pr/prompt-templates. Prompts configure AI test types, so they reuse pr_test_types.
const router = Router();
const M = 'pr_test_types';

router.get('/', requirePermission(M, 'view'), ctrl.listPrompts);
router.post('/', requirePermission(M, 'create'), validate(createPromptSchema), ctrl.createPrompt);
router.put('/:id', requirePermission(M, 'edit'), validate(promptIdParamSchema, 'params'), validate(updatePromptSchema), ctrl.updatePrompt);
router.delete('/:id', requirePermission(M, 'delete'), validate(promptIdParamSchema, 'params'), ctrl.deletePrompt);

export default router;
