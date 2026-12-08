import { NextFunction, Request, Response } from 'express';
import * as service from './pr-video.service';
import { BusinessRuleError } from '../../shared/errors';
import type { VideoProgressInput } from './pr-video.schema';

function param(req: Request, key: string) {
  const v = req.params[key];
  return Array.isArray(v) ? v[0] : v;
}

const tid = (req: Request) => req.user!.tenant_id;

export async function listCategories(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await service.listCategories(tid(req)));
  } catch (err) {
    next(err);
  }
}
export async function createCategory(req: Request, res: Response, next: NextFunction) {
  try {
    res.status(201).json(await service.createCategory(tid(req), req.validated!.body as any));
  } catch (err) {
    next(err);
  }
}
export async function updateCategory(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await service.updateCategory(param(req, 'categoryId')!, tid(req), req.validated!.body as any));
  } catch (err) {
    next(err);
  }
}
export async function deleteCategory(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await service.deleteCategory(param(req, 'categoryId')!, tid(req)));
  } catch (err) {
    next(err);
  }
}

export async function listCompanies(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await service.listCompanies(tid(req)));
  } catch (err) {
    next(err);
  }
}
export async function createCompany(req: Request, res: Response, next: NextFunction) {
  try {
    res.status(201).json(await service.createCompany(tid(req), req.validated!.body as any));
  } catch (err) {
    next(err);
  }
}
export async function updateCompany(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await service.updateCompany(param(req, 'companyId')!, tid(req), req.validated!.body as any));
  } catch (err) {
    next(err);
  }
}
export async function deleteCompany(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await service.deleteCompany(param(req, 'companyId')!, tid(req)));
  } catch (err) {
    next(err);
  }
}

export async function createSubCategory(req: Request, res: Response, next: NextFunction) {
  try {
    res.status(201).json(await service.createSubCategory(tid(req), req.validated!.body as any));
  } catch (err) {
    next(err);
  }
}
export async function updateSubCategory(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await service.updateSubCategory(param(req, 'subCategoryId')!, tid(req), req.validated!.body as any));
  } catch (err) {
    next(err);
  }
}
export async function deleteSubCategory(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await service.deleteSubCategory(param(req, 'subCategoryId')!, tid(req)));
  } catch (err) {
    next(err);
  }
}

export async function listVideos(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await service.listVideos(tid(req), req.validated!.query as any));
  } catch (err) {
    next(err);
  }
}
export async function createVideo(req: Request, res: Response, next: NextFunction) {
  try {
    res.status(201).json(await service.createVideo(tid(req), req.user!.id, req.validated!.body as any));
  } catch (err) {
    next(err);
  }
}
export async function updateVideo(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await service.updateVideo(param(req, 'videoId')!, tid(req), req.validated!.body as any));
  } catch (err) {
    next(err);
  }
}
export async function deleteVideo(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await service.deleteVideo(param(req, 'videoId')!, tid(req)));
  } catch (err) {
    next(err);
  }
}

/** POST /pr/videos/:videoId/progress — the calling student's viewing progress. */
export async function recordProgress(req: Request, res: Response, next: NextFunction) {
  try {
    const studentId = req.user!.student_id;
    if (!studentId) throw new BusinessRuleError('No student profile for this account', 'PR_STUDENT_PROFILE_MISSING');
    res.json(await service.recordVideoProgress(tid(req), studentId, param(req, 'videoId')!, req.validated!.body as VideoProgressInput));
  } catch (err) {
    next(err);
  }
}
