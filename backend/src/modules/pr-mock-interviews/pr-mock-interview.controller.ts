import { NextFunction, Request, Response } from 'express';
import multer from 'multer';
import path from 'path';
import { randomUUID } from 'crypto';
import * as service from './pr-mock-interview.service';
import { BusinessRuleError, ValidationError } from '../../shared/errors';
import { env } from '../../config/env';
import { answerMetaSchema } from './pr-mock-interview.schema';
import type { CreateInterviewInput, UpdateInterviewInput, CommentInput, ReviewInput } from './pr-mock-interview.schema';

function bearer(req: Request): string {
  return (req.headers.authorization ?? '').replace(/^Bearer\s+/i, '');
}
function param(req: Request, key: string): string {
  const v = req.params[key];
  return (Array.isArray(v) ? v[0] : v) as string;
}
/** Staff display label. */
function authorLabel(req: Request): string {
  return req.user?.name ?? req.user?.email ?? 'Staff';
}
function requireStudentId(req: Request): string {
  const studentId = req.user!.student_id;
  if (!studentId) throw new BusinessRuleError('No student profile for this account', 'PR_STUDENT_PROFILE_MISSING');
  return studentId;
}

// --- Media upload (one recording per answer) -------------------------------
const EXT_BY_MIME: Record<string, string> = {
  'video/mp4': '.mp4',
  'video/quicktime': '.mov',
  'video/webm': '.webm',
  'video/x-matroska': '.mkv',
  'audio/mpeg': '.mp3',
  'audio/mp4': '.m4a',
  'audio/aac': '.aac',
  'audio/wav': '.wav',
  'audio/x-wav': '.wav',
  'audio/webm': '.weba',
};
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, env.mediaDir),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname) || EXT_BY_MIME[file.mimetype] || '';
    cb(null, `${randomUUID()}${ext}`);
  },
});
export const uploadMedia = multer({
  storage,
  limits: { fileSize: 60 * 1024 * 1024 }, // 60 MB
  fileFilter: (_req, file, cb) => {
    if (file.mimetype.startsWith('video/') || file.mimetype.startsWith('audio/')) cb(null, true);
    else cb(new Error('Only video/* or audio/* uploads are allowed'));
  },
}).single('file');

// ---------------------------------------------------------------------------
// Staff handlers
// ---------------------------------------------------------------------------
export async function list(req: Request, res: Response, next: NextFunction) {
  try {
    res.json({ data: await service.listInterviews(req.user!.tenant_id) });
  } catch (err) {
    next(err);
  }
}

export async function create(req: Request, res: Response, next: NextFunction) {
  try {
    res.status(201).json(await service.createInterview(req.user!.tenant_id, req.user!.id, req.validated!.body as CreateInterviewInput));
  } catch (err) {
    next(err);
  }
}

export async function update(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await service.updateInterview(req.user!.tenant_id, param(req, 'id'), req.validated!.body as UpdateInterviewInput));
  } catch (err) {
    next(err);
  }
}

export async function sessions(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await service.listSessions(req.user!.tenant_id, bearer(req), param(req, 'id')));
  } catch (err) {
    next(err);
  }
}

export async function session(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await service.getSession(req.user!.tenant_id, bearer(req), param(req, 'sid')));
  } catch (err) {
    next(err);
  }
}

export async function addComment(req: Request, res: Response, next: NextFunction) {
  try {
    res.status(201).json(await service.addComment(req.user!.tenant_id, req.user!.id, authorLabel(req), param(req, 'sid'), req.validated!.body as CommentInput));
  } catch (err) {
    next(err);
  }
}

export async function deleteComment(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await service.deleteComment(req.user!.tenant_id, param(req, 'sid'), param(req, 'cid')));
  } catch (err) {
    next(err);
  }
}

export async function review(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await service.reviewSession(req.user!.tenant_id, req.user!.id, authorLabel(req), param(req, 'sid'), req.validated!.body as ReviewInput));
  } catch (err) {
    next(err);
  }
}

// ---------------------------------------------------------------------------
// Student handlers
// ---------------------------------------------------------------------------
export async function mine(req: Request, res: Response, next: NextFunction) {
  try {
    const studentId = requireStudentId(req);
    res.json(await service.listMine(req.user!.tenant_id, studentId));
  } catch (err) {
    next(err);
  }
}

export async function start(req: Request, res: Response, next: NextFunction) {
  try {
    const studentId = requireStudentId(req);
    res.status(201).json(await service.startSession(req.user!.tenant_id, studentId, param(req, 'id')));
  } catch (err) {
    next(err);
  }
}

export async function answer(req: Request, res: Response, next: NextFunction) {
  try {
    const parsed = answerMetaSchema.safeParse(req.body);
    if (!parsed.success) return next(new ValidationError('Invalid answer metadata', [{ message: 'question_id is required', code: 'PR_MOCK_ANSWER_INVALID' }]));
    if (!req.file) return next(new ValidationError('A recording file is required', [{ message: 'file is required', code: 'PR_MOCK_FILE_REQUIRED' }]));
    const studentId = requireStudentId(req);
    const media_url = `/api/pr/media/${req.file.filename}`;
    const media_kind = req.file.mimetype.startsWith('audio/') ? 'audio' : 'video';
    res.status(201).json(
      await service.saveAnswer(req.user!.tenant_id, studentId, param(req, 'sid'), {
        question_id: parsed.data.question_id,
        media_url,
        media_kind,
        duration_sec: parsed.data.duration_sec,
      }),
    );
  } catch (err) {
    next(err);
  }
}

export async function submit(req: Request, res: Response, next: NextFunction) {
  try {
    const studentId = requireStudentId(req);
    res.json(await service.submitSession(req.user!.tenant_id, studentId, param(req, 'sid')));
  } catch (err) {
    next(err);
  }
}

export async function mySession(req: Request, res: Response, next: NextFunction) {
  try {
    const studentId = requireStudentId(req);
    res.json(await service.getMySession(req.user!.tenant_id, studentId, param(req, 'sid')));
  } catch (err) {
    next(err);
  }
}
