/**
 * Practice report (SR 44) — everything students did OUTSIDE graded drives:
 *   - practice tests  (PrAttempt on a drive-less assessment; category = assessment.module_key)
 *   - practice mock interviews (PrMockSession on a mock interview with no drive)
 *   - practice videos watched (PrVideoView)
 * Drive-linked work lives in the Drive (employability) report; nothing here feeds readiness.
 */
import { prisma } from '../../config/database';
import { logger } from '../../config/logger';
import { writeAudit, type AuditActor } from '../../shared/utils/audit';
import { scopeIsEmpty, type UserScope } from '../../shared/utils/user-scope';
import { attrsOf, fetchAllStudents } from '../pr-readiness/pr-readiness.service';
import { cohortSkills, skillBreakdown } from './report-skills';
import { reportScopeFilter } from './pr-reports.service';
import type { PracticeReportQuery } from './pr-reports.schema';

const ATTEMPT_ROWS_CAP = 5000;

const avg = (xs: number[]) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null);
const DEFAULT_CATEGORY = 'General Practice';

/** Practice-test categories in the tenant (filter dropdown). */
export async function practiceCategories(tenantId: string): Promise<string[]> {
  const rows = await prisma.prAssessment.findMany({ where: { tenant_id: tenantId, drive_id: null }, select: { module_key: true }, distinct: ['module_key'] });
  return [...new Set(rows.map((r) => r.module_key ?? DEFAULT_CATEGORY))].sort();
}

/** Per-student video views; empty until the pr_video_views migration has run. */
async function videoViews(tenantId: string, ids: string[]) {
  try {
    return await prisma.prVideoView.findMany({
      where: { tenant_id: tenantId, student_id: { in: ids } },
      select: { student_id: true, video_id: true, completed: true, views: true, last_viewed_at: true },
    });
  } catch (err) {
    logger.warn({ err }, 'Practice report: video views unavailable');
    return [];
  }
}

