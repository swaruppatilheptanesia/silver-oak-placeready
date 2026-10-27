/**
 * Batch J (SR 28/36) — in-app notifications for every PlaceReady user, plus mobile push (FCM).
 *
 * Every helper here is BEST-EFFORT: it catches and logs, so a notification can never break the action that
 * triggered it (mirrors the SOU portal's notification.service). Recipients are pr_users ids; students are
 * mapped from pr_students.id → user_id. Push runs after the rows are written and is never awaited by callers.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../../config/database';
import { logger } from '../../config/logger';
import { NotFoundError } from '../../shared/errors';
import { paginate } from '../../shared/utils/pagination';
import { pushEnabled, sendPush } from '../../shared/utils/push';
import { resolveUserScope, studentInUserScope } from '../../shared/utils/user-scope';
import type { DeviceInput, QueryNotificationsInput, SouEventWebhookInput } from './pr-notifications.schema';

/** Where a notification leads (mobile deep link / console navigation). */
export interface NotificationData {
  route?: 'drive' | 'drive_report' | 'drives' | 'mock' | 'mock_review' | 'grading' | 'interviews' | 'deletion' | 'inbox';
  drive_id?: string;
  session_id?: string;
  sou_event_id?: string;
  nudge_id?: string;
  student_id?: string;
  stage?: string;
  [key: string]: unknown;
}

export interface NotifyInput {
  tenantId: string;
  type: string;
  title: string;
  body?: string | null;
  data?: NotificationData;
}

const STAFF_TPO_ROLES = ['tpo_admin', 'tpo_employee'] as const;

// ---------------------------------------------------------------------------
// Senders
// ---------------------------------------------------------------------------

/** Create one notification per user and push it to their devices. Never throws; returns the count created. */
export async function notifyUsers(input: NotifyInput & { userIds: string[] }): Promise<number> {
  try {
    const userIds = [...new Set(input.userIds.filter(Boolean))];
    if (!userIds.length) return 0;
    const data = (input.data ?? {}) as Prisma.InputJsonValue;
    await prisma.prNotification.createMany({
      data: userIds.map((user_id) => ({
        tenant_id: input.tenantId,
        user_id,
        type: input.type,
        title: input.title.slice(0, 200),
        body: input.body ?? null,
        data,
      })),
    });
    if (pushEnabled()) void pushToUsers(userIds, input);
    return userIds.length;
  } catch (err) {
    logger.warn({ err, type: input.type }, 'Notification create failed');
    return 0;
  }
}

async function pushToUsers(userIds: string[], input: NotifyInput) {
  try {
    const devices = await prisma.prDeviceToken.findMany({ where: { user_id: { in: userIds } }, select: { token: true } });
    if (!devices.length) return;
    const { dead } = await sendPush(
      devices.map((d) => d.token),
      { title: input.title, body: input.body, data: { type: input.type, ...(input.data ?? {}) } },
    );
    if (dead.length) await prisma.prDeviceToken.deleteMany({ where: { token: { in: dead } } });
  } catch (err) {
    logger.warn({ err }, 'Push delivery failed');
  }
}

/** pr_students.id → pr_users.id for the given students (unknown ids are skipped). */
async function userIdsForStudents(tenantId: string, studentIds: string[]): Promise<string[]> {
  if (!studentIds.length) return [];
  const rows = await prisma.student.findMany({
    where: { tenant_id: tenantId, id: { in: [...new Set(studentIds)] } },
    select: { user_id: true },
  });
  return rows.map((r) => r.user_id);
}

/** Notify students by pr_students.id. Never throws. */
export async function notifyStudents(input: NotifyInput & { studentIds: string[] }): Promise<number> {
  try {
    return notifyUsers({ ...input, userIds: await userIdsForStudents(input.tenantId, input.studentIds) });
  } catch (err) {
    logger.warn({ err, type: input.type }, 'Student notification failed');
    return 0;
  }
}

/**
 * Notify staff: active TPO users (tpo_admin + tpo_employee by default, or `roles`) and — when `facultyFor`
 * is a student id — faculty coordinators whose assigned scope covers that student. Never throws.
 */
