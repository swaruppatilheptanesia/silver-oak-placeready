import { prisma } from '../../config/database';
import { NotFoundError } from '../../shared/errors';
import { paginate } from '../../shared/utils/pagination';
import { fetchAllStudents, attrsOf, ensureTenantReadiness, type SouStudent } from '../pr-readiness/pr-readiness.service';
import { souGetEvent, souGetEvents } from '../../shared/utils/sou-client';
import { getFeatureFlags } from '../pr-config/pr-config.service';
import { BusinessRuleError } from '../../shared/errors';
import type { AudienceInput, SendNudgeInput, QueryNudgesInput } from './pr-nudges.schema';

const APTITUDE_GATE = 60;

/** The set of SOU Student.ids registered/assigned to a SOU campus drive (event), + the event title. */
async function driveRegisteredIds(token: string, driveId: string): Promise<{ ids: string[]; title: string }> {
  const event = (await souGetEvent(driveId)) as
    | { title?: string; assigned_students?: Array<{ student_id?: string; student?: { id?: string } }> }
    | null;
  const assigned = event?.assigned_students ?? [];
  const ids = [
    ...new Set(
      assigned
        .map((r) => String(r.student_id ?? r.student?.id ?? ''))
        .filter((id) => id && id !== 'undefined' && id !== 'null'),
    ),
  ];
  return { ids, title: event?.title?.trim() || 'Drive' };
}

/** SOU Student.ids whose current readiness band is one of `bands`. */
async function bandIds(tenantId: string, bands: string[]): Promise<Set<string>> {
  await ensureTenantReadiness(tenantId);
  const rows = await prisma.prReadiness.findMany({
    where: { tenant_id: tenantId, band: { in: bands } },
    select: { student_id: true },
  });
  return new Set(rows.map((r) => r.student_id));
}

/** SOU Student.ids in the at-risk readiness bands (overall < 61%). */
async function atRiskIds(tenantId: string): Promise<Set<string>> {
  return bandIds(tenantId, ['Developing', 'Beginner']);
}

/** SOU Student.ids with at least one stage result in any of `statuses`. */
async function stageStatusIds(tenantId: string, statuses: string[]): Promise<Set<string>> {
  const rows = await prisma.prStageResult.findMany({
    where: { tenant_id: tenantId, status: { in: statuses } },
    select: { student_id: true },
  });
  return new Set(rows.map((r) => r.student_id));
}

/** SOU Student.ids with any aptitude stage result below the gate. */
async function gatePendingIds(tenantId: string): Promise<Set<string>> {
  const rows = await prisma.prStageResult.findMany({
    where: { tenant_id: tenantId },
    select: { student_id: true, stage_key: true, score: true },
  });
  return new Set(
    rows
      .filter((r) => r.stage_key.toLowerCase().includes('aptitude') && typeof r.score === 'number' && (r.score as number) < APTITUDE_GATE)
      .map((r) => r.student_id),
  );
}

/**
 * Resolve a COMPOSITE audience into a concrete set of SOU Student.ids + a human label.
 * Each dimension (drive → institute/course/branch → cohort) is an optional filter applied by
 * intersection (AND); unset dimensions impose no constraint.
 */
async function resolveRecipients(
  tenantId: string,
  token: string,
  a: AudienceInput,
): Promise<{ ids: string[]; label: string }> {
  const parts: string[] = [];
  let students: Map<string, SouStudent> | null = null;
  const loadStudents = async () => (students ??= await fetchAllStudents(tenantId));

  // 1. Base set — a drive's registered students, else the whole student universe.
  let ids: string[];
  if (a.drive_id) {
    const drive = await driveRegisteredIds(token, a.drive_id);
    ids = drive.ids;
    parts.push(`${drive.title} · registered`);
  } else {
    ids = [...(await loadStudents()).keys()];
  }

  // 2. Institute / course / branch filter (case-insensitive name equality via attrsOf).
  const wantInstitute = (a.institute ?? '').trim().toLowerCase();
  const wantCourse = (a.course ?? '').trim().toLowerCase();
  const wantBranch = (a.branch ?? '').trim().toLowerCase();
  if (wantInstitute || wantCourse || wantBranch) {
    const map = await loadStudents();
    ids = ids.filter((id) => {
      const at = attrsOf(map.get(id));
      if (wantInstitute && at.institute.toLowerCase() !== wantInstitute) return false;
      if (wantCourse && at.course.toLowerCase() !== wantCourse) return false;
      if (wantBranch && at.branch.toLowerCase() !== wantBranch) return false;
      return true;
    });
    parts.push([a.institute, a.course, a.branch].filter(Boolean).join(' › '));
  }

  // 3. Cohort filter.
  if (a.cohort === 'at_risk') {
    const allowed = await atRiskIds(tenantId);
    ids = ids.filter((id) => allowed.has(id));
    parts.push('At-risk students');
  } else if (a.cohort === 'placement_ready') {
    const allowed = await bandIds(tenantId, ['Placement Ready', 'Highly Recommended']);
    ids = ids.filter((id) => allowed.has(id));
    parts.push('Placement Ready & above');
  } else if (a.cohort === 'job_ready') {
    const allowed = await bandIds(tenantId, ['Job Ready']);
    ids = ids.filter((id) => allowed.has(id));
    parts.push('Job Ready');
  } else if (a.cohort === 'gate_pending') {
    const allowed = await gatePendingIds(tenantId);
    ids = ids.filter((id) => allowed.has(id));
    parts.push('Aptitude gate pending');
  } else if (a.cohort === 'failed_stage') {
    const allowed = await stageStatusIds(tenantId, ['failed']);
    ids = ids.filter((id) => allowed.has(id));
    parts.push('Failed a stage');
  } else if (a.cohort === 'not_started') {
    // Not begun any stage: none of their results are passed/completed/active/failed.
    const started = await stageStatusIds(tenantId, ['passed', 'completed', 'active', 'failed']);
    ids = ids.filter((id) => !started.has(id));
    parts.push('Not started');
  }

  ids = [...new Set(ids)];
  const label = `${parts.length ? parts.join(' · ') : 'All students'} · ${ids.length}`;
  return { ids, label };
}