export async function buildPracticeReport(tenantId: string, actor: AuditActor, q: PracticeReportQuery, scope: UserScope | null = null) {
  const students = [...(await fetchAllStudents(tenantId)).values()].filter(reportScopeFilter(q, scope));
  const ids = students.map((s) => s.id);

  const [assessments, attempts, mockSessions, views] = await Promise.all([
    prisma.prAssessment.findMany({ where: { tenant_id: tenantId, drive_id: null }, select: { id: true, name: true, module_key: true } }),
    prisma.prAttempt.findMany({
      where: { tenant_id: tenantId, drive_id: null, status: { in: ['submitted', 'graded'] }, student_id: { in: ids } },
      orderBy: { submitted_at: 'desc' },
      select: { student_id: true, assessment_id: true, pct: true, band: true, submitted_at: true },
    }),
    prisma.prMockSession.findMany({
      where: { tenant_id: tenantId, student_id: { in: ids }, interview: { drive_id: null } },
      select: { student_id: true, status: true, overall_score: true, submitted_at: true, reviewed_at: true, interview: { select: { name: true } } },
    }),
    videoViews(tenantId, ids),
  ]);
  const meta = new Map(assessments.map((a) => [a.id, { name: a.name, category: a.module_key ?? DEFAULT_CATEGORY }]));
  const tests = attempts
    .map((a) => ({ ...a, ...(meta.get(a.assessment_id) ?? { name: 'Practice test', category: DEFAULT_CATEGORY }) }))
    .filter((a) => !q.category || a.category === q.category);

  const videoIds = [...new Set(views.map((v) => v.video_id))];
  const videos = videoIds.length ? await prisma.prPracticeVideo.findMany({ where: { id: { in: videoIds } }, select: { id: true, title: true } }) : [];
  const videoTitle = new Map(videos.map((v) => [v.id, v.title]));

  const group = <T extends { student_id: string }>(rows: T[]) => {
    const m = new Map<string, T[]>();
    for (const r of rows) m.set(r.student_id, [...(m.get(r.student_id) ?? []), r]);
    return m;
  };
  const testsBy = group(tests);
  const mocksBy = group(mockSessions);
  const viewsBy = group(views);
  const skillsBy = await skillBreakdown(tenantId, ids, { practice: true });

  const rows = students.map((s) => {
    const a = attrsOf(s);
    const t = testsBy.get(s.id) ?? [];
    const pcts = t.map((x) => x.pct ?? 0);
    const m = mocksBy.get(s.id) ?? [];
    const reviewed = m.filter((x) => x.status === 'reviewed');
    const v = viewsBy.get(s.id) ?? [];
    const by_category: Record<string, { attempts: number; best: number }> = {};
    for (const x of t) {
      const c = by_category[x.category] ?? { attempts: 0, best: 0 };
      c.attempts += 1;
      c.best = Math.max(c.best, x.pct ?? 0);
      by_category[x.category] = c;
    }
    const dates = [...t.map((x) => x.submitted_at), ...m.map((x) => x.submitted_at), ...v.map((x) => x.last_viewed_at)].filter((d): d is Date => !!d);
    return {
      student_id: s.id,
      roll: a.roll,
      name: a.name,
      institute: a.institute,
      course: a.course,
      branch: a.branch,
      batch: a.batch,
      passing_year: a.passing_year,
      active: t.length + m.length + v.length > 0,
      tests_attempted: t.length,
      tests_unique: new Set(t.map((x) => x.assessment_id)).size,
      best_pct: pcts.length ? Math.max(...pcts) : null,
      avg_pct: avg(pcts),
      by_category,
      mocks_started: m.length,
      mocks_submitted: m.filter((x) => x.status !== 'in_progress').length,
      mocks_reviewed: reviewed.length,
      mock_avg: avg(reviewed.map((x) => x.overall_score).filter((n): n is number => n !== null)),
      videos_watched: v.length,
      videos_completed: v.filter((x) => x.completed).length,
      last_activity_at: dates.length ? new Date(Math.max(...dates.map((d) => d.getTime()))).toISOString() : null,
      skills: skillsBy.get(s.id) ?? [],
    };
  });
  rows.sort((x, y) => Number(y.active) - Number(x.active) || y.tests_attempted + y.mocks_submitted + y.videos_watched - (x.tests_attempted + x.mocks_submitted + x.videos_watched) || x.name.localeCompare(y.name));

  const categories = [...new Set(tests.map((x) => x.category))].sort().map((category) => {
    const list = tests.filter((x) => x.category === category);
    const best = new Map<string, number>();
    for (const x of list) best.set(x.student_id, Math.max(best.get(x.student_id) ?? 0, x.pct ?? 0));
    return { category, attempts: list.length, students: best.size, mean_best_pct: avg([...best.values()]) };
  });

  const videoAgg = new Map<string, { viewers: number; completed: number }>();
  for (const v of views) {
    const c = videoAgg.get(v.video_id) ?? { viewers: 0, completed: 0 };
    c.viewers += 1;
    if (v.completed) c.completed += 1;
    videoAgg.set(v.video_id, c);
  }
  const reviewedAll = mockSessions.filter((x) => x.status === 'reviewed');
  const cohort = {
    students: rows.length,
    active: rows.filter((r) => r.active).length,
    tests: { attempts: tests.length, students: testsBy.size, mean_pct: avg(tests.map((x) => x.pct ?? 0)), by_category: categories },
    mocks: {
      sessions: mockSessions.length,
      submitted: mockSessions.filter((x) => x.status !== 'in_progress').length,
      reviewed: reviewedAll.length,
      mean_score: avg(reviewedAll.map((x) => x.overall_score).filter((n): n is number => n !== null)),
      students: mocksBy.size,
    },
    videos: {
      students: viewsBy.size,
      views: views.reduce((n, v) => n + v.views, 0),
      completed: views.filter((v) => v.completed).length,
      top: [...videoAgg]
        .map(([id, c]) => ({ video_id: id, title: videoTitle.get(id) ?? 'Video', ...c }))
        .sort((a, b) => b.viewers - a.viewers)
        .slice(0, 10),
    },
    skills: cohortSkills(skillsBy),
  };

  const nameOf = new Map(rows.map((r) => [r.student_id, r]));
  const attemptRows = tests.slice(0, ATTEMPT_ROWS_CAP).map((x) => ({
    roll: nameOf.get(x.student_id)?.roll ?? '',
    name: nameOf.get(x.student_id)?.name ?? '',
    branch: nameOf.get(x.student_id)?.branch ?? '',
    test: x.name,
    category: x.category,
    pct: x.pct ?? 0,
    band: x.band,
    submitted_at: x.submitted_at,
  }));
  const mockRows = mockSessions.map((x) => ({
    roll: nameOf.get(x.student_id)?.roll ?? '',
    name: nameOf.get(x.student_id)?.name ?? '',
    branch: nameOf.get(x.student_id)?.branch ?? '',
    interview: x.interview.name,
    status: x.status,
    score: x.overall_score,
    submitted_at: x.submitted_at,
    reviewed_at: x.reviewed_at,
  }));

  const scopeLabel = [q.institute ?? 'All institutes', q.course, q.branch, q.batch ? `Batch ${q.batch}` : null, q.passing_year ? `Passing ${q.passing_year}` : null, q.category ? `Category ${q.category}` : null]
    .filter(Boolean)
    .join(' · ');
  const report = {
    meta: {
      generated_at: new Date().toISOString(),
      scope: { institute: q.institute ?? null, course: q.course ?? null, branch: q.branch ?? null, batch: q.batch ?? null, passing_year: q.passing_year ?? null, category: q.category ?? null },
      scope_label: scopeLabel,
      scope_empty: scopeIsEmpty(scope),
      note: 'Practice activity only — drive tests and drive-linked mock interviews are in the Drive report. Video viewing is recorded per student from this release onward.',
    },
    cohort,
    students: rows,
    attempts: attemptRows,
    mocks: mockRows,
  };

  if (q.purpose === 'download') {
    try {
      await writeAudit(tenantId, actor, { action: 'report.export', target: null, target_type: 'practice_report', meta: { ...report.meta.scope, students: rows.length } });
    } catch {
      /* best-effort */
    }
  }
  return report;
}
