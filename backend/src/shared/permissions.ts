import { UserRole } from './types/roles';

// Static permission catalogue. In the SOU backend this is backed by a per-tenant RolePermission
// table; PlaceReady is stateless w.r.t. permissions — `requirePermission` reads these code defaults
// directly (no DB, no RolePermission table). Keep in sync with the SOU backend's defaults.

export interface PermissionFlags {
  can_view: boolean;
  can_create: boolean;
  can_edit: boolean;
  can_delete: boolean;
  can_export: boolean;
  can_approve: boolean;
}

export const PERMISSION_MODULES = [
  'masters',
  'students',
  'student_verification',
  'eligibility_rules',
  'portfolios',
  'selection_database',
  'interest_lists',
  'companies',
  'recruiters',
  'postings',
  'applications',
  'offers',
  'events',
  'noc_requests',
  'internships',
  'announcements',
  'circulars',
  'no_dues',
  'policies',
  'reports',
  'users',
  'audit_logs',
  'permissions',
  // ---- PlaceReady (AI Placement-Readiness module) ----
  'pr_test_types',
  'pr_question_banks',
  'pr_assessments',
  'pr_drive_tests',
  'pr_practice_videos',
  'pr_mock_interviews',
  'pr_readiness',
  'pr_nudges',
  'pr_reviews',
  'pr_overrides',
  'pr_config',
  'pr_data_deletion',
] as const;

export type PermissionModule = typeof PERMISSION_MODULES[number];

export const PERMISSION_ROLES: UserRole[] = [
  'student',
  'recruiter',
  'faculty_coordinator',
  'tpo_employee',
  'tpo_admin',
  'management',
  'super_admin',
];

const NO_ACCESS: PermissionFlags = {
  can_view: false,
  can_create: false,
  can_edit: false,
  can_delete: false,
  can_export: false,
  can_approve: false,
};

function flags(overrides: Partial<PermissionFlags>): PermissionFlags {
  return { ...NO_ACCESS, ...overrides };
}

