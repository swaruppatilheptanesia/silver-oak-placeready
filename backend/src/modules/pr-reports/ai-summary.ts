/**
 * AI report summaries (SR 37) — an AI SWOT + verdict per student and an AI summary per drive report.
 *
 * Generated ON DEMAND (TPO clicks "Generate AI summaries"), cached in PrAiSummary keyed by
 * (kind, scope, student). Each row stores a hash of the data it was written from, so a later
 * generation only calls the LLM for summaries that are missing or whose data changed. Reports read
 * whatever is cached and fall back to the rule-based summary — a report never waits on the LLM.
 */
import crypto from 'crypto';
import { Prisma } from '@prisma/client';
import { prisma } from '../../config/database';
import { logger } from '../../config/logger';
import { DEFAULT_AI_MODEL } from '../../shared/ai-models';
import { callJsonModel, extractJson } from '../../shared/llm';
import type { AuditActor } from '../../shared/utils/audit';
import type { UserScope } from '../../shared/utils/user-scope';
import type { EmployabilityReportQuery } from './pr-reports.schema';
import { buildEmployabilityReport, type ReportCard } from './pr-reports.service';

export interface StudentAiSummary {
  verdict: string;
  swot: { strengths: string[]; weaknesses: string[]; opportunities: string[]; threats: string[] };
  work_on: { title: string; detail: string }[];
  observation: string;
}

export interface DriveAiSummary {
  summary: string;
  highlights: string[];
  risks: string[];
  recommendations: { title: string; detail: string }[];
}

export interface CachedSummary<T> {
  content: T;
  generated_at: Date;
  model: string;
  input_hash: string;
}

const CONCURRENCY = 3;
const sha = (v: unknown) => crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex');

// ---------------------------------------------------------------------------
// Cache reads
// ---------------------------------------------------------------------------

/** Cached summaries for these students in one scope ('all' or a drive id). Empty before the migration. */
export async function readSummaries(tenantId: string, kind: 'student', studentIds: string[], scopeKey: string): Promise<Map<string, CachedSummary<StudentAiSummary>>> {
  const out = new Map<string, CachedSummary<StudentAiSummary>>();
  if (!studentIds.length) return out;
  try {
    const rows = await prisma.prAiSummary.findMany({ where: { tenant_id: tenantId, kind, scope_key: scopeKey, student_id: { in: studentIds } } });
    for (const r of rows) out.set(r.student_id, { content: r.content as unknown as StudentAiSummary, generated_at: r.generated_at, model: r.model, input_hash: r.input_hash });
  } catch (err) {
    logger.warn({ err }, 'AI summaries unavailable (run the pr_reports_batch_g migration)');
  }
  return out;
}

export async function readDriveSummary(tenantId: string, scopeKey: string): Promise<CachedSummary<DriveAiSummary> | null> {
  try {
    const r = await prisma.prAiSummary.findUnique({ where: { tenant_id_kind_scope_key_student_id: { tenant_id: tenantId, kind: 'drive', scope_key: scopeKey, student_id: '' } } });
    return r ? { content: r.content as unknown as DriveAiSummary, generated_at: r.generated_at, model: r.model, input_hash: r.input_hash } : null;
  } catch {
    return null;
  }
}

/** Cache key for one student's summary: the drive it describes, or 'all' for the all-drives view. */
export const studentScopeKey = (driveId: string | null | undefined) => driveId ?? 'all';

/** Cache key for a cohort (drive report) summary: drive + a hash of the filters and the caller's scope. */
export function driveScopeKey(
  q: Pick<EmployabilityReportQuery, 'drive_id' | 'institute' | 'course' | 'branch' | 'batch' | 'passing_year' | 'academic_year' | 'posting_type_id'>,
  scope: UserScope | null,
): string {
  const filters: Record<string, unknown> = { i: q.institute ?? '', c: q.course ?? '', b: q.branch ?? '', bt: q.batch ?? '', y: q.passing_year ?? '', s: scope ? [...scope.institutes, '|', ...scope.targets].sort() : [] };
  // Program filters (SR 47/50) only join the hash when set, so existing cached summaries keep their keys.
  if (!q.drive_id && q.academic_year) filters.ay = q.academic_year;
  if (!q.drive_id && q.posting_type_id) filters.pt = q.posting_type_id;
  return `${q.drive_id ?? 'all'}|${sha(filters).slice(0, 24)}`;
}

// ---------------------------------------------------------------------------
// Prompt inputs (only the student's own data — so a summary is reusable across report filters)
// ---------------------------------------------------------------------------

