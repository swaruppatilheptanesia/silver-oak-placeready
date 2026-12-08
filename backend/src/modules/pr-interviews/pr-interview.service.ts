import { randomUUID } from 'crypto';
import { Prisma, type PrInterviewSession } from '@prisma/client';
import { AccessToken, AgentDispatchClient, RoomServiceClient } from 'livekit-server-sdk';
import { prisma } from '../../config/database';
import { env } from '../../config/env';
import { logger } from '../../config/logger';
import { BusinessRuleError, NotFoundError } from '../../shared/errors';
import { paginate } from '../../shared/utils/pagination';
import { getAiModel, DEFAULT_REALTIME_MODEL } from '../../shared/ai-models';
import { resolveInterviewLanguage } from '../../shared/interview-languages';
import { getFeatureFlags } from '../pr-config/pr-config.service';
import { buildStudentStages, loadLatestResets, loadUnlocks } from '../pr-drives/stage-lock';
import { sourceBankIdsOf } from '../pr-test-types/pr-test-type.service';
import { jdText, resolveCandidateResume, type ResumeMeta } from './interview-context';
import {
  buildInterviewSystemPrompt,
  buildReferenceExcerpt,
  clampMaxTurns,
  type SnapshotBankQuestion,
} from './pr-interview.prompt';
import { scoreInterviewSession } from './pr-interview.scoring';
import type { AgentCompleteInput, QueryInterviewsInput, StartInterviewInput, TranscriptTurn } from './pr-interview.schema';

// Statuses that CONSUME an attempt. `created` (student never joined the room) and `failed`
// (infra error) are forgiven; everything the student actually entered counts.
const ATTEMPT_CONSUMING = ['active', 'completed', 'scored', 'expired'];
const LIVE_STATUSES = ['created', 'active'];
const UNLIMITED_ATTEMPTS = 99;
const DEFAULT_TIME_MIN = 15;
const CREATED_SWEEP_MS = 10 * 60_000; // created sessions older than this → failed (no attempt consumed)
const EXPIRY_GRACE_MS = 2 * 60_000; // active sessions get this past ends_at before the sweeper expires them
export const AGENT_NAME = 'pr-interviewer'; // must match the worker's registered agent name

interface ConfigSnapshot {
  model: string;
  provider: 'openai' | 'anthropic' | 'sarvam';
  /** Batch F — BCP-47 interview language the student chose (STT/TTS + prompt), e.g. 'hi-IN'. */
  language: string;
  admin_prompt: string | null;
  system_prompt: string;
  time_min: number;
  max_turns: number;
  candidate_name: string;
  drive_name: string;
  company: string;
  is_gate: boolean;
  gate_threshold: number;
  /** Mandatory questions (asked first, in order) followed by the optional pool — scoring's reference Q&A. */
  bank_questions: SnapshotBankQuestion[];
  mandatory_count?: number;
  reference_excerpt: string;
  /** The drive's JD as fed to the interviewer + scorer ('' when none). */
  jd_text?: string;
  /** Which resume the interviewer saw (SR 7) — the text itself lives only inside system_prompt. */
  resume?: ResumeMeta;
}

function assertLiveKitConfigured(): void {
  if (!env.livekitUrl || !env.livekitApiKey || !env.livekitApiSecret) {
    throw new BusinessRuleError(
      'AI interviews are not configured on this server (LiveKit credentials missing).',
      'PR_INTERVIEW_NOT_CONFIGURED',
    );
  }
}

/** LiveKit server APIs are HTTP; the configured URL is the wss:// client URL. */
function livekitHttpUrl(): string {
  return env.livekitUrl.replace(/^wss:/i, 'https:').replace(/^ws:/i, 'http:');
}

function attemptsAllowed(moduleAttempts: number | null): number | null {
  const a = moduleAttempts ?? 1;
  return a === UNLIMITED_ATTEMPTS ? null : a; // null = unlimited
}

