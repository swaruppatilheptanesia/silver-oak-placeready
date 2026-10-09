import { NextFunction, Request, Response } from 'express';
import * as service from './pr-admin.service';
import { BusinessRuleError } from '../../shared/errors';
import type { QueryUsersInput, QueryAuditInput, QueryDeletionInput, CreateDeletionInput, ReviewDeletionInput } from './pr-admin.schema';

function param(req: Request, key: string): string {
  const v = req.params[key];
  return (Array.isArray(v) ? v[0] : v) as string;
}
function actor(req: Request) {
  return { id: req.user!.id, email: req.user!.email, role: req.user!.role };
}
function requireStudentId(req: Request): string {
  const studentId = req.user!.student_id;
  if (!studentId) throw new BusinessRuleError('No student profile for this account', 'PR_STUDENT_PROFILE_MISSING');
  return studentId;
}

export async function users(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await service.listUsers(req.user!.tenant_id, req.validated!.query as QueryUsersInput));
  } catch (err) {
    next(err);
  }
}

export async function dashboard(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await service.getDashboard(req.user!.tenant_id));
  } catch (err) {
    next(err);
  }
}

export async function audit(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await service.getAudit(req.user!.tenant_id, req.validated!.query as QueryAuditInput));
  } catch (err) {
    next(err);
  }
}

export async function createDeletion(req: Request, res: Response, next: NextFunction) {
  try {
    const studentId = requireStudentId(req);
    res.status(201).json(await service.createDeletionRequest(req.user!.tenant_id, actor(req), studentId, null, req.validated!.body as CreateDeletionInput));
  } catch (err) {
    next(err);
  }
}

export async function myDeletions(req: Request, res: Response, next: NextFunction) {
  try {
    const studentId = requireStudentId(req);
    res.json(await service.myDeletionRequests(req.user!.tenant_id, studentId));
  } catch (err) {
    next(err);
  }
}

export async function listDeletions(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await service.listDeletionRequests(req.user!.tenant_id, req.validated!.query as QueryDeletionInput));
  } catch (err) {
    next(err);
  }
}

export async function approveDeletion(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await service.approveDeletion(req.user!.tenant_id, actor(req), req.user!.email, param(req, 'id'), req.validated!.body as ReviewDeletionInput));
  } catch (err) {
    next(err);
  }
}

export async function rejectDeletion(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await service.rejectDeletion(req.user!.tenant_id, actor(req), req.user!.email, param(req, 'id'), req.validated!.body as ReviewDeletionInput));
  } catch (err) {
    next(err);
  }
}

export async function executeDeletion(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await service.executeDeletion(req.user!.tenant_id, actor(req), param(req, 'id')));
  } catch (err) {
    next(err);
  }
}
