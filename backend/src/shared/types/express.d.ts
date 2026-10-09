import { UserRole } from './roles';

declare global {
  namespace Express {
    // Populated by `authenticate` from the verified JWT claims + the loaded User row.
    interface AuthUser {
      id: string;
      tenant_id: string;
      role: UserRole;
      email: string;
      name: string;
      department?: string | null;
      institutes: string[];
      courses: string[];
      branches: string[];
      // Set only for students (the owning Student.id).
      student_id?: string;
    }

    interface Request {
      user?: AuthUser;
      validated?: {
        body?: unknown;
        query?: unknown;
        params?: unknown;
      };
    }
  }
}

export {};
