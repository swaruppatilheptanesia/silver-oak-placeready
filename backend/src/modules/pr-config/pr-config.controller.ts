import { NextFunction, Request, Response } from 'express';
import * as service from './pr-config.service';
import type { UpdateConfigInput } from './pr-config.schema';

function actor(req: Request) {
  return { id: req.user!.id, email: req.user!.email, role: req.user!.role };
}

export async function get(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await service.getConfig(req.user!.tenant_id));
  } catch (err) {
    next(err);
  }
}

export async function update(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await service.updateConfig(req.user!.tenant_id, actor(req), req.validated!.body as UpdateConfigInput));
  } catch (err) {
    next(err);
  }
}