export function studentInput(c: ReportCard) {
  return {
    band: c.band,
    overall: c.overall,
    cgpa: c.cgpa,
    pillars: c.pillars,
    stages: c.stages,
    written_tests_avg: c.written,
    live_communication: c.live,
    rounds: c.rounds.map((r) => ({ stage: r.stage_key, score: r.score, dims: r.dims, summary: r.summary, strengths: r.strengths, improvements: r.improvements })),
    skills: c.skills.map((t) => ({ test: t.test, pct: t.pct, skills: t.skills.map((s) => `${s.skill} ${s.earned}/${s.possible}`) })),
  };
}

function studentPrompt(name: string, input: ReturnType<typeof studentInput>): string {
  return [
    'You are a placement-readiness coach at an Indian university writing the AI section of a student employability report card.',
    'Use ONLY the data below. Scores are 0-100 unless shown as earned/possible. Bands: Highly Recommended ≥91, Placement Ready ≥76, Job Ready ≥61, Developing ≥41, Beginner below.',
    'Address the student directly as "you". Be specific — name the pillars, rounds and skills with their numbers. No generic filler.',
    'Return JSON only, exactly this shape:',
    '{"verdict":"1-2 sentence overall verdict","swot":{"strengths":["…"],"weaknesses":["…"],"opportunities":["…"],"threats":["…"]},"work_on":[{"title":"short action","detail":"one sentence why/how"}],"observation":"2-3 sentence panel-style observation"}',
    'Give 2-4 items per SWOT list and exactly 3 work_on items, most important first.',
    '',
    `Student: ${name}`,
    `DATA: ${JSON.stringify(input)}`,
  ].join('\n');
}

type ReportShape = Awaited<ReturnType<typeof buildEmployabilityReport>>;

export function driveInput(r: ReportShape) {
  return {
    scope: r.meta.scope_label,
    drive: r.meta.drive,
    counts: r.meta.counts,
    cohort: { n: r.cohort.n, mean: r.cohort.mean, median: r.cohort.median, at_risk_pct: r.cohort.at_risk_pct, band_mix: r.cohort.band_mix, pillar_means: r.cohort.pillar_means },
    by_branch: r.cohort.by_branch.slice(0, 15),
    weakest_skills: r.cohort.skills.slice(0, 15),
    written_vs_live: r.analysis.written_vs_live,
    rule_based_recommendations: r.analysis.recommendations.map((x) => x.title),
  };
}

function drivePrompt(input: ReturnType<typeof driveInput>): string {
  return [
    'You are a training & placement analyst at an Indian university summarising a cohort employability report for the TPO.',
    'Use ONLY the data below (scores 0-100; pct fields are 0-1 shares). Be specific with numbers; no generic filler.',
    'Return JSON only, exactly this shape:',
    '{"summary":"one paragraph (4-6 sentences) overall picture","highlights":["…"],"risks":["…"],"recommendations":[{"title":"short action","detail":"one sentence"}]}',
    'Give 2-4 highlights, 2-4 risks and 3-5 recommendations, most important first.',
    '',
    `DATA: ${JSON.stringify(input)}`,
  ].join('\n');
}

const strList = (v: unknown, max = 5) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && !!x.trim()).slice(0, max) : []);
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const actions = (v: unknown, max: number) =>
  (Array.isArray(v) ? v : [])
    .map((x) => (typeof x === 'string' ? { title: x, detail: '' } : { title: str((x as Record<string, unknown>)?.title), detail: str((x as Record<string, unknown>)?.detail) }))
    .filter((x) => x.title)
    .slice(0, max);

function parseStudent(raw: string): StudentAiSummary {
  const j = extractJson(raw);
  const swot = (j.swot ?? {}) as Record<string, unknown>;
  return {
    verdict: str(j.verdict),
    swot: { strengths: strList(swot.strengths), weaknesses: strList(swot.weaknesses), opportunities: strList(swot.opportunities), threats: strList(swot.threats) },
    work_on: actions(j.work_on, 3),
    observation: str(j.observation),
  };
}

function parseDrive(raw: string): DriveAiSummary {
  const j = extractJson(raw);
  return { summary: str(j.summary), highlights: strList(j.highlights), risks: strList(j.risks), recommendations: actions(j.recommendations, 5) };
}

async function save(tenantId: string, kind: 'student' | 'drive', scopeKey: string, studentId: string, hash: string, model: string, content: object) {
  await prisma.prAiSummary.upsert({
    where: { tenant_id_kind_scope_key_student_id: { tenant_id: tenantId, kind, scope_key: scopeKey, student_id: studentId } },
    create: { tenant_id: tenantId, kind, scope_key: scopeKey, student_id: studentId, input_hash: hash, model, content: content as Prisma.InputJsonValue },
    update: { input_hash: hash, model, content: content as Prisma.InputJsonValue, generated_at: new Date() },
  });
}

// ---------------------------------------------------------------------------
// Generation jobs (in-memory progress; results land in the cache table)
// ---------------------------------------------------------------------------

