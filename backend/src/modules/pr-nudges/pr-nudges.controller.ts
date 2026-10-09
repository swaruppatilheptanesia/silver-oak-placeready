import { NextFunction, Request, Response } from 'express';
import * as service from './pr-nudges.service';
import { BusinessRuleError } from '../../shared/errors';
import type { AudienceInput, SendNudgeInput, QueryNudgesInput } from './pr-nudges.schema';

function bearer(req: Request): string {
  return (req.headers.authorization ?? '').replace(/^Bearer\s+/i, '');
}
function param(req: Request, key: string) {
  const v = req.params[key];
  return Array.isArray(v) ? v[0] : v;
}
function requireStudentId(req: Request): string {
  const studentId = req.user!.student_id;
  if (!studentId) throw new BusinessRuleError('No student profile for this account', 'PR_STUDENT_PROFILE_MISSING');
  return studentId;
}

export async function audience(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await service.getAudience(req.user!.tenant_id, bearer(req), req.validated!.query as AudienceInput));
  } catch (err) {
    next(err);
  }
}

export async function send(req: Request, res: Response, next: NextFunction) {
  try {
    res.status(201).json(await service.sendNudge(req.user!.tenant_id, req.user!.id, bearer(req), req.validated!.body as SendNudgeInput));
  } catch (err) {
    next(err);
  }
}

export async function drives(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await service.listDrives(bearer(req)));
  } catch (err) {
    next(err);
  }
}

export async function listSent(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await service.listSent(req.user!.tenant_id, req.validated!.query as QueryNudgesInput));
  } catch (err) {
    next(err);
  }
}

export async function mine(req: Request, res: Response, next: NextFunction) {
  try {
    const studentId = requireStudentId(req);
    res.json(await service.getMyNudges(req.user!.tenant_id, studentId));
  } catch (err) {
    next(err);
  }
}

export async function markRead(req: Request, res: Response, next: NextFunction) {
  try {
    const studentId = requireStudentId(req);
    res.json(await service.markMyNudgeRead(req.user!.tenant_id, studentId, param(req, 'id')!));
  } catch (err) {
    next(err);
  }
}
