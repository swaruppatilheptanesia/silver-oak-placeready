import { prisma } from '../../config/database';
import { NotFoundError, BusinessRuleError, ConflictError } from '../../shared/errors';
import { paginate } from '../../shared/utils/pagination';
import { writeAudit, type AuditActor } from '../../shared/utils/audit';
import { fetchAllStudents, attrsOf } from '../pr-readiness/pr-readiness.service';
import { notifyStaff, notifyStudents } from '../pr-notifications/pr-notifications.service';
import type { QueryUsersInput, QueryAuditInput, QueryDeletionInput, CreateDeletionInput, ReviewDeletionInput } from './pr-admin.schema';

const OPEN_STATUSES = ['requested', 'approved'];
const FIXED_ROLE_COUNT = 5;

// ---------------------------------------------------------------------------
// Users / Roles — read from the LOCAL PlaceReady user table (same tenant).
// ---------------------------------------------------------------------------
function buildUserWhere(tenantId: string, query: QueryUsersInput) {
  const where: Record<string, unknown> = { tenant_id: tenantId };
  if (query.role) where.role = query.role;
  if (query.is_active === 'true') where.is_active = true;
  else if (query.is_active === 'false') where.is_active = false;
  if (query.search) {
    const s = query.search;
    where.OR = [
      { name: { contains: s, mode: 'insensitive' } },
      { email: { contains: s, mode: 'insensitive' } },
    ];
  }
  return where;
}

export async function listUsers(tenantId: string, query: QueryUsersInput) {
  const page = query.page ?? 1;
  const limit = query.limit ?? 20;
  const where = buildUserWhere(tenantId, query);
  const [rows, total] = await Promise.all([
    prisma.user.findMany({
      where,
      orderBy: { created_at: 'desc' },
      skip: (page - 1) * limit,
      take: limit,
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        department: true,
        designation: true,
        is_active: true,
        last_login_at: true,
        created_at: true,
      },
    }),
    prisma.user.count({ where }),
  ]);
  return { data: rows, pagination: paginate(page, limit, total) };
}

// ---------------------------------------------------------------------------
// Dashboard
// ---------------------------------------------------------------------------
export async function getDashboard(tenantId: string) {
  // Users: total + by-role from the local user table (same tenant).
  const byRole: Record<string, number> = {};
  let usersTotal = 0;
  try {
    const grouped = await prisma.user.groupBy({
      by: ['role'],
      where: { tenant_id: tenantId },
      _count: { _all: true },
    });
    for (const g of grouped) {
      byRole[g.role ?? 'unknown'] = g._count._all;
      usersTotal += g._count._all;
    }
  } catch {
    /* leave users at 0; dashboard still renders */
  }

  const [pendingDeletions, auditEvents, recent] = await Promise.all([
    prisma.prDeletionRequest.count({ where: { tenant_id: tenantId, status: { in: OPEN_STATUSES } } }),
    prisma.prAuditLog.count({ where: { tenant_id: tenantId } }),
    prisma.prAuditLog.findMany({ where: { tenant_id: tenantId }, orderBy: { created_at: 'desc' }, take: 8 }),
  ]);

  // Health — assert DB connectivity with a trivial query.
  let database = 'ok';
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    database = 'down';
  }

  return {
    kpis: { platform_users: usersTotal, pending_deletions: pendingDeletions, audit_events: auditEvents, fixed_roles: FIXED_ROLE_COUNT },
    users_by_role: byRole,
    health: { database, service: 'ok' },
    recent_activity: recent.map(mapAudit),
  };
}

// ---------------------------------------------------------------------------
// Audit log (read-only, append-only)
// ---------------------------------------------------------------------------
function mapAudit(r: {
  id: string; actor_email: string | null; actor_role: string | null; action: string;
  target: string | null; target_type: string | null; reason: string | null; tier: string; meta: unknown; created_at: Date;
}) {
  return {
    id: r.id,
    actor_email: r.actor_email,
    actor_role: r.actor_role,
    action: r.action,
    target: r.target,
    target_type: r.target_type,
    reason: r.reason,
    tier: r.tier,
    meta: r.meta,
    created_at: r.created_at,
  };
}

