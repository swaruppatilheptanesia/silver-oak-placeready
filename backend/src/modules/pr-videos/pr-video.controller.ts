import { NextFunction, Request, Response } from 'express';
import * as service from './pr-video.service';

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
