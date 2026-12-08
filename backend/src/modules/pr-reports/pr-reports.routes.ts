import { Router } from 'express';
import * as ctrl from './pr-reports.controller';
import { requirePermission } from '../../middleware/permission';
import { requireRole } from '../../middleware/role';
import { validate } from '../../middleware/validate';
import {
  aiSummaryJobParamSchema,
  aiSummaryJobSchema,
  aiSummaryStatusQuerySchema,
  employabilityPdfQuerySchema,
  employabilityReportQuerySchema,
  practicePdfQuerySchema,
  practiceReportQuerySchema,
  reportStudentParamSchema,
} from './pr-reports.schema';

const router = Router();

// Same staff list as the readiness dashboards; the export flag decides who can actually pull a report
// (management has pr_readiness:view only → 403 here). Faculty see only their assigned students.
const staff = requireRole('tpo_admin', 'tpo_employee', 'faculty_coordinator', 'management', 'super_admin');
const canExport = requirePermission('pr_readiness', 'export');
const canView = requirePermission('pr_readiness', 'view');

// Drive (employability) report — SR 18/37/38/42
router.get('/employability/filters', staff, canExport, ctrl.filters);
router.get('/employability/drive-options', staff, canExport, ctrl.driveOptions);
router.get('/employability', staff, canExport, validate(employabilityReportQuerySchema, 'query'), ctrl.employability);
router.get('/employability/pdf', staff, canExport, validate(employabilityPdfQuerySchema, 'query'), ctrl.employabilityPdf);

// Practice report — SR 44
router.get('/practice', staff, canExport, validate(practiceReportQuerySchema, 'query'), ctrl.practice);
router.get('/practice/pdf', staff, canExport, validate(practicePdfQuerySchema, 'query'), ctrl.practicePdf);

// Student History — SR 43 (view on screen needs view; the PDF is an export)
router.get('/students/:studentId/history', staff, canView, validate(reportStudentParamSchema, 'params'), ctrl.studentHistory);
router.get('/students/:studentId/history/pdf', staff, canExport, validate(reportStudentParamSchema, 'params'), ctrl.studentHistoryPdf);

// AI summaries — SR 37 (generated on demand, cached)
router.get('/ai-summaries/status', staff, canExport, validate(aiSummaryStatusQuerySchema, 'query'), ctrl.aiSummaryStatus);
router.post('/ai-summaries', staff, canExport, validate(aiSummaryJobSchema), ctrl.startAiSummaries);
router.get('/ai-summaries/jobs/:jobId', staff, canExport, validate(aiSummaryJobParamSchema, 'params'), ctrl.aiSummaryJob);

export default router;
