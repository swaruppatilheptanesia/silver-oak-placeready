import { Prisma } from '@prisma/client';
import { prisma } from '../../config/database';
import { logger } from '../../config/logger';
import { NotFoundError } from '../../shared/errors';
import { paginate } from '../../shared/utils/pagination';
import { scopeIsEmpty, studentInUserScope, type UserScope } from '../../shared/utils/user-scope';
import type { QueryReadinessStudentsInput } from './pr-readiness.schema';

// ---------------------------------------------------------------------------
// Weighted-pillar readiness model
// ---------------------------------------------------------------------------
// A stage's pillar is decided by string convention on its `stage_key` (there is no test-type FK on a
// drive module). Weights are code constants for now (Phase 7 governance may make them editable).

interface Pillar {
  key: string;
  label: string;
  weight: number;
  match: (normalizedKey: string) => boolean;
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

export const READINESS_PILLARS: Pillar[] = [
  { key: 'aptitude', label: 'Aptitude', weight: 25, match: (k) => k.includes('aptitude') || k.includes('quant') || k.includes('reasoning') || k.includes('logical') },
  { key: 'technical', label: 'Technical', weight: 30, match: (k) => k.includes('technical') || k.includes('coding') || k.includes('code') || k.includes('sql') || k.includes('debug') || k.includes('program') },
  { key: 'communication', label: 'Communication', weight: 20, match: (k) => k.includes('hr') || k.includes('communication') || k.includes('voice') || k.includes('english') || k.includes('interview') || k.includes('speaking') },
  { key: 'psychometric', label: 'Psychometric', weight: 15, match: (k) => k.includes('psycho') || k.includes('personality') || k.includes('behaviou') },
  { key: 'gd', label: 'Group Discussion', weight: 10, match: (k) => k.includes('gd') || k.includes('group') || k.includes('discussion') },
];
const OTHER_PILLAR: Pillar = { key: 'other', label: 'Other', weight: 5, match: () => true };

export function pillarFor(stageKey: string): Pillar {
  const k = norm(stageKey);
  return READINESS_PILLARS.find((p) => p.match(k)) ?? OTHER_PILLAR;
}

/** 5-tier readiness band (mirrors pr-assessment.service.bandFor). */
export function bandFor(pct: number): string {
  if (pct >= 91) return 'Highly Recommended';
  if (pct >= 76) return 'Placement Ready';
  if (pct >= 61) return 'Job Ready';
  if (pct >= 41) return 'Developing';
  return 'Beginner';
}

export interface PillarScore { score: number; weight: number; count: number }
export interface ComputedReadiness {
  overall: number;
  band: string;
  pillars: Record<string, PillarScore>;
  stages_total: number;
  drives_total: number;
}

interface StageRow { stage_key: string; score: number | null; drive_id: string }

/** Pure weighted-pillar computation over a student's stage results. */
export function computeReadiness(rows: StageRow[]): ComputedReadiness {
  const scored = rows.filter((r) => typeof r.score === 'number') as { stage_key: string; score: number; drive_id: string }[];
  const agg = new Map<string, { label: string; weight: number; sum: number; count: number }>();
  for (const r of scored) {
    const p = pillarFor(r.stage_key);
    const cur = agg.get(p.key) ?? { label: p.label, weight: p.weight, sum: 0, count: 0 };
    cur.sum += r.score;
    cur.count += 1;
    agg.set(p.key, cur);
  }
  const pillars: Record<string, PillarScore> = {};
  let weightedSum = 0;
  let weightTotal = 0;
  for (const v of agg.values()) {
    const score = Math.round(v.sum / v.count);
    pillars[v.label] = { score, weight: v.weight, count: v.count };
    weightedSum += score * v.weight;
    weightTotal += v.weight;
  }
  const overall = weightTotal ? Math.round(weightedSum / weightTotal) : 0;
  return {
    overall,
    band: bandFor(overall),
    pillars,
    stages_total: scored.length,
    drives_total: new Set(scored.map((r) => r.drive_id)).size,
  };
}

function upsertData(tenantId: string, studentId: string, r: ComputedReadiness) {
  const common = {
    overall: r.overall,
    band: r.band,
    pillars: r.pillars as unknown as Prisma.InputJsonValue,
    stages_total: r.stages_total,
    drives_total: r.drives_total,
  };
  return {
    where: { tenant_id_student_id: { tenant_id: tenantId, student_id: studentId } },
    create: { tenant_id: tenantId, student_id: studentId, ...common },
    update: { ...common, computed_at: new Date() },
  };
}

/**
 * Append a readiness snapshot for each student whose overall/band differs from their latest snapshot
 * (SR 43 "readiness over time"). Best-effort — history must never break a recompute.
 */
async function recordSnapshots(tenantId: string, computed: Map<string, ComputedReadiness>): Promise<void> {
  if (!computed.size) return;
  try {
    const latest = await prisma.prReadinessSnapshot.findMany({
      where: { tenant_id: tenantId, student_id: { in: [...computed.keys()] } },
      orderBy: { computed_at: 'desc' },
      distinct: ['student_id'],
      select: { student_id: true, overall: true, band: true },
    });
    const last = new Map(latest.map((r) => [r.student_id, r]));
    const data = [...computed]
      .filter(([id, r]) => r.stages_total > 0 && (last.get(id)?.overall !== r.overall || last.get(id)?.band !== r.band))
      .map(([student_id, r]) => ({ tenant_id: tenantId, student_id, overall: r.overall, band: r.band, pillars: r.pillars as unknown as Prisma.InputJsonValue }));
    if (data.length) await prisma.prReadinessSnapshot.createMany({ data });
  } catch (err) {
    logger.warn({ err, tenantId }, 'Readiness snapshot write failed');
  }
}

/** Recompute + upsert one student's readiness from their stage results (pure DB, no SOU). */
export async function recomputeStudentReadiness(tenantId: string, studentId: string): Promise<ComputedReadiness> {
  const rows = await prisma.prStageResult.findMany({
    where: { tenant_id: tenantId, student_id: studentId },
    select: { stage_key: true, score: true, drive_id: true },
  });
  const r = computeReadiness(rows);
  await prisma.prReadiness.upsert(upsertData(tenantId, studentId, r));
  await recordSnapshots(tenantId, new Map([[studentId, r]]));
  return r;
}

/** Refresh readiness for every student who has stage results in the tenant (keeps the cache correct for
 *  seeded/legacy data written before the submit hook existed). */
export async function ensureTenantReadiness(tenantId: string): Promise<number> {
  const rows = await prisma.prStageResult.findMany({
    where: { tenant_id: tenantId },
    select: { student_id: true, stage_key: true, score: true, drive_id: true },
  });
  const byStudent = new Map<string, StageRow[]>();
  for (const r of rows) {
    const list = byStudent.get(r.student_id) ?? [];
    list.push({ stage_key: r.stage_key, score: r.score, drive_id: r.drive_id });
    byStudent.set(r.student_id, list);
  }
  const ops: Prisma.PrismaPromise<unknown>[] = [];
  const computed = new Map<string, ComputedReadiness>();
  for (const [studentId, srows] of byStudent) {
    const r = computeReadiness(srows);
    computed.set(studentId, r);
    ops.push(prisma.prReadiness.upsert(upsertData(tenantId, studentId, r)));
  }
  if (ops.length) await prisma.$transaction(ops);
  await recordSnapshots(tenantId, computed);
  return byStudent.size;
}

// ---------------------------------------------------------------------------
// Student attribute join (local PlaceReady Student table, scoped by tenant)
// ---------------------------------------------------------------------------

export interface SouStudent {
  id: string;
  full_name: string | null;
  enrollment_number: string | null;
  institute: string | null;
  course: string | null;
  branch: string | null;
  department: string | null;
  batch: string | null;
  pass_out_date: string | null;
  current_semester_cgpa: number | null;
  current_semester_cpi: number | null;
}

const STUDENT_ATTR_SELECT = {
  id: true,
  full_name: true,
  enrollment_number: true,
  institute: true,
  course: true,
  branch: true,
  department: true,
  batch: true,
  pass_out_date: true,
  current_semester_cgpa: true,
  current_semester_cpi: true,
} as const;

/** All students in the tenant, keyed by Student.id — the readiness/nudge/admin attribute join source. */
export async function fetchAllStudents(tenantId: string): Promise<Map<string, SouStudent>> {
  const rows = await prisma.student.findMany({
    where: { tenant_id: tenantId },
    select: STUDENT_ATTR_SELECT,
  });
  return new Map(rows.map((r) => [r.id, r]));
}

/**
 * Passing (graduation) year (SR 42): the batch end year ('2024-28' → 2028, '2024-2028' → 2028), else the
 * year in pass_out_date. null when neither gives one.
 */
export function passingYearOf(batch: string | null | undefined, passOutDate?: string | null): number | null {
  const m = /^\s*(\d{4})\s*[-–/]\s*(\d{2}|\d{4})\s*$/.exec(batch ?? '');
  if (m) {
    const end = m[2].length === 2 ? Number(m[1].slice(0, 2) + m[2]) : Number(m[2]);
    return end < Number(m[1]) ? end + 100 : end;
  }
  const y = /(19|20)\d{2}/.exec(passOutDate ?? '');
  return y ? Number(y[0]) : null;
}

export function attrsOf(s?: SouStudent) {
  return {
    name: s?.full_name ?? 'Unknown',
    roll: s?.enrollment_number ?? '',
    institute: s?.institute ?? '',
    course: s?.course ?? '',
    branch: s?.branch ?? s?.department ?? '',
    batch: s?.batch ?? '',
    passing_year: passingYearOf(s?.batch, s?.pass_out_date),
    cgpa: s?.current_semester_cgpa ?? s?.current_semester_cpi ?? null,
  };
}

/** Faculty scope check on a student row (raw department included — attrsOf folds it into branch). */
export function inScopeStudent(s: SouStudent | undefined, scope: UserScope | null): boolean {
  if (!scope) return true;
  return !!s && studentInUserScope(s, scope);
}

/** 404 unless the student exists in the tenant and is inside the caller's scope. */
export async function assertStudentInScope(tenantId: string, studentId: string, scope: UserScope | null): Promise<SouStudent> {
  const s = await prisma.student.findFirst({ where: { id: studentId, tenant_id: tenantId }, select: STUDENT_ATTR_SELECT });
  if (!s || !inScopeStudent(s, scope)) throw new NotFoundError('Student', 'PR_STUDENT_NOT_FOUND');
  return s;
}

// ---------------------------------------------------------------------------
// Read endpoints (staff; join readiness × SOU attributes)
// ---------------------------------------------------------------------------

export async function getOverview(tenantId: string, scope: UserScope | null = null) {
  await ensureTenantReadiness(tenantId);
  const [rows, students] = await Promise.all([
    prisma.prReadiness.findMany({ where: { tenant_id: tenantId } }),
    fetchAllStudents(tenantId),
  ]);
  const enriched = rows.filter((r) => inScopeStudent(students.get(r.student_id), scope)).map((r) => ({ overall: r.overall, band: r.band, pillars: r.pillars as unknown as Record<string, PillarScore>, a: attrsOf(students.get(r.student_id)) }));

  const total_assessed = enriched.length;
  const avg_overall = total_assessed ? Math.round(enriched.reduce((s, e) => s + e.overall, 0) / total_assessed) : 0;

  const band_mix: Record<string, number> = {};
  for (const e of enriched) band_mix[e.band] = (band_mix[e.band] ?? 0) + 1;

  const pillarAgg = new Map<string, { sum: number; count: number }>();
  for (const e of enriched) {
    for (const [label, v] of Object.entries(e.pillars ?? {})) {
      const c = pillarAgg.get(label) ?? { sum: 0, count: 0 };
      c.sum += v.score;
      c.count += 1;
      pillarAgg.set(label, c);
    }
  }
  const pillar_avg = [...pillarAgg].map(([label, v]) => ({ label, avg: Math.round(v.sum / v.count) })).sort((a, b) => b.avg - a.avg);

  const collegeAgg = new Map<string, { count: number; sum: number; band_mix: Record<string, number> }>();
  for (const e of enriched) {
    const key = e.a.institute || '—';
    const c = collegeAgg.get(key) ?? { count: 0, sum: 0, band_mix: {} };
    c.count += 1;
    c.sum += e.overall;
    c.band_mix[e.band] = (c.band_mix[e.band] ?? 0) + 1;
    collegeAgg.set(key, c);
  }
  const colleges = [...collegeAgg]
    .map(([institute, v]) => ({ institute, count: v.count, avg: Math.round(v.sum / v.count), band_mix: v.band_mix }))
    .sort((a, b) => b.avg - a.avg);

  const branchAgg = new Map<string, { count: number; sum: number }>();
  for (const e of enriched) {
    const key = e.a.branch || '—';
    const c = branchAgg.get(key) ?? { count: 0, sum: 0 };
    c.count += 1;
    c.sum += e.overall;
    branchAgg.set(key, c);
  }
  const branches = [...branchAgg]
    .map(([branch, v]) => ({ branch, count: v.count, avg: Math.round(v.sum / v.count) }))
    .sort((a, b) => b.avg - a.avg);

  return { total_assessed, avg_overall, band_mix, pillar_avg, colleges, branches, scope_empty: scopeIsEmpty(scope) };
}

export async function getStudents(tenantId: string, query: QueryReadinessStudentsInput, scope: UserScope | null = null) {
  await ensureTenantReadiness(tenantId);
  const [rows, students] = await Promise.all([
    prisma.prReadiness.findMany({ where: { tenant_id: tenantId }, orderBy: { overall: 'desc' } }),
    fetchAllStudents(tenantId),
  ]);
  let list = rows.filter((r) => inScopeStudent(students.get(r.student_id), scope)).map((r) => ({
    student_id: r.student_id,
    overall: r.overall,
    band: r.band,
    pillars: r.pillars as unknown as Record<string, PillarScore>,
    ...attrsOf(students.get(r.student_id)),
  }));

  const search = (query.search ?? '').trim().toLowerCase();
  if (search) list = list.filter((s) => s.name.toLowerCase().includes(search) || s.roll.toLowerCase().includes(search));
  if (query.band) list = list.filter((s) => s.band === query.band);
  if (query.institute) list = list.filter((s) => s.institute === query.institute);
  if (query.course) list = list.filter((s) => s.course === query.course);
  if (query.branch) list = list.filter((s) => s.branch === query.branch);

  const page = query.page ?? 1;
  const limit = query.limit ?? 20;
  const total = list.length;
  const data = list.slice((page - 1) * limit, page * limit);
  return { data, pagination: paginate(page, limit, total) };
}

/**
 * A student's own readiness (self-serve, mobile). Same shape as `getStudent` minus the SOU admin
 * attribute join — a student token cannot call the admin students endpoint, and the mobile app
 * already has the student's profile from SOU `/students/me`. Practice attempts are excluded here by
 * construction: standalone (drive-less) attempts never write a `PrStageResult`, so they can't
 * inflate readiness.
 */
export async function getMyReadiness(tenantId: string, studentId: string) {
  let row = await prisma.prReadiness.findUnique({ where: { tenant_id_student_id: { tenant_id: tenantId, student_id: studentId } } });
  if (!row) {
    await recomputeStudentReadiness(tenantId, studentId);
    row = await prisma.prReadiness.findUnique({ where: { tenant_id_student_id: { tenant_id: tenantId, student_id: studentId } } });
  }

  const stageRows = await prisma.prStageResult.findMany({
    where: { tenant_id: tenantId, student_id: studentId },
    orderBy: { updated_at: 'desc' },
    select: { stage_key: true, status: true, score: true, drive_id: true },
  });
  const driveIds = [...new Set(stageRows.map((s) => s.drive_id))];
  const drives = driveIds.length
    ? await prisma.prDrive.findMany({ where: { id: { in: driveIds } }, select: { id: true, name: true } })
    : [];
  const driveName = new Map(drives.map((d) => [d.id, d.name]));

  const pillarsObj = (row?.pillars as unknown as Record<string, PillarScore>) ?? {};
  const pillars = Object.entries(pillarsObj).map(([label, v]) => ({ label, score: v.score, weight: v.weight, count: v.count }));
  const stages = stageRows.map((s) => ({
    stage_key: s.stage_key,
    pillar: pillarFor(s.stage_key).label,
    status: s.status,
    score: s.score,
    drive: driveName.get(s.drive_id) ?? '',
  }));

  return {
    overall: row?.overall ?? 0,
    band: row?.band ?? bandFor(0),
    stages_total: row?.stages_total ?? 0,
    drives_total: row?.drives_total ?? 0,
    pillars,
    stages,
  };
}

export async function getStudent(tenantId: string, studentId: string, scope: UserScope | null = null) {
  if (scope) await assertStudentInScope(tenantId, studentId, scope);
  let row = await prisma.prReadiness.findUnique({ where: { tenant_id_student_id: { tenant_id: tenantId, student_id: studentId } } });
  if (!row) {
    await recomputeStudentReadiness(tenantId, studentId);
    row = await prisma.prReadiness.findUnique({ where: { tenant_id_student_id: { tenant_id: tenantId, student_id: studentId } } });
  }

  const stageRows = await prisma.prStageResult.findMany({
    where: { tenant_id: tenantId, student_id: studentId },
    orderBy: { updated_at: 'desc' },
    select: { stage_key: true, status: true, score: true, drive_id: true },
  });
  const driveIds = [...new Set(stageRows.map((s) => s.drive_id))];
  const drives = driveIds.length
    ? await prisma.prDrive.findMany({ where: { id: { in: driveIds } }, select: { id: true, name: true } })
    : [];
  const driveName = new Map(drives.map((d) => [d.id, d.name]));

  const found = await prisma.student.findFirst({
    where: { id: studentId, tenant_id: tenantId },
    select: STUDENT_ATTR_SELECT,
  });
  const student = attrsOf(found ?? undefined);
  const pillarsObj = (row?.pillars as unknown as Record<string, PillarScore>) ?? {};
  const pillars = Object.entries(pillarsObj).map(([label, v]) => ({ label, score: v.score, weight: v.weight, count: v.count }));
  const stages = stageRows.map((s) => ({
    stage_key: s.stage_key,
    pillar: pillarFor(s.stage_key).label,
    status: s.status,
    score: s.score,
    drive: driveName.get(s.drive_id) ?? '',
  }));

  return {
    student,
    overall: row?.overall ?? 0,
    band: row?.band ?? bandFor(0),
    stages_total: row?.stages_total ?? 0,
    drives_total: row?.drives_total ?? 0,
    pillars,
    stages,
  };
}
