import { Prisma } from '@prisma/client';
import { prisma } from '../../config/database';
import { logger } from '../../config/logger';
import { NotFoundError } from '../../shared/errors';
import { DEFAULT_AI_MODEL } from '../../shared/ai-models';
import { callJsonModel as callScoringModel, extractJson } from '../../shared/llm';
import { recomputeStudentReadiness } from '../pr-readiness/pr-readiness.service';
import { ruleScore } from '../pr-drives/stage-lock';
import { buildScoringPrompt, type SnapshotBankQuestion } from './pr-interview.prompt';
import { notifyStaff, notifyStudents, studentName } from '../pr-notifications/pr-notifications.service';
import type { TranscriptTurn } from './pr-interview.schema';

interface ScoreBreakdown {
  communication: number;
  technical_accuracy: number;
  confidence: number;
  relevance: number;
  overall: number;
  summary: string;
  strengths: string[];
  improvements: string[];
  note?: string;
}

function clampPct(v: unknown): number {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(100, Math.max(0, n)) : 0;
}

/**
 * Score a completed/expired interview session from its stored transcript, then write the drive
 * stage result (gate modules pass/fail by gate_threshold; non-gate complete) and refresh readiness.
 * Idempotent — rescoring overwrites the previous score. Throws on provider/config failure; callers
 * on the agent path catch + log so the session stays `completed` and staff can rescore later.
 */
export async function scoreInterviewSession(sessionId: string): Promise<{ score: number }> {
  const session = await prisma.prInterviewSession.findUnique({ where: { id: sessionId } });
  if (!session) throw new NotFoundError('Interview session', 'PR_INTERVIEW_NOT_FOUND');
  try {
    const result = await scoreLoadedSession(session);
    // Batch J: the student's feedback is ready.
    void notifyStudents({
      tenantId: session.tenant_id,
      studentIds: [session.student_id],
      type: 'interview',
      title: `Your ${session.module_key} feedback is ready`,
      body: 'Open the drive to see your interview score and what to work on.',
      data: { route: 'drive_report', drive_id: session.drive_id, session_id: session.id, stage: session.module_key },
    });
    return result;
  } catch (err) {
    // Batch J: scoring failed (provider/config) — TPO can rescore from the AI Interviews tab.
    void (async () => {
      const name = await studentName(session.tenant_id, session.student_id);
      await notifyStaff({
        tenantId: session.tenant_id,
        type: 'interview',
        title: `AI interview scoring failed: ${name}`,
        body: `${session.module_key} — rescore it from the drive's AI Interviews tab.`,
        data: { route: 'interviews', drive_id: session.drive_id, session_id: session.id, student_id: session.student_id },
      });
    })().catch(() => undefined);
    throw err;
  }
}

type LoadedSession = NonNullable<Awaited<ReturnType<typeof prisma.prInterviewSession.findUnique>>>;

async function scoreLoadedSession(session: LoadedSession): Promise<{ score: number }> {
  const sessionId = session.id;

  const snapshot = (session.config_snapshot ?? {}) as {
    model?: string;
    language?: string;
    admin_prompt?: string | null;
    bank_questions?: SnapshotBankQuestion[];
    reference_excerpt?: string;
    jd_text?: string;
  };
  const transcript = (session.transcript ?? []) as unknown as TranscriptTurn[];
  const candidateTurns = transcript.filter((t) => t.role === 'candidate' && t.text.trim());

  let breakdown: ScoreBreakdown;
  if (!candidateTurns.length) {
    // Nothing to grade (never spoke / instant disconnect) — deterministic zero, no LLM call.
    breakdown = {
      communication: 0,
      technical_accuracy: 0,
      confidence: 0,
      relevance: 0,
      overall: 0,
      summary: 'No substantive answers were given in this interview.',
      strengths: [],
      improvements: ['Attempt the interview and answer the questions asked.'],
      note: 'auto-zero: empty transcript',
    };
  } else {
    const transcriptText = transcript
      .map((t) => `${t.role === 'interviewer' ? 'Interviewer' : 'Candidate'}: ${t.text}`)
      .join('\n');
    const prompt = buildScoringPrompt({
      moduleKey: session.module_key,
      language: snapshot.language ?? session.language ?? undefined,
      adminPrompt: snapshot.admin_prompt ?? null,
      bankQuestions: snapshot.bank_questions ?? [],
      referenceExcerpt: snapshot.reference_excerpt ?? '',
      jdText: snapshot.jd_text ?? '',
      transcriptText,
    });
    const raw = await callScoringModel(snapshot.model ?? DEFAULT_AI_MODEL, prompt);
    const parsed = extractJson(raw);
    breakdown = {
      communication: clampPct(parsed.communication),
      technical_accuracy: clampPct(parsed.technical_accuracy),
      confidence: clampPct(parsed.confidence),
      relevance: clampPct(parsed.relevance),
      overall: clampPct(parsed.overall),
      summary: typeof parsed.summary === 'string' ? parsed.summary : '',
      strengths: Array.isArray(parsed.strengths) ? parsed.strengths.map(String).slice(0, 5) : [],
      improvements: Array.isArray(parsed.improvements) ? parsed.improvements.map(String).slice(0, 5) : [],
    };
  }

  const score = breakdown.overall;

  // Resolve the module for gate semantics + score rule (loose key join, same as the rest of the drive domain).
  const module = await prisma.prDriveModule.findFirst({
    where: { drive_id: session.drive_id, key: session.module_key },
  });
  // Stage score = the module's rule (highest / average / latest) over ALL this student's scored attempts,
  // including this one (attempts before an attempt reset still count).
  const earlier = await prisma.prInterviewSession.findMany({
    where: { drive_id: session.drive_id, student_id: session.student_id, module_key: session.module_key, status: 'scored', id: { not: session.id }, score: { not: null } },
    orderBy: { created_at: 'asc' },
    select: { score: true, created_at: true },
  });
  const stageScore = ruleScore(module?.score_rule, [...earlier.map((e) => e.score as number), score]) ?? score;
  const stageStatus = module?.is_gate ? (stageScore >= (module.gate_threshold ?? 60) ? 'passed' : 'failed') : 'completed';

  await prisma.$transaction([
    prisma.prInterviewSession.update({
      where: { id: session.id },
      data: {
        score,
        score_breakdown: breakdown as unknown as Prisma.InputJsonValue,
        scored_at: new Date(),
        model_used: snapshot.model ?? DEFAULT_AI_MODEL,
        status: 'scored',
      },
    }),
    prisma.prStageResult.upsert({
      where: {
        drive_id_student_id_stage_key: {
          drive_id: session.drive_id,
          student_id: session.student_id,
          stage_key: session.module_key,
        },
      },
      create: {
        tenant_id: session.tenant_id,
        drive_id: session.drive_id,
        student_id: session.student_id,
        stage_key: session.module_key,
        status: stageStatus,
        score: stageScore,
      },
      update: { status: stageStatus, score: stageScore },
    }),
  ]);

  // Best-effort readiness refresh (mirrors submitAttempt — a readiness failure must never break scoring).
  try {
    await recomputeStudentReadiness(session.tenant_id, session.student_id);
  } catch (err) {
    logger.warn({ err, sessionId }, 'pr-interview readiness recompute failed');
  }

  return { score };
}
