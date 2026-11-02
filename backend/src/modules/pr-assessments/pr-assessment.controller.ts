import { NextFunction, Request, Response } from 'express';
import * as service from './pr-assessment.service';
import { BusinessRuleError } from '../../shared/errors';

/** Read a single path param (Express types params as string | string[]). */
function param(req: Request, key: string) {
  const v = req.params[key];
  return Array.isArray(v) ? v[0] : v;
}

/** The calling student's own Student.id (set by `authenticate`), or a 422 when the account has none. */
function requireStudentId(req: Request): string {
  const studentId = req.user!.student_id;
  if (!studentId) throw new BusinessRuleError('No student profile for this account', 'PR_STUDENT_PROFILE_MISSING');
  return studentId;
}

/** GET /pr/assessments — list tenant assessments (optionally filtered by drive/module). */
export async function listAssessments(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await service.listAssessments(req.user!.tenant_id, req.validated!.query as any));
  } catch (err) {
    next(err);
  }
}

/** POST /pr/assessments — author a new assessment with sections + questions. */
export async function createAssessment(req: Request, res: Response, next: NextFunction) {
  try {
    res
      .status(201)
      .json(await service.createAssessment(req.user!.tenant_id, req.user!.id, req.validated!.body as any));
  } catch (err) {
    next(err);
  }
}

/** GET /pr/assessments/practice — student-facing catalog of standalone practice tests. */
export async function listPractice(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await service.listPracticeAssessments(req.user!.tenant_id));
  } catch (err) {
    next(err);
  }
}

/** GET /pr/assessments/attempts/mine — the current student's completed practice attempts. */
export async function myPracticeAttempts(req: Request, res: Response, next: NextFunction) {
  try {
    const studentId = requireStudentId(req);
    res.json(await service.listMyPracticeAttempts(req.user!.tenant_id, studentId));
  } catch (err) {
    next(err);
  }
}

/** GET /pr/assessments/:id — student-facing definition (answer keys stripped). */
export async function getDefinition(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await service.getDefinition(param(req, 'id')!, req.user!.tenant_id));
  } catch (err) {
    next(err);
  }
}

/** POST /pr/assessments/:id/attempts — start an attempt for the current student. */
export async function startAttempt(req: Request, res: Response, next: NextFunction) {
  try {
    // Attempts are keyed on the SOU Student.id (same id space as drive registrations/stage results),
    // resolved from the caller's token — NOT req.user.id (the SOU user_id).
    const studentId = requireStudentId(req);
    res.status(201).json(await service.startAttempt(param(req, 'id')!, req.user!.tenant_id, studentId, req.validated!.body as any));
  } catch (err) {
    next(err);
  }
}

/** POST /pr/assessments/:id/attempts/:attemptId/submit — persist answers + score. */
export async function submitAttempt(req: Request, res: Response, next: NextFunction) {
  try {
    const studentId = requireStudentId(req);
    res.json(
      await service.submitAttempt(
        param(req, 'id')!,
        param(req, 'attemptId')!,
        req.user!.tenant_id,
        studentId,
        req.validated!.body as any,
      ),
    );
  } catch (err) {
    next(err);
  }
}

/** POST /pr/assessments/:id/attempts/:attemptId/violations — log a proctoring event (SR 39). */
export async function reportViolation(req: Request, res: Response, next: NextFunction) {
  try {
    const studentId = requireStudentId(req);
    res.json(
      await service.reportViolation(
        param(req, 'id')!,
        param(req, 'attemptId')!,
        req.user!.tenant_id,
        studentId,
        req.validated!.body as any,
      ),
    );
  } catch (err) {
    next(err);
  }
}

/** POST /pr/assessments/:id/attempts/:attemptId/run — run a code answer against sample tests (SR 17). */
export async function runCode(req: Request, res: Response, next: NextFunction) {
  try {
    const studentId = requireStudentId(req);
    res.json(
      await service.runCodeForAttempt(
        param(req, 'id')!,
        param(req, 'attemptId')!,
        req.user!.tenant_id,
        studentId,
        req.validated!.body as any,
      ),
    );
  } catch (err) {
    next(err);
  }
}

/** POST /pr/assessments/attempts/:attemptId/regrade-code — staff re-run of code grading (SR 17). */
export async function regradeCode(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await service.regradeCodeAnswers(param(req, 'attemptId')!, req.user!.tenant_id));
  } catch (err) {
    next(err);
  }
}

/** GET /pr/assessments/attempts/:attemptId — the stored scored result. */
export async function getAttemptResult(req: Request, res: Response, next: NextFunction) {
  try {
    const own = req.user!.role === 'student' ? req.user!.student_id ?? '__none__' : undefined;
    res.json(await service.getAttemptResult(param(req, 'attemptId')!, req.user!.tenant_id, own));
  } catch (err) {
    next(err);
  }
}