async function mintStudentToken(roomName: string, studentId: string, name: string, ttlSec: number): Promise<string> {
  const at = new AccessToken(env.livekitApiKey, env.livekitApiSecret, {
    identity: `student-${studentId}`,
    name,
    ttl: Math.max(60, ttlSec),
  });
  at.addGrant({ roomJoin: true, room: roomName, canPublish: true, canSubscribe: true });
  return at.toJwt();
}

const MAX_BANK_QUESTIONS = 40;

/**
 * Reference questions for the interview prompt from the test type's source banks, bank by bank in the
 * configured order (SR 31/32). Mandatory questions (SR 29/30) — bank order, then their mandatory order —
 * are always included and asked first; the optional pool fills up to MAX_BANK_QUESTIONS overall.
 */
async function loadSourceBankQuestions(
  tenantId: string,
  bankIds: string[],
): Promise<{ mandatory: SnapshotBankQuestion[]; pool: SnapshotBankQuestion[] }> {
  if (!bankIds.length) return { mandatory: [], pool: [] };
  const rows = await prisma.prQuestion.findMany({
    where: { tenant_id: tenantId, bank_id: { in: bankIds } },
    select: { bank_id: true, text: true, reference_answer: true, mandatory_order: true },
    orderBy: [{ sort_order: 'asc' }, { created_at: 'asc' }],
  });
  const rank = new Map(bankIds.map((id, i) => [id, i]));
  const ordered = rows
    .map((r, i) => ({ r, i }))
    .sort((a, b) => rank.get(a.r.bank_id)! - rank.get(b.r.bank_id)! || a.i - b.i)
    .map(({ r }) => r);
  const toQ = (r: (typeof rows)[number]) => ({ text: r.text, reference_answer: r.reference_answer });
  const mandatory = ordered
    .filter((r) => r.mandatory_order !== null)
    .sort((a, b) => rank.get(a.bank_id)! - rank.get(b.bank_id)! || a.mandatory_order! - b.mandatory_order!)
    .map(toQ);
  const pool = ordered
    .filter((r) => r.mandatory_order === null)
    .slice(0, Math.max(0, MAX_BANK_QUESTIONS - mandatory.length))
    .map(toQ);
  return { mandatory, pool };
}

/**
 * Build the frozen agent contract for one session: resolve the module's test type (by id, falling
 * back to label==key for legacy modules), its model/prompt/bank/PDF config, plus the drive's JD and the
 * candidate's resume (SR 1/2/7), and bake the guardrailed system prompt. Later test-type, JD or resume
 * edits never affect this session.
 */
async function buildConfigSnapshot(
  tenantId: string,
  drive: { id: string; name: string; company: string; jd: Prisma.JsonValue; sou_event_id: string | null },
  module: { key: string; test_type_id: string | null; time_min: number | null; is_gate: boolean; gate_threshold: number },
  studentId: string,
  requestedLanguage?: string | null,
): Promise<ConfigSnapshot> {
  const testType = module.test_type_id
    ? await prisma.prTestType.findFirst({ where: { id: module.test_type_id, tenant_id: tenantId } })
    : await prisma.prTestType.findFirst({ where: { tenant_id: tenantId, label: module.key } });

  const model = (() => {
    const m = getAiModel(testType?.ai_model);
    return m?.realtime ? m : getAiModel(DEFAULT_REALTIME_MODEL)!;
  })();

  const [bankQuestions, docs, student, resume] = await Promise.all([
    loadSourceBankQuestions(tenantId, testType ? sourceBankIdsOf(testType) : []),
    testType
      ? prisma.prAiDoc.findMany({
          where: { test_type_id: testType.id },
          select: { extracted_text: true },
          orderBy: { created_at: 'asc' },
        })
      : Promise.resolve([] as { extracted_text: string }[]),
    prisma.student.findFirst({ where: { id: studentId }, select: { full_name: true } }),
    resolveCandidateResume(drive, studentId),
  ]);

  const timeMin = module.time_min ?? DEFAULT_TIME_MIN;
  // Every mandatory question must fit, even past the time-based estimate.
  const maxTurns = Math.max(clampMaxTurns(timeMin), bankQuestions.mandatory.length);
  const candidateName = (student?.full_name ?? '').split(/\s+/)[0] || 'Candidate';
  const referenceExcerpt = buildReferenceExcerpt(docs.map((d) => d.extracted_text));
  const jd = jdText(drive.jd);
  const language = resolveInterviewLanguage(requestedLanguage, testType?.ai_languages);

  return {
    model: model.id,
    provider: model.provider,
    language,
    admin_prompt: testType?.ai_prompt ?? null,
    system_prompt: buildInterviewSystemPrompt({
      language,
      moduleKey: module.key,
      driveName: drive.name,
      company: drive.company,
      candidateName,
      adminPrompt: testType?.ai_prompt ?? null,
      timeMin,
      maxTurns,
      mandatoryQuestions: bankQuestions.mandatory,
      bankQuestions: bankQuestions.pool,
      referenceExcerpt,
      jdText: jd,
      resumeText: resume.text,
    }),
    time_min: timeMin,
    max_turns: maxTurns,
    candidate_name: candidateName,
    drive_name: drive.name,
    company: drive.company,
    is_gate: module.is_gate,
    gate_threshold: module.gate_threshold,
    bank_questions: [...bankQuestions.mandatory, ...bankQuestions.pool],
    mandatory_count: bankQuestions.mandatory.length,
    reference_excerpt: referenceExcerpt,
    jd_text: jd,
    resume: resume.meta,
  };
}

