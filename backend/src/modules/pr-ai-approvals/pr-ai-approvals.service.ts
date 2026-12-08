/**
 * SR 48 — Super Admin "AI Round Approvals": one cross-drive list of the students waiting for their next AI
 * round (every gate before it cleared, the AI stage still locked for a manual approval), bulk approve
 * (= a PrStageUnlock on that AI stage, reusing the drive unlock flow: audit + student notification) and
 * undo (revoke the unlock — allowed any time).
 */
import { prisma } from '../../config/database';
import { buildStudentStages, CLEARED_STATUSES, type StudentStageResult } from '../pr-drives/stage-lock';
import { unlockStages, revokeUnlock, type StaffActor } from '../pr-drives/pr-drive.service';
import { notifyStudents } from '../pr-notifications/pr-notifications.service';
import type { QueryAiApprovalsInput, ApproveAiRoundsInput, RevokeAiRoundInput } from './pr-ai-approvals.schema';

/** Drives still running: not a draft, not closed / cancelled. */
const isLive = (status: string) => !/draft|clos|cancel/i.test(status);

export interface AiApprovalRow {
  drive_id: string;
  drive_name: string;
  company: string;
  student_id: string;
  name: string;
  enrollment: string;
  branch: string | null;
  stage_key: string;
  /** Stages before the AI round: how many the student has cleared. */
  cleared_before: number;
  total_before: number;
  /** The last gate before the AI round (what the student cleared to get here), if any. */
  last_gate: { key: string; score: number | null } | null;
  registered_at: string;
  /** Approved tab only. */
  approved_by: string | null;
  approved_at: string | null;
  stage_status: string | null;
}

async function collect(tenantId: string, driveId?: string) {
  const drives = await prisma.prDrive.findMany({
    where: { tenant_id: tenantId, ...(driveId ? { id: driveId } : {}) },
    select: { id: true, name: true, company: true, status: true, modules: true },
    orderBy: { updated_at: 'desc' },
  });
  const aiDrives = drives.filter((d) => isLive(d.status) && d.modules.some((m) => m.enabled && m.kind === 'ai'));
  const ids = aiDrives.map((d) => d.id);
  if (!ids.length) return { pending: [] as AiApprovalRow[], approved: [] as AiApprovalRow[], drives: [] as { id: string; name: string; company: string }[] };

  const [registrations, results, unlocks] = await Promise.all([
    prisma.prDriveRegistration.findMany({
      where: { drive_id: { in: ids }, excluded: false },
      select: { drive_id: true, student_id: true, created_at: true },
    }),
    prisma.prStageResult.findMany({
      where: { tenant_id: tenantId, drive_id: { in: ids } },
      select: { drive_id: true, student_id: true, stage_key: true, status: true, score: true },
    }),
    prisma.prStageUnlock.findMany({
      where: { tenant_id: tenantId, drive_id: { in: ids } },
      select: { drive_id: true, student_id: true, stage_key: true, granted_by_name: true, created_at: true },
    }),
  ]);
  const students = await prisma.student.findMany({
    where: { id: { in: [...new Set(registrations.map((r) => r.student_id))] } },
    select: { id: true, full_name: true, enrollment_number: true, branch: true },
  });
  const studentById = new Map(students.map((s) => [s.id, s]));
  const k = (d: string, s: string) => `${d}::${s}`;
  const resultsBy = new Map<string, Map<string, StudentStageResult>>();
  for (const r of results) {
    const key = k(r.drive_id, r.student_id);
    if (!resultsBy.has(key)) resultsBy.set(key, new Map());
    resultsBy.get(key)!.set(r.stage_key, { status: r.status, score: r.score });
  }
  const unlocksBy = new Map<string, Set<string>>();
  for (const u of unlocks) {
    const key = k(u.drive_id, u.student_id);
    if (!unlocksBy.has(key)) unlocksBy.set(key, new Set());
    unlocksBy.get(key)!.add(u.stage_key);
  }
  const driveById = new Map(aiDrives.map((d) => [d.id, d]));

  const base = (driveId: string, studentId: string, stageKey: string, registeredAt: Date) => {
    const d = driveById.get(driveId)!;
    const st = studentById.get(studentId);
    const resMap = resultsBy.get(k(driveId, studentId)) ?? new Map<string, StudentStageResult>();
    const modules = d.modules.filter((m) => m.enabled).sort((a, b) => a.sort_order - b.sort_order);
    const idx = modules.findIndex((m) => m.key === stageKey);
    const before = idx > 0 ? modules.slice(0, idx) : [];
    const gate = [...before].reverse().find((m) => m.is_gate);
    return {
      drive_id: d.id,
      drive_name: d.name,
      company: d.company,
      student_id: studentId,
      name: st?.full_name ?? 'Unknown student',
      enrollment: st?.enrollment_number ?? '',
      branch: st?.branch ?? null,
      stage_key: stageKey,
      cleared_before: before.filter((m) => CLEARED_STATUSES.has(resMap.get(m.key)?.status ?? '')).length,
      total_before: before.length,
      last_gate: gate ? { key: gate.key, score: resMap.get(gate.key)?.score ?? null } : null,
      registered_at: registeredAt.toISOString(),
    };
  };

  const pending: AiApprovalRow[] = [];
  for (const reg of registrations) {
    const d = driveById.get(reg.drive_id)!;
    const key = k(reg.drive_id, reg.student_id);
    const built = buildStudentStages(
      d.modules.filter((m) => m.enabled),
      resultsBy.get(key) ?? new Map(),
      undefined,
      unlocksBy.get(key) ?? new Set(),
    );
    const next = built.stages.find((s) => s.locked);
    if (!next || next.kind !== 'ai' || next.lock_reason !== 'manual') continue;
    pending.push({ ...base(reg.drive_id, reg.student_id, next.key, reg.created_at), approved_by: null, approved_at: null, stage_status: null });
  }

  const aiKeys = new Map(aiDrives.map((d) => [d.id, new Set(d.modules.filter((m) => m.kind === 'ai').map((m) => m.key))]));
  const registeredAt = new Map(registrations.map((r) => [k(r.drive_id, r.student_id), r.created_at]));
  const approved: AiApprovalRow[] = unlocks
    .filter((u) => aiKeys.get(u.drive_id)?.has(u.stage_key) && registeredAt.has(k(u.drive_id, u.student_id)))
    .map((u) => ({
      ...base(u.drive_id, u.student_id, u.stage_key, registeredAt.get(k(u.drive_id, u.student_id))!),
      approved_by: u.granted_by_name ?? null,
      approved_at: u.created_at.toISOString(),
      stage_status: resultsBy.get(k(u.drive_id, u.student_id))?.get(u.stage_key)?.status ?? 'notStarted',
    }));

  const byDriveThenName = (a: AiApprovalRow, b: AiApprovalRow) =>
    a.drive_name.localeCompare(b.drive_name) || a.name.localeCompare(b.name);
  pending.sort(byDriveThenName);
  approved.sort((a, b) => (b.approved_at ?? '').localeCompare(a.approved_at ?? ''));
  return { pending, approved, drives: aiDrives.map((d) => ({ id: d.id, name: d.name, company: d.company })) };
}