export interface SummaryJob {
  id: string;
  tenant_id: string;
  status: 'running' | 'done' | 'failed';
  total: number;
  done: number;
  cached: number;
  failed: number;
  error: string | null;
  started_at: string;
  finished_at: string | null;
}

const jobs = new Map<string, SummaryJob>();

export function getJob(tenantId: string, id: string): SummaryJob | null {
  const j = jobs.get(id);
  return j && j.tenant_id === tenantId ? j : null;
}

async function pool<T>(items: T[], n: number, fn: (x: T) => Promise<void>) {
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (i < items.length) await fn(items[i++]);
    }),
  );
}

/**
 * Start generating summaries for the report cohort (or just `studentIds` within it). Returns the job
 * immediately; the LLM calls run in the background. `force` regenerates even unchanged summaries.
 */
export async function startSummaryJob(
  tenantId: string,
  actor: AuditActor,
  q: EmployabilityReportQuery,
  scope: UserScope | null,
  opts: { studentIds?: string[]; includeDrive?: boolean; force?: boolean },
): Promise<SummaryJob> {
  const report = await buildEmployabilityReport(tenantId, actor, { ...q, purpose: 'preview' }, scope);
  const wanted = opts.studentIds?.length ? new Set(opts.studentIds) : null;
  const cards = report.report_cards.filter((c) => !wanted || wanted.has(c.student_id));
  const sKey = studentScopeKey(q.drive_id);
  const cache = await readSummaries(tenantId, 'student', cards.map((c) => c.student_id), sKey);
  const model = DEFAULT_AI_MODEL;

  const todo = cards
    .map((c) => ({ c, input: studentInput(c) }))
    .map((x) => ({ ...x, hash: sha(x.input) }))
    .filter((x) => opts.force || cache.get(x.c.student_id)?.input_hash !== x.hash);
  const dKey = driveScopeKey(q, scope);
  const dInput = driveInput(report);
  const dHash = sha(dInput);
  const driveTodo = opts.includeDrive !== false && !wanted && report.cohort.n > 0 && (opts.force || (await readDriveSummary(tenantId, dKey))?.input_hash !== dHash);

  const job: SummaryJob = {
    id: crypto.randomUUID(),
    tenant_id: tenantId,
    status: 'running',
    total: todo.length + (driveTodo ? 1 : 0),
    done: 0,
    cached: cards.length - todo.length,
    failed: 0,
    error: null,
    started_at: new Date().toISOString(),
    finished_at: null,
  };
  jobs.set(job.id, job);

  void (async () => {
    try {
      if (driveTodo) {
        try {
          await save(tenantId, 'drive', dKey, '', dHash, model, parseDrive(await callJsonModel(model, drivePrompt(dInput), 1500)));
        } catch (err) {
          job.failed += 1;
          job.error = (err as Error).message;
          logger.warn({ err }, 'AI drive summary failed');
        }
        job.done += 1;
      }
      await pool(todo, CONCURRENCY, async ({ c, input, hash }) => {
        try {
          await save(tenantId, 'student', sKey, c.student_id, hash, model, parseStudent(await callJsonModel(model, studentPrompt(c.name, input), 1200)));
        } catch (err) {
          job.failed += 1;
          job.error = (err as Error).message;
          logger.warn({ err, studentId: c.student_id }, 'AI student summary failed');
        }
        job.done += 1;
      });
      job.status = job.failed && job.failed === job.total ? 'failed' : 'done';
    } catch (err) {
      job.status = 'failed';
      job.error = (err as Error).message;
    } finally {
      job.finished_at = new Date().toISOString();
      setTimeout(() => jobs.delete(job.id), 60 * 60 * 1000).unref();
    }
  })();
  return job;
}

/** Cache coverage for the report cohort: how many cards have a summary and how many are stale. */
export async function summaryStatus(tenantId: string, actor: AuditActor, q: EmployabilityReportQuery, scope: UserScope | null) {
  const report = await buildEmployabilityReport(tenantId, actor, { ...q, purpose: 'preview' }, scope);
  const cache = await readSummaries(tenantId, 'student', report.report_cards.map((c) => c.student_id), studentScopeKey(q.drive_id));
  let fresh = 0;
  let stale = 0;
  for (const c of report.report_cards) {
    const hit = cache.get(c.student_id);
    if (!hit) continue;
    if (hit.input_hash === sha(studentInput(c))) fresh += 1;
    else stale += 1;
  }
  const drive = await readDriveSummary(tenantId, driveScopeKey(q, scope));
  return {
    students: report.report_cards.length,
    fresh,
    stale,
    missing: report.report_cards.length - fresh - stale,
    drive: drive ? (drive.input_hash === sha(driveInput(report)) ? 'fresh' : 'stale') : 'missing',
  };
}