/** Delete a LiveKit room (best-effort) — disconnects everyone and blocks rejoining with an old token. */
async function closeRoom(roomName: string): Promise<void> {
  if (!env.livekitUrl || !env.livekitApiKey || !env.livekitApiSecret) return;
  try {
    await new RoomServiceClient(livekitHttpUrl(), env.livekitApiKey, env.livekitApiSecret).deleteRoom(roomName);
  } catch (err) {
    logger.warn({ err, roomName }, 'LiveKit room delete failed (may already be gone)');
  }
}

/**
 * Close a session still marked live when a new start is requested. `active` = the student had
 * joined and broke away → completed + scored on what was said (attempt used). `created` = never
 * joined → failed (attempt not used).
 */
async function closeLeftoverSession(s: PrInterviewSession): Promise<void> {
  const now = new Date();
  if (s.status === 'active') {
    const claimed = await prisma.prInterviewSession.updateMany({
      where: { id: s.id, status: 'active' },
      data: {
        status: 'completed',
        ended_at: now,
        duration_sec: s.started_at ? Math.round((now.getTime() - s.started_at.getTime()) / 1000) : null,
      },
    });
    if (claimed.count) {
      scoreInterviewSession(s.id).catch((err) => logger.warn({ err, sessionId: s.id }, 'abandoned-session scoring failed'));
    }
  } else {
    await prisma.prInterviewSession.updateMany({ where: { id: s.id, status: 'created' }, data: { status: 'failed' } });
  }
  await closeRoom(s.room_name);
}

function mapSessionForStudent(s: PrInterviewSession) {
  return {
    id: s.id,
    drive_id: s.drive_id,
    module_key: s.module_key,
    attempt_no: s.attempt_no,
    status: s.status,
    language: s.language,
    started_at: s.started_at,
    ends_at: s.ends_at,
    ended_at: s.ended_at,
    duration_sec: s.duration_sec,
    score: s.score,
    score_breakdown: s.score_breakdown,
    scored_at: s.scored_at,
  };
}

/**
 * Per-AI-module interview state for one drive (attempts used/allowed, live session, last score) —
 * the mobile pre-flight read. Runs the lazy sweep first so stale sessions never block a start.
 */
