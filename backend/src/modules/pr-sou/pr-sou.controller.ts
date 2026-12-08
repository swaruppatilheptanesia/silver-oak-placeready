import { NextFunction, Request, Response } from 'express';
import * as service from './pr-sou.service';

/** Parse a positive integer query param, or undefined. */
function intParam(req: Request, key: string): number | undefined {
  const v = req.query[key];
  if (typeof v !== 'string' || !v.trim()) return undefined;
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : undefined;
}

/** Trimmed string query param, or undefined. */
function strParam(req: Request, key: string): string | undefined {
  const v = req.query[key];
  return typeof v === 'string' && v.trim() ? v.trim() : undefined;
}

/** GET /pr/sou/events — campus-drive picker, proxied from SOU via the service account. */
export async function events(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(
      await service.listEvents({
        page: intParam(req, 'page'),
        limit: intParam(req, 'limit'),
        search: strParam(req, 'search'),
        type: strParam(req, 'type'),
        posting_type_master_id: strParam(req, 'posting_type_master_id'),
      }),
    );
  } catch (err) {
    next(err);
  }
}

/** GET /pr/sou/posting-types — SOU posting-type masters for the Create Drive filter (SR 45). */
export async function postingTypes(_req: Request, res: Response, next: NextFunction) {
  try {
    res.json({ data: await service.listPostingTypes() });
  } catch (err) {
    next(err);
  }
}

/** GET /pr/sou/students — drive student-assignment pool (SOU admin roster). */
export async function students(req: Request, res: Response, next: NextFunction) {
  try {
    res.json(
      await service.listStudents({
        page: intParam(req, 'page'),
        limit: intParam(req, 'limit'),
        search: strParam(req, 'search'),
      }),
    );
  } catch (err) {
    next(err);
  }
}

/** GET /pr/sou/events/:eventId/students — students enrolled to that SOU campus drive (event). */
export async function eventStudents(req: Request, res: Response, next: NextFunction) {
  try {
    const eventId = req.params.eventId;
    res.json(await service.listEventStudents(Array.isArray(eventId) ? eventId[0] : eventId));
  } catch (err) {
    next(err);
  }
}
