/**
 * Student History report (SR 43) — everything PlaceReady holds about one student, in one payload:
 * profile, readiness now + over time, every drive with every stage and every attempt (tests, AI
 * interviews with transcripts, GD, manual grading), mock interviews with reviewer feedback, practice
 * tests, videos watched, skill-wise results and the cached AI summary.
 */
import { prisma } from '../../config/database';
import { logger } from '../../config/logger';
import type { UserScope } from '../../shared/utils/user-scope';
import { assertStudentInScope, attrsOf, bandFor, pillarFor, type PillarScore } from '../pr-readiness/pr-readiness.service';
import { skillBreakdown } from './report-skills';
import { readSummaries } from './ai-summary';
import { violationLog, type ProctorViolation } from '../pr-assessments/pr-assessment.service';

type Transcript = { role: string; text: string; ts?: string | number }[];

export interface HistoryAttempt {
  type: 'test' | 'interview' | 'gd' | 'grading' | 'mock';
  label: string;
  attempt_no: number | null;
  at: Date | null;
  status: string;
  score: number | null;
  band?: string | null;
  passed?: boolean | null;
  breakdown?: Record<string, unknown> | null;
  transcript?: Transcript;
  duration_sec?: number | null;
  notes?: string | null;
  // SR 39 proctoring (tests only)
  violation_count?: number;
  violations?: ProctorViolation[];
  submit_reason?: string | null;
}

async function safe<T>(label: string, fn: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    logger.warn({ err }, `Student history: ${label} unavailable`);
    return fallback;
  }
}