export async function getMyInterviewState(tenantId: string, studentId: string, driveId: string) {
  await sweepInterviewSessions().catch(() => {});
  const [modules, sessions, latestResets] = await Promise.all([
    prisma.prDriveModule.findMany({ where: { tenant_id: tenantId, drive_id: driveId, kind: 'ai', enabled: true } }),
    prisma.prInterviewSession.findMany({
      where: { tenant_id: tenantId, drive_id: driveId, student_id: studentId },
      orderBy: { created_at: 'desc' },
    }),
    loadLatestResets(tenantId, driveId, studentId),
  ]);
  const data = modules
    .sort((a, b) => a.sort_order - b.sort_order)
    .map((m) => {
      const mine = sessions.filter((s) => s.module_key === m.key);
      const lastScored = mine.find((s) => s.status === 'scored');
      return {
        module_key: m.key,
        time_min: m.time_min ?? DEFAULT_TIME_MIN,
        attempts_allowed: attemptsAllowed(m.attempts),
        attempts_used: mine.filter((s) => {
          const reset = latestResets.get(m.key);
          return ATTEMPT_CONSUMING.includes(s.status) && (!reset || s.created_at > reset);
        }).length,
        last_session: lastScored ? mapSessionForStudent(lastScored) : null,
      };
    });
  return { data };
}

/**
 * Start a NEW AI voice-interview attempt. ALL strictness lives here, server-side: feature flag,
 * drive published + registration, module gate/lock state, attempt budget, and the wall-clock budget
 * (ends_at + a token TTL that cannot outlive it). There is NO resume: an attempt the student broke
 * away from is closed (and counted) before a new one can start.
 */
export async function startInterviewSession(tenantId: string, studentId: string, input: StartInterviewInput) {
  assertLiveKitConfigured();

  const flags = await getFeatureFlags(tenantId);
  if (!flags.ai_assessments_enabled) {
    throw new BusinessRuleError('AI interviews are currently disabled by an administrator.', 'PR_AI_DISABLED');
  }

  const [drive, registration] = await Promise.all([
    prisma.prDrive.findFirst({
      where: { id: input.drive_id, tenant_id: tenantId },
      include: { modules: { orderBy: { sort_order: 'asc' } } },
    }),
    prisma.prDriveRegistration.findFirst({
      where: { tenant_id: tenantId, drive_id: input.drive_id, student_id: studentId, excluded: false },
      select: { id: true },
    }),
  ]);
  if (!drive || !registration) throw new NotFoundError('Drive', 'PR_DRIVE_NOT_FOUND');
  if (drive.status !== 'Published') {
    throw new BusinessRuleError('This drive is not open for tests.', 'PR_DRIVE_NOT_OPEN');
  }

  const module = drive.modules.find((m) => m.key === input.module_key && m.kind === 'ai' && m.enabled);
  if (!module) throw new NotFoundError('AI interview module', 'PR_INTERVIEW_MODULE_NOT_FOUND');

  // Gate/lock check — same computation the student stage list uses (an uncleared gate stage locks
  // everything after it).
  const results = await prisma.prStageResult.findMany({
    where: { tenant_id: tenantId, student_id: studentId, drive_id: drive.id },
  });
  // Every AI round needs a Super Admin approval (unlock) for this student (saves AI credits) — see stage-lock.ts.
  const [unlocks, latestResets] = await Promise.all([
    loadUnlocks(tenantId, drive.id, studentId),
    loadLatestResets(tenantId, drive.id, studentId),
  ]);
  const built = buildStudentStages(
    drive.modules,
    new Map(results.map((r) => [r.stage_key, { status: r.status, score: r.score }])),
    undefined,
    unlocks,
  );
  const stage = built.stages.find((s) => s.key === module.key);
  if (stage?.locked) {
    throw new BusinessRuleError(
      stage.lock_reason === 'manual'
        ? "This AI interview hasn't been approved for you yet."
        : 'This stage is locked until you clear the gate stage before it.',
      'PR_INTERVIEW_STAGE_LOCKED',
    );
  }

  // Lazy sweep so a stale session never wrongly consumes (created) or lingers past its time (active).
  await sweepInterviewSessions().catch(() => {});

  // No resume: close any session still marked live for this stage (e.g. the app was killed and the
  // agent hasn't reported yet). A joined attempt counts; a never-joined one doesn't.
  const leftovers = await prisma.prInterviewSession.findMany({
    where: { tenant_id: tenantId, drive_id: drive.id, module_key: module.key, student_id: studentId, status: { in: LIVE_STATUSES } },
  });
  for (const s of leftovers) await closeLeftoverSession(s);

  const sessions = await prisma.prInterviewSession.findMany({
    where: { tenant_id: tenantId, drive_id: drive.id, module_key: module.key, student_id: studentId },
    orderBy: { created_at: 'desc' },
  });

  const allowed = attemptsAllowed(module.attempts);
  // Sessions before an admin attempt reset on this stage don't count against the budget.
  const reset = latestResets.get(module.key);
  const used = sessions.filter((s) => ATTEMPT_CONSUMING.includes(s.status) && (!reset || s.created_at > reset)).length;
  if (allowed !== null && used >= allowed) {
    throw new BusinessRuleError(
      `You have used all ${allowed} attempt${allowed === 1 ? '' : 's'} for this interview.`,
      'PR_INTERVIEW_ATTEMPTS_EXHAUSTED',
    );
  }

  const snapshot = await buildConfigSnapshot(tenantId, drive, module, studentId, input.language);
  const sessionId = randomUUID();
  const roomName = `pr-int-${sessionId}`;
  const endsAt = new Date(Date.now() + snapshot.time_min * 60_000);

  const session = await prisma.prInterviewSession.create({
    data: {
      id: sessionId,
      tenant_id: tenantId,
      drive_id: drive.id,
      module_key: module.key,
      student_id: studentId,
      test_type_id: module.test_type_id,
      attempt_no: used + 1,
      status: 'created',
      room_name: roomName,
      config_snapshot: snapshot as unknown as Prisma.InputJsonValue,
      language: snapshot.language,
      ends_at: endsAt,
    },
  });

  // Create the room and explicitly dispatch the named agent into it; the dispatch metadata is how
  // the worker learns which session it is serving.
  try {
    const rooms = new RoomServiceClient(livekitHttpUrl(), env.livekitApiKey, env.livekitApiSecret);
    await rooms.createRoom({ name: roomName, emptyTimeout: 600, metadata: JSON.stringify({ session_id: session.id }) });
    const dispatch = new AgentDispatchClient(livekitHttpUrl(), env.livekitApiKey, env.livekitApiSecret);
    await dispatch.createDispatch(roomName, AGENT_NAME, { metadata: JSON.stringify({ session_id: session.id }) });
  } catch (err) {
    logger.error({ err, sessionId: session.id }, 'LiveKit room/dispatch creation failed');
    await prisma.prInterviewSession.update({ where: { id: session.id }, data: { status: 'failed' } });
    throw new BusinessRuleError('Could not start the interview room. Please try again.', 'PR_INTERVIEW_ROOM_FAILED');
  }

  const token = await mintStudentToken(roomName, studentId, snapshot.candidate_name, snapshot.time_min * 60 + 120);
  return {
    session_id: session.id,
    token,
    ws_url: env.livekitUrl,
    room_name: roomName,
    ends_at: endsAt,
    time_min: snapshot.time_min,
    language: snapshot.language,
  };
}

