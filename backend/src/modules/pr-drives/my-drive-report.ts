/**
 * Student self-serve, per-drive report (SR 22) — "everything per drive" in the mobile app: the drive's own
 * readiness (weighted pillars over THIS drive's stage results only), progress, round-by-round rubric,
 * topic-level skills, what to work on, the cached AI SWOT, this drive's mock interviews and videos.
 * Reuses the Batch G report builders so the student sees the same numbers as the TPO report card.
 */
import { prisma } from '../../config/database';
import { NotFoundError } from '../../shared/errors';
import { computeReadiness, pillarFor, type ComputedReadiness } from '../pr-readiness/pr-readiness.service';
import { fetchRounds, workOnFor, type ReportCard } from '../pr-reports/pr-reports.service';
import { skillBreakdown } from '../pr-reports/report-skills';
import { readSummaries, studentScopeKey } from '../pr-reports/ai-summary';
import { buildStudentStages, loadUnlocks } from './stage-lock';

type StageRow = { drive_id: string; stage_key: string; score: number | null };

/** Per-drive readiness for each drive in `rows` (null when the drive has no scored stage yet). */
export function driveReadinessMap(rows: StageRow[]): Map<string, { overall: number; band: string } | null> {
  const byDrive = new Map<string, StageRow[]>();
  for (const r of rows) byDrive.set(r.drive_id, [...(byDrive.get(r.drive_id) ?? []), r]);
  const out = new Map<string, { overall: number; band: string } | null>();
  for (const [driveId, list] of byDrive) {
    const c = computeReadiness(list);
    out.set(driveId, c.stages_total ? { overall: c.overall, band: c.band } : null);
  }
  return out;
}

const mean = (xs: number[]) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null);

export async function getMyDriveReport(driveId: string, tenantId: string, studentId: string) {
  const registration = await prisma.prDriveRegistration.findFirst({
    where: { tenant_id: tenantId, drive_id: driveId, student_id: studentId, excluded: false },
    select: { created_at: true },
  });
  if (!registration) throw new NotFoundError('Drive', 'PR_DRIVE_NOT_FOUND');

  const drive = await prisma.prDrive.findFirst({
    where: { id: driveId, tenant_id: tenantId },
    include: { modules: { orderBy: { sort_order: 'asc' } }, videos: { orderBy: { sort_order: 'asc' } } },
  });
  if (!drive) throw new NotFoundError('Drive', 'PR_DRIVE_NOT_FOUND');

  const [results, unlocks, roundsBy, skillsBy, mocks, summaries] = await Promise.all([
    prisma.prStageResult.findMany({ where: { tenant_id: tenantId, student_id: studentId, drive_id: driveId } }),
    loadUnlocks(tenantId, driveId, studentId),
    fetchRounds(tenantId, [studentId], driveId),
    skillBreakdown(tenantId, [studentId], { driveId }),
    prisma.prMockSession.findMany({
      where: { tenant_id: tenantId, student_id: studentId, interview: { drive_id: driveId } },
      orderBy: { started_at: 'desc' },
      select: { id: true, status: true, overall_score: true, submitted_at: true, reviewed_at: true, interview: { select: { name: true, module_key: true } } },
    }),
    readSummaries(tenantId, 'student', [studentId], studentScopeKey(driveId)),
  ]);

  // ---- Readiness for THIS drive (same weighted-pillar model as the global score) ----
  const c: ComputedReadiness = computeReadiness(results.map((r) => ({ stage_key: r.stage_key, score: r.score, drive_id: driveId })));
  const assessed = c.stages_total > 0;
  const pillars = Object.fromEntries(Object.entries(c.pillars).map(([label, v]) => [label, v.score]));

  // ---- Progress (same funnel state the drive detail shows) ----
  const built = buildStudentStages(
    drive.modules,
    new Map(results.map((r) => [r.stage_key, { status: r.status, score: r.score }])),
    undefined,
    unlocks,
  );

  // ---- Videos with the student's own viewing state ----
  const videoIds = drive.videos.map((v) => v.video_id);
  const [videoMeta, views] = await Promise.all([
    videoIds.length ? prisma.prPracticeVideo.findMany({ where: { tenant_id: tenantId, id: { in: videoIds }, is_active: true } }) : [],
    videoIds.length
      ? prisma.prVideoView
          .findMany({ where: { tenant_id: tenantId, student_id: studentId, video_id: { in: videoIds } } })
          .catch(() => [] as { video_id: string; completed: boolean; views: number; last_viewed_at: Date }[])
      : [],
  ]);
  const metaById = new Map(videoMeta.map((v) => [v.id, v]));
  const viewById = new Map(views.map((v) => [v.video_id, v]));
  const videos = drive.videos
    .map((dv) => {
      const m = metaById.get(dv.video_id);
      if (!m) return null;
      const v = viewById.get(dv.video_id);
      return { id: dv.id, video_id: dv.video_id, title: m.title, url: m.url, duration: m.duration, opened: !!v, completed: v?.completed ?? false, last_viewed_at: v?.last_viewed_at ?? null };
    })
    .filter((v): v is NonNullable<typeof v> => v !== null);

  // ---- Round rubric, skills, what to work on (shared with the TPO report card) ----
  const rounds = roundsBy.get(studentId) ?? [];
  const skills = skillsBy.get(studentId) ?? [];
  const written = mean(['Aptitude', 'Technical'].filter((l) => l in pillars).map((l) => pillars[l]));
  const live = 'Communication' in pillars ? pillars.Communication : null;
  const cached = summaries.get(studentId);
  const card = {
    pillars,
    skills,
    rounds,
    written,
    live,
    ai_summary: cached ? { ...cached.content, generated_at: cached.generated_at } : null,
  } as unknown as ReportCard;
  const work_on = assessed ? workOnFor(card) : [];

  const stageScores = Object.fromEntries(results.map((r) => [r.stage_key, r.score]));
  const roundKeys = new Set(rounds.map((r) => r.stage_key));

  return {
    drive: { id: drive.id, name: drive.name, company: drive.company, type: drive.type, status: drive.status, threshold: drive.threshold, registered_at: registration.created_at },
    readiness: {
      assessed,
      overall: assessed ? c.overall : null,
      band: assessed ? c.band : null,
      pillars: Object.entries(c.pillars).map(([label, v]) => ({ label, score: v.score, weight: v.weight, count: v.count })),
      meets_threshold: assessed && drive.threshold > 0 ? c.overall >= drive.threshold : null,
      gap: assessed && drive.threshold > 0 ? Math.max(0, drive.threshold - c.overall) : null,
    },
    progress: {
      cleared_count: built.cleared,
      total_stages: built.total,
      gate_cleared: built.gateCleared,
      stages: built.stages.map((s) => ({ key: s.key, kind: s.kind, pillar: pillarFor(s.key).label, status: s.status, score: s.score, locked: s.locked })),
    },
    test_scores: Object.entries(stageScores)
      .filter(([k, v]) => v !== null && !roundKeys.has(k) && drive.modules.find((m) => m.key === k)?.kind === 'auto')
      .map(([stage, score]) => ({ stage, score: score as number })),
    written,
    live,
    rounds,
    skills,
    work_on,
    ai_summary: card.ai_summary,
    mocks: mocks.map((m) => ({ session_id: m.id, name: m.interview.name, stage: m.interview.module_key, status: m.status, score: m.status === 'reviewed' ? m.overall_score : null, submitted_at: m.submitted_at, reviewed_at: m.reviewed_at })),
    videos,
  };
}
