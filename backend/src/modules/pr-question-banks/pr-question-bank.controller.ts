import { NextFunction, Request, Response } from 'express';
import * as service from './pr-question-bank.service';

function param(req: Request, key: string) {
  const v = req.params[key];
  return Array.isArray(v) ? v[0] : v;
}

export async function questionTypes(_req: Request, res: Response, next: NextFunction) {
  try {
    res.json(service.getQuestionTypeCatalog());
  } catch (err) {
    next(err);
  }
}

export async function codeLanguages(_req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await service.codeLanguages());
  } catch (err) {
    next(err);
  }
}

export async function codeRun(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await service.runCodeForStaff(req.user!.id, req.validated!.body as any));
  } catch (err) {
    next(err);
  }
}

export async function listBanks(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await service.listBanks(req.user!.tenant_id, req.validated!.query as any));
  } catch (err) {
    next(err);
  }
}

export async function createBank(req: Request, res: Response, next: NextFunction) {
  try {
    res.status(201).json(await service.createBank(req.user!.tenant_id, req.user!.id, req.validated!.body as any));
  } catch (err) {
    next(err);
  }
}

export async function getBank(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await service.getBank(param(req, 'id')!, req.user!.tenant_id));
  } catch (err) {
    next(err);
  }
}

export async function updateBank(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await service.updateBank(param(req, 'id')!, req.user!.tenant_id, req.validated!.body as any));
  } catch (err) {
    next(err);
  }
}

export async function deleteBank(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await service.deleteBank(param(req, 'id')!, req.user!.tenant_id));
  } catch (err) {
    next(err);
  }
}

export async function listQuestions(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await service.listQuestions(param(req, 'id')!, req.user!.tenant_id));
  } catch (err) {
    next(err);
  }
}

export async function addQuestion(req: Request, res: Response, next: NextFunction) {
  try {
    res.status(201).json(await service.addQuestion(param(req, 'id')!, req.user!.tenant_id, req.validated!.body as any));
  } catch (err) {
    next(err);
  }
}

export async function updateQuestion(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await service.updateQuestion(param(req, 'questionId')!, req.user!.tenant_id, req.validated!.body as any));
  } catch (err) {
    next(err);
  }
}

export async function deleteQuestion(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await service.deleteQuestion(param(req, 'questionId')!, req.user!.tenant_id));
  } catch (err) {
    next(err);
  }
}

export async function bulkImport(req: Request, res: Response, next: NextFunction) {
  try {
    res.status(201).json(await service.bulkImport(param(req, 'id')!, req.user!.tenant_id, req.validated!.body as any));
  } catch (err) {
    next(err);
  }
}

export async function copyQuestions(req: Request, res: Response, next: NextFunction) {
  try {
    res.status(201).json(await service.copyQuestions(param(req, 'id')!, req.user!.tenant_id, req.validated!.body as any));
  } catch (err) {
    next(err);
  }
}

export async function reorderMandatory(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await service.reorderMandatory(param(req, 'id')!, req.user!.tenant_id, req.validated!.body as any));
  } catch (err) {
    next(err);
  }
}