export async function getAudit(tenantId: string, query: QueryAuditInput) {
  const page = query.page ?? 1;
  const limit = query.limit ?? 20;
  const where: Record<string, unknown> = { tenant_id: tenantId };
  if (query.tier) where.tier = query.tier;
  if (query.search) {
    const s = query.search;
    where.OR = [
      { action: { contains: s, mode: 'insensitive' } },
      { target: { contains: s, mode: 'insensitive' } },
      { actor_email: { contains: s, mode: 'insensitive' } },
      { reason: { contains: s, mode: 'insensitive' } },
    ];
  }
  const [rows, total] = await Promise.all([
    prisma.prAuditLog.findMany({ where, orderBy: { created_at: 'desc' }, skip: (page - 1) * limit, take: limit }),
    prisma.prAuditLog.count({ where }),
  ]);
  return { data: rows.map(mapAudit), pagination: paginate(page, limit, total) };
}

// ---------------------------------------------------------------------------
// Data-deletion chain
// ---------------------------------------------------------------------------
function mapDeletion(r: {
  id: string; student_id: string; student_label: string | null; reason: string; status: string;
  requested_at: Date; reviewed_by_name: string | null; reviewed_at: Date | null; review_note: string | null; executed_at: Date | null;
}) {
  return {
    id: r.id,
    student_id: r.student_id,
    student_label: r.student_label,
    reason: r.reason,
    status: r.status,
    requested_at: r.requested_at,
    reviewed_by_name: r.reviewed_by_name,
    reviewed_at: r.reviewed_at,
    review_note: r.review_note,
    executed_at: r.executed_at,
  };
}

/** Student requests erasure of their own PlaceReady data. Rejects a duplicate open request. */
export async function createDeletionRequest(tenantId: string, actor: AuditActor, studentId: string, studentLabel: string | null, input: CreateDeletionInput) {
  const open = await prisma.prDeletionRequest.findFirst({ where: { tenant_id: tenantId, student_id: studentId, status: { in: OPEN_STATUSES } }, select: { id: true } });
  if (open) throw new ConflictError('You already have a pending data-deletion request', 'PR_DELETION_ALREADY_OPEN');
  const row = await prisma.prDeletionRequest.create({
    data: { tenant_id: tenantId, student_id: studentId, student_label: studentLabel, reason: input.reason, status: 'requested', requested_by: actor.id ?? null },
  });
  try {
    await writeAudit(tenantId, actor, { action: 'deletion.request', target: row.id, target_type: 'deletion_request', reason: input.reason, meta: { student_id: studentId } });
  } catch {
    /* best-effort */
  }
  // Batch J: data deletion is a TPO Head decision.
  void notifyStaff({
    tenantId,
    roles: ['tpo_admin'],
    type: 'deletion',
    title: `Data deletion request: ${studentLabel || 'a student'}`,
    body: input.reason ? `Reason: ${input.reason}` : 'Review it under Data Deletion.',
    data: { route: 'deletion', student_id: studentId },
  });
  return mapDeletion(row);
}

export async function myDeletionRequests(tenantId: string, studentId: string) {
  const rows = await prisma.prDeletionRequest.findMany({ where: { tenant_id: tenantId, student_id: studentId }, orderBy: { requested_at: 'desc' } });
  return { data: rows.map(mapDeletion) };
}

/** Staff list, enriched with the student's name/roll when no label was snapshotted. */
export async function listDeletionRequests(tenantId: string, query: QueryDeletionInput) {
  const where: Record<string, unknown> = { tenant_id: tenantId };
  if (query.status) where.status = query.status;
  const rows = await prisma.prDeletionRequest.findMany({ where, orderBy: { requested_at: 'desc' } });
  const students = await fetchAllStudents(tenantId).catch(() => new Map());
  return {
    data: rows.map((r) => {
      const mapped = mapDeletion(r);
      if (!mapped.student_label) {
        const at = attrsOf(students.get(r.student_id));
        mapped.student_label = [at.name, at.roll].filter(Boolean).join(' · ') || r.student_id;
      }
      return mapped;
    }),
  };
}

async function loadRequest(tenantId: string, id: string) {
  const row = await prisma.prDeletionRequest.findFirst({ where: { id, tenant_id: tenantId } });
  if (!row) throw new NotFoundError('Deletion request', 'PR_DELETION_NOT_FOUND');
  return row;
}

