import { NextFunction, Request, Response } from 'express';
import * as service from './pr-student.service';
import { BusinessRuleError } from '../../shared/errors';

/** GET /pr/students/me — the signed-in student's own profile (local Student row). */
export async function me(req: Request, res: Response, next: NextFunction) {
  try {
    const studentId = req.user!.student_id;
    if (!studentId) throw new BusinessRuleError('No student profile for this account', 'PR_STUDENT_PROFILE_MISSING');
    res.json(await service.getMyProfile(studentId));
  } catch (err) {
    next(err);
  }
}