/** Live reach preview for a candidate audience (no persistence). */
export async function getAudience(tenantId: string, token: string, a: AudienceInput) {
  const { ids, label } = await resolveRecipients(tenantId, token, a);
  return { count: ids.length, label };
}

/** SOU campus drives (events) usable as a nudge audience source — proxied via the forwarded token. */
export async function listDrives(token: string) {
  const resp = (await souGetEvents({ limit: '100' })) as
    | { data?: Array<{ id: string; title?: string; company?: { name?: string } | null }>; items?: Array<{ id: string; title?: string; company?: { name?: string } | null }> }
    | null;
  const rows = resp?.data ?? resp?.items ?? [];
  return {
    data: rows.map((e) => ({ id: String(e.id), title: e.title ?? 'Untitled drive', company: e.company?.name ?? null })),
  };
}

/** Compose + send a nudge — materializes one recipient row per targeted student. */
export async function sendNudge(tenantId: string, userId: string, token: string, input: SendNudgeInput) {
  // Feature-flag kill switch: when notifications are disabled, sending is blocked (graceful 422).
  const flags = await getFeatureFlags(tenantId);
  if (!flags.notifications_send_enabled) {
    throw new BusinessRuleError('Notifications are currently disabled by an administrator', 'PR_NOTIFICATIONS_DISABLED');
  }
  const { ids, label } = await resolveRecipients(tenantId, token, input.audience);
  const nudge = await prisma.prNudge.create({
    data: {
      tenant_id: tenantId,
      title: input.title ?? null,
      message: input.message,
      audience_kind: 'composite',
      audience_ref: input.audience.drive_id ?? input.audience.institute ?? input.audience.cohort ?? null,
      audience_branch: input.audience.branch ?? null,
      audience_label: label,
      recipient_count: ids.length,
      created_by: userId,
    },
  });
  if (ids.length) {
    await prisma.prNudgeRecipient.createMany({
      data: ids.map((sid) => ({ tenant_id: tenantId, nudge_id: nudge.id, student_id: sid })),
      skipDuplicates: true,
    });
  }
  return { id: nudge.id, recipient_count: ids.length };
}

/** Staff "Sent" list — paginated, with recipient + read counts. */
export async function listSent(tenantId: string, query: QueryNudgesInput) {
  const page = query.page ?? 1;
  const limit = query.limit ?? 20;
  const [rows, total] = await Promise.all([
    prisma.prNudge.findMany({
      where: { tenant_id: tenantId },
      orderBy: { created_at: 'desc' },
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.prNudge.count({ where: { tenant_id: tenantId } }),
  ]);
  const ids = rows.map((r) => r.id);
  const reads = ids.length
    ? await prisma.prNudgeRecipient.groupBy({ by: ['nudge_id'], where: { nudge_id: { in: ids }, read: true }, _count: { _all: true } })
    : [];
  const readMap = new Map(reads.map((r) => [r.nudge_id, r._count._all]));
  const data = rows.map((r) => ({
    id: r.id,
    title: r.title,
    message: r.message,
    audience_kind: r.audience_kind,
    audience_label: r.audience_label,
    recipient_count: r.recipient_count,
    read_count: readMap.get(r.id) ?? 0,
    created_at: r.created_at,
  }));
  return { data, pagination: paginate(page, limit, total) };
}

/** A student's in-app nudge inbox (newest first). `id` is the recipient row id (used for mark-read). */
export async function getMyNudges(tenantId: string, studentId: string) {
  const rows = await prisma.prNudgeRecipient.findMany({
    where: { tenant_id: tenantId, student_id: studentId },
    orderBy: { created_at: 'desc' },
    include: { nudge: { select: { title: true, message: true, created_at: true } } },
  });
  return {
    data: rows.map((r) => ({
      id: r.id,
      title: r.nudge.title,
      message: r.nudge.message,
      read: r.read,
      created_at: r.nudge.created_at,
    })),
  };
}

/** Mark one of the caller's nudge receipts read. */
export async function markMyNudgeRead(tenantId: string, studentId: string, recipientId: string) {
  const rec = await prisma.prNudgeRecipient.findFirst({ where: { id: recipientId, tenant_id: tenantId, student_id: studentId } });
  if (!rec) throw new NotFoundError('Nudge', 'PR_NUDGE_NOT_FOUND');
  if (!rec.read) await prisma.prNudgeRecipient.update({ where: { id: recipientId }, data: { read: true, read_at: new Date() } });
  return { success: true };
}
