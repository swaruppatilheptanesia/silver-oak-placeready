import { NextFunction, Request, Response } from 'express';
import * as service from './pr-ai-approvals.service';
import type { StaffActor } from '../pr-drives/pr-drive.service';

const actor = (req: Request): StaffActor => ({ id: req.user!.id, name: req.user!.name, email: req.user!.email, role: req.user!.role });

export async function list(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await service.listAiApprovals(req.user!.tenant_id, req.validated!.query as any));
  } catch (err) {
    next(err);
  }
}
export async function approve(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await service.approveAiRounds(req.user!.tenant_id, actor(req), req.validated!.body as any));
  } catch (err) {
    next(err);
  }
}
export async function revoke(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await service.revokeAiRound(req.user!.tenant_id, actor(req), req.validated!.body as any));
  } catch (err) {
    next(err);
  }
}