export async function approveDeletion(tenantId: string, actor: AuditActor, reviewerName: string, id: string, input: ReviewDeletionInput) {
  const row = await loadRequest(tenantId, id);
  if (row.status !== 'requested') throw new BusinessRuleError('Only a requested deletion can be approved', 'PR_DELETION_BAD_STATE');
  await prisma.prDeletionRequest.update({ where: { id }, data: { status: 'approved', reviewed_by: actor.id ?? null, reviewed_by_name: reviewerName, reviewed_at: new Date(), review_note: input.note ?? null } });
  try {
    await writeAudit(tenantId, actor, { action: 'deletion.approve', target: id, target_type: 'deletion_request', reason: input.note ?? null, tier: 'privileged', meta: { student_id: row.student_id } });
  } catch {
    /* best-effort */
  }
  void notifyStudents({
    tenantId,
    studentIds: [row.student_id],
    type: 'deletion',
    title: 'Your data deletion request was approved',
    body: input.note ? `Note from the TPO: ${input.note}` : 'Your PlaceReady data will be erased shortly.',
    data: { route: 'inbox' },
  });
  return { id, status: 'approved' };
}

export async function rejectDeletion(tenantId: string, actor: AuditActor, reviewerName: string, id: string, input: ReviewDeletionInput) {
  const row = await loadRequest(tenantId, id);
  if (row.status !== 'requested') throw new BusinessRuleError('Only a requested deletion can be rejected', 'PR_DELETION_BAD_STATE');
  await prisma.prDeletionRequest.update({ where: { id }, data: { status: 'rejected', reviewed_by: actor.id ?? null, reviewed_by_name: reviewerName, reviewed_at: new Date(), review_note: input.note ?? null } });
  try {
    await writeAudit(tenantId, actor, { action: 'deletion.reject', target: id, target_type: 'deletion_request', reason: input.note ?? null, tier: 'privileged', meta: { student_id: row.student_id } });
  } catch {
    /* best-effort */
  }
  void notifyStudents({
    tenantId,
    studentIds: [row.student_id],
    type: 'deletion',
    title: 'Your data deletion request was declined',
    body: input.note ? `Note from the TPO: ${input.note}` : 'Contact your TPO for details.',
    data: { route: 'inbox' },
  });
  return { id, status: 'rejected' };
}

/** Irreversibly erase a student's PlaceReady data across all 10 student-keyed tables, then audit it. */
export async function executeDeletion(tenantId: string, actor: AuditActor, id: string) {
  const row = await loadRequest(tenantId, id);
  if (row.status !== 'approved') throw new BusinessRuleError('Only an approved deletion can be executed', 'PR_DELETION_BAD_STATE');
  const sid = row.student_id;
  const w = { tenant_id: tenantId, student_id: sid };
  const owner = await prisma.student.findFirst({ where: { id: sid, tenant_id: tenantId }, select: { user_id: true } });

  await prisma.$transaction([
    // Children first (relation-filtered — safe even without DB cascade).
    prisma.prAnswer.deleteMany({ where: { tenant_id: tenantId, attempt: { student_id: sid } } }),
    prisma.prMockAnswer.deleteMany({ where: { tenant_id: tenantId, session: { student_id: sid } } }),
    prisma.prMockComment.deleteMany({ where: { tenant_id: tenantId, session: { student_id: sid } } }),
    // Parents / flat tables.
    prisma.prAttempt.deleteMany({ where: w }),
    prisma.prMockSession.deleteMany({ where: w }),
    prisma.prDriveRegistration.deleteMany({ where: w }),
    prisma.prGateOverride.deleteMany({ where: w }),
    prisma.prStageUnlock.deleteMany({ where: w }),
    prisma.prAttemptReset.deleteMany({ where: w }),
    prisma.prEligibilityDecision.deleteMany({ where: w }),
    prisma.prGdScore.deleteMany({ where: w }),
    prisma.prGradeSubmission.deleteMany({ where: w }),
    prisma.prStageResult.deleteMany({ where: w }),
    prisma.prReadiness.deleteMany({ where: w }),
    prisma.prNudgeRecipient.deleteMany({ where: w }),
    // Batch J: the student's notification inbox (user-keyed).
    prisma.prNotification.deleteMany({ where: { tenant_id: tenantId, user_id: owner?.user_id ?? '__none__' } }),
    prisma.prDeletionRequest.update({ where: { id }, data: { status: 'executed', executed_by: actor.id ?? null, executed_at: new Date() } }),
  ]);

  try {
    await writeAudit(tenantId, actor, { action: 'deletion.execute', target: id, target_type: 'deletion_request', tier: 'privileged', meta: { student_id: sid } });
  } catch {
    /* best-effort */
  }
  return { id, status: 'executed' };
}
