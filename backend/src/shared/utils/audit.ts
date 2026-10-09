import { prisma } from '../../config/database';

export interface AuditActor {
  id?: string;
  email?: string;
  role?: string;
}

export interface AuditEntry {
  action: string;
  target?: string | null;
  target_type?: string | null;
  reason?: string | null;
  tier?: 'standard' | 'privileged';
  meta?: Record<string, unknown>;
}

/**
 * Append one immutable row to the audit log. Callers wrap this in try/catch (best-effort) so an audit
 * failure can never break the parent mutation — mirrors the readiness-recompute idiom.
 */
export async function writeAudit(tenantId: string, actor: AuditActor, entry: AuditEntry): Promise<void> {
  await prisma.prAuditLog.create({
    data: {
      tenant_id: tenantId,
      actor_id: actor.id ?? null,
      actor_email: actor.email ?? null,
      actor_role: actor.role ?? null,
      action: entry.action,
      target: entry.target ?? null,
      target_type: entry.target_type ?? null,
      reason: entry.reason ?? null,
      tier: entry.tier ?? 'standard',
      meta: (entry.meta ?? {}) as object,
    },
  });
}
