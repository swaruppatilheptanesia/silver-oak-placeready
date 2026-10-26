import { NextFunction, Request, Response } from 'express';
import * as service from './pr-readiness.service';
import { BusinessRuleError } from '../../shared/errors';
import { resolveUserScope } from '../../shared/utils/user-scope';
import type { QueryReadinessStudentsInput } from './pr-readiness.schema';

function param(req: Request, key: string) {
  const v = req.params[key];
  return Array.isArray(v) ? v[0] : v;
}

/** The calling student's own Student.id (set by `authenticate`), or a 422 when the account has none. */
function requireStudentId(req: Request): string {
  const studentId = req.user!.student_id;
  if (!studentId) throw new BusinessRuleError('No student profile for this account', 'PR_STUDENT_PROFILE_MISSING');
  return studentId;
}

export async function overview(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await service.getOverview(req.user!.tenant_id, resolveUserScope(req.user!)));
  } catch (err) {
    next(err);
  }
}

export async function students(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await service.getStudents(req.user!.tenant_id, req.validated!.query as QueryReadinessStudentsInput, resolveUserScope(req.user!)));
  } catch (err) {
    next(err);
  }
}

/** GET /pr/readiness/mine — the current student's own readiness. */
export async function mine(req: Request, res: Response, next: NextFunction) {
  try {
    const studentId = requireStudentId(req);
    res.json(await service.getMyReadiness(req.user!.tenant_id, studentId));
  } catch (err) {
    next(err);
  }
}

export async function student(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await service.getStudent(req.user!.tenant_id, param(req, 'studentId')!, resolveUserScope(req.user!)));
  } catch (err) {
    next(err);
  }
}
