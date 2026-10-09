import { NextFunction, Request, Response } from 'express';
import { BusinessRuleError } from '../../shared/errors';
import { AI_MODELS } from '../../shared/ai-models';
import * as service from './pr-interview.service';
import type { AgentCompleteInput, AgentTranscriptInput, QueryInterviewsInput, StartInterviewInput } from './pr-interview.schema';

function param(req: Request, key: string): string {
  const v = req.params[key];
  return (Array.isArray(v) ? v[0] : v) as string;
}

function requireStudentId(req: Request): string {
  const studentId = req.user!.student_id;
  if (!studentId) throw new BusinessRuleError('No student profile for this account', 'PR_STUDENT_PROFILE_MISSING');
  return studentId;
}

// --- Model registry (admin dropdown) ---------------------------------------

export async function listModels(_req: Request, res: Response, next: NextFunction) {
  try {
    res.json({ data: AI_MODELS });
  } catch (err) {
    next(err);
  }
}

// --- Student ----------------------------------------------------------------

export async function getMine(req: Request, res: Response, next: NextFunction) {
  try {
    const q = req.validated!.query as { drive_id: string };
    res.json(await service.getMyInterviewState(req.user!.tenant_id, requireStudentId(req), q.drive_id));
  } catch (err) {
    next(err);
  }
}

export async function start(req: Request, res: Response, next: NextFunction) {
  try {
    res
      .status(201)
      .json(await service.startInterviewSession(req.user!.tenant_id, requireStudentId(req), req.validated!.body as StartInterviewInput));
  } catch (err) {
    next(err);
  }
}

export async function getMySession(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await service.getSessionForStudent(req.user!.tenant_id, requireStudentId(req), param(req, 'id')));
  } catch (err) {
    next(err);
  }
}

// --- Agent worker (shared-secret auth; mounted outside the JWT gate) --------

export async function agentContext(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await service.agentGetContext(param(req, 'id')));
  } catch (err) {
    next(err);
  }
}

export async function agentActivate(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await service.agentActivateSession(param(req, 'id')));
  } catch (err) {
    next(err);
  }
}

export async function agentTranscript(req: Request, res: Response, next: NextFunction) {
  try {
    const body = req.validated!.body as AgentTranscriptInput;
    res.json(await service.agentAppendTranscript(param(req, 'id'), body.turns));
  } catch (err) {
    next(err);
  }
}

export async function agentComplete(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await service.agentCompleteSession(param(req, 'id'), req.validated!.body as AgentCompleteInput));
  } catch (err) {
    next(err);
  }
}

// --- Staff ------------------------------------------------------------------

export async function list(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await service.listSessions(req.user!.tenant_id, req.validated!.query as QueryInterviewsInput));
  } catch (err) {
    next(err);
  }
}

export async function detail(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await service.getSessionDetail(req.user!.tenant_id, param(req, 'id')));
  } catch (err) {
    next(err);
  }
}

export async function rescore(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(await service.rescoreSession(req.user!.tenant_id, param(req, 'id')));
  } catch (err) {
    next(err);
  }
}
