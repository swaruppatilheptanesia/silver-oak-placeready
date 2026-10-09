import { Request, Response, NextFunction } from 'express';
import { verifyToken } from '../shared/utils/jwt';
import { AuthenticationError } from '../shared/errors';
import { prisma } from '../config/database';
import { UserRole } from '../shared/types/roles';

/**
 * Verify + DB-fetch authentication. PlaceReady now owns its users: the bearer is a PlaceReady-issued
 * HS256 token; after verifying it, the live User row is loaded so a deactivated/deleted account is
 * rejected immediately. For a student, the owning Student.id is attached as `req.user.student_id`.
 */
export async function authenticate(
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader?.startsWith('Bearer ')) {
      throw new AuthenticationError('No token provided', 'TOKEN_MISSING');
    }

    const token = authHeader.slice(7);
    let payload;
    try {
      payload = verifyToken(token);
    } catch {
      throw new AuthenticationError('Invalid or expired token', 'TOKEN_INVALID');
    }

    const user = await prisma.user.findUnique({
      where: { id: payload.user_id },
      select: {
        id: true,
        tenant_id: true,
        role: true,
        email: true,
        name: true,
        department: true,
        institutes: true,
        courses: true,
        branches: true,
        is_active: true,
      },
    });

    if (!user || !user.is_active) {
      throw new AuthenticationError('Invalid or expired token', 'TOKEN_INVALID');
    }

    req.user = {
      id: user.id,
      tenant_id: user.tenant_id,
      role: user.role as UserRole,
      email: user.email,
      name: user.name,
      department: user.department,
      institutes: user.institutes,
      courses: user.courses,
      branches: user.branches,
    };

    if (user.role === 'student') {
      const student = await prisma.student.findUnique({
        where: { user_id: user.id },
        select: { id: true },
      });
      req.user.student_id = student?.id;
    }

    next();
  } catch (err) {
    next(err);
  }
}
