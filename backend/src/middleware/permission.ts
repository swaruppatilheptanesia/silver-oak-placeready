import { Request, Response, NextFunction } from 'express';
import { AuthorizationError } from '../shared/errors';
import { getDefaultPermissionFlags, PermissionFlags } from '../shared/permissions';

type PermissionAction = 'view' | 'create' | 'edit' | 'delete' | 'export' | 'approve';

const ACTION_FLAG_MAP: Record<PermissionAction, keyof PermissionFlags> = {
  view: 'can_view',
  create: 'can_create',
  edit: 'can_edit',
  delete: 'can_delete',
  export: 'can_export',
  approve: 'can_approve',
};

/**
 * Static permission gate. Unlike the SOU backend (per-tenant RolePermission table), PlaceReady reads
 * the code-level `ROLE_MODULE_DEFAULTS` for the caller's role — no DB, no RolePermission row.
 * `super_admin` bypasses. Denies with 403 when the role lacks the requested flag on the module.
 */
export function requirePermission(module: string, action: PermissionAction) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    try {
      if (!req.user) {
        throw new AuthorizationError('Authentication required');
      }

      // Super admin bypasses permission checks.
      if (req.user.role === 'super_admin') {
        return next();
      }

      const flags = getDefaultPermissionFlags(req.user.role, module);
      const flag = ACTION_FLAG_MAP[action];

      if (!flags[flag]) {
        throw new AuthorizationError(
          `Role '${req.user.role}' cannot ${action} on '${module}'`,
          'INSUFFICIENT_PERMISSIONS'
        );
      }

      next();
    } catch (err) {
      next(err);
    }
  };
}
