import { NextFunction, Request, Response } from 'express';
import * as service from './pr-reports.service';
import type { EmployabilityReportQuery } from './pr-reports.schema';

function actor(req: Request) {
  return { id: req.user!.id, email: req.user!.email, role: req.user!.role };
}

export async function filters(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await service.getReportFilters(req.user!.tenant_id));
  } catch (err) {
    next(err);
  }
}

export async function employability(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await service.buildEmployabilityReport(req.user!.tenant_id, actor(req), req.validated!.query as EmployabilityReportQuery));
  } catch (err) {
    next(err);
  }
}
