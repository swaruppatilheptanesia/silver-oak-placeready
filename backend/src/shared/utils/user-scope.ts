/**
 * Faculty student scope (SR 41) — which students a staff user may see in readiness and reports.
 *
 * Mirrors the SOU portal's `faculty-scope.ts`: a faculty coordinator is "assigned" through the
 * institutes / courses / branches arrays on their user (admin → User Management) and/or a free-typed
 * department. A student matches when their branch, course or department equals any assigned course /
 * branch / department (case- and punctuation-insensitive), gated by institute when institutes are set.
 * A faculty user with nothing assigned matches nobody. Every other staff role is unscoped (null).
 */

export interface UserScope {
  institutes: Set<string>;
  targets: Set<string>;
}

type ScopedUser = Pick<Express.AuthUser, 'role' | 'department' | 'institutes' | 'courses' | 'branches'>;
type ScopedStudent = { institute?: string | null; course?: string | null; branch?: string | null; department?: string | null };

const norm = (v: string | null | undefined) => (v ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');

/** null = unscoped (sees every student). */
export function resolveUserScope(user: ScopedUser): UserScope | null {
  if (user.role !== 'faculty_coordinator') return null;
  const targets = new Set([user.department, ...user.courses, ...user.branches].map(norm).filter(Boolean));
  const institutes = new Set(user.institutes.map(norm).filter(Boolean));
  return { institutes, targets };
}

export function studentInUserScope(student: ScopedStudent, scope: UserScope | null): boolean {
  if (!scope) return true;
  if (!scope.targets.size && !scope.institutes.size) return false;
  if (scope.institutes.size && !scope.institutes.has(norm(student.institute))) return false;
  if (!scope.targets.size) return true;
  return [student.branch, student.course, student.department].some((v) => scope.targets.has(norm(v)));
}

/** True when the user is scoped but has nothing assigned (UI shows a "no students assigned" hint). */
export function scopeIsEmpty(scope: UserScope | null): boolean {
  return !!scope && !scope.targets.size && !scope.institutes.size;
}
