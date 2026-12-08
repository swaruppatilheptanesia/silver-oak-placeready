/**
 * Campus Employability Report — everything the TPO "Reports & Exports" page needs for one cohort,
 * computed in one call so the on-screen preview and the downloaded workbook can never disagree.
 *
 * Cohort = tenant students filtered by institute / course / branch / batch, optionally narrowed to one
 * drive (then scores come from that drive's stages only). Scoring model is the weighted-pillar readiness
 * model in pr-readiness.service (same pillars / bands as the dashboard and the student app).
 */
import { prisma } from '../../config/database';
import { NotFoundError } from '../../shared/errors';
import { writeAudit, type AuditActor } from '../../shared/utils/audit';
import {
  READINESS_PILLARS,
  computeReadiness,
  ensureTenantReadiness,
  fetchAllStudents,
  attrsOf,
  inScopeStudent,
  pillarFor,
  type PillarScore,
  type SouStudent,
} from '../pr-readiness/pr-readiness.service';
import { scopeIsEmpty, type UserScope } from '../../shared/utils/user-scope';
import { cohortSkills, skillBreakdown, type TestSkills } from './report-skills';
import { resolveDriveProgram } from '../pr-drives/drive-program';
import { driveScopeKey, readDriveSummary, readSummaries, studentScopeKey, type StudentAiSummary } from './ai-summary';
import type { EmployabilityReportQuery } from './pr-reports.schema';

// ---------------------------------------------------------------------------
// Constants shared with the rest of PlaceReady
// ---------------------------------------------------------------------------

export const BANDS = ['Highly Recommended', 'Placement Ready', 'Job Ready', 'Developing', 'Beginner'] as const;
/** Mirrors pr-nudges.service `atRiskIds` — Developing + Beginner (overall ≤ 60). */
const AT_RISK_BANDS = new Set<string>(['Developing', 'Beginner']);
/** Mirrors pr-drive.service — % below `drive.threshold` that still counts as "borderline". */
const ELIGIBILITY_MARGIN = 8;
const NOT_ASSESSED_CAP = 2000;
const IN_CHUNK = 5000;
const MIN_CORR_N = 10;

/** Fixed, per-pillar coaching action used in the per-student summary line. */
export const ACTION_BY_PILLAR: Record<string, string> = {
  Aptitude: 'timed aptitude drills — reasoning patterns, ratio & averages, probability.',
  Technical: 'applied coding labs and viva-style project defence.',
  Communication: 'prioritise mock HR interviews & self-presentation practice.',
  Psychometric: 'guided self-assessment and behavioural-interview preparation.',
  'Group Discussion': 'weekly moderated GD practice with structured feedback.',
  Other: 'targeted practice on the lagging module.',
};

type Attrs = ReturnType<typeof attrsOf>;

export interface AiSubScores {
  communication: number | null;
  technical_accuracy: number | null;
  confidence: number | null;
  relevance: number | null;
  overall: number | null;
  note: string | null;
}

export interface ReportCard {
  student_id: string;
  roll: string;
  name: string;
  institute: string;
  course: string;
  branch: string;
  batch: string;
  cgpa: number | null;
  overall: number;
  band: string;
  at_risk: boolean;
  pillars: Record<string, number>; // label → score (only pillars the student has)
  stages_total: number;
  drives_total: number;
  ai: AiSubScores | null;
  drive_eligibility: { readiness_avg: number; bucket: 'eligible' | 'borderline' | 'notEligible' } | null;
  summary: string;
  passing_year: number | null;
  rank: number; // 1-based by overall within the assessed cohort
  ahead_pct: number; // share of the assessed cohort this student is ahead of (0..100)
  written: number | null; // mean of Aptitude + Technical pillars
  live: number | null; // Communication pillar
  stages: Record<string, number | null>; // stage key → latest score
  rounds: Round[];
  skills: TestSkills[];
  ai_summary: (StudentAiSummary & { generated_at: Date }) | null; // cached AI SWOT (SR 37), null until generated
  work_on: { title: string; detail: string }[]; // AI actions when generated, else rule-based (workOnFor)
}

/** One interview / GD round with its rubric dimensions (shown as /10 on the report card). */
export interface Round {
  stage_key: string;
  kind: 'ai' | 'gd';
  drive_id: string;
  score: number | null; // 0..100
  dims: { label: string; score10: number }[];
  summary: string | null;
  strengths: string[];
  improvements: string[];
}

interface Assessed {
  student_id: string;
  a: Attrs;
  overall: number;
  band: string;
  pillars: Record<string, PillarScore>;
  stages_total: number;
  drives_total: number;
}

// ---------------------------------------------------------------------------
// Small numeric helpers
// ---------------------------------------------------------------------------

const r1 = (n: number) => Math.round(n * 10) / 10;
const r2 = (n: number) => Math.round(n * 100) / 100;

function mean(xs: number[]): number | null {
  return xs.length ? r1(xs.reduce((a, b) => a + b, 0) / xs.length) : null;
}

function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return r1(s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2);
}

