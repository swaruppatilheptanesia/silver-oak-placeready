import { NextFunction, Request, Response } from 'express';
import * as service from './pr-skill.service';

function param(req: Request, key: string) {
  const v = req.params[key];
  return Array.isArray(v) ? v[0] : v;
}

export async function listSkills(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await service.listSkills(req.user!.tenant_id));
  } catch (err) {
    next(err);
  }
}

export async function createSkill(req: Request, res: Response, next: NextFunction) {
  try {
    res.status(201).json(await service.createSkill(req.user!.tenant_id, req.validated!.body as any));
  } catch (err) {
    next(err);
  }
}

export async function updateSkill(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await service.updateSkill(param(req, 'id')!, req.user!.tenant_id, req.validated!.body as any));
  } catch (err) {
    next(err);
  }
}

export async function deleteSkill(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await service.deleteSkill(param(req, 'id')!, req.user!.tenant_id));
  } catch (err) {
    next(err);
  }
}