/** A student's own session (poll for score after the interview ends). */
export async function getSessionForStudent(tenantId: string, studentId: string, id: string) {
  const s = await prisma.prInterviewSession.findFirst({ where: { id, tenant_id: tenantId, student_id: studentId } });
  if (!s) throw new NotFoundError('Interview session', 'PR_INTERVIEW_NOT_FOUND');
  return mapSessionForStudent(s);
}

// ---------------------------------------------------------------------------
// Agent-worker endpoints (shared-secret auth; no tenant scoping — the worker is trusted and
// addresses sessions by uuid).
// ---------------------------------------------------------------------------

async function requireSession(id: string) {
  const s = await prisma.prInterviewSession.findUnique({ where: { id } });
  if (!s) throw new NotFoundError('Interview session', 'PR_INTERVIEW_NOT_FOUND');
  return s;
}

/** Full agent contract for a session. Does NOT activate — activation happens when the student joins. */
export async function agentGetContext(id: string) {
  const s = await requireSession(id);
  return {
    id: s.id,
    status: s.status,
    config_snapshot: s.config_snapshot,
    ends_at: s.ends_at,
    room_name: s.room_name,
  };
}

/** The student participant connected — the attempt is consumed from this moment; leaving ends it (no resume). */
export async function agentActivateSession(id: string) {
  const s = await requireSession(id);
  if (s.status === 'created') {
    await prisma.prInterviewSession.update({ where: { id }, data: { status: 'active', started_at: new Date() } });
  }
  return { success: true };
}

