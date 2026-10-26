import { NextFunction, Request, Response } from 'express';
import * as service from './pr-drive.service';
import { getMyDriveReport as getMyDriveReportSvc } from './my-drive-report';
import { BusinessRuleError } from '../../shared/errors';

/** Read a route param, tolerating express's `string | string[]` typing. */
function param(req: Request, key: string): string {
  const v = req.params[key];
  return (Array.isArray(v) ? v[0] : v) as string;
}

/** The calling student's own Student.id (set by `authenticate`), or a 422 when the account has none. */
function requireStudentId(req: Request): string {
  const studentId = req.user!.student_id;
  if (!studentId) throw new BusinessRuleError('No student profile for this account', 'PR_STUDENT_PROFILE_MISSING');
  return studentId;
}

/** GET /mine — the calling student's registered drives + their per-stage progress. */
export async function getMyDrives(req: Request, res: Response, next: NextFunction) {
  try {
    const studentId = requireStudentId(req);
    res.json(await service.getMyDrives(req.user!.tenant_id, studentId));
  } catch (err) {
    next(err);
  }
}

/** GET /:id/mine — one drive scoped to the calling student (stages + progress + assessment ids). */
export async function getMyDriveDetail(req: Request, res: Response, next: NextFunction) {
  try {
    const studentId = requireStudentId(req);
    res.json(await service.getMyDriveDetail(param(req, 'id'), req.user!.tenant_id, studentId));
  } catch (err) {
    next(err);
  }
}

/** GET /:id/gd/mine — the calling student's own Group Discussion feedback (read-only). */
export async function getMyGdFeedback(req: Request, res: Response, next: NextFunction) {
  try {
    const studentId = requireStudentId(req);
    res.json(await service.getMyGdFeedback(param(req, 'id'), req.user!.tenant_id, studentId));
  } catch (err) {
    next(err);
  }
}

/** GET /:id/my-report — the calling student's own per-drive report (SR 22). */
export async function getMyDriveReport(req: Request, res: Response, next: NextFunction) {
  try {
    const studentId = requireStudentId(req);
    res.json(await getMyDriveReportSvc(param(req, 'id'), req.user!.tenant_id, studentId));
  } catch (err) {
    next(err);
  }
}

/** GET / — paginated + filterable list of drives. */
export async function listDrives(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await service.listDrives(req.user!.tenant_id, req.validated!.query as any));
  } catch (err) {
    next(err);
  }
}

/** POST / — create (optionally publish) a drive. */
export async function createDrive(req: Request, res: Response, next: NextFunction) {
  try {
    res.status(201).json(await service.createDrive(req.user!.tenant_id, req.user!.id, req.validated!.body as any));
  } catch (err) {
    next(err);
  }
}

/** GET /:id — full drive detail. */
export async function getDrive(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await service.getDrive(param(req, 'id'), req.user!.tenant_id));
  } catch (err) {
    next(err);
  }
}

/** PUT /:id — partial update of basics + optional module-set replacement. */
export async function updateDrive(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await service.updateDrive(param(req, 'id'), req.user!.tenant_id, req.validated!.body as any));
  } catch (err) {
    next(err);
  }
}

/** POST /:id/duplicate — deep-copy a drive as a new Draft. */
export async function duplicateDrive(req: Request, res: Response, next: NextFunction) {
  try {
    res.status(201).json(await service.duplicateDrive(param(req, 'id'), req.user!.tenant_id, req.user!.id));
  } catch (err) {
    next(err);
  }
}

/** POST /:id/close — close a drive. */
export async function closeDrive(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await service.closeDrive(param(req, 'id'), req.user!.tenant_id));
  } catch (err) {
    next(err);
  }
}

/** GET /:id/funnel — ordered funnel stages. */
export async function getFunnel(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await service.getFunnel(param(req, 'id'), req.user!.tenant_id));
  } catch (err) {
    next(err);
  }
}

/** GET /:id/overview — drive detail overview (SOU-merged company/eligibility/CTC + counts). */
export async function getDriveOverview(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await service.getDriveOverview(param(req, 'id'), req.user!.tenant_id));
  } catch (err) {
    next(err);
  }
}

/** GET /:id/students — per-student × per-stage matrix. */
export async function getStudentsMatrix(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await service.getStudentsMatrix(param(req, 'id'), req.user!.tenant_id, req.validated!.query as any));
  } catch (err) {
    next(err);
  }
}

function staffActor(req: Request): service.StaffActor {
  return { id: req.user!.id, name: req.user!.name, email: req.user!.email, role: req.user!.role };
}