export async function buildStudentHistory(tenantId: string, studentId: string, scope: UserScope | null = null) {
  await assertStudentInScope(tenantId, studentId, scope);
  const profile = await prisma.student.findFirstOrThrow({
    where: { id: studentId, tenant_id: tenantId },
    select: {
      id: true, full_name: true, enrollment_number: true, email: true, mobile: true, gender: true, institute: true, course: true, branch: true,
      department: true, batch: true, pass_out_date: true, program_name: true, admission_year: true, current_semester: true, current_semester_spi: true,
      current_semester_cpi: true, current_semester_cgpa: true, overall_attendance_percentage: true, skills: true, verification_status: true, created_at: true,
    },
  });

  const [readiness, snapshots, registrations, stageResults, attempts, sessions, gds, gradings, mocks, views] = await Promise.all([
    prisma.prReadiness.findUnique({ where: { tenant_id_student_id: { tenant_id: tenantId, student_id: studentId } } }),
    safe('readiness snapshots', () => prisma.prReadinessSnapshot.findMany({ where: { tenant_id: tenantId, student_id: studentId }, orderBy: { computed_at: 'asc' } }), []),
    prisma.prDriveRegistration.findMany({ where: { tenant_id: tenantId, student_id: studentId } }),
    prisma.prStageResult.findMany({ where: { tenant_id: tenantId, student_id: studentId } }),
    prisma.prAttempt.findMany({
      where: { tenant_id: tenantId, student_id: studentId },
      orderBy: { started_at: 'asc' },
      select: { id: true, assessment_id: true, drive_id: true, status: true, started_at: true, submitted_at: true, earned: true, possible: true, pct: true, band: true, passed: true, section_breakdown: true, violation_count: true, violations: true, submit_reason: true },
    }),
    prisma.prInterviewSession.findMany({
      where: { tenant_id: tenantId, student_id: studentId },
      orderBy: { created_at: 'asc' },
      select: { drive_id: true, module_key: true, attempt_no: true, status: true, started_at: true, ended_at: true, created_at: true, duration_sec: true, score: true, score_breakdown: true, transcript: true },
    }),
    prisma.prGdScore.findMany({ where: { tenant_id: tenantId, student_id: studentId } }),
    prisma.prGradeSubmission.findMany({ where: { tenant_id: tenantId, student_id: studentId } }),
    prisma.prMockSession.findMany({
      where: { tenant_id: tenantId, student_id: studentId },
      orderBy: { started_at: 'asc' },
      include: {
        interview: { select: { name: true, drive_id: true, module_key: true } },
        comments: { orderBy: { created_at: 'asc' }, select: { body: true, author_name: true, created_at: true, answer_id: true } },
        _count: { select: { answers: true } },
      },
    }),
    safe('video views', () => prisma.prVideoView.findMany({ where: { tenant_id: tenantId, student_id: studentId }, orderBy: { last_viewed_at: 'desc' } }), []),
  ]);

  const driveIds = [
    ...new Set([
      ...registrations.map((r) => r.drive_id),
      ...stageResults.map((r) => r.drive_id),
      ...attempts.map((a) => a.drive_id).filter((d): d is string => !!d),
      ...sessions.map((s) => s.drive_id),
      ...gds.map((g) => g.drive_id),
      ...gradings.map((g) => g.drive_id),
      ...mocks.map((m) => m.interview.drive_id).filter((d): d is string => !!d),
    ]),
  ];
  const assessmentIds = [...new Set(attempts.map((a) => a.assessment_id))];
  const videoIds = views.map((v) => v.video_id);
  const [drives, assessments, videos, driveSkills, practiceSkills] = await Promise.all([
    driveIds.length
      ? prisma.prDrive.findMany({
          where: { id: { in: driveIds }, tenant_id: tenantId },
          select: { id: true, name: true, company: true, type: true, status: true, threshold: true, created_at: true, modules: { where: { enabled: true }, orderBy: { sort_order: 'asc' }, select: { key: true, kind: true, score_rule: true, attempts: true, is_gate: true } } },
        })
      : [],
    assessmentIds.length ? prisma.prAssessment.findMany({ where: { id: { in: assessmentIds } }, select: { id: true, name: true, module_key: true } }) : [],
    videoIds.length ? prisma.prPracticeVideo.findMany({ where: { id: { in: videoIds } }, select: { id: true, title: true, duration: true } }) : [],
    skillBreakdown(tenantId, [studentId]),
    skillBreakdown(tenantId, [studentId], { practice: true }),
  ]);
  const assessmentOf = new Map(assessments.map((a) => [a.id, a]));

  const driveRows = drives
    .map((d) => {
      const reg = registrations.find((r) => r.drive_id === d.id);
      const keys = [...new Set([...d.modules.map((m) => m.key), ...stageResults.filter((r) => r.drive_id === d.id).map((r) => r.stage_key)])];
      const stages = keys.map((key) => {
        const m = d.modules.find((x) => x.key === key);
        const result = stageResults.find((r) => r.drive_id === d.id && r.stage_key === key);
        const list: HistoryAttempt[] = [];
        attempts
          .filter((a) => a.drive_id === d.id && assessmentOf.get(a.assessment_id)?.module_key === key)
          .forEach((a, i) =>
            list.push({
              type: 'test',
              label: assessmentOf.get(a.assessment_id)?.name ?? key,
              attempt_no: i + 1,
              at: a.submitted_at ?? a.started_at,
              status: a.status,
              score: a.pct,
              band: a.band,
              passed: a.passed,
              breakdown: { earned: a.earned, possible: a.possible, sections: a.section_breakdown },
              violation_count: a.violation_count,
              violations: violationLog(a.violations),
              submit_reason: a.submit_reason,
            }),
          );
        for (const s of sessions.filter((x) => x.drive_id === d.id && x.module_key === key)) {
          list.push({
            type: 'interview',
            label: key,
            attempt_no: s.attempt_no,
            at: s.started_at ?? s.created_at,
            status: s.status,
            score: s.score,
            breakdown: (s.score_breakdown ?? null) as Record<string, unknown> | null,
            transcript: (Array.isArray(s.transcript) ? s.transcript : []) as Transcript,
            duration_sec: s.duration_sec,
          });
        }
        if (pillarFor(key).key === 'gd' || m?.kind === 'manual') {
          const g = gds.find((x) => x.drive_id === d.id);
          if (g && pillarFor(key).key === 'gd')
            list.push({ type: 'gd', label: key, attempt_no: null, at: g.updated_at, status: g.absent ? 'absent' : 'scored', score: result?.score ?? null, breakdown: g.scores as Record<string, unknown>, notes: g.notes });
          const gs = gradings.find((x) => x.drive_id === d.id && x.module_key === key);
          if (gs) list.push({ type: 'grading', label: key, attempt_no: null, at: gs.updated_at, status: gs.done ? (gs.released ? 'released' : 'graded') : 'in review', score: result?.score ?? null });
        }
        for (const ms of mocks.filter((x) => x.interview.drive_id === d.id && x.interview.module_key === key)) {
          list.push({ type: 'mock', label: ms.interview.name, attempt_no: null, at: ms.submitted_at ?? ms.started_at, status: ms.status, score: ms.overall_score, notes: ms.comments.map((c) => c.body).join('\n') || null });
        }
        list.sort((a, b) => (a.at?.getTime() ?? 0) - (b.at?.getTime() ?? 0));
        return {
          stage_key: key,
          kind: m?.kind ?? null,
          pillar: pillarFor(key).label,
          score_rule: m?.score_rule ?? null,
          attempts_allowed: m?.attempts ?? null,
          is_gate: m?.is_gate ?? false,
          status: result?.status ?? 'notStarted',
          score: result?.score ?? null,
          attempts: list,
        };
      });
      return {
        drive_id: d.id,
        name: d.name,
        company: d.company,
        type: d.type,
        status: d.status,
        threshold: d.threshold,
        registered_at: reg?.created_at ?? null,
        excluded: reg?.excluded ?? false,
        stages,
        skills: (driveSkills.get(studentId) ?? []).filter((t) => t.drive_id === d.id),
      };
    })
    .sort((a, b) => (b.registered_at?.getTime() ?? 0) - (a.registered_at?.getTime() ?? 0));

  const videoOf = new Map(videos.map((v) => [v.id, v]));
  const pillarsObj = (readiness?.pillars as unknown as Record<string, PillarScore>) ?? {};
  const a = attrsOf({ ...profile, current_semester_cgpa: profile.current_semester_cgpa, current_semester_cpi: profile.current_semester_cpi });
  const summaries = await readSummaries(tenantId, 'student', [studentId], 'all');

  return {
    generated_at: new Date().toISOString(),
    student: {
      ...a,
      student_id: profile.id,
      email: profile.email,
      mobile: profile.mobile,
      gender: profile.gender,
      program: profile.program_name,
      admission_year: profile.admission_year,
      semester: profile.current_semester,
      spi: profile.current_semester_spi,
      cpi: profile.current_semester_cpi,
      attendance_pct: profile.overall_attendance_percentage,
      skills: profile.skills,
      verification_status: profile.verification_status,
      joined_at: profile.created_at,
    },
    readiness: {
      overall: readiness?.overall ?? 0,
      band: readiness?.band ?? bandFor(0),
      stages_total: readiness?.stages_total ?? 0,
      drives_total: readiness?.drives_total ?? 0,
      computed_at: readiness?.computed_at ?? null,
      pillars: Object.entries(pillarsObj).map(([label, v]) => ({ label, score: v.score, weight: v.weight, count: v.count })),
      history: snapshots.map((s) => ({ at: s.computed_at, overall: s.overall, band: s.band })),
    },
    drives: driveRows,
    mocks: mocks.map((m) => ({
      interview: m.interview.name,
      practice: !m.interview.drive_id,
      drive: drives.find((d) => d.id === m.interview.drive_id)?.name ?? null,
      status: m.status,
      started_at: m.started_at,
      submitted_at: m.submitted_at,
      reviewed_at: m.reviewed_at,
      reviewed_by: m.reviewed_by_name,
      score: m.overall_score,
      answers: m._count.answers,
      comments: m.comments.map((c) => ({ body: c.body, author: c.author_name, at: c.created_at, on_answer: !!c.answer_id })),
    })),
    practice: {
      attempts: attempts
        .filter((x) => !x.drive_id && (x.status === 'submitted' || x.status === 'graded'))
        .map((x) => ({ test: assessmentOf.get(x.assessment_id)?.name ?? 'Practice test', category: assessmentOf.get(x.assessment_id)?.module_key ?? 'General Practice', pct: x.pct, band: x.band, passed: x.passed, at: x.submitted_at, violation_count: x.violation_count, submit_reason: x.submit_reason })),
      videos: views.map((v) => ({ title: videoOf.get(v.video_id)?.title ?? 'Video', duration: videoOf.get(v.video_id)?.duration ?? null, progress_pct: v.progress_pct, completed: v.completed, views: v.views, last_viewed_at: v.last_viewed_at })),
      skills: practiceSkills.get(studentId) ?? [],
    },
    skills: driveSkills.get(studentId) ?? [],
    ai_summary: summaries.get(studentId) ?? null,
  };
}

export type StudentHistory = Awaited<ReturnType<typeof buildStudentHistory>>;