/** Incremental transcript append, so the sweeper can score a partial if the worker dies. */
export async function agentAppendTranscript(id: string, turns: TranscriptTurn[]) {
  const s = await requireSession(id);
  const existing = (s.transcript ?? []) as unknown as TranscriptTurn[];
  await prisma.prInterviewSession.update({
    where: { id },
    data: { transcript: [...existing, ...turns] as unknown as Prisma.InputJsonValue },
  });
  return { success: true };
}

/**
 * The interview ended (finished / disconnect / hard timeout). Stores the final transcript, marks the
 * session completed and kicks off scoring asynchronously (the mobile app polls for the result).
 */
export async function agentCompleteSession(id: string, input: AgentCompleteInput) {
  const s = await requireSession(id);
  // Idempotent: only a still-live session completes here. If the backend already closed it (student
  // started over / sweeper expiry) this late report is a no-op — no double scoring, no overwrite.
  // reason 'error' = the AI pipeline failed (provider outage etc.), not the student — the session is
  // marked `failed`: transcript kept for staff, not scored, and the attempt is NOT used.
  const infraFailure = input.reason === 'error';
  const claimed = await prisma.prInterviewSession.updateMany({
    where: { id, status: { in: LIVE_STATUSES } },
    data: {
      status: infraFailure ? 'failed' : 'completed',
      ended_at: new Date(),
      duration_sec: input.duration_sec ?? (s.started_at ? Math.round((Date.now() - s.started_at.getTime()) / 1000) : null),
      ...(input.transcript ? { transcript: input.transcript as unknown as Prisma.InputJsonValue } : {}),
    },
  });
  await closeRoom(s.room_name); // no rejoin — the room is gone once the interview ends
  if (!claimed.count) return { success: true, already_closed: true };
  if (infraFailure) {
    logger.warn({ sessionId: id }, 'AI interview ended by a pipeline error — marked failed, attempt not used');
    return { success: true, failed: true };
  }
  scoreInterviewSession(id).catch((err) => logger.error({ err, sessionId: id }, 'pr-interview scoring failed (staff can rescore)'));
  return { success: true };
}

// ---------------------------------------------------------------------------
// Staff reads + rescore
// ---------------------------------------------------------------------------

export async function listSessions(tenantId: string, query: QueryInterviewsInput) {
  const page = query.page ?? 1;
  const limit = query.limit ?? 20;
  // Search by student name / enrollment → resolve to student ids first (sessions store only the id).
  let searchIds: string[] | undefined;
  if (query.search) {
    const matches = await prisma.student.findMany({
      where: {
        tenant_id: tenantId,
        OR: [
          { full_name: { contains: query.search, mode: 'insensitive' } },
          { enrollment_number: { contains: query.search, mode: 'insensitive' } },
        ],
      },
      select: { id: true },
      take: 1000,
    });
    searchIds = matches.map((m) => m.id);
  }
  const where: Prisma.PrInterviewSessionWhereInput = {
    tenant_id: tenantId,
    ...(searchIds ? { student_id: { in: searchIds } } : {}),
    ...(query.drive_id ? { drive_id: query.drive_id } : {}),
    ...(query.module_key ? { module_key: query.module_key } : {}),
    ...(query.student_id ? { student_id: query.student_id } : {}),
    ...(query.status ? { status: query.status } : {}),
  };
  const [rows, total] = await Promise.all([
    prisma.prInterviewSession.findMany({ where, orderBy: { created_at: 'desc' }, skip: (page - 1) * limit, take: limit }),
    prisma.prInterviewSession.count({ where }),
  ]);
  const students = await prisma.student.findMany({
    where: { id: { in: [...new Set(rows.map((r) => r.student_id))] } },
    select: { id: true, full_name: true, enrollment_number: true },
  });
  const byId = new Map(students.map((s) => [s.id, s]));
  return {
    data: rows.map((r) => ({
      id: r.id,
      drive_id: r.drive_id,
      module_key: r.module_key,
      student_id: r.student_id,
      student_name: byId.get(r.student_id)?.full_name ?? null,
      enrollment_number: byId.get(r.student_id)?.enrollment_number ?? null,
      attempt_no: r.attempt_no,
      status: r.status,
      language: r.language,
      model_used: r.model_used,
      duration_sec: r.duration_sec,
      score: r.score,
      started_at: r.started_at,
      created_at: r.created_at,
    })),
    pagination: paginate(page, limit, total),
  };
}

