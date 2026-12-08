import { NextFunction, Request, Response } from 'express';
import multer from 'multer';
import fs from 'fs';
import path from 'path';
import { randomUUID } from 'crypto';
import * as service from './pr-mock-interview.service';
import { BusinessRuleError, ValidationError } from '../../shared/errors';
import { env } from '../../config/env';
import { resolveUserScope } from '../../shared/utils/user-scope';
import { answerMetaSchema, videoMetaSchema } from './pr-mock-interview.schema';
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
const MEDIA_EXTS = new Set(Object.values(EXT_BY_MIME));
/** Base mime without parameters (`video/webm;codecs=vp9` → `video/webm`). */
const baseMime = (m: string) => m.split(';')[0].trim().toLowerCase();
/** Some clients (older app builds, browsers) send `application/octet-stream`; trust a known media extension then. */
function isMediaUpload(file: Express.Multer.File): boolean {
  const mime = baseMime(file.mimetype);
  if (mime.startsWith('video/') || mime.startsWith('audio/')) return true;
  return mime === 'application/octet-stream' && MEDIA_EXTS.has(path.extname(file.originalname).toLowerCase());
}
const AUDIO_EXTS = new Set(['.mp3', '.m4a', '.aac', '.wav', '.weba']);
function mediaKindOf(file: Express.Multer.File): 'audio' | 'video' {
  const mime = baseMime(file.mimetype);
  if (mime.startsWith('audio/')) return 'audio';
  if (mime.startsWith('video/')) return 'video';
  return AUDIO_EXTS.has(path.extname(file.originalname).toLowerCase()) ? 'audio' : 'video';
}
/** Best-effort delete of an uploaded file we're not going to keep. */
function discard(file?: Express.Multer.File) {
  if (file?.path) fs.promises.unlink(file.path).catch(() => {});
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, env.mediaDir),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname) || EXT_BY_MIME[baseMime(file.mimetype)] || '';
    cb(null, `${randomUUID()}${ext}`);
  },
});
export const uploadMedia = multer({
  storage,
  // A 5-minute 480p phone clip runs ~75–110 MB; 200 MB leaves headroom for the longest allowed answer.
  limits: { fileSize: 200 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (isMediaUpload(file)) cb(null, true);
    else cb(new ValidationError('Only video or audio recordings can be uploaded', [{ field: 'file', message: `Unsupported file type ${file.mimetype}`, code: 'PR_MOCK_FILE_TYPE' }]));
  },
}).single('file');

/** The whole interview as one continuous video — N questions × a few minutes, so a much higher cap. */
export const uploadVideo = multer({
  storage,
  limits: { fileSize: 600 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (isMediaUpload(file)) cb(null, true);
    else cb(new ValidationError('Only video or audio recordings can be uploaded', [{ field: 'file', message: `Unsupported file type ${file.mimetype}`, code: 'PR_MOCK_FILE_TYPE' }]));
  },
}).single('file');

// ---------------------------------------------------------------------------
// Staff handlers
// ---------------------------------------------------------------------------
export async function list(req: Request, res: Response, next: NextFunction) {
  try {
    const type = req.query.type === 'practice' || req.query.type === 'communication' ? req.query.type : undefined;
    res.json({ data: await service.listInterviews(req.user!.tenant_id, type) });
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
    res.json(await service.listSessions(req.user!.tenant_id, bearer(req), param(req, 'id'), resolveUserScope(req.user!)));
  } catch (err) {
    next(err);
  }
}

export async function session(req: Request, res: Response, next: NextFunction) {
  try {
    await service.assertSessionInScope(req.user!.tenant_id, param(req, 'sid'), resolveUserScope(req.user!));
    res.json(await service.getSession(req.user!.tenant_id, bearer(req), param(req, 'sid')));
  } catch (err) {
    next(err);
  }
}

/** GET /pr/mock-interviews/review-queue?status=submitted|reviewed|all — sessions across interviews. */
export async function reviewQueue(req: Request, res: Response, next: NextFunction) {
  try {
    const raw = String(req.query.status ?? 'submitted');
    const status = raw === 'reviewed' || raw === 'all' ? raw : 'submitted';
    res.json(await service.listReviewQueue(req.user!.tenant_id, resolveUserScope(req.user!), status));
  } catch (err) {
    next(err);
  }
}

export async function addComment(req: Request, res: Response, next: NextFunction) {
  try {
    await service.assertSessionInScope(req.user!.tenant_id, param(req, 'sid'), resolveUserScope(req.user!));
    res.status(201).json(await service.addComment(req.user!.tenant_id, req.user!.id, authorLabel(req), param(req, 'sid'), req.validated!.body as CommentInput));
  } catch (err) {
    next(err);
  }
}

export async function deleteComment(req: Request, res: Response, next: NextFunction) {
  try {
    await service.assertSessionInScope(req.user!.tenant_id, param(req, 'sid'), resolveUserScope(req.user!));
    res.json(await service.deleteComment(req.user!.tenant_id, param(req, 'sid'), param(req, 'cid')));
  } catch (err) {
    next(err);
  }
}

export async function review(req: Request, res: Response, next: NextFunction) {
  try {
    await service.assertSessionInScope(req.user!.tenant_id, param(req, 'sid'), resolveUserScope(req.user!));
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
    res.status(201).json(await service.startSession(req.user!.tenant_id, studentId, param(req, 'id'), {
        // SR 54: { retake: true } starts a new attempt of a drive-stage communication test.
        retake: (req.body as { retake?: unknown } | undefined)?.retake === true,
      }));
  } catch (err) {
    next(err);
  }
}

export async function answer(req: Request, res: Response, next: NextFunction) {
  try {
    const parsed = answerMetaSchema.safeParse(req.body);
    if (!parsed.success) {
      discard(req.file);
      return next(new ValidationError('Invalid answer metadata', [{ message: 'question_id is required', code: 'PR_MOCK_ANSWER_INVALID' }]));
    }
    if (!req.file) return next(new ValidationError('A recording file is required', [{ message: 'file is required', code: 'PR_MOCK_FILE_REQUIRED' }]));
    const studentId = requireStudentId(req);
    const media_url = `/api/pr/media/${req.file.filename}`;
    const media_kind = mediaKindOf(req.file);
    res.status(201).json(
      await service.saveAnswer(req.user!.tenant_id, studentId, param(req, 'sid'), {
        question_id: parsed.data.question_id,
        media_url,
        media_kind,
        duration_sec: parsed.data.duration_sec,
      }),
    );
  } catch (err) {
    discard(req.file); // session locked / not found / wrong question — don't keep the orphan file
    next(err);
  }
}

/** POST /sessions/:sid/video — the single continuous recording + where each question starts. */
export async function video(req: Request, res: Response, next: NextFunction) {
  try {
    const parsed = videoMetaSchema.safeParse(req.body);
    if (!parsed.success) {
      discard(req.file);
      return next(new ValidationError('Invalid video metadata', [{ message: 'duration_sec and segments are required', code: 'PR_MOCK_VIDEO_INVALID' }]));
    }
    if (!req.file) return next(new ValidationError('A recording file is required', [{ message: 'file is required', code: 'PR_MOCK_FILE_REQUIRED' }]));
    const studentId = requireStudentId(req);
    res.status(201).json(
      await service.saveSessionVideo(req.user!.tenant_id, studentId, param(req, 'sid'), {
        ...parsed.data,
        media_url: `/api/pr/media/${req.file.filename}`,
        media_kind: mediaKindOf(req.file),
      }),
    );
  } catch (err) {
    discard(req.file); // locked / not found / bad segments — don't keep the orphan file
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
