/**
 * Stage lock / attempt-budget / score-rule helpers shared by drives, assessments and AI interviews.
 * Lives outside pr-drive.service so pr-assessment.service can use it without an import cycle.
 *
 * Lock model (per student, per stage, in drive order):
 *  - a % gate that isn't cleared locks every stage after it;
 *  - a manual-unlock stage (unlock_mode 'manual', and EVERY AI round — to save AI credits) stays locked
 *    until an admin unlocks it for that student (PrStageUnlock);
 *  - an admin unlock opens that stage even past an uncleared gate, and lets the student continue from it.
 */
import type { PrDriveModule } from '@prisma/client';
import { prisma } from '../../config/database';

/** Stage statuses that count as "cleared" (a passed or completed stage). */
export const CLEARED_STATUSES = new Set(['passed', 'completed']);

export type StudentStageResult = { status: string; score: number | null };

export type ScoreRule = 'highest' | 'average' | 'latest';
export const SCORE_RULES: ScoreRule[] = ['highest', 'average', 'latest'];

type StageModule = Pick<PrDriveModule, 'key' | 'kind' | 'is_gate' | 'gate_threshold' | 'sort_order' | 'unlock_mode' | 'score_rule'>;

/** AI rounds always need a manual unlock; other modules only when configured so. */
export function needsManualUnlock(m: Pick<PrDriveModule, 'kind' | 'unlock_mode'>): boolean {
  return m.kind === 'ai' || m.unlock_mode === 'manual';
}

export function normalizeScoreRule(rule: string | null | undefined): ScoreRule {
  return rule === 'average' || rule === 'latest' ? rule : 'highest';
}

/**
 * Stage score from attempt scores ordered OLDEST → NEWEST. Null when there are none.
 */
export function ruleScore(rule: string | null | undefined, scores: number[]): number | null {
  if (!scores.length) return null;
  const r = normalizeScoreRule(rule);
  if (r === 'latest') return scores[scores.length - 1];
  if (r === 'average') return Math.round(scores.reduce((a, b) => a + b, 0) / scores.length);
  return Math.max(...scores);
}

/**
 * Build a student's ordered stage list for one drive from its modules + the student's stage results +
 * the admin unlocks they hold. When `assessmentByModule` is provided each stage carries the assessment id
 * to launch (or null).
 */
export function buildStudentStages(
  modules: StageModule[],
  results: Map<string, StudentStageResult>,
  assessmentByModule?: Map<string, string>,
  unlocks: Set<string> = new Set(),
) {
  const ordered = [...modules].sort((a, b) => a.sort_order - b.sort_order);
  let gateBlocked = false;
  const stages = ordered.map((m) => {
    const r = results.get(m.key);
    const status = r?.status ?? 'notStarted';
    const manual = needsManualUnlock(m);
    const unlocked = unlocks.has(m.key);
    if (unlocked) gateBlocked = false; // the admin let this student past everything before this stage
    const lock_reason: 'gate' | 'manual' | null = unlocked ? null : gateBlocked ? 'gate' : manual ? 'manual' : null;
    if (m.is_gate && !CLEARED_STATUSES.has(status)) gateBlocked = true; // locks everything after
    return {
      key: m.key,
      kind: m.kind,
      is_gate: m.is_gate,
      gate_threshold: m.gate_threshold,
      status,
      score: r?.score ?? null,
      locked: lock_reason !== null,
      lock_reason,
      manual,
      unlocked,
      score_rule: normalizeScoreRule(m.score_rule),
      assessment_id: assessmentByModule ? assessmentByModule.get(m.key) ?? null : null,
    };
  });
  const total = stages.length;
  const cleared = stages.filter((s) => CLEARED_STATUSES.has(s.status)).length;
  const gateCleared = ordered
    .filter((m) => m.is_gate)
    .every((m) => CLEARED_STATUSES.has(results.get(m.key)?.status ?? 'notStarted'));
  return { stages, total, cleared, gateCleared };
}

/** stage_key set of the admin unlocks a student holds on a drive. */
export async function loadUnlocks(tenantId: string, driveId: string, studentId: string): Promise<Set<string>> {
  const rows = await prisma.prStageUnlock.findMany({
    where: { tenant_id: tenantId, drive_id: driveId, student_id: studentId },
    select: { stage_key: true },
  });
  return new Set(rows.map((r) => r.stage_key));
}

/** stage_key → time of the latest attempt reset (attempts before it don't count against the budget). */
export async function loadLatestResets(tenantId: string, driveId: string, studentId: string): Promise<Map<string, Date>> {
  const rows = await prisma.prAttemptReset.findMany({
    where: { tenant_id: tenantId, drive_id: driveId, student_id: studentId },
    select: { stage_key: true, created_at: true },
  });
  const map = new Map<string, Date>();
  for (const r of rows) {
    const cur = map.get(r.stage_key);
    if (!cur || r.created_at > cur) map.set(r.stage_key, r.created_at);
  }
  return map;
}

/** The student's built stage list for a drive (modules + results + unlocks), for start-time lock checks. */
export async function loadStudentStageState(tenantId: string, driveId: string, studentId: string) {
  const [modules, results, unlocks] = await Promise.all([
    prisma.prDriveModule.findMany({ where: { tenant_id: tenantId, drive_id: driveId } }),
    prisma.prStageResult.findMany({ where: { tenant_id: tenantId, student_id: studentId, drive_id: driveId } }),
    loadUnlocks(tenantId, driveId, studentId),
  ]);
  return buildStudentStages(
    modules,
    new Map(results.map((r) => [r.stage_key, { status: r.status, score: r.score }])),
    undefined,
    unlocks,
  );
}