export async function notifyStaff(
  input: NotifyInput & { roles?: readonly string[]; facultyFor?: string | null; excludeUserId?: string | null },
): Promise<number> {
  try {
    const roles = input.roles ?? STAFF_TPO_ROLES;
    const users = await prisma.user.findMany({
      where: {
        tenant_id: input.tenantId,
        is_active: true,
        role: { in: [...roles, ...(input.facultyFor ? ['faculty_coordinator'] : [])] as never },
      },
      select: { id: true, role: true, department: true, institutes: true, courses: true, branches: true },
    });
    let student: { institute: string | null; course: string | null; branch: string | null; department: string | null } | null = null;
    if (input.facultyFor) {
      student = await prisma.student.findFirst({
        where: { id: input.facultyFor, tenant_id: input.tenantId },
        select: { institute: true, course: true, branch: true, department: true },
      });
    }
    const userIds = users
      .filter((u) => {
        if (u.role !== 'faculty_coordinator') return roles.includes(u.role);
        return !!student && studentInUserScope(student, resolveUserScope(u as never));
      })
      .map((u) => u.id)
      .filter((id) => id !== input.excludeUserId);
    return notifyUsers({ ...input, userIds });
  } catch (err) {
    logger.warn({ err, type: input.type }, 'Staff notification failed');
    return 0;
  }
}

/**
 * Match external student references (SOU ids / enrollment numbers) to local pr_students rows: by id
 * first, then by enrollment number — PlaceReady signups get their own uuid, so ids alone can miss.
 */
export async function resolveStudents(
  tenantId: string,
  refs: { id?: string | null; enrollment_number?: string | null }[],
): Promise<{ id: string; user_id: string }[]> {
  const ids = [...new Set(refs.map((r) => r.id).filter((v): v is string => !!v))];
  const enrollments = [...new Set(refs.map((r) => r.enrollment_number?.trim()).filter((v): v is string => !!v))];
  if (!ids.length && !enrollments.length) return [];
  const rows = await prisma.student.findMany({
    where: {
      tenant_id: tenantId,
      OR: [...(ids.length ? [{ id: { in: ids } }] : []), ...(enrollments.length ? [{ enrollment_number: { in: enrollments } }] : [])],
    },
    select: { id: true, user_id: true },
  });
  return [...new Map(rows.map((r) => [r.id, r])).values()];
}

/** A student's display name for staff messages (falls back to "A student"). */
export async function studentName(tenantId: string, studentId: string): Promise<string> {
  const s = await prisma.student.findFirst({ where: { id: studentId, tenant_id: tenantId }, select: { full_name: true } }).catch(() => null);
  return s?.full_name?.trim() || 'A student';
}

// ---------------------------------------------------------------------------
// Inbox (any signed-in user — own rows only)
// ---------------------------------------------------------------------------

export async function getMine(tenantId: string, userId: string, query: QueryNotificationsInput) {
  const page = query.page ?? 1;
  const limit = query.limit ?? 20;
  const where = { tenant_id: tenantId, user_id: userId, ...(query.unread_only ? { read: false } : {}) };
  const [rows, total, unread] = await Promise.all([
    prisma.prNotification.findMany({ where, orderBy: { created_at: 'desc' }, skip: (page - 1) * limit, take: limit }),
    prisma.prNotification.count({ where }),
    prisma.prNotification.count({ where: { tenant_id: tenantId, user_id: userId, read: false } }),
  ]);
  return {
    data: rows.map((r) => ({ id: r.id, type: r.type, title: r.title, body: r.body, data: r.data, read: r.read, created_at: r.created_at })),
    unread_count: unread,
    pagination: paginate(page, limit, total),
  };
}