/** Two-pass Pearson r; null when n < 3 or either series is constant. */
function pearson(pairs: [number, number][]): number | null {
  const n = pairs.length;
  if (n < 3) return null;
  const mx = pairs.reduce((s, p) => s + p[0], 0) / n;
  const my = pairs.reduce((s, p) => s + p[1], 0) / n;
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (const [x, y] of pairs) {
    const dx = x - mx;
    const dy = y - my;
    sxy += dx * dy;
    sxx += dx * dx;
    syy += dy * dy;
  }
  if (sxx === 0 || syy === 0) return null;
  return r2(Math.max(-1, Math.min(1, sxy / Math.sqrt(sxx * syy))));
}

function pct(part: number, whole: number): number {
  return whole ? r2(part / whole) : 0;
}

function chunk<T>(xs: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < xs.length; i += size) out.push(xs.slice(i, i + size));
  return out;
}

// ---------------------------------------------------------------------------
// Filters endpoint
// ---------------------------------------------------------------------------

/** Drives already tried by the self-heal in this process (an event with no posting stays null). */
const programHealTried = new Set<string>();
const PROGRAM_HEAL_BATCH = 10;

/**
 * Drive options for the Drive-report cascade (SR 47/50): every tenant drive with its program
 * (academic year + posting type). Drives linked to a campus drive but never resolved (created before
 * the program columns existed) are resolved from SOU here, a few per request, and persisted.
 */
export async function getDriveOptions(tenantId: string) {
  const select = { id: true, name: true, company: true, type: true, status: true, sou_event_id: true, academic_year: true, posting_type_id: true, posting_type: true, updated_at: true } as const;
  let drives = await prisma.prDrive.findMany({ where: { tenant_id: tenantId }, select, orderBy: { updated_at: 'desc' } });

  const pending = drives.filter((d) => d.sou_event_id && !d.academic_year && !d.posting_type_id && !programHealTried.has(d.id)).slice(0, PROGRAM_HEAL_BATCH);
  if (pending.length) {
    const healed = new Map<string, Awaited<ReturnType<typeof resolveDriveProgram>>>();
    for (let i = 0; i < pending.length; i += 3) {
      await Promise.all(
        pending.slice(i, i + 3).map(async (d) => {
          programHealTried.add(d.id);
          const p = await resolveDriveProgram(d.sou_event_id);
          if (p.academic_year || p.posting_type_id) {
            await prisma.prDrive.update({ where: { id: d.id }, data: p });
            healed.set(d.id, p);
          }
        }),
      );
    }
    if (healed.size) drives = drives.map((d) => (healed.has(d.id) ? { ...d, ...healed.get(d.id)! } : d));
  }

  return drives.map((d) => ({
    id: d.id,
    name: d.name,
    company: d.company,
    type: d.type,
    status: d.status,
    academic_year: d.academic_year,
    posting_type_id: d.posting_type_id,
    posting_type: d.posting_type,
  }));
}

/**
 * Distinct batches + passing years among the students the caller can see (the batch / year dropdowns
 * have no CRM source, unlike institute/course/branch).
 */
export async function getReportFilters(tenantId: string, scope: UserScope | null = null) {
  const students = [...(await fetchAllStudents(tenantId)).values()].filter((s) => inScopeStudent(s, scope));
  const batches = [...new Set(students.map((s) => s.batch).filter((b): b is string => !!b))].sort((a, b) => b.localeCompare(a));
  const passing_years = [...new Set(students.map((s) => attrsOf(s).passing_year).filter((y): y is number => y !== null))].sort((a, b) => b - a);
  return { batches, passing_years, scope_empty: scopeIsEmpty(scope) };
}

/** The report's cohort filter: institute / course / branch / batch / passing year + the caller's faculty scope. */
export function reportScopeFilter(q: Pick<EmployabilityReportQuery, 'institute' | 'course' | 'branch' | 'batch' | 'passing_year'>, scope: UserScope | null) {
  return (s: SouStudent | undefined) => {
    if (!inScopeStudent(s, scope)) return false;
    const a = attrsOf(s);
    return (
      (!q.institute || a.institute === q.institute) &&
      (!q.course || a.course === q.course) &&
      (!q.branch || a.branch === q.branch) &&
      (!q.batch || a.batch === q.batch) &&
      (!q.passing_year || a.passing_year === q.passing_year)
    );
  };
}

// ---------------------------------------------------------------------------
// Report
// ---------------------------------------------------------------------------