/** POST /:id/students/unlock — unlock a stage (or each student's next locked stage) for students. */
export async function unlockStages(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await service.unlockStages(param(req, 'id'), req.user!.tenant_id, staffActor(req), req.validated!.body as any));
  } catch (err) {
    next(err);
  }
}

/** DELETE /:id/students/:studentId/unlock/:stageKey — revoke a stage unlock. */
export async function revokeUnlock(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await service.revokeUnlock(param(req, 'id'), param(req, 'studentId'), param(req, 'stageKey'), req.user!.tenant_id, staffActor(req)));
  } catch (err) {
    next(err);
  }
}

/** POST /:id/students/:studentId/stages/:stageKey/reset-attempts — give the full attempt budget again. */
export async function resetAttempts(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(
      await service.resetAttempts(param(req, 'id'), param(req, 'studentId'), param(req, 'stageKey'), req.user!.tenant_id, staffActor(req), req.validated!.body as any),
    );
  } catch (err) {
    next(err);
  }
}

/** GET /:id/students/:studentId/attempts — per-stage attempt history, unlock, resets, score rule. */
export async function getStudentAttempts(req: Request, res: Response, next: NextFunction) {
  try {
    const data = await service.getStudentAttempts(param(req, 'id'), param(req, 'studentId'), req.user!.tenant_id);
    res.json({ ...data, can_manage_ai: service.canManageAiRounds(req.user!.role) });
  } catch (err) {
    next(err);
  }
}

/** GET /:id/eligibility — eligibility & approvals list. */
export async function getEligibility(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await service.getEligibility(param(req, 'id'), req.user!.tenant_id, req.validated!.query as any));
  } catch (err) {
    next(err);
  }
}

/** PUT /:id/eligibility/:studentId — record an eligibility decision. */
export async function decideEligibility(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(
      await service.decideEligibility(
        param(req, 'id'),
        param(req, 'studentId'),
        req.user!.tenant_id,
        req.user!.id,
        req.validated!.body as any,
      ),
    );
  } catch (err) {
    next(err);
  }
}

/** GET /:id/grading — manual-grading workspace. */
export async function getGrading(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await service.getGrading(param(req, 'id'), req.user!.tenant_id, req.validated!.query as any));
  } catch (err) {
    next(err);
  }
}

/** POST /:id/grading/:studentId/:moduleKey/submit — submit a grading. */
export async function submitGrading(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(
      await service.submitGrading(
        param(req, 'id'),
        param(req, 'studentId'),
        param(req, 'moduleKey'),
        req.user!.tenant_id,
        req.user!.id,
        req.validated!.body as any,
      ),
    );
  } catch (err) {
    next(err);
  }
}

/** POST /:id/grading/:studentId/:moduleKey/reopen — reopen a grading. */
export async function reopenGrading(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(
      await service.reopenGrading(
        param(req, 'id'),
        param(req, 'studentId'),
        param(req, 'moduleKey'),
        req.user!.tenant_id,
        req.user!.id,
      ),
    );
  } catch (err) {
    next(err);
  }
}

/** POST /:id/grading/release — release all completed gradings. */
export async function releaseGrading(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await service.releaseGrading(param(req, 'id'), req.user!.tenant_id));
  } catch (err) {
    next(err);
  }
}

/** GET /:id/gd-roster — GD roster (first 6 registrations). */
export async function getGdRoster(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await service.getGdRoster(param(req, 'id'), req.user!.tenant_id));
  } catch (err) {
    next(err);
  }
}

/** POST /:id/gd/:studentId — record GD rubric scores. */
export async function upsertGdScore(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(
      await service.upsertGdScore(
        param(req, 'id'),
        param(req, 'studentId'),
        req.user!.tenant_id,
        req.user!.id,
        req.validated!.body as any,
      ),
    );
  } catch (err) {
    next(err);
  }
}

/** GET /:id/videos — attached practice videos + engagement summary. */
export async function getVideos(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await service.getVideos(param(req, 'id'), req.user!.tenant_id));
  } catch (err) {
    next(err);
  }
}

/** POST /jd/extract — MOCK JD extraction. */
export async function extractJd(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await service.extractJd(req.user!.tenant_id, req.validated!.body as any));
  } catch (err) {
    next(err);
  }
}

/** POST /check-supply — what the modules' banks can't supply (SR 12), for the builder. */
export async function checkSupply(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await service.checkSupply(req.user!.tenant_id, (req.validated!.body as any).modules));
  } catch (err) {
    next(err);
  }
}