/** Keep the nudge "read" stats in sync when a nudge notification is read (student recipients only). */
async function syncNudgeReads(tenantId: string, userId: string, nudgeIds: string[]) {
  if (!nudgeIds.length) return;
  const student = await prisma.student.findFirst({ where: { tenant_id: tenantId, user_id: userId }, select: { id: true } });
  if (!student) return;
  await prisma.prNudgeRecipient.updateMany({
    where: { tenant_id: tenantId, student_id: student.id, nudge_id: { in: nudgeIds }, read: false },
    data: { read: true, read_at: new Date() },
  });
}

const nudgeIdOf = (data: unknown) => {
  const v = (data as NotificationData | null)?.nudge_id;
  return typeof v === 'string' ? v : null;
};

export async function markRead(tenantId: string, userId: string, id: string) {
  const row = await prisma.prNotification.findFirst({ where: { id, tenant_id: tenantId, user_id: userId } });
  if (!row) throw new NotFoundError('Notification', 'PR_NOTIFICATION_NOT_FOUND');
  if (!row.read) {
    await prisma.prNotification.update({ where: { id }, data: { read: true, read_at: new Date() } });
    const nudgeId = nudgeIdOf(row.data);
    if (nudgeId) await syncNudgeReads(tenantId, userId, [nudgeId]).catch(() => undefined);
  }
  return { success: true };
}

export async function markAllRead(tenantId: string, userId: string) {
  const unread = await prisma.prNotification.findMany({
    where: { tenant_id: tenantId, user_id: userId, read: false },
    select: { data: true },
  });
  const { count } = await prisma.prNotification.updateMany({
    where: { tenant_id: tenantId, user_id: userId, read: false },
    data: { read: true, read_at: new Date() },
  });
  const nudgeIds = unread.map((r) => nudgeIdOf(r.data)).filter((v): v is string => !!v);
  await syncNudgeReads(tenantId, userId, nudgeIds).catch(() => undefined);
  return { updated: count };
}

// ---------------------------------------------------------------------------
// Devices (FCM tokens)
// ---------------------------------------------------------------------------

/** Register / refresh this device's token for the caller (a shared phone moves to whoever signed in last). */
export async function registerDevice(tenantId: string, userId: string, input: DeviceInput) {
  await prisma.prDeviceToken.upsert({
    where: { token: input.token },
    create: { tenant_id: tenantId, user_id: userId, token: input.token, platform: input.platform },
    update: { tenant_id: tenantId, user_id: userId, platform: input.platform },
  });
  return { success: true, push_enabled: pushEnabled() };
}

export async function unregisterDevice(userId: string, token: string) {
  await prisma.prDeviceToken.deleteMany({ where: { token, user_id: userId } });
  return { success: true };
}

// ---------------------------------------------------------------------------
// SOU portal → PlaceReady webhook (SR 36)
// ---------------------------------------------------------------------------

function fmtEventDate(raw?: string | null): string | null {
  if (!raw) return null;
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? null : d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

/** An SOU event was published / students were assigned → notify the matching PlaceReady students. */
export async function handleSouEventWebhook(input: SouEventWebhookInput) {
  const tenant = await prisma.tenant.findUnique({ where: { slug: input.tenant_slug }, select: { id: true } });
  if (!tenant) throw new NotFoundError('Tenant', 'PR_TENANT_NOT_FOUND');
  const students = await resolveStudents(tenant.id, input.students);
  const drive = await prisma.prDrive.findFirst({
    where: { tenant_id: tenant.id, sou_event_id: input.event.id },
    select: { id: true },
  });
  const title = input.event.title.trim() || 'Placement drive';
  const when = [fmtEventDate(input.event.date), input.event.venue?.trim()].filter(Boolean).join(' · ');
  const notified = await notifyUsers({
    tenantId: tenant.id,
    userIds: students.map((s) => s.user_id),
    type: 'sou_event',
    title: input.kind === 'published' ? `New drive: ${title}` : `You've been added to ${title}`,
    body: when ? `${when}. Check the details in the Drives tab.` : 'Check the details in the Drives tab.',
    data: { route: drive ? 'drive' : 'drives', sou_event_id: input.event.id, ...(drive ? { drive_id: drive.id } : {}) },
  });
  return { received: input.students.length, matched: students.length, notified };
}