export async function listAiApprovals(tenantId: string, q: QueryAiApprovalsInput) {
  const all = await collect(tenantId, q.drive_id);
  const term = q.search?.toLowerCase();
  const match = (r: AiApprovalRow) => !term || `${r.name} ${r.enrollment}`.toLowerCase().includes(term);
  const rows = (q.status === 'approved' ? all.approved : all.pending).filter(match);
  const page = q.page ?? 1;
  const limit = q.limit ?? 20;
  const totalPages = Math.max(1, Math.ceil(rows.length / limit));
  // The drive filter list always covers every live AI drive, even when one drive is selected.
  const drives = q.drive_id ? (await collect(tenantId)).drives : all.drives;
  return {
    data: rows.slice((page - 1) * limit, page * limit),
    pagination: { page, limit, total: rows.length, total_pages: totalPages, has_next: page < totalPages, has_prev: page > 1 },
    counts: { pending: all.pending.filter(match).length, approved: all.approved.filter(match).length },
    drives,
  };
}

export async function approveAiRounds(tenantId: string, actor: StaffActor, data: ApproveAiRoundsInput) {
  const groups = new Map<string, { drive_id: string; stage_key: string; student_ids: string[] }>();
  for (const it of data.items) {
    const key = `${it.drive_id}::${it.stage_key}`;
    const g = groups.get(key) ?? { drive_id: it.drive_id, stage_key: it.stage_key, student_ids: [] };
    g.student_ids.push(it.student_id);
    groups.set(key, g);
  }
  let approved = 0;
  for (const g of groups.values()) {
    const res = await unlockStages(g.drive_id, tenantId, actor, {
      student_ids: g.student_ids,
      stage_key: g.stage_key,
      reason: data.reason?.trim() || 'Approved by Super Admin',
    });
    approved += res.unlocked;
  }
  return { approved };
}

export async function revokeAiRound(tenantId: string, actor: StaffActor, data: RevokeAiRoundInput) {
  const res = await revokeUnlock(data.drive_id, data.student_id, data.stage_key, tenantId, actor);
  if (res.revoked) {
    const drive = await prisma.prDrive.findFirst({ where: { id: data.drive_id, tenant_id: tenantId }, select: { name: true } });
    void notifyStudents({
      tenantId,
      studentIds: [data.student_id],
      type: 'stage',
      title: `${data.stage_key} approval withdrawn`,
      body: `${drive?.name ?? 'Your drive'} — ${data.stage_key} is on hold again. Your TPO cell will let you know when it reopens.`,
      data: { route: 'drive', drive_id: data.drive_id, stage: data.stage_key },
    });
  }
  return { success: true, revoked: res.revoked };
}
