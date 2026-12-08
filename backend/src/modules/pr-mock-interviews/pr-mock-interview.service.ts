import fs from 'fs';
import path from 'path';
import { prisma } from '../../config/database';
import { env } from '../../config/env';
import { NotFoundError, BusinessRuleError } from '../../shared/errors';
import { fetchAllStudents, attrsOf, inScopeStudent, recomputeStudentReadiness } from '../pr-readiness/pr-readiness.service';
import type { UserScope } from '../../shared/utils/user-scope';
import { notifyStaff, notifyStudents, studentName } from '../pr-notifications/pr-notifications.service';
import { loadLatestResets, loadStudentStageState, ruleScore } from '../pr-drives/stage-lock';
import { attemptsAllowed } from '../pr-assessments/pr-assessment.service';
import { MOCK_RUBRIC, type MockRubricKey } from './pr-mock-interview.schema';
import type { CreateInterviewInput, UpdateInterviewInput, CommentInput, ReviewInput, VideoMetaInput } from './pr-mock-interview.schema';

export type MockInterviewType = 'practice' | 'communication';

// ---------------------------------------------------------------------------
// Single continuous video: question order, segments, rubric
// ---------------------------------------------------------------------------

type Segment = { question_id: string; start_sec: number; end_sec: number };

/** A JSON column holding an array of strings (question_order). */
function idList(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
}
/** A JSON column holding the stored segments. */
function segmentList(v: unknown): Segment[] {
  if (!Array.isArray(v)) return [];
  return v
    .filter((x): x is Record<string, unknown> => !!x && typeof x === 'object')
    .map((x) => ({ question_id: String(x.question_id ?? ''), start_sec: Number(x.start_sec) || 0, end_sec: Number(x.end_sec) || 0 }))
    .filter((x) => x.question_id);
}
/** Fisher–Yates shuffle (a copy). */
function shuffled<T>(xs: T[]): T[] {
  const a = xs.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
/** Questions in the order this student was shown them (stored order first, then any not in it by sort_order). */
function orderQuestions<Q extends { id: string; sort_order: number }>(questions: Q[], order: unknown): Q[] {
  const pos = new Map(idList(order).map((id, i) => [id, i]));
  return questions.slice().sort((a, b) => (pos.get(a.id) ?? 1e6 + a.sort_order) - (pos.get(b.id) ?? 1e6 + b.sort_order));
}
/** The rubric as labelled rows ({ key, label, hint, score }) — score null until reviewed. */
function rubricView(v: unknown) {
  const r = v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
  return MOCK_RUBRIC.map((c) => {
    const n = Number(r[c.key]);
    return { key: c.key, label: c.label, hint: c.hint, score: Number.isFinite(n) && n >= 1 ? n : null };
  });
}
/** Overall 0–100 (the readiness %) from the 5 rubric scores: total /50 × 2. */
function rubricPercent(r: Record<MockRubricKey, number>): number {
  const total = MOCK_RUBRIC.reduce((n, c) => n + (r[c.key] ?? 0), 0);
  return Math.round((total / (MOCK_RUBRIC.length * 10)) * 100);
}
/** Segments with each question's prompt, for the review screens. */
function segmentsView(v: unknown, prompts: Map<string, string>) {
  return segmentList(v).map((x, i) => ({ no: i + 1, ...x, prompt: prompts.get(x.question_id) ?? '' }));
}

/**
 * SR 54: the drive stage a TPO Communication Practice test runs as (its PrDriveModule, kind 'mock'), or null
 * for a practice / legacy drive-linked interview.
 */
async function linkedStage(tenantId: string, interview: { id: string; drive_id: string | null }) {
  if (!interview.drive_id) return null;
  return prisma.prDriveModule.findFirst({
    where: { tenant_id: tenantId, drive_id: interview.drive_id, mock_interview_id: interview.id, kind: 'mock', enabled: true },
    select: { key: true, is_gate: true, gate_threshold: true, attempts: true, score_rule: true },
  });
}
type LinkedStage = NonNullable<Awaited<ReturnType<typeof linkedStage>>>;

/**
 * SR 54: a drive stage's result from all of the student's attempts at its communication test — the module's
 * score rule over the reviewed attempts (oldest → newest). A gate passes at its threshold; while an attempt
 * is awaiting review and the gate isn't cleared yet, the stage shows "Awaiting review".
 */
async function recomputeMockStage(tenantId: string, driveId: string, studentId: string, interviewId: string, stage: LinkedStage) {
  const sessions = await prisma.prMockSession.findMany({
    where: { tenant_id: tenantId, interview_id: interviewId, student_id: studentId, status: { in: ['submitted', 'reviewed'] } },
    orderBy: { attempt_no: 'asc' },
    select: { status: true, overall_score: true },
  });
  const scores = sessions.filter((x) => x.status === 'reviewed' && x.overall_score !== null).map((x) => x.overall_score as number);
  const pending = sessions.some((x) => x.status === 'submitted');
  if (!scores.length && !pending) return null;
  const score = ruleScore(stage.score_rule, scores);
  const status = stage.is_gate
    ? score !== null && score >= stage.gate_threshold
      ? 'passed'
      : pending
        ? 'pending_review'
        : 'failed'
    : score !== null
      ? 'completed'
      : 'pending_review';
  await prisma.prStageResult.upsert({
    where: { drive_id_student_id_stage_key: { drive_id: driveId, student_id: studentId, stage_key: stage.key } },
    create: { tenant_id: tenantId, drive_id: driveId, student_id: studentId, stage_key: stage.key, status, score },
    update: { status, score },
  });
  return { status, score };
}

// ---------------------------------------------------------------------------
// Staff: authoring
// ---------------------------------------------------------------------------

/**
 * List the tenant's mock interviews (optionally one type) with session counts, plus — for TPO Communication
 * Practice tests — the drive they are a stage of.
 */
export async function listInterviews(tenantId: string, type?: MockInterviewType) {
  const rows = await prisma.prMockInterview.findMany({
    where: { tenant_id: tenantId, ...(type ? { type } : {}) },
    orderBy: { created_at: 'desc' },
    include: {
      _count: { select: { questions: true, sessions: true } },
      sessions: { select: { status: true } },
    },
  });
  const driveIds = [...new Set(rows.map((r) => r.drive_id).filter((x): x is string => !!x))];
  const drives = driveIds.length
    ? await prisma.prDrive.findMany({ where: { tenant_id: tenantId, id: { in: driveIds } }, select: { id: true, name: true, company: true, status: true } })
    : [];
  const driveById = new Map(drives.map((d) => [d.id, d]));
  return rows.map((r) => {
    const submitted = r.sessions.filter((s) => s.status === 'submitted').length;
    const reviewed = r.sessions.filter((s) => s.status === 'reviewed').length;
    return {
      id: r.id,
      name: r.name,
      type: r.type === 'communication' ? 'communication' : 'practice',
      drive_id: r.drive_id,
      drive: r.drive_id ? driveById.get(r.drive_id) ?? null : null,
      module_key: r.module_key,
      time_limit_sec: r.time_limit_sec,
      status: r.status,
      question_count: r._count.questions,
      session_count: r._count.sessions,
      submitted_count: submitted,
      reviewed_count: reviewed,
      created_at: r.created_at,
    };
  });
}

/** Create a mock interview, snapshotting its question prompts (explicit list OR drawn from a bank). */
export async function createInterview(tenantId: string, userId: string, data: CreateInterviewInput) {
  let prompts: string[] = [];
  if (data.questions && data.questions.length > 0) {
    prompts = data.questions;
  } else if (data.bank_id && data.num_questions) {
    const bank = await prisma.prQuestionBank.findFirst({ where: { id: data.bank_id, tenant_id: tenantId }, select: { id: true } });
    if (!bank) throw new NotFoundError('Question bank', 'PR_BANK_NOT_FOUND');
    const qs = await prisma.prQuestion.findMany({
      where: { bank_id: data.bank_id, tenant_id: tenantId },
      orderBy: { sort_order: 'asc' },
      take: data.num_questions,
      select: { text: true },
    });
    prompts = qs.map((q) => q.text);
  }
  if (prompts.length === 0) throw new BusinessRuleError('No questions available to build this interview', 'PR_MOCK_NO_QUESTIONS');

  const interview = await prisma.prMockInterview.create({
    data: {
      tenant_id: tenantId,
      name: data.name,
      type: data.type,
      // A communication test is linked to its drive when it is added as a drive stage (not here).
      drive_id: data.type === 'communication' ? null : data.drive_id ?? null,
      sou_event_id: data.type === 'communication' ? null : data.sou_event_id ?? null,
      module_key: data.module_key?.trim() || 'Mock Interview',
      bank_id: data.bank_id ?? null,
      time_limit_sec: data.time_limit_sec ?? 120,
      status: 'Draft',
      created_by: userId,
      questions: { create: prompts.map((prompt, i) => ({ tenant_id: tenantId, prompt, sort_order: i })) },
    },
    select: { id: true },
  });
  return { id: interview.id };
}

/** Update an interview (rename / publish / close / retime). */
export async function updateInterview(tenantId: string, id: string, data: UpdateInterviewInput) {
  const existing = await prisma.prMockInterview.findFirst({ where: { id, tenant_id: tenantId }, select: { id: true } });
  if (!existing) throw new NotFoundError('Mock interview', 'PR_MOCK_NOT_FOUND');
  await prisma.prMockInterview.update({
    where: { id },
    data: {
      ...(data.name !== undefined ? { name: data.name } : {}),
      ...(data.status !== undefined ? { status: data.status } : {}),
      ...(data.time_limit_sec !== undefined ? { time_limit_sec: data.time_limit_sec } : {}),
      ...(data.module_key !== undefined ? { module_key: data.module_key } : {}),
    },
  });
  return { id };
}

// ---------------------------------------------------------------------------
// Staff: review
// ---------------------------------------------------------------------------

/**
 * Faculty scope guard for one session (SR 41): 404 when the session's student is outside the caller's
 * assigned students. No-op for unscoped staff.
 */
export async function assertSessionInScope(tenantId: string, sessionId: string, scope: UserScope | null): Promise<void> {
  if (!scope) return;
  const s = await prisma.prMockSession.findFirst({ where: { id: sessionId, tenant_id: tenantId }, select: { student_id: true } });
  const students = s ? await fetchAllStudents(tenantId) : new Map();
  if (!s || !inScopeStudent(students.get(s.student_id), scope)) throw new NotFoundError('Session', 'PR_MOCK_SESSION_NOT_FOUND');
}

/**
 * Review queue across every mock interview (faculty Review page): submitted sessions by default,
 * newest first, limited to the caller's scope.
 */
export async function listReviewQueue(tenantId: string, scope: UserScope | null, status: 'submitted' | 'reviewed' | 'all') {
  const sessions = await prisma.prMockSession.findMany({
    where: { tenant_id: tenantId, ...(status === 'all' ? { status: { in: ['submitted', 'reviewed'] } } : { status }) },
    orderBy: [{ submitted_at: 'desc' }],
    take: 500,
    include: { interview: { select: { id: true, name: true, drive_id: true, _count: { select: { questions: true } } } }, _count: { select: { answers: true } } },
  });
  const students = await fetchAllStudents(tenantId);
  return {
    data: sessions
      .filter((s) => inScopeStudent(students.get(s.student_id), scope))
      .map((s) => {
        const at = attrsOf(students.get(s.student_id));
        return {
          id: s.id,
          interview_id: s.interview.id,
          interview_name: s.interview.name,
          practice: !s.interview.drive_id,
          student_id: s.student_id,
          student_name: at.name,
          student_roll: at.roll,
          branch: at.branch,
          status: s.status,
          attempt_no: s.attempt_no,
          answer_count: s._count.answers,
          has_video: !!s.video_url,
          question_count: s.interview._count.questions,
          overall_score: s.overall_score,
          submitted_at: s.submitted_at,
          reviewed_at: s.reviewed_at,
          reviewed_by_name: s.reviewed_by_name,
        };
      }),
  };
}

/** Sessions for one interview, enriched with the student's SOU name/roll. */
export async function listSessions(tenantId: string, token: string, interviewId: string, scope: UserScope | null = null) {
  const interview = await prisma.prMockInterview.findFirst({
    where: { id: interviewId, tenant_id: tenantId },
    select: { id: true, name: true, _count: { select: { questions: true } } },
  });
  if (!interview) throw new NotFoundError('Mock interview', 'PR_MOCK_NOT_FOUND');
  const sessions = await prisma.prMockSession.findMany({
    where: { tenant_id: tenantId, interview_id: interviewId },
    orderBy: [{ submitted_at: 'desc' }, { started_at: 'desc' }],
    include: { _count: { select: { answers: true } } },
  });
  const students = await fetchAllStudents(tenantId).catch(() => new Map());
  return {
    interview: { id: interview.id, name: interview.name },
    data: sessions.filter((s) => inScopeStudent(students.get(s.student_id), scope)).map((s) => {
      const at = attrsOf(students.get(s.student_id));
      return {
        id: s.id,
        student_id: s.student_id,
        student_name: at.name,
        student_roll: at.roll,
        status: s.status,
        attempt_no: s.attempt_no,
        answer_count: s._count.answers,
        has_video: !!s.video_url,
        question_count: interview._count.questions,
        overall_score: s.overall_score,
        submitted_at: s.submitted_at,
        reviewed_at: s.reviewed_at,
        reviewed_by_name: s.reviewed_by_name,
      };
    }),
  };
}

/** One session with its answers (media + comments) + question prompts + the student's SOU identity. */
export async function getSession(tenantId: string, token: string, sessionId: string) {
  const session = await prisma.prMockSession.findFirst({
    where: { id: sessionId, tenant_id: tenantId },
    include: {
      interview: { select: { id: true, name: true, drive_id: true, time_limit_sec: true, questions: { select: { id: true, prompt: true } } } },
      answers: { include: { question: { select: { id: true, prompt: true, sort_order: true } } } },
      comments: { orderBy: { created_at: 'asc' } },
    },
  });
  if (!session) throw new NotFoundError('Session', 'PR_MOCK_SESSION_NOT_FOUND');
  const prompts = new Map(session.interview.questions.map((q) => [q.id, q.prompt]));
  const students = await fetchAllStudents(tenantId).catch(() => new Map());
  const at = attrsOf(students.get(session.student_id));
  const commentsByAnswer = new Map<string, typeof session.comments>();
  for (const c of session.comments) {
    const key = c.answer_id ?? '__session__';
    if (!commentsByAnswer.has(key)) commentsByAnswer.set(key, []);
    commentsByAnswer.get(key)!.push(c);
  }
  const answers = session.answers
    .slice()
    .sort((a, b) => (a.question?.sort_order ?? 0) - (b.question?.sort_order ?? 0))
    .map((a) => ({
      id: a.id,
      question_id: a.question_id,
      prompt: a.question?.prompt ?? '',
      media_url: a.media_url,
      media_kind: a.media_kind,
      duration_sec: a.duration_sec,
      comments: (commentsByAnswer.get(a.id) ?? []).map((c) => ({ id: c.id, body: c.body, author_name: c.author_name, created_at: c.created_at })),
    }));
  const { questions, ...interview } = session.interview;
  return {
    id: session.id,
    interview,
    student: { id: session.student_id, name: at.name, roll: at.roll, institute: at.institute, course: at.course, branch: at.branch },
    status: session.status,
    attempt_no: session.attempt_no,
    // single_video = one continuous recording with question segments; per_question = an older app build's clips.
    mode: session.video_url ? 'single_video' : 'per_question',
    question_count: questions.length,
    video_url: session.video_url,
    video_kind: session.video_kind,
    duration_sec: session.duration_sec,
    segments: segmentsView(session.segments, prompts),
    rubric: rubricView(session.rubric),
    feedback: session.feedback,
    av_limited: session.av_limited,
    overall_score: session.overall_score,
    submitted_at: session.submitted_at,
    reviewed_at: session.reviewed_at,
    reviewed_by_name: session.reviewed_by_name,
    answers,
  };
}

/** Post a comment on an answer (or the session). Author label = the staff user's email (JWT has no name). */
export async function addComment(tenantId: string, userId: string, authorName: string, sessionId: string, input: CommentInput) {
  const session = await prisma.prMockSession.findFirst({ where: { id: sessionId, tenant_id: tenantId }, select: { id: true } });
  if (!session) throw new NotFoundError('Session', 'PR_MOCK_SESSION_NOT_FOUND');
  if (input.answer_id) {
    const ans = await prisma.prMockAnswer.findFirst({ where: { id: input.answer_id, tenant_id: tenantId, session_id: sessionId }, select: { id: true } });
    if (!ans) throw new NotFoundError('Answer', 'PR_MOCK_ANSWER_NOT_FOUND');
  }
  const comment = await prisma.prMockComment.create({
    data: { tenant_id: tenantId, session_id: sessionId, answer_id: input.answer_id ?? null, body: input.body, author_id: userId, author_name: authorName },
  });
  return { id: comment.id, body: comment.body, author_name: comment.author_name, answer_id: comment.answer_id, created_at: comment.created_at };
}

/** Remove a comment. */
export async function deleteComment(tenantId: string, sessionId: string, commentId: string) {
  const comment = await prisma.prMockComment.findFirst({ where: { id: commentId, tenant_id: tenantId, session_id: sessionId }, select: { id: true } });
  if (!comment) throw new NotFoundError('Comment', 'PR_MOCK_COMMENT_NOT_FOUND');
  await prisma.prMockComment.delete({ where: { id: commentId } });
  return { success: true };
}

/**
 * Mark a session reviewed. The reviewer scores the whole video on the 5-criterion rubric (1–10 each);
 * overall_score = total /50 × 2 (0–100), computed here. A bare 0–100 rating is still accepted (legacy). When the interview is drive-linked, write a
 * PrStageResult (stage_key = module_key, which contains "interview" → Communication pillar) and refresh
 * the student's readiness (best-effort).
 */
export async function reviewSession(tenantId: string, userId: string, reviewerName: string, sessionId: string, input: ReviewInput) {
  const session = await prisma.prMockSession.findFirst({
    where: { id: sessionId, tenant_id: tenantId },
    include: { interview: { select: { id: true, drive_id: true, module_key: true, name: true } } },
  });
  if (!session) throw new NotFoundError('Session', 'PR_MOCK_SESSION_NOT_FOUND');
  if (session.status === 'in_progress') throw new BusinessRuleError('The student has not submitted this interview yet', 'PR_MOCK_NOT_SUBMITTED');

  const overall = 'rubric' in input ? rubricPercent(input.rubric) : input.overall_score;
  await prisma.prMockSession.update({
    where: { id: sessionId },
    data: {
      status: 'reviewed',
      overall_score: overall,
      ...('rubric' in input ? { rubric: input.rubric, feedback: input.feedback?.trim() || null, av_limited: input.av_limited ?? false } : {}),
      reviewed_at: new Date(),
      reviewed_by: userId,
      reviewed_by_name: reviewerName,
    },
  });

  const driveId = session.interview.drive_id;
  // SR 54: a drive stage scores all the student's attempts by its score rule and gates on its threshold;
  // legacy drive-linked interviews record a flat "completed".
  const stage = await linkedStage(tenantId, session.interview);
  if (driveId) {
    if (stage) {
      await recomputeMockStage(tenantId, driveId, session.student_id, session.interview.id, stage);
    } else {
      const stageKey = session.interview.module_key;
      await prisma.prStageResult.upsert({
        where: { drive_id_student_id_stage_key: { drive_id: driveId, student_id: session.student_id, stage_key: stageKey } },
        create: { tenant_id: tenantId, drive_id: driveId, student_id: session.student_id, stage_key: stageKey, status: 'completed', score: overall },
        update: { status: 'completed', score: overall },
      });
    }
    try {
      await recomputeStudentReadiness(tenantId, session.student_id);
    } catch {
      /* best-effort — readiness failure must not break the review */
    }
  }
  // Batch J: the student's feedback is ready.
  void notifyStudents({
    tenantId,
    studentIds: [session.student_id],
    type: 'mock',
    title: 'Feedback on your mock interview',
    body: `${session.interview.name} — ${reviewerName || 'Your reviewer'} scored it ${overall}%. Open it to read the feedback.`,
    data: { route: 'mock', session_id: sessionId, ...(driveId ? { drive_id: driveId } : {}) },
  });
  return { id: sessionId, overall_score: overall, readiness_updated: !!driveId };
}

// ---------------------------------------------------------------------------
// Student
// ---------------------------------------------------------------------------

/**
 * Mock interviews a student can see, each with the caller's own session status (if any):
 *  - Published interviews — unless linked to a drive the student isn't registered to;
 *  - Closed interviews the student already has a session in (read-only, so feedback stays reachable).
 */
export async function listMine(tenantId: string, studentId: string) {
  const [interviews, registrations] = await Promise.all([
    prisma.prMockInterview.findMany({
      where: {
        tenant_id: tenantId,
        // SR 54: TPO Communication Practice tests are taken from their drive's stage list, not Practice.
        type: 'practice',
        OR: [{ status: 'Published' }, { status: 'Closed', sessions: { some: { student_id: studentId } } }],
      },
      orderBy: { created_at: 'desc' },
      include: {
        _count: { select: { questions: true } },
        sessions: { where: { student_id: studentId }, orderBy: { attempt_no: 'desc' }, select: { id: true, status: true, overall_score: true }, take: 1 },
      },
    }),
    prisma.prDriveRegistration.findMany({ where: { tenant_id: tenantId, student_id: studentId, excluded: false }, select: { drive_id: true } }),
  ]);
  const myDrives = new Set(registrations.map((r) => r.drive_id));
  const visible = interviews.filter((i) => !i.drive_id || myDrives.has(i.drive_id) || i.sessions.length > 0);
  return {
    data: visible.map((i) => ({
      id: i.id,
      name: i.name,
      type: i.type === 'communication' ? 'communication' : 'practice',
      drive_id: i.drive_id,
      status: i.status,
      question_count: i._count.questions,
      time_limit_sec: i.time_limit_sec,
      session: i.sessions[0] ? { id: i.sessions[0].id, status: i.sessions[0].status, overall_score: i.sessions[0].overall_score } : null,
    })),
  };
}

/**
 * Start (or resume) a session for a published interview; returns the ordered question list plus any
 * answers already recorded (so a returning student resumes where they left off). An in-progress attempt is
 * always resumed; otherwise the student's latest attempt is returned (its status tells the app whether it's
 * still recordable). SR 54: `retake` starts a new attempt of a drive-stage communication test, within the
 * module's attempt budget (attempts before an admin reset don't count) and only once the last one is reviewed.
 */
export async function startSession(tenantId: string, studentId: string, interviewId: string, opts: { retake?: boolean } = {}) {
  const interview = await prisma.prMockInterview.findFirst({
    where: { id: interviewId, tenant_id: tenantId },
    include: { questions: { orderBy: { sort_order: 'asc' }, select: { id: true, prompt: true, sort_order: true } } },
  });
  if (!interview) throw new NotFoundError('Mock interview', 'PR_MOCK_NOT_FOUND');

  const mine = await prisma.prMockSession.findMany({
    where: { tenant_id: tenantId, interview_id: interviewId, student_id: studentId },
    orderBy: { attempt_no: 'desc' },
    select: { id: true, status: true, attempt_no: true, started_at: true, question_order: true },
  });
  const open = mine.find((x) => x.status === 'in_progress');
  const latest = mine[0];
  const stage = await linkedStage(tenantId, interview);

  let session: { id: string; status: string; attempt_no: number; question_order: unknown } | undefined = open ?? (opts.retake ? undefined : latest);
  if (!session) {
    if (interview.status !== 'Published') throw new BusinessRuleError('This interview is not open', 'PR_MOCK_NOT_PUBLISHED');
    if (interview.drive_id) {
      const reg = await prisma.prDriveRegistration.findFirst({
        where: { tenant_id: tenantId, drive_id: interview.drive_id, student_id: studentId, excluded: false },
        select: { id: true },
      });
      if (!reg) throw new BusinessRuleError('This interview is only for students registered to its drive', 'PR_MOCK_NOT_ELIGIBLE');
      // SR 54: as a drive stage it honours the drive's gates / manual unlocks like any other stage.
      if (stage) {
        const state = await loadStudentStageState(tenantId, interview.drive_id, studentId);
        const st = state.stages.find((x) => x.key === stage.key);
        if (st?.locked) {
          throw new BusinessRuleError(
            st.lock_reason === 'manual'
              ? 'This interview is locked until your TPO unlocks it for you.'
              : 'This interview is locked until you clear the gate stage before it.',
            'PR_STAGE_LOCKED',
          );
        }
      }
    } else if (interview.type === 'communication') {
      throw new BusinessRuleError('This interview is not part of a drive yet', 'PR_MOCK_NOT_ELIGIBLE');
    }
    if (latest) {
      // A retake: only drive-stage communication tests have an attempt budget.
      if (!stage || !interview.drive_id) throw new BusinessRuleError('This interview can be recorded once', 'PR_ATTEMPTS_EXHAUSTED');
      if (mine.some((x) => x.status === 'submitted')) {
        throw new BusinessRuleError('Your previous attempt is still being reviewed. You can retake once it is reviewed.', 'PR_ATTEMPT_PENDING_REVIEW');
      }
      const allowed = attemptsAllowed(stage.attempts);
      if (allowed !== null) {
        const reset = (await loadLatestResets(tenantId, interview.drive_id, studentId)).get(stage.key);
        const used = mine.filter((x) => !reset || x.started_at > reset).length;
        if (used >= allowed) {
          throw new BusinessRuleError(`You've used all ${allowed} attempt${allowed === 1 ? '' : 's'} for this interview.`, 'PR_ATTEMPTS_EXHAUSTED');
        }
      }
    }
    session = await prisma.prMockSession.create({
      data: {
        tenant_id: tenantId,
        interview_id: interviewId,
        student_id: studentId,
        status: 'in_progress',
        attempt_no: (latest?.attempt_no ?? 0) + 1,
        // Every student (and every attempt) gets the questions in its own random order.
        question_order: shuffled(interview.questions.map((q) => q.id)),
      },
      select: { id: true, status: true, attempt_no: true, question_order: true },
    });
  }
  const answers = await prisma.prMockAnswer.findMany({
    where: { session_id: session.id },
    select: { question_id: true, media_url: true, media_kind: true, duration_sec: true },
  });
  return {
    session_id: session.id,
    status: session.status,
    attempt_no: session.attempt_no,
    interview_status: interview.status,
    time_limit_sec: interview.time_limit_sec,
    // The app records one continuous video; questions come in this student's order.
    mode: 'single_video',
    questions: orderQuestions(interview.questions, session.question_order),
    answers,
  };
}

/** Delete a stored recording by its /api/pr/media/<file> url (best-effort). */
function removeMediaFile(mediaUrl: string | null | undefined) {
  if (!mediaUrl) return;
  const file = path.join(env.mediaDir, path.basename(mediaUrl));
  fs.promises.unlink(file).catch(() => {});
}

/** Throw unless the session is still being recorded and its interview is open. */
function assertRecordable(session: { status: string; interview: { status: string } }) {
  if (session.status === 'reviewed') throw new BusinessRuleError('This session has been reviewed and is locked', 'PR_MOCK_SESSION_LOCKED');
  if (session.status !== 'in_progress') throw new BusinessRuleError('You have already submitted this interview', 'PR_MOCK_SESSION_SUBMITTED');
  if (session.interview.status !== 'Published') throw new BusinessRuleError('This interview is closed', 'PR_MOCK_NOT_PUBLISHED');
}

/** Save/replace one answer's recording. media_url is produced by the controller from the uploaded file. */
export async function saveAnswer(
  tenantId: string,
  studentId: string,
  sessionId: string,
  input: { question_id: string; media_url: string; media_kind: string; duration_sec?: number },
) {
  const session = await prisma.prMockSession.findFirst({
    where: { id: sessionId, tenant_id: tenantId, student_id: studentId },
    select: { id: true, status: true, interview_id: true, interview: { select: { status: true } } },
  });
  if (!session) throw new NotFoundError('Session', 'PR_MOCK_SESSION_NOT_FOUND');
  assertRecordable(session);
  const question = await prisma.prMockQuestion.findFirst({
    where: { id: input.question_id, tenant_id: tenantId, interview_id: session.interview_id },
    select: { id: true },
  });
  if (!question) throw new NotFoundError('Question', 'PR_MOCK_QUESTION_NOT_FOUND');

  const previous = await prisma.prMockAnswer.findUnique({
    where: { session_id_question_id: { session_id: sessionId, question_id: input.question_id } },
    select: { media_url: true },
  });
  const answer = await prisma.prMockAnswer.upsert({
    where: { session_id_question_id: { session_id: sessionId, question_id: input.question_id } },
    create: { tenant_id: tenantId, session_id: sessionId, question_id: input.question_id, media_url: input.media_url, media_kind: input.media_kind, duration_sec: input.duration_sec ?? null },
    update: { media_url: input.media_url, media_kind: input.media_kind, duration_sec: input.duration_sec ?? null },
    select: { id: true, media_url: true },
  });
  if (previous?.media_url && previous.media_url !== answer.media_url) removeMediaFile(previous.media_url); // re-record
  return { id: answer.id, media_url: answer.media_url };
}

/**
 * Save (or replace) the session's single continuous video. `segments` gives the second each question
 * starts at (in the order answered); every question of the interview must appear exactly once, the first
 * at 0, starts never going back and none past the end. End times are derived from the next start / the
 * video's length. media_url is produced by the controller from the uploaded file.
 */
export async function saveSessionVideo(
  tenantId: string,
  studentId: string,
  sessionId: string,
  input: VideoMetaInput & { media_url: string; media_kind: string },
) {
  const session = await prisma.prMockSession.findFirst({
    where: { id: sessionId, tenant_id: tenantId, student_id: studentId },
    select: { id: true, status: true, video_url: true, interview: { select: { status: true, questions: { select: { id: true } } } } },
  });
  if (!session) throw new NotFoundError('Session', 'PR_MOCK_SESSION_NOT_FOUND');
  assertRecordable(session);

  const ids = new Set(session.interview.questions.map((q) => q.id));
  const segs = input.segments;
  const bad = (msg: string) => new BusinessRuleError(msg, 'PR_MOCK_BAD_SEGMENTS');
  if (segs.length !== ids.size || new Set(segs.map((x) => x.question_id)).size !== segs.length || segs.some((x) => !ids.has(x.question_id))) {
    throw bad('The video must cover every question of this interview exactly once');
  }
  if (segs[0].start_sec !== 0) throw bad('The first question must start at the beginning of the video');
  for (let i = 1; i < segs.length; i++) {
    if (segs[i].start_sec < segs[i - 1].start_sec) throw bad('Question start times must not go backwards');
  }
  if (segs[segs.length - 1].start_sec > input.duration_sec) throw bad('A question starts after the end of the video');
  const segments: Segment[] = segs.map((x, i) => ({
    question_id: x.question_id,
    start_sec: x.start_sec,
    end_sec: i < segs.length - 1 ? segs[i + 1].start_sec : input.duration_sec,
  }));

  await prisma.prMockSession.update({
    where: { id: sessionId },
    data: { video_url: input.media_url, video_kind: input.media_kind, duration_sec: input.duration_sec, segments },
  });
  if (session.video_url && session.video_url !== input.media_url) removeMediaFile(session.video_url); // re-record
  return { id: sessionId, video_url: input.media_url, duration_sec: input.duration_sec, segments };
}

/** Finalize a session (student is done recording). */
export async function submitSession(tenantId: string, studentId: string, sessionId: string) {
  const session = await prisma.prMockSession.findFirst({
    where: { id: sessionId, tenant_id: tenantId, student_id: studentId },
    select: {
      id: true,
      status: true,
      video_url: true,
      interview: { select: { id: true, drive_id: true, status: true, name: true, _count: { select: { questions: true } } } },
      _count: { select: { answers: true } },
    },
  });
  if (!session) throw new NotFoundError('Session', 'PR_MOCK_SESSION_NOT_FOUND');
  assertRecordable(session);
  if (!session.video_url && session._count.answers === 0) throw new BusinessRuleError('Record your interview before submitting', 'PR_MOCK_NO_ANSWERS');
  await prisma.prMockSession.update({ where: { id: sessionId }, data: { status: 'submitted', submitted_at: new Date() } });
  // SR 54: a drive stage shows "Awaiting review" (and a gate holds) until a reviewer scores it.
  // A retake doesn't take away a gate an earlier attempt already cleared (recomputeMockStage keeps "passed").
  const stage = await linkedStage(tenantId, session.interview);
  if (stage && session.interview.drive_id) {
    await recomputeMockStage(tenantId, session.interview.drive_id, studentId, session.interview.id, stage);
  }
  // Batch J: reviewers (TPO + faculty whose scope covers the student) get a review-pending alert.
  void (async () => {
    const name = await studentName(tenantId, studentId);
    await notifyStaff({
      tenantId,
      facultyFor: studentId,
      type: 'review',
      title: `Mock interview to review: ${name}`,
      body: session.video_url
        ? `${session.interview.name} — 1 video · ${session.interview._count.questions} question${session.interview._count.questions === 1 ? '' : 's'}.`
        : `${session.interview.name} — ${session._count.answers} recorded answer${session._count.answers === 1 ? '' : 's'}.`,
      data: { route: 'mock_review', session_id: sessionId, student_id: studentId },
    });
  })().catch(() => undefined);
  return { id: sessionId, status: 'submitted' };
}

/** A student's own session — answers always; reviewer comments only once reviewed. */
export async function getMySession(tenantId: string, studentId: string, sessionId: string) {
  const session = await prisma.prMockSession.findFirst({
    where: { id: sessionId, tenant_id: tenantId, student_id: studentId },
    include: {
      interview: { select: { id: true, name: true, time_limit_sec: true, questions: { select: { id: true, prompt: true } } } },
      answers: { include: { question: { select: { id: true, prompt: true, sort_order: true } } } },
      comments: { orderBy: { created_at: 'asc' } },
    },
  });
  if (!session) throw new NotFoundError('Session', 'PR_MOCK_SESSION_NOT_FOUND');
  const prompts = new Map(session.interview.questions.map((q) => [q.id, q.prompt]));
  const reviewed = session.status === 'reviewed';
  const commentsByAnswer = new Map<string, typeof session.comments>();
  if (reviewed) {
    for (const c of session.comments) {
      const key = c.answer_id ?? '__session__';
      if (!commentsByAnswer.has(key)) commentsByAnswer.set(key, []);
      commentsByAnswer.get(key)!.push(c);
    }
  }
  const answers = session.answers
    .slice()
    .sort((a, b) => (a.question?.sort_order ?? 0) - (b.question?.sort_order ?? 0))
    .map((a) => ({
      id: a.id,
      question_id: a.question_id,
      prompt: a.question?.prompt ?? '',
      media_url: a.media_url,
      media_kind: a.media_kind,
      duration_sec: a.duration_sec,
      comments: (commentsByAnswer.get(a.id) ?? []).map((c) => ({ id: c.id, body: c.body, author_name: c.author_name, created_at: c.created_at })),
    }));
  const { questions, ...interview } = session.interview;
  return {
    id: session.id,
    interview,
    status: session.status,
    attempt_no: session.attempt_no,
    mode: session.video_url ? 'single_video' : 'per_question',
    question_count: questions.length,
    video_url: session.video_url,
    video_kind: session.video_kind,
    duration_sec: session.duration_sec,
    segments: segmentsView(session.segments, prompts),
    // The reviewer's scoring is shown once the review is complete.
    rubric: reviewed ? rubricView(session.rubric) : [],
    feedback: reviewed ? session.feedback : null,
    av_limited: reviewed ? session.av_limited : false,
    overall_score: reviewed ? session.overall_score : null,
    reviewed_at: session.reviewed_at,
    answers,
  };
}
