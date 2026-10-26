import { NextFunction, Request, Response } from 'express';
import * as service from './pr-prompt-template.service';

function param(req: Request, key: string) {
  const v = req.params[key];
  return Array.isArray(v) ? v[0] : v;
}

const actor = (req: Request) => ({ id: req.user!.id, name: req.user!.name ?? null, role: req.user!.role });

export async function listPrompts(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await service.listPrompts(req.user!.tenant_id, actor(req)));
  } catch (err) {
    next(err);
  }
}

export async function createPrompt(req: Request, res: Response, next: NextFunction) {
  try {
    res.status(201).json(await service.createPrompt(req.user!.tenant_id, actor(req), req.validated!.body as any));
  } catch (err) {
    next(err);
  }
}

export async function updatePrompt(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await service.updatePrompt(param(req, 'id')!, req.user!.tenant_id, actor(req), req.validated!.body as any));
  } catch (err) {
    next(err);
  }
}

export async function deletePrompt(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await service.deletePrompt(param(req, 'id')!, req.user!.tenant_id, actor(req)));
  } catch (err) {
    next(err);
  }
}