export const ROLE_MODULE_DEFAULTS: Record<UserRole, Partial<Record<PermissionModule, PermissionFlags>>> = {
  super_admin: Object.fromEntries(
    PERMISSION_MODULES.map((module) => [
      module,
      flags({
        can_view: true,
        can_create: true,
        can_edit: true,
        can_delete: true,
        can_export: true,
        can_approve: true,
      }),
    ]),
  ) as Record<PermissionModule, PermissionFlags>,
  tpo_admin: {
    masters: flags({ can_view: true, can_create: true, can_edit: true, can_delete: true }),
    students: flags({ can_view: true, can_create: true, can_edit: true, can_delete: true, can_export: true }),
    student_verification: flags({ can_view: true, can_export: true, can_approve: true }),
    eligibility_rules: flags({ can_view: true, can_create: true, can_edit: true, can_delete: true, can_export: true }),
    portfolios: flags({ can_view: true, can_export: true }),
    selection_database: flags({ can_view: true, can_export: true }),
    interest_lists: flags({ can_view: true, can_export: true, can_approve: true }),
    companies: flags({ can_view: true, can_create: true, can_edit: true, can_export: true }),
    recruiters: flags({ can_view: true, can_create: true, can_edit: true, can_delete: true, can_export: true, can_approve: true }),
    postings: flags({ can_view: true, can_create: true, can_edit: true, can_export: true, can_approve: true }),
    applications: flags({ can_view: true, can_edit: true, can_export: true, can_approve: true }),
    offers: flags({ can_view: true, can_create: true, can_edit: true, can_export: true, can_approve: true }),
    events: flags({ can_view: true, can_create: true, can_edit: true, can_export: true, can_approve: true }),
    noc_requests: flags({ can_view: true, can_edit: true, can_export: true, can_approve: true }),
    internships: flags({ can_view: true, can_create: true, can_edit: true, can_export: true, can_approve: true }),
    announcements: flags({ can_view: true, can_create: true, can_edit: true, can_export: true, can_approve: true }),
    circulars: flags({ can_view: true, can_create: true, can_edit: true, can_export: true, can_approve: true }),
    no_dues: flags({ can_view: true, can_edit: true, can_export: true, can_approve: true }),
    policies: flags({ can_view: true, can_create: true, can_edit: true, can_delete: true, can_export: true }),
    reports: flags({ can_view: true, can_export: true }),
    users: flags({ can_view: true, can_create: true, can_edit: true }),
    audit_logs: flags({ can_view: true }),
    // PlaceReady — TPO Head: full authoring + Head-only overrides/config/deletion-approval.
    pr_test_types: flags({ can_view: true, can_create: true, can_edit: true, can_delete: true }),
    pr_question_banks: flags({ can_view: true, can_create: true, can_edit: true, can_delete: true, can_export: true }),
    pr_assessments: flags({ can_view: true, can_create: true, can_edit: true, can_delete: true }),
    pr_drive_tests: flags({ can_view: true, can_create: true, can_edit: true, can_delete: true, can_export: true, can_approve: true }),
    pr_practice_videos: flags({ can_view: true, can_create: true, can_edit: true, can_delete: true }),
    pr_mock_interviews: flags({ can_view: true, can_create: true, can_edit: true, can_approve: true }),
    pr_readiness: flags({ can_view: true, can_export: true }),
    pr_nudges: flags({ can_view: true, can_create: true }),
    pr_reviews: flags({ can_view: true, can_edit: true, can_approve: true }),
    pr_overrides: flags({ can_view: true, can_approve: true }),
    pr_config: flags({ can_view: true, can_edit: true }),
    pr_data_deletion: flags({ can_view: true, can_approve: true }),
  },
  tpo_employee: {
    masters: flags({ can_view: true }),
    companies: flags({ can_view: true, can_create: true, can_edit: true, can_export: true }),
    recruiters: flags({ can_view: true, can_create: true, can_edit: true, can_delete: true, can_export: true, can_approve: true }),
    postings: flags({ can_view: true, can_create: true, can_edit: true, can_export: true, can_approve: true }),
    applications: flags({ can_view: true, can_edit: true, can_export: true, can_approve: true }),
    offers: flags({ can_view: true, can_create: true, can_edit: true, can_export: true, can_approve: true }),
    events: flags({ can_view: true, can_create: true, can_edit: true, can_export: true, can_approve: true }),
    noc_requests: flags({ can_view: true, can_edit: true, can_export: true, can_approve: true }),
    internships: flags({ can_view: true, can_create: true, can_edit: true, can_export: true, can_approve: true }),
    announcements: flags({ can_view: true, can_create: true, can_edit: true, can_export: true, can_approve: true }),
    circulars: flags({ can_view: true, can_create: true, can_edit: true, can_export: true, can_approve: true }),
    no_dues: flags({ can_view: true, can_edit: true, can_export: true, can_approve: true }),
    reports: flags({ can_view: true, can_export: true }),
    // PlaceReady — TPO Coordinator: same authoring as Head, but NO overrides/config/deletion-approval.
    pr_test_types: flags({ can_view: true, can_create: true, can_edit: true, can_delete: true }),
    pr_question_banks: flags({ can_view: true, can_create: true, can_edit: true, can_delete: true, can_export: true }),
    pr_assessments: flags({ can_view: true, can_create: true, can_edit: true, can_delete: true }),
    pr_drive_tests: flags({ can_view: true, can_create: true, can_edit: true, can_export: true, can_approve: true }),
    pr_practice_videos: flags({ can_view: true, can_create: true, can_edit: true, can_delete: true }),
    pr_mock_interviews: flags({ can_view: true, can_create: true, can_edit: true, can_approve: true }),
    pr_readiness: flags({ can_view: true, can_export: true }),
    pr_nudges: flags({ can_view: true, can_create: true }),
    pr_reviews: flags({ can_view: true, can_edit: true, can_approve: true }),
  },
  faculty_coordinator: {
    students: flags({ can_view: true, can_export: true }),
    portfolios: flags({ can_view: true }),
    companies: flags({ can_view: true }),
    offers: flags({ can_view: true }),
    events: flags({ can_view: true, can_approve: true }),
    noc_requests: flags({ can_view: true, can_approve: true }),
    internships: flags({ can_view: true }),
    announcements: flags({ can_view: true }),
    circulars: flags({ can_view: true }),
    // PlaceReady — Faculty: mentor + grade subjective/media answers, view readiness + reports of their
    // assigned students (scope: user institutes/courses/branches/department — shared/utils/user-scope).
    pr_readiness: flags({ can_view: true, can_export: true }),
    pr_assessments: flags({ can_view: true }),
    pr_drive_tests: flags({ can_view: true }),
    pr_mock_interviews: flags({ can_view: true, can_approve: true }),
    pr_reviews: flags({ can_view: true, can_edit: true, can_approve: true }),
  },
  recruiter: {
    postings: flags({ can_view: true }),
    applications: flags({ can_view: true }),
    events: flags({ can_view: true }),
    internships: flags({ can_view: true }),
  },
  management: {
    reports: flags({ can_view: true, can_export: true }),
    // PlaceReady — Management: read-only readiness analytics.
    pr_readiness: flags({ can_view: true, can_export: true }),
  },
  student: {
    students: flags({ can_view: true, can_create: true, can_edit: true, can_delete: true }),
    portfolios: flags({ can_view: true, can_create: true, can_edit: true, can_delete: true }),
    postings: flags({ can_view: true }),
    applications: flags({ can_view: true, can_create: true, can_delete: true }),
    offers: flags({ can_view: true, can_edit: true }),
    events: flags({ can_view: true }),
    noc_requests: flags({ can_view: true, can_create: true }),
    internships: flags({ can_view: true, can_create: true, can_edit: true }),
    announcements: flags({ can_view: true, can_edit: true }),
    no_dues: flags({ can_view: true, can_create: true }),
    policies: flags({ can_view: true }),
    // PlaceReady — Student (mobile app): take assessments, view assigned drives, practice, readiness.
    // NOTE: authoring is staff-only — students get VIEW only on assessments + drive-tests. Taking an
    // attempt (start/submit) is gated on pr_assessments:VIEW (see pr-assessment.routes), and students
    // read their drives via the student-scoped /pr/drives/mine endpoints (staff routes are role-gated).
    pr_assessments: flags({ can_view: true }),
    pr_drive_tests: flags({ can_view: true }),
    pr_practice_videos: flags({ can_view: true }),
    pr_mock_interviews: flags({ can_view: true, can_create: true }),
    pr_readiness: flags({ can_view: true }),
    pr_data_deletion: flags({ can_view: true, can_create: true }),
  },
};

export function getDefaultPermissionFlags(role: string, module: string): PermissionFlags {
  if (!PERMISSION_MODULES.includes(module as PermissionModule)) {
    return { ...NO_ACCESS };
  }

  if (!PERMISSION_ROLES.includes(role as UserRole)) {
    return { ...NO_ACCESS };
  }

  const defaults = ROLE_MODULE_DEFAULTS[role as UserRole]?.[module as PermissionModule];
  return defaults ? { ...defaults } : { ...NO_ACCESS };
}

export interface RolePermissionEntry extends PermissionFlags {
  id: string;
  module: string;
}

/**
 * Code-defined permission matrix for a role, one entry per module in PERMISSION_MODULES. Returned by
 * `/auth/login` + `/auth/me` as `permissions` (PlaceReady has NO RolePermission table — these are the
 * authoritative defaults the FE consumes, mirroring the SOU DB-backed shape).
 */
export function buildPermissionsForRole(role: string): RolePermissionEntry[] {
  return PERMISSION_MODULES.map((module) => {
    const flags = getDefaultPermissionFlags(role, module);
    return { id: `${role}:${module}`, module, ...flags };
  });
}