export async function buildEmployabilityReport(tenantId: string, actor: AuditActor, q: EmployabilityReportQuery, scope: UserScope | null = null) {
  const students = await fetchAllStudents(tenantId);
  const inScope = reportScopeFilter(q, scope);

  const assessed: Assessed[] = [];
  const notAssessed: { a: Attrs; reason: string }[] = [];
  let drive: { id: string; name: string; company: string; threshold: number; type: string } | null = null;
  let stageOrder: string[] | null = null;
  const driveEligibility = new Map<string, ReportCard['drive_eligibility']>();
  let inScopeCount = 0;
  let programLabel: string | null = null; // posting type value of the program filter (for labels)

  if (q.drive_id) {
    // ---- Drive scope: cohort = non-excluded registrations; scores = this drive's stages only ----
    const d = await prisma.prDrive.findFirst({
      where: { id: q.drive_id, tenant_id: tenantId },
      include: { modules: { where: { enabled: true }, orderBy: { sort_order: 'asc' }, select: { key: true } } },
    });
    if (!d) throw new NotFoundError('Drive', 'PR_DRIVE_NOT_FOUND');
    drive = { id: d.id, name: d.name, company: d.company, threshold: d.threshold, type: d.type };
    stageOrder = d.modules.map((m) => m.key);

    const [registrations, stageRows] = await Promise.all([
      prisma.prDriveRegistration.findMany({ where: { drive_id: d.id, excluded: false }, select: { student_id: true } }),
      prisma.prStageResult.findMany({
        where: { tenant_id: tenantId, drive_id: d.id },
        select: { student_id: true, stage_key: true, score: true },
      }),
    ]);
    const byStudent = new Map<string, { stage_key: string; score: number | null; drive_id: string }[]>();
    for (const r of stageRows) {
      const list = byStudent.get(r.student_id) ?? [];
      list.push({ stage_key: r.stage_key, score: r.score, drive_id: d.id });
      byStudent.set(r.student_id, list);
    }

    for (const reg of registrations) {
      const s = students.get(reg.student_id);
      if (!s) {
        if (scope) continue; // can't place a missing record inside a faculty scope
        inScopeCount++;
        notAssessed.push({ a: attrsOf(undefined), reason: 'Student record missing' });
        continue;
      }
      if (!inScope(s)) continue;
      const a = attrsOf(s);
      inScopeCount++;
      const rows = byStudent.get(reg.student_id) ?? [];
      const c = computeReadiness(rows);
      if (c.stages_total === 0) {
        notAssessed.push({ a, reason: 'No scored stages in this drive' });
        continue;
      }
      assessed.push({ student_id: reg.student_id, a, overall: c.overall, band: c.band, pillars: c.pillars, stages_total: c.stages_total, drives_total: 1 });
      if (d.threshold > 0) {
        // Same arithmetic as pr-drive.service getEligibility (plain mean of scored stages vs threshold).
        const scores = rows.map((r) => r.score).filter((x): x is number => typeof x === 'number');
        const avg = Math.round(scores.reduce((x, y) => x + y, 0) / scores.length);
        const bucket = avg >= d.threshold ? 'eligible' : avg >= d.threshold - ELIGIBILITY_MARGIN ? 'borderline' : 'notEligible';
        driveEligibility.set(reg.student_id, { readiness_avg: avg, bucket });
      }
    }
  } else {
    // ---- Global scope: cohort = every scope-matching student; scores = cached readiness ----
    // SR 47/50: an academic year / posting type narrows the cohort to students registered (not
    // excluded) to any drive of that program; scores stay the overall cached readiness.
    let programCohort: Set<string> | null = null;
    if (q.academic_year || q.posting_type_id) {
      const drives = await prisma.prDrive.findMany({
        where: {
          tenant_id: tenantId,
          ...(q.academic_year ? { academic_year: q.academic_year } : {}),
          ...(q.posting_type_id ? { posting_type_id: q.posting_type_id } : {}),
        },
        select: { id: true, posting_type: true },
      });
      programLabel = drives.find((d) => d.posting_type)?.posting_type ?? null;
      const regs = drives.length
        ? await prisma.prDriveRegistration.findMany({
            where: { drive_id: { in: drives.map((d) => d.id) }, excluded: false },
            select: { student_id: true },
            distinct: ['student_id'],
          })
        : [];
      programCohort = new Set(regs.map((r) => r.student_id));
    }
    await ensureTenantReadiness(tenantId);
    const rows = await prisma.prReadiness.findMany({ where: { tenant_id: tenantId } });
    const rowByStudent = new Map(rows.map((r) => [r.student_id, r]));
    for (const s of students.values()) {
      if (programCohort && !programCohort.has(s.id)) continue;
      if (!inScope(s)) continue;
      const a = attrsOf(s);
      inScopeCount++;
      const r = rowByStudent.get(s.id);
      if (!r || r.stages_total === 0) {
        notAssessed.push({ a, reason: 'No scored stages' });
        continue;
      }
      assessed.push({
        student_id: s.id,
        a,
        overall: r.overall,
        band: r.band,
        pillars: (r.pillars as unknown as Record<string, PillarScore>) ?? {},
        stages_total: r.stages_total,
        drives_total: r.drives_total,
      });
    }
  }

  assessed.sort((x, y) => y.overall - x.overall || x.a.name.localeCompare(y.a.name));
  const ids = assessed.map((s) => s.student_id);

  // ---- Detailed per-stage scores + latest AI interview breakdown ----
  const [stageScores, aiByStudent, roundsByStudent, skillsByStudent] = await Promise.all([
    fetchLatestStageScores(tenantId, ids, drive?.id ?? null),
    fetchLatestAi(tenantId, ids, drive?.id ?? null),
    fetchRounds(tenantId, ids, drive?.id ?? null),
    skillBreakdown(tenantId, ids, { driveId: drive?.id ?? null }),
  ]);
  const stageKeys = stageOrder ?? orderStageKeys([...new Set([...stageScores.values()].flatMap((m) => [...m.keys()]))]);

  // ---- Pillars present in this cohort (dashboard order, then Other) ----
  const presentPillars = [...READINESS_PILLARS.map((p) => p.label), 'Other'].filter((label) => assessed.some((s) => label in s.pillars));
  const pillarScores = (label: string) => assessed.filter((s) => label in s.pillars).map((s) => s.pillars[label].score);
  const pillarMean = new Map(presentPillars.map((label) => [label, mean(pillarScores(label)) ?? 0]));

  // ---- Cohort stats ----
  const overalls = assessed.map((s) => s.overall);
  const n = assessed.length;
  const cohortMean = mean(overalls);
  const cohortMedian = median(overalls);
  const atRiskCount = assessed.filter((s) => AT_RISK_BANDS.has(s.band)).length;

  const band_mix = BANDS.map((band) => {
    const count = assessed.filter((s) => s.band === band).length;
    return { band, count, pct: pct(count, n) };
  });
  const pillar_means = presentPillars.map((label) => ({ label, mean: pillarMean.get(label) ?? 0, n: pillarScores(label).length, weight: weightOf(label) }));

  const groupStats = (keyOf: (s: Assessed) => string) => {
    const groups = new Map<string, Assessed[]>();
    for (const s of assessed) {
      const k = keyOf(s) || '—';
      groups.set(k, [...(groups.get(k) ?? []), s]);
    }
    return [...groups]
      .map(([key, list]) => {
        const ov = list.map((s) => s.overall);
        const pm = presentPillars
          .map((label) => ({ label, m: mean(list.filter((s) => label in s.pillars).map((s) => s.pillars[label].score)) }))
          .filter((x): x is { label: string; m: number } => x.m !== null);
        const weakest = pm.length ? pm.reduce((w, x) => (x.m < w.m ? x : w)).label : null;
        return {
          key,
          n: list.length,
          mean: mean(ov) ?? 0,
          median: median(ov) ?? 0,
          at_risk_pct: pct(list.filter((s) => AT_RISK_BANDS.has(s.band)).length, list.length),
          weakest_pillar: weakest,
        };
      })
      .sort((x, y) => y.median - x.median);
  };
  const by_branch = groupStats((s) => s.a.branch).map(({ key, ...rest }) => ({ branch: key, ...rest }));
  const by_institute = groupStats((s) => s.a.institute).map(({ key, ...rest }) => ({ institute: key, ...rest }));

  const histogram_deciles = Array.from({ length: 10 }, (_, i) => {
    const lo = i * 10;
    const hi = i === 9 ? 100 : lo + 9;
    return { bucket: `${lo}–${hi}`, count: overalls.filter((v) => v >= lo && v <= hi).length };
  });
  const histogram_bands = [
    { bucket: '0–40', band: 'Beginner', lo: 0, hi: 40 },
    { bucket: '41–60', band: 'Developing', lo: 41, hi: 60 },
    { bucket: '61–75', band: 'Job Ready', lo: 61, hi: 75 },
    { bucket: '76–90', band: 'Placement Ready', lo: 76, hi: 90 },
    { bucket: '91–100', band: 'Highly Recommended', lo: 91, hi: 100 },
  ].map(({ lo, hi, ...b }) => ({ ...b, count: overalls.filter((v) => v >= lo && v <= hi).length }));

  // ---- Analysis (the "Readiness analysis & insights" sections of the reference deck) ----
  const risk_by_pillar = presentPillars.map((label) => {
    const xs = pillarScores(label);
    const t = xs.length;
    return {
      label,
      n: t,
      pct_lt41: pct(xs.filter((v) => v < 41).length, t),
      pct_41_60: pct(xs.filter((v) => v >= 41 && v <= 60).length, t),
      pct_61_75: pct(xs.filter((v) => v >= 61 && v <= 75).length, t),
      pct_ge76: pct(xs.filter((v) => v >= 76).length, t),
    };
  });

  // Written (test-based pillars) vs live (Communication pillar — HR / AI interview / English / speaking).
  const testOf = (s: Assessed): number | null => {
    const xs = ['Aptitude', 'Technical'].filter((l) => l in s.pillars).map((l) => s.pillars[l].score);
    return xs.length ? xs.reduce((x, y) => x + y, 0) / xs.length : null;
  };
  const liveOf = (s: Assessed): number | null => ('Communication' in s.pillars ? s.pillars.Communication.score : null);
  const wvPairs = assessed.map((s) => [testOf(s), liveOf(s)] as const).filter((p): p is [number, number] => p[0] !== null && p[1] !== null);
  const testMean = mean(assessed.map(testOf).filter((v): v is number => v !== null));
  const liveMean = mean(assessed.map(liveOf).filter((v): v is number => v !== null));
  const written_vs_live = {
    definition: 'Written = mean of Aptitude & Technical pillars; Live = Communication pillar (HR / AI interview / English / speaking stages).',
    test_mean: testMean,
    live_mean: liveMean,
    gap: testMean !== null && liveMean !== null ? r1(liveMean - testMean) : null,
    r: pearson(wvPairs),
    n: wvPairs.length,
  };

  const correlations: { a: string; b: string; r: number | null; n: number; indicative: boolean }[] = [];
  for (let i = 0; i < presentPillars.length; i++) {
    for (let j = i + 1; j < presentPillars.length; j++) {
      const A = presentPillars[i];
      const B = presentPillars[j];
      const pairs = assessed.filter((s) => A in s.pillars && B in s.pillars).map((s) => [s.pillars[A].score, s.pillars[B].score] as [number, number]);
      if (pairs.length >= MIN_CORR_N) correlations.push({ a: A, b: B, r: pearson(pairs), n: pairs.length, indicative: pairs.length < 30 });
    }
  }
  const cgpaPairs = assessed.filter((s) => s.a.cgpa !== null).map((s) => [s.a.cgpa as number, s.overall] as [number, number]);
  const cgpa_vs_overall = { r: cgpaPairs.length >= MIN_CORR_N ? pearson(cgpaPairs) : null, n: cgpaPairs.length, indicative: cgpaPairs.length < 30 };

  const recommendations = buildRecommendations({
    n,
    pillar_means,
    atRiskCount,
    atRiskPct: pct(atRiskCount, n),
    gap: written_vs_live.gap,
    notAssessed: notAssessed.length,
    inScope: inScopeCount,
    by_branch,
  });

  // ---- Per-student rows ----
  const report_cards: ReportCard[] = assessed.map((s, i) => {
    const ai = aiByStudent.get(s.student_id) ?? null;
    const pillars = Object.fromEntries(Object.entries(s.pillars).map(([label, v]) => [label, v.score]));
    // Ties share the better rank (assessed is sorted by overall desc).
    const rank = assessed.findIndex((x) => x.overall === s.overall) + 1 || i + 1;
    const written = testOf(s);
    return {
      student_id: s.student_id,
      roll: s.a.roll,
      name: s.a.name,
      institute: s.a.institute,
      course: s.a.course,
      branch: s.a.branch,
      batch: s.a.batch,
      cgpa: s.a.cgpa,
      overall: s.overall,
      band: s.band,
      at_risk: AT_RISK_BANDS.has(s.band),
      pillars,
      stages_total: s.stages_total,
      drives_total: s.drives_total,
      ai,
      drive_eligibility: driveEligibility.get(s.student_id) ?? null,
      summary: summarise(s, cohortMean ?? 0, ai),
      passing_year: s.a.passing_year,
      rank,
      ahead_pct: n > 1 ? Math.round((assessed.filter((x) => x.overall < s.overall).length / (n - 1)) * 100) : 0,
      written: written === null ? null : Math.round(written),
      live: liveOf(s),
      stages: Object.fromEntries(stageKeys.map((k) => [k, stageScores.get(s.student_id)?.get(k) ?? null])),
      rounds: roundsByStudent.get(s.student_id) ?? [],
      skills: skillsByStudent.get(s.student_id) ?? [],
      ai_summary: null,
      work_on: [],
    };
  });
  const [cachedSummaries, aiDriveSummary] = await Promise.all([
    readSummaries(tenantId, 'student', ids, studentScopeKey(drive?.id)),
    readDriveSummary(tenantId, driveScopeKey(q, scope)),
  ]);
  for (const c of report_cards) {
    const hit = cachedSummaries.get(c.student_id);
    if (hit) c.ai_summary = { ...hit.content, generated_at: hit.generated_at };
    c.work_on = workOnFor(c);
  }

  const detailed = assessed.map((s) => ({
    student_id: s.student_id,
    roll: s.a.roll,
    name: s.a.name,
    institute: s.a.institute,
    branch: s.a.branch,
    stages: Object.fromEntries(stageKeys.map((k) => [k, stageScores.get(s.student_id)?.get(k) ?? null])),
    ai: aiByStudent.get(s.student_id) ?? null,
  }));

  const not_assessed = notAssessed.slice(0, NOT_ASSESSED_CAP).map(({ a, reason }) => ({
    roll: a.roll,
    name: a.name,
    institute: a.institute,
    course: a.course,
    branch: a.branch,
    batch: a.batch,
    reason,
  }));

  const programScope = !q.drive_id;
  const filterScope = {
    institute: q.institute ?? null,
    course: q.course ?? null,
    branch: q.branch ?? null,
    batch: q.batch ?? null,
    passing_year: q.passing_year ?? null,
    academic_year: programScope ? q.academic_year ?? null : null,
    posting_type_id: programScope ? q.posting_type_id ?? null : null,
    posting_type: programScope ? programLabel : null,
    drive_id: q.drive_id ?? null,
  };
  const report = {
    meta: {
      generated_at: new Date().toISOString(),
      scope: filterScope,
      scope_label: scopeLabel(q, drive, programLabel),
      scope_empty: scopeIsEmpty(scope),
      drive,
      counts: { in_scope: inScopeCount, assessed: n, not_assessed: notAssessed.length, not_assessed_total: notAssessed.length, meets_drive_cutoff: drive && drive.threshold > 0 ? [...driveEligibility.values()].filter((e) => e?.bucket === 'eligible').length : null },
      pillar_weights: [...READINESS_PILLARS.map((p) => ({ label: p.label, weight: p.weight })), { label: 'Other', weight: 5 }],
      bands: BANDS.map((band, i) => ({ band, min: [91, 76, 61, 41, 0][i] })),
      at_risk_definition: 'Developing + Beginner bands (overall ≤ 60)',
      score_basis: drive
        ? `Scores from the "${drive.name}" drive only`
        : q.academic_year || q.posting_type_id
          ? 'Students registered to the matching drives · overall readiness (latest score per stage across all graded drives)'
          : 'Latest score per stage across all graded drives',
    },
    pillars: presentPillars,
    stage_keys: stageKeys.map((k) => ({ key: k, pillar: pillarFor(k).label })),
    report_cards,
    detailed,
    cohort: { n, mean: cohortMean, median: cohortMedian, at_risk: atRiskCount, at_risk_pct: pct(atRiskCount, n), band_mix, pillar_means, by_branch, by_institute, histogram_deciles, histogram_bands, skills: cohortSkills(skillsByStudent) },
    analysis: { risk_by_pillar, written_vs_live, correlations, cgpa_vs_overall, recommendations },
    ai_drive_summary: aiDriveSummary ? { ...aiDriveSummary.content, generated_at: aiDriveSummary.generated_at } : null,
    not_assessed,
  };

  if (q.purpose === 'download') {
    try {
      await writeAudit(tenantId, actor, {
        action: 'report.export',
        target: q.drive_id ?? null,
        target_type: 'employability_report',
        meta: { ...filterScope, assessed: n, not_assessed: notAssessed.length },
      });
    } catch {
      /* best-effort — an audit failure must not block the export */
    }
  }
  return report;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function weightOf(label: string): number {
  return READINESS_PILLARS.find((p) => p.label === label)?.weight ?? 5;
}

/** Stage keys in pillar order (dashboard order), alphabetical within a pillar. */
function orderStageKeys(keys: string[]): string[] {
  const rank = new Map([...READINESS_PILLARS.map((p) => p.label), 'Other'].map((l, i) => [l, i]));
  return keys.sort((a, b) => (rank.get(pillarFor(a).label) ?? 99) - (rank.get(pillarFor(b).label) ?? 99) || a.localeCompare(b));
}

/** Latest numeric score per (student, stage_key). Drive scope → that drive only; else newest across drives. */
async function fetchLatestStageScores(tenantId: string, ids: string[], driveId: string | null) {
  const out = new Map<string, Map<string, number>>();
  for (const part of chunk(ids, IN_CHUNK)) {
    const rows = await prisma.prStageResult.findMany({
      where: { tenant_id: tenantId, student_id: { in: part }, score: { not: null }, ...(driveId ? { drive_id: driveId } : {}) },
      orderBy: { updated_at: 'desc' },
      select: { student_id: true, stage_key: true, score: true },
    });
    for (const r of rows) {
      const m = out.get(r.student_id) ?? new Map<string, number>();
      if (!m.has(r.stage_key)) m.set(r.stage_key, r.score as number); // first seen = newest
      out.set(r.student_id, m);
    }
  }
  return out;
}

/** Latest scored AI interview per student (numeric rubric only). */
async function fetchLatestAi(tenantId: string, ids: string[], driveId: string | null) {
  const out = new Map<string, AiSubScores>();
  for (const part of chunk(ids, IN_CHUNK)) {
    const rows = await prisma.prInterviewSession.findMany({
      where: { tenant_id: tenantId, status: 'scored', student_id: { in: part }, ...(driveId ? { drive_id: driveId } : {}) },
      orderBy: { scored_at: 'desc' },
      select: { student_id: true, score: true, score_breakdown: true },
    });
    for (const r of rows) {
      if (out.has(r.student_id)) continue;
      const b = (r.score_breakdown ?? {}) as Record<string, unknown>;
      const num = (k: string) => (typeof b[k] === 'number' ? (b[k] as number) : null);
      out.set(r.student_id, {
        communication: num('communication'),
        technical_accuracy: num('technical_accuracy'),
        confidence: num('confidence'),
        relevance: num('relevance'),
        overall: r.score,
        note: typeof b.note === 'string' ? (b.note as string) : null,
      });
    }
  }
  return out;
}

const AI_DIMS: [key: string, label: string][] = [
  ['technical_accuracy', 'Technical accuracy'],
  ['communication', 'Communication'],
  ['confidence', 'Confidence'],
  ['relevance', 'Relevance'],
];
const strs = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
const titleCase = (k: string) => k.replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

/**
 * Interview + GD rounds per student, newest per (drive, stage). AI rounds come from scored interview
 * sessions (0..100 dimensions → /10); GD rounds from PrGdScore (1..5 dimensions → /10).
 */
export async function fetchRounds(tenantId: string, ids: string[], driveId: string | null): Promise<Map<string, Round[]>> {
  const out = new Map<string, Round[]>();
  const seen = new Set<string>();
  const push = (studentId: string, r: Round) => {
    const k = `${studentId}:${r.drive_id}:${r.stage_key}`;
    if (seen.has(k)) return;
    seen.add(k);
    out.set(studentId, [...(out.get(studentId) ?? []), r]);
  };
  for (const part of chunk(ids, IN_CHUNK)) {
    const [sessions, gds] = await Promise.all([
      prisma.prInterviewSession.findMany({
        where: { tenant_id: tenantId, status: 'scored', student_id: { in: part }, ...(driveId ? { drive_id: driveId } : {}) },
        orderBy: { scored_at: 'desc' },
        select: { student_id: true, drive_id: true, module_key: true, score: true, score_breakdown: true },
      }),
      prisma.prGdScore.findMany({
        where: { tenant_id: tenantId, absent: false, student_id: { in: part }, ...(driveId ? { drive_id: driveId } : {}) },
        orderBy: { updated_at: 'desc' },
        select: { student_id: true, drive_id: true, scores: true, notes: true },
      }),
    ]);
    for (const r of sessions) {
      const b = (r.score_breakdown ?? {}) as Record<string, unknown>;
      push(r.student_id, {
        stage_key: r.module_key,
        kind: 'ai',
        drive_id: r.drive_id,
        score: r.score,
        dims: AI_DIMS.filter(([k]) => typeof b[k] === 'number').map(([k, label]) => ({ label, score10: Math.round((b[k] as number) / 10) })),
        summary: typeof b.summary === 'string' ? b.summary : null,
        strengths: strs(b.strengths),
        improvements: strs(b.improvements),
      });
    }
    for (const g of gds) {
      const dims = Object.entries((g.scores ?? {}) as Record<string, unknown>)
        .filter((e): e is [string, number] => typeof e[1] === 'number')
        .map(([k, v]) => ({ label: titleCase(k), score10: Math.round(v * 2) }));
      if (!dims.length) continue;
      push(g.student_id, {
        stage_key: 'Group Discussion',
        kind: 'gd',
        drive_id: g.drive_id,
        score: Math.round((dims.reduce((a, d) => a + d.score10, 0) / dims.length) * 10),
        dims,
        summary: g.notes ?? null,
        strengths: [],
        improvements: [],
      });
    }
  }
  return out;
}

/** "What to work on" — the AI summary's 3 actions, else rule-based from the weakest pillar / skills / gap. */
export function workOnFor(c: ReportCard): { title: string; detail: string }[] {
  if (c.ai_summary?.work_on?.length) return c.ai_summary.work_on.slice(0, 3);
  const out: { title: string; detail: string }[] = [];
  const pillars = Object.entries(c.pillars).sort((a, b) => a[1] - b[1]);
  if (pillars.length) {
    const [label, score] = pillars[0];
    out.push({ title: `${label} first`, detail: `your ${label.toLowerCase()} pillar (${score}) is the weakest — ${ACTION_BY_PILLAR[label] ?? ACTION_BY_PILLAR.Other}` });
  }
  const weakTest = c.skills.filter((t) => t.skills.some((s) => s.weak)).sort((a, b) => a.pct - b.pct)[0];
  if (weakTest) {
    const weak = weakTest.skills.filter((s) => s.weak).sort((a, b) => a.pct - b.pct).slice(0, 3).map((s) => s.skill);
    out.push({ title: `${weakTest.test} fundamentals`, detail: `your ${weakTest.test} score (${weakTest.pct}%) has the most room; prioritise ${weak.join(', ')}.` });
  }
  if (c.written !== null && c.live !== null && Math.abs(c.written - c.live) >= 10) {
    out.push(
      c.live < c.written
        ? { title: 'Say it out loud', detail: `your tests average ${c.written} but live communication is ${c.live} — practise speaking your reasoning in mock interviews.` }
        : { title: 'Back your delivery with depth', detail: `your live communication (${c.live}) is ahead of your tests (${c.written}) — timed drills on the weakest topics.` },
    );
  }
  for (const r of c.rounds) {
    if (out.length >= 3) break;
    if (r.improvements[0]) out.push({ title: `${r.stage_key} feedback`, detail: r.improvements[0] });
  }
  if (!out.length) out.push({ title: 'Complete your assessments', detail: 'finish the remaining stages so the report can show where to focus.' });
  return out.slice(0, 3);
}

/** The one-line plain-English verdict on each report card (mirrors the reference "Summary" column). */
function summarise(s: Assessed, cohortMean: number, ai: AiSubScores | null): string {
  const rel = s.overall > cohortMean ? 'above' : s.overall < cohortMean ? 'below' : 'equal to';
  const entries = Object.entries(s.pillars).map(([label, v]) => ({ label, score: v.score }));
  let body: string;
  let action: string;
  if (entries.length <= 1) {
    const only = entries[0];
    body = only ? `Only one pillar assessed — ${only.label} (${only.score}).` : 'No pillar scores.';
    action = only ? ACTION_BY_PILLAR[only.label] ?? ACTION_BY_PILLAR.Other : 'complete the remaining assessment stages.';
  } else {
    const strongest = entries.reduce((a, b) => (b.score > a.score ? b : a));
    const weakest = entries.reduce((a, b) => (b.score < a.score ? b : a));
    body = `Strongest ${strongest.label} (${strongest.score}); weakest ${weakest.label} (${weakest.score}), ${strongest.score - weakest.score}-pt spread.`;
    action = ACTION_BY_PILLAR[weakest.label] ?? ACTION_BY_PILLAR.Other;
  }
  const aiPart = ai && ai.confidence !== null && ai.communication !== null ? ` AI interview: confidence ${ai.confidence} / communication ${ai.communication}.` : '';
  return `${s.band} · overall ${s.overall} (${rel} cohort avg ${Math.round(cohortMean)}). ${body}${aiPart} Action: ${action}`;
}

function scopeLabel(q: EmployabilityReportQuery, drive: { name: string; company: string } | null, programLabel: string | null = null): string {
  const parts = [q.institute ?? 'All institutes', q.course, q.branch, q.batch ? `Batch ${q.batch}` : null, q.passing_year ? `Passing ${q.passing_year}` : null].filter(Boolean);
  if (!drive && q.academic_year) parts.push(`AY ${q.academic_year}`);
  if (!drive && q.posting_type_id) parts.push(programLabel ?? 'Selected posting type');
  if (drive) parts.push(`${drive.name} (${drive.company})`);
  return parts.join(' · ');
}

interface RecInput {
  n: number;
  atRiskCount: number;
  pillar_means: { label: string; mean: number; n: number }[];
  atRiskPct: number;
  gap: number | null;
  notAssessed: number;
  inScope: number;
  by_branch: { branch: string; n: number; median: number; at_risk_pct: number }[];
}

/** Rule-based "What to do next" — every item names the number that triggered it. */
function buildRecommendations(i: RecInput) {
  const recs: { title: string; why: string; actions: string[] }[] = [];
  if (!i.n) return recs;

  const weakest = i.pillar_means.length ? i.pillar_means.reduce((a, b) => (b.mean < a.mean ? b : a)) : null;
  if (weakest) {
    const below = weakest.mean < 61;
    recs.push({
      title: below ? `${weakest.label} is the weakest pillar` : `Lift ${weakest.label} first`,
      why: `Lowest cohort mean — ${weakest.mean} across ${weakest.n} students${below ? ', below the Job Ready line (61)' : ''}.`,
      actions: [`Make ${weakest.label.toLowerCase()} the focus of the next training block: ${ACTION_BY_PILLAR[weakest.label] ?? ACTION_BY_PILLAR.Other}`, 'Re-assess the same pillar after 3–4 weeks to measure the lift.'],
    });
  }
  if (i.atRiskCount > 0) {
    const heavy = i.atRiskPct > 0.3;
    recs.push({
      title: heavy ? 'Prioritise the at-risk tail' : 'Individual plans for at-risk students',
      why: `${i.atRiskCount} of ${i.n} assessed students (${Math.round(i.atRiskPct * 100)}%) are Developing or Beginner (overall ≤ 60).`,
      actions: ['Give every at-risk student an individual improvement plan and a re-test date before placements.', 'Use Nudges → "At-risk" cohort to schedule reminders.'],
    });
  }
  if (i.gap !== null && Math.abs(i.gap) >= 10) {
    recs.push(
      i.gap < 0
        ? {
            title: 'Strong on tests, weaker in the live room',
            why: `Live (Communication) runs ${Math.abs(i.gap)} points below written pillars (Aptitude/Technical).`,
            actions: ['Weekly recorded mock HR interviews with structured feedback.', '"Tell me about yourself" and STAR-method self-explanation labs.', 'Daily 2-minute impromptu speaking to normalise the spotlight.'],
          }
        : {
            title: 'Communication ahead of test fundamentals',
            why: `Live (Communication) runs ${i.gap} points above written pillars (Aptitude/Technical).`,
            actions: ['Timed aptitude and coding drills on the lowest-scoring topics.', 'Viva-style project defence so technical depth matches delivery.'],
          },
    );
  }
  if (i.inScope && i.notAssessed / i.inScope > 0.1) {
    recs.push({
      title: 'Catch the students with no readiness data',
      why: `${i.notAssessed} of ${i.inScope} students in scope (${Math.round((i.notAssessed / i.inScope) * 100)}%) have no scored stage.`,
      actions: ['Schedule a make-up assessment window and nudge the Not Assessed list.', 'Confirm drive registrations for students who never started.'],
    });
  }
  const branches = i.by_branch.filter((b) => b.branch !== '—' && b.n >= 5);
  if (branches.length >= 2) {
    const low = branches.reduce((a, b) => (b.median < a.median ? b : a));
    const high = branches.reduce((a, b) => (b.median > a.median ? b : a));
    recs.push({
      title: `${low.branch} needs focused support`,
      why: `Lowest branch median (${low.median}) with ${Math.round(low.at_risk_pct * 100)}% at risk; ${high.branch} leads at ${high.median}.`,
      actions: [`Target ${low.branch}'s bottom quartile with micro-cohorts rather than a common fix.`, `Use ${high.branch}'s practices as the benchmark for other branches.`],
    });
  }
  if (recs.length === 2 && weakest && weakest.mean >= 61 && i.atRiskPct <= 0.1) {
    recs.push({
      title: 'Cohort is on track — keep the cadence',
      why: `Mean readiness ${i.pillar_means.length ? Math.round(i.pillar_means.reduce((a, b) => a + b.mean, 0) / i.pillar_means.length) : 0} across pillars with ${Math.round(i.atRiskPct * 100)}% at risk.`,
      actions: ['Keep weekly mock interviews and GD practice running until placements.', 'Re-run this report after the next graded drive to track movement between bands.'],
    });
  }
  return recs;
}
