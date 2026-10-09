import type { AuthPermission, AuthRole } from "@/services/authService";

export type PermissionAction =
  | "can_view"
  | "can_create"
  | "can_edit"
  | "can_delete"
  | "can_export"
  | "can_approve";

/**
 * Does the user hold `action` on `module`? super_admin always passes (matches the backend
 * middleware bypass). Otherwise look up the module's flags in the login-provided permissions.
 */
export function hasPermission(
  permissions: AuthPermission[] | undefined,
  module: string,
  action: PermissionAction,
  role?: AuthRole,
): boolean {
  if (role === "super_admin") return true;
  if (!permissions) return false;
  const row = permissions.find((p) => p.module === module);
  return Boolean(row?.[action]);
}
