import { Router } from 'express';
import * as ctrl from './pr-question-bank.controller';
import { requirePermission } from '../../middleware/permission';
import { validate } from '../../middleware/validate';
import {
  createBankSchema,
  updateBankSchema,
  queryBanksSchema,
  createQuestionSchema,
  updateQuestionSchema,
  bulkImportSchema,
  copyQuestionsSchema,
  mandatoryOrderSchema,
  bankIdParamSchema,
  questionIdParamSchema,
  codeRunSchema,
} from './pr-question-bank.schema';

// Mounted at /api/pr — owns /question-types, /question-banks(/:id[/questions|/bulk-import]) and /questions/:questionId.
const router = Router();

// Read-only question-type catalog (reference data).
router.get('/question-types', requirePermission('pr_question_banks', 'view'), ctrl.questionTypes);

// SR 17 — code runner: languages the runner can execute, and a staff run (fill expected outputs).
router.get('/code-languages', requirePermission('pr_question_banks', 'view'), ctrl.codeLanguages);
router.post('/code-run', requirePermission('pr_question_banks', 'create'), validate(codeRunSchema), ctrl.codeRun);

// Banks
router.get('/question-banks', requirePermission('pr_question_banks', 'view'), validate(queryBanksSchema, 'query'), ctrl.listBanks);
router.post('/question-banks', requirePermission('pr_question_banks', 'create'), validate(createBankSchema), ctrl.createBank);
router.get('/question-banks/:id', requirePermission('pr_question_banks', 'view'), validate(bankIdParamSchema, 'params'), ctrl.getBank);
router.put(
  '/question-banks/:id',
  requirePermission('pr_question_banks', 'edit'),
  validate(bankIdParamSchema, 'params'),
  validate(updateBankSchema),
  ctrl.updateBank,
);
router.delete(
  '/question-banks/:id',
  requirePermission('pr_question_banks', 'delete'),
  validate(bankIdParamSchema, 'params'),
  ctrl.deleteBank,
);

// Questions within a bank
router.get(
  '/question-banks/:id/questions',
  requirePermission('pr_question_banks', 'view'),
  validate(bankIdParamSchema, 'params'),
  ctrl.listQuestions,
);
router.post(
  '/question-banks/:id/questions',
  requirePermission('pr_question_banks', 'create'),
  validate(bankIdParamSchema, 'params'),
  validate(createQuestionSchema),
  ctrl.addQuestion,
);
router.post(
  '/question-banks/:id/bulk-import',
  requirePermission('pr_question_banks', 'create'),
  validate(bankIdParamSchema, 'params'),
  validate(bulkImportSchema),
  ctrl.bulkImport,
);
router.post(
  '/question-banks/:id/copy-questions',
  requirePermission('pr_question_banks', 'create'),
  validate(bankIdParamSchema, 'params'),
  validate(copyQuestionsSchema),
  ctrl.copyQuestions,
);
router.put(
  '/question-banks/:id/mandatory-order',
  requirePermission('pr_question_banks', 'edit'),
  validate(bankIdParamSchema, 'params'),
  validate(mandatoryOrderSchema),
  ctrl.reorderMandatory,
);
router.put(
  '/questions/:questionId',
  requirePermission('pr_question_banks', 'edit'),
  validate(questionIdParamSchema, 'params'),
  validate(updateQuestionSchema),
  ctrl.updateQuestion,
);
router.delete(
  '/questions/:questionId',
  requirePermission('pr_question_banks', 'delete'),
  validate(questionIdParamSchema, 'params'),
  ctrl.deleteQuestion,
);

export default router;
