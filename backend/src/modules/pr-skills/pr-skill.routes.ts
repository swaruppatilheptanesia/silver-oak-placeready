import { Router } from 'express';
import * as ctrl from './pr-skill.controller';
import { requirePermission } from '../../middleware/permission';
import { validate } from '../../middleware/validate';
import { createSkillSchema, updateSkillSchema, skillIdParamSchema } from './pr-skill.schema';

// Mounted at /api/pr/skills. Skills are question-bank content, so they reuse the pr_question_banks permission.
const router = Router();
const M = 'pr_question_banks';

router.get('/', requirePermission(M, 'view'), ctrl.listSkills);
router.post('/', requirePermission(M, 'create'), validate(createSkillSchema), ctrl.createSkill);
router.put('/:id', requirePermission(M, 'edit'), validate(skillIdParamSchema, 'params'), validate(updateSkillSchema), ctrl.updateSkill);
router.delete('/:id', requirePermission(M, 'delete'), validate(skillIdParamSchema, 'params'), ctrl.deleteSkill);

export default router;
