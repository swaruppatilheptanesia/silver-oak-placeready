import { NextFunction, Request, Response } from 'express';
import { prisma } from '../../config/database';
import { BusinessRuleError, NotFoundError } from '../../shared/errors';
import { writeAudit } from '../../shared/utils/audit';
import { resolveUserScope } from '../../shared/utils/user-scope';
import * as service from './pr-reports.service';
import { buildPracticeReport, practiceCategories } from './practice-report';
import { buildStudentHistory } from './student-history';
import { getJob, startSummaryJob, summaryStatus } from './ai-summary';
import { renderPdf } from './pdf/render';
import { employabilityPdfHtml } from './pdf/employability-pdf';
import { practicePdfHtml } from './pdf/practice-pdf';
import { historyPdfHtml } from './pdf/history-pdf';
import type { AiSummaryJobInput, EmployabilityPdfQuery, EmployabilityReportQuery, PracticePdfQuery, PracticeReportQuery } from './pr-reports.schema';

/** Most individual cards one PDF may hold — beyond this the user narrows the filters. */
const MAX_PDF_CARDS = 500;

function actor(req: Request) {
  return { id: req.user!.id, email: req.user!.email, role: req.user!.role };
}
const tid = (req: Request) => req.user!.tenant_id;
const scopeOf = (req: Request) => resolveUserScope(req.user!);
function param(req: Request, key: string) {
  const v = req.params[key];
  return Array.isArray(v) ? v[0] : v;
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'report';

async function footer(tenantId: string, title: string) {
  const t = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { name: true } });
  return { footerLeft: `${title} · ${t?.name ?? 'PlaceReady'}`, footerRight: 'PlaceReady' };
}

function sendPdf(res: Response, pdf: Buffer, filename: string) {
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.setHeader('Content-Length', String(pdf.length));
  res.end(pdf);
}

export async function filters(req: Request, res: Response, next: NextFunction) {
  try {
    const [base, practice_categories] = await Promise.all([service.getReportFilters(tid(req), scopeOf(req)), practiceCategories(tid(req))]);
    res.json({ ...base, practice_categories });
  } catch (err) {
    next(err);
  }
}

/** GET /employability/drive-options — drives + their academic year / posting type (SR 47/50 cascade). */
export async function driveOptions(req: Request, res: Response, next: NextFunction) {
  try {
    res.json({ data: await service.getDriveOptions(tid(req)) });
  } catch (err) {
    next(err);
  }
}

export async function employability(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await service.buildEmployabilityReport(tid(req), actor(req), req.validated!.query as EmployabilityReportQuery, scopeOf(req)));
  } catch (err) {
    next(err);
  }
}

/** GET /employability/pdf — cohort pages + individual cards (or one student's card). */
export async function employabilityPdf(req: Request, res: Response, next: NextFunction) {
  try {
    const q = req.validated!.query as EmployabilityPdfQuery;
    const report = await service.buildEmployabilityReport(tid(req), actor(req), { ...q, purpose: 'download' }, scopeOf(req));
    const only = q.student_id ? new Set([q.student_id]) : undefined;
    if (only && !report.report_cards.some((c) => c.student_id === q.student_id)) throw new NotFoundError('Student report card', 'PR_REPORT_CARD_NOT_FOUND');
    const mode = only ? 'cards' : q.mode;
    if (mode !== 'cohort' && !only && report.report_cards.length > MAX_PDF_CARDS)
      throw new BusinessRuleError(`This cohort has ${report.report_cards.length} students — narrow the filters to ${MAX_PDF_CARDS} or fewer for a PDF with individual cards (or download the cohort pages only).`, 'PR_REPORT_PDF_TOO_LARGE');
    const pdf = await renderPdf(employabilityPdfHtml(report, mode, only), await footer(tid(req), 'Campus Employability Assessment'));
    const name = only ? report.report_cards.find((c) => c.student_id === q.student_id)!.roll || 'student' : report.meta.drive?.name ?? 'all-drives';
    sendPdf(res, pdf, `employability-${slug(name)}-${mode}.pdf`);
  } catch (err) {
    next(err);
  }
}

export async function practice(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await buildPracticeReport(tid(req), actor(req), req.validated!.query as PracticeReportQuery, scopeOf(req)));
  } catch (err) {
    next(err);
  }
}

export async function practicePdf(req: Request, res: Response, next: NextFunction) {
  try {
    const q = req.validated!.query as PracticePdfQuery;
    const report = await buildPracticeReport(tid(req), actor(req), { ...q, purpose: 'download' }, scopeOf(req));
    sendPdf(res, await renderPdf(practicePdfHtml(report), await footer(tid(req), 'Practice Report')), `practice-report-${slug(report.meta.scope_label)}.pdf`);
  } catch (err) {
    next(err);
  }
}

export async function studentHistory(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await buildStudentHistory(tid(req), param(req, 'studentId')!, scopeOf(req)));
  } catch (err) {
    next(err);
  }
}

export async function studentHistoryPdf(req: Request, res: Response, next: NextFunction) {
  try {
    const studentId = param(req, 'studentId')!;
    const h = await buildStudentHistory(tid(req), studentId, scopeOf(req));
    const pdf = await renderPdf(historyPdfHtml(h), await footer(tid(req), `Student History · ${h.student.name}`));
    try {
      await writeAudit(tid(req), actor(req), { action: 'report.export', target: studentId, target_type: 'student_history', meta: { roll: h.student.roll } });
    } catch {
      /* best-effort */
    }
    sendPdf(res, pdf, `student-history-${slug(h.student.roll || h.student.name)}.pdf`);
  } catch (err) {
    next(err);
  }
}

export async function startAiSummaries(req: Request, res: Response, next: NextFunction) {
  try {
    const { student_ids, force, ...q } = req.validated!.body as AiSummaryJobInput;
    res.status(202).json(await startSummaryJob(tid(req), actor(req), { ...q, purpose: 'preview' }, scopeOf(req), { studentIds: student_ids, force }));
  } catch (err) {
    next(err);
  }
}

export async function aiSummaryJob(req: Request, res: Response, next: NextFunction) {
  try {
    const job = getJob(tid(req), param(req, 'jobId')!);
    if (!job) throw new NotFoundError('AI summary job', 'PR_AI_JOB_NOT_FOUND');
    res.json(job);
  } catch (err) {
    next(err);
  }
}

export async function aiSummaryStatus(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await summaryStatus(tid(req), actor(req), { ...(req.validated!.query as EmployabilityReportQuery), purpose: 'preview' }, scopeOf(req)));
  } catch (err) {
    next(err);
  }
}