export async function getSessionDetail(tenantId: string, id: string) {
  const s = await prisma.prInterviewSession.findFirst({ where: { id, tenant_id: tenantId } });
  if (!s) throw new NotFoundError('Interview session', 'PR_INTERVIEW_NOT_FOUND');
  const student = await prisma.student.findFirst({
    where: { id: s.student_id },
    select: { full_name: true, enrollment_number: true, branch: true },
  });
  const snapshot = s.config_snapshot as unknown as ConfigSnapshot;
  return {
    ...mapSessionForStudent(s),
    student_id: s.student_id,
    student_name: student?.full_name ?? null,
    enrollment_number: student?.enrollment_number ?? null,
    model_used: s.model_used,
    transcript: s.transcript,
    config: {
      model: snapshot?.model ?? null,
      language: snapshot?.language ?? s.language ?? null,
      time_min: snapshot?.time_min ?? null,
      max_turns: snapshot?.max_turns ?? null,
      admin_prompt: snapshot?.admin_prompt ?? null,
      // Candidate context the interviewer saw (absent on sessions from before JD/resume were used).
      jd_used: !!snapshot?.jd_text,
      resume: snapshot?.resume ?? null,
      mandatory_count: snapshot?.mandatory_count ?? 0,
    },
  };
}

/** Re-run scoring on the stored transcript (model/provider from the frozen snapshot). */
export async function rescoreSession(tenantId: string, id: string) {
  const s = await prisma.prInterviewSession.findFirst({ where: { id, tenant_id: tenantId } });
  if (!s) throw new NotFoundError('Interview session', 'PR_INTERVIEW_NOT_FOUND');
  if (!['completed', 'scored', 'expired'].includes(s.status)) {
    throw new BusinessRuleError('Only a finished interview can be rescored.', 'PR_INTERVIEW_NOT_FINISHED');
  }
  const { score } = await scoreInterviewSession(id);
  return { success: true, score };
}

// ---------------------------------------------------------------------------
// Sweeper — the strict-time backstop. Runs every 60s (server bootstrap) and lazily before
// start/state reads. Single-instance assumption (matches the rest of this backend).
// ---------------------------------------------------------------------------

export async function sweepInterviewSessions(): Promise<void> {
  const now = Date.now();
  // Student never joined → failed (does not consume an attempt).
  await prisma.prInterviewSession.updateMany({
    where: { status: 'created', created_at: { lt: new Date(now - CREATED_SWEEP_MS) } },
    data: { status: 'failed' },
  });
  // Ran past the wall clock (worker died / student lingered) → expired, score what exists.
  const overrun = await prisma.prInterviewSession.findMany({
    where: { status: 'active', ends_at: { lt: new Date(now - EXPIRY_GRACE_MS) } },
    select: { id: true, started_at: true, ends_at: true, room_name: true },
  });
  for (const s of overrun) {
    await prisma.prInterviewSession.update({
      where: { id: s.id },
      data: {
        status: 'expired',
        ended_at: new Date(),
        duration_sec: s.started_at ? Math.round((s.ends_at.getTime() - s.started_at.getTime()) / 1000) : null,
      },
    });
    await closeRoom(s.room_name);
    scoreInterviewSession(s.id).catch((err) => logger.warn({ err, sessionId: s.id }, 'expired-session scoring failed'));
  }
}

export function startInterviewSweeper(): void {
  const timer = setInterval(() => {
    sweepInterviewSessions().catch((err) => logger.warn({ err }, 'interview sweeper pass failed'));
  }, 60_000);
  timer.unref();
}
