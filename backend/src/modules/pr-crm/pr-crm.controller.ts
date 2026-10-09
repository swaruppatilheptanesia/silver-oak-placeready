import { NextFunction, Request, Response } from 'express';
import { crmGetInstitutes, crmGetCourses, crmGetBranches } from '../../shared/utils/crm-client';

function qParam(req: Request, ...keys: string[]): string | undefined {
  for (const k of keys) {
    const v = req.query[k];
    if (typeof v === 'string' && v.trim()) return v.trim();
  }
  return undefined;
}

export async function institutes(_req: Request, res: Response, next: NextFunction) {
  try {
    res.json({ data: await crmGetInstitutes() });
  } catch (err) {
    next(err);
  }
}

export async function courses(req: Request, res: Response, next: NextFunction) {
  try {
    const instituteId = qParam(req, 'institute_id', 'InstituteId');
    if (!instituteId) {
      res.status(400).json({ error: { code: 'INSTITUTE_ID_REQUIRED', message: 'institute_id is required' } });
      return;
    }
    res.json({ data: await crmGetCourses(instituteId) });
  } catch (err) {
    next(err);
  }
}

export async function branches(req: Request, res: Response, next: NextFunction) {
  try {
    const courseId = qParam(req, 'course_id', 'CourseId');
    if (!courseId) {
      res.status(400).json({ error: { code: 'COURSE_ID_REQUIRED', message: 'course_id is required' } });
      return;
    }
    res.json({ data: await crmGetBranches(courseId) });
  } catch (err) {
    next(err);
  }
}
