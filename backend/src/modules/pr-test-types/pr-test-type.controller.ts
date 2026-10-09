import { NextFunction, Request, Response } from 'express';
import multer from 'multer';
import fs from 'fs';
import { randomUUID } from 'crypto';
import { env } from '../../config/env';
import { BusinessRuleError } from '../../shared/errors';
import * as service from './pr-test-type.service';

function param(req: Request, key: string) {
  const v = req.params[key];
  return Array.isArray(v) ? v[0] : v;
}

export async function list(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await service.listTestTypes(req.user!.tenant_id, req.validated!.query as any));
  } catch (err) {
    next(err);
  }
}

export async function create(req: Request, res: Response, next: NextFunction) {
  try {
    res.status(201).json(await service.createTestType(req.user!.tenant_id, req.user!.id, req.validated!.body as any));
  } catch (err) {
    next(err);
  }
}

export async function update(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await service.updateTestType(param(req, 'id')!, req.user!.tenant_id, req.validated!.body as any));
  } catch (err) {
    next(err);
  }
}

export async function setActive(req: Request, res: Response, next: NextFunction) {
  try {
    const body = req.validated!.body as { is_active: boolean };
    res.json(await service.setTestTypeActive(param(req, 'id')!, req.user!.tenant_id, body.is_active));
  } catch (err) {
    next(err);
  }
}

export async function remove(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await service.deleteTestType(param(req, 'id')!, req.user!.tenant_id));
  } catch (err) {
    next(err);
  }
}

// --- AI reference PDF upload (mirrors the pr-mock-interviews multer pattern) ----------------
fs.mkdirSync(env.aiDocsDir, { recursive: true });
const docStorage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, env.aiDocsDir),
  filename: (_req, _file, cb) => cb(null, `${randomUUID()}.pdf`),
});
export const uploadAiDoc = multer({
  storage: docStorage,
  limits: { fileSize: 20 * 1024 * 1024 }, // 20 MB
  fileFilter: (_req, file, cb) => {
    if (file.mimetype === 'application/pdf') cb(null, true);
    else cb(new Error('Only PDF uploads are allowed'));
  },
}).single('file');

export async function addDoc(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.file) throw new BusinessRuleError('A PDF file is required (field "file")', 'PR_AI_DOC_FILE_REQUIRED');
    res.status(201).json(await service.addTestTypeDoc(param(req, 'id')!, req.user!.tenant_id, req.file));
  } catch (err) {
    next(err);
  }
}

export async function removeDoc(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await service.deleteTestTypeDoc(param(req, 'id')!, param(req, 'docId')!, req.user!.tenant_id));
  } catch (err) {
    next(err);
  }
}

export async function downloadDoc(req: Request, res: Response, next: NextFunction) {
  try {
    const { filePath, name } = await service.getTestTypeDocFile(
      param(req, 'id')!,
      param(req, 'docId')!,
      req.user!.tenant_id,
    );
    res.download(filePath, name);
  } catch (err) {
    next(err);
  }
}
