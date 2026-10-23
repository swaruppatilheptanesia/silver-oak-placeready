/**
 * Drive test papers — turns a drive module's question-bank config (bank_id + num_questions + easy/medium/
 * hard mix + time + gate threshold) into a real PrAssessment the student app can launch.
 *
 * The drive builder only stores that config; nothing used to build the paper, so every new drive's
 * auto-graded stages showed "This stage isn't ready to take in the app yet". Papers are now built lazily
 * the first time a registered student opens the drive, ONE paper per (drive, module) shared by every
 * student (product decision: comparable scores). A Postgres advisory lock makes concurrent first opens
 * build it exactly once.
 *
 * Auto-gradable question types that carry a usable answer key are drawn (single / multi / short
 * families). When the module's "Auto-graded questions only" toggle is OFF (`auto_only: false`), written
 * questions (long-answer family, catalog evaluation `manual`) join the pool too: they are stored with
 * `eval: 'manual'`, deferred to review on submit, and scored in the drive's Grading tab.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../../config/database';
import { logger } from '../../config/logger';
import { getQuestionType } from '../pr-question-banks/question-type-catalog';

type DriveModule = {
  key: string;
  kind: string;
  enabled: boolean;
  bank_id: string | null;
  num_questions: number | null;
  time_min: number | null;
  gate_threshold: number;
  mix_easy: number | null;
  mix_medium: number | null;
  mix_hard: number | null;
  auto_only: boolean;
};

type BankQuestion = {
  id: string;
  text: string;
  question_type_key: string;
  difficulty: string;
  options: Prisma.JsonValue;
  correct: Prisma.JsonValue;
  marks: number;
};

type PaperQuestion = { family: string; eval: 'auto' | 'manual'; prompt: string; marks: number; config: Record<string, unknown>; source_question_id: string };

const DEFAULT_QUESTIONS = 10;
const DIFFICULTY_LABEL: Record<string, string> = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };

/**
 * Map a bank question onto a paper question, or null when it can't be used. Auto-gradable types need a
 * usable answer key; written (long-family, manual) types are only allowed when `allowManual`.
 */
function toPaperQuestion(q: BankQuestion, allowManual: boolean): PaperQuestion | null {
  const type = getQuestionType(q.question_type_key);
  if (!type) return null;
  const difficulty = DIFFICULTY_LABEL[q.difficulty] ?? 'Medium';
  if (type.evaluation === 'manual' && type.family === 'long') {
    if (!allowManual || !q.text.trim()) return null;
    return { family: 'long', eval: 'manual', prompt: q.text, marks: q.marks > 0 ? q.marks : 1, config: { difficulty }, source_question_id: q.id };
  }
  if (type.evaluation !== 'auto') return null;
  const base = { eval: 'auto' as const, prompt: q.text, marks: q.marks > 0 ? q.marks : 1, source_question_id: q.id };
  const opts = Array.isArray(q.options) ? (q.options as { text?: unknown; is_correct?: unknown }[]) : [];
  const texts = opts.map((o) => (typeof o?.text === 'string' ? o.text.trim() : ''));

  if (type.family === 'single') {
    if (texts.length < 2 || texts.some((t) => !t)) return null;
    const correct = opts.findIndex((o) => o?.is_correct === true);
    if (correct < 0) return null;
    return { ...base, family: 'single', config: { difficulty, options: texts, correct } };
  }
  if (type.family === 'multi') {
    if (texts.length < 2 || texts.some((t) => !t)) return null;
    const correctMulti = opts.map((o, i) => (o?.is_correct === true ? i : -1)).filter((i) => i >= 0);
    if (!correctMulti.length) return null;
    return { ...base, family: 'multi', config: { difficulty, options: texts, correctMulti } };
  }
  if (type.family === 'short') {
    const c = (q.correct ?? {}) as { answer?: unknown };
    const answer = typeof c.answer === 'string' || typeof c.answer === 'number' ? String(c.answer).trim() : '';
    if (!answer || answer === '?') return null;
    return { ...base, family: 'short', config: { difficulty, answerKey: answer } };
  }
  return null; // match / order / code / sql / passage / rating — not reliably auto-scored yet
}

function shuffle<T>(xs: T[]): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Pick `count` questions honouring the easy/medium/hard mix (%), topping up from any difficulty. */
function pickQuestions(pool: PaperQuestion[], byDifficulty: Map<string, PaperQuestion[]>, count: number, mix: { easy: number; medium: number; hard: number }) {
  const total = mix.easy + mix.medium + mix.hard;
  const want = total > 0
    ? { easy: Math.round((count * mix.easy) / total), medium: Math.round((count * mix.medium) / total), hard: 0 }
    : { easy: 0, medium: 0, hard: 0 };
  want.hard = Math.max(0, count - want.easy - want.medium);

  const chosen = new Set<PaperQuestion>();
  for (const d of ['easy', 'medium', 'hard'] as const) {
    for (const q of shuffle(byDifficulty.get(d) ?? []).slice(0, want[d])) chosen.add(q);
  }
  // Top up when a difficulty bucket is short (or no mix was set).
  for (const q of shuffle(pool)) {
    if (chosen.size >= count) break;
    chosen.add(q);
  }
  return shuffle([...chosen]).slice(0, count);
}

/** Build the shared paper for one bank-backed module. Returns the new assessment id, or null. */
async function buildPaper(tenantId: string, driveId: string, driveName: string, m: DriveModule): Promise<string | null> {
  const bankQuestions = await prisma.prQuestion.findMany({
    where: { tenant_id: tenantId, bank_id: m.bank_id! },
    select: { id: true, text: true, question_type_key: true, difficulty: true, options: true, correct: true, marks: true },
  });
  const pool: PaperQuestion[] = [];
  const byDifficulty = new Map<string, PaperQuestion[]>();
  for (const q of bankQuestions) {
    const pq = toPaperQuestion(q, m.auto_only === false);
    if (!pq) continue;
    pool.push(pq);
    byDifficulty.set(q.difficulty, [...(byDifficulty.get(q.difficulty) ?? []), pq]);
  }
  if (!pool.length) {
    logger.warn({ driveId, module: m.key, bankId: m.bank_id, autoOnly: m.auto_only }, 'Drive paper: bank has no usable questions for this module');
    return null;
  }

  const count = Math.min(m.num_questions && m.num_questions > 0 ? m.num_questions : DEFAULT_QUESTIONS, pool.length);
  const picked = pickQuestions(pool, byDifficulty, count, { easy: m.mix_easy ?? 0, medium: m.mix_medium ?? 0, hard: m.mix_hard ?? 0 });

  return prisma.$transaction(async (tx) => {
    // Serialise concurrent first opens of the same (drive, module); re-check inside the lock.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`drive-paper:${driveId}:${m.key}`}))`;
    const existing = await tx.prAssessment.findFirst({ where: { tenant_id: tenantId, drive_id: driveId, module_key: m.key }, select: { id: true } });
    if (existing) return existing.id;

    const assessment = await tx.prAssessment.create({
      data: {
        tenant_id: tenantId,
        name: `${driveName} — ${m.key}`,
        drive_id: driveId,
        module_key: m.key,
        duration_min: m.time_min && m.time_min > 0 ? m.time_min : 20,
        cutoff: m.gate_threshold ?? 60,
        created_by: null,
      },
    });
    const section = await tx.prAssessmentSection.create({
      data: { tenant_id: tenantId, assessment_id: assessment.id, name: m.key, sort_order: 0 },
    });
    await tx.prAssessmentQuestion.createMany({
      data: picked.map((q, i) => ({
        tenant_id: tenantId,
        assessment_id: assessment.id,
        section_id: section.id,
        source_question_id: q.source_question_id,
        family: q.family,
        eval: q.eval,
        prompt: q.prompt,
        marks: q.marks,
        config: q.config as Prisma.InputJsonValue,
        sort_order: i,
      })),
    });
    logger.info({ driveId, module: m.key, assessmentId: assessment.id, questions: picked.length }, 'Drive paper built from question bank');
    return assessment.id;
  });
}

/**
 * Ensure every enabled, bank-backed, auto-graded module of a drive has a paper. Best-effort per module —
 * a failure leaves that stage "not ready" (as before) instead of breaking the drive view.
 * Returns module_key → assessment id for the papers it built.
 */
export async function ensureDrivePapers(
  tenantId: string,
  drive: { id: string; name: string; modules: DriveModule[] },
  existingModuleKeys: Set<string>,
): Promise<Map<string, string>> {
  const built = new Map<string, string>();
  const todo = drive.modules.filter((m) => m.enabled && m.kind === 'auto' && m.bank_id && !existingModuleKeys.has(m.key));
  for (const m of todo) {
    try {
      const id = await buildPaper(tenantId, drive.id, drive.name, m);
      if (id) built.set(m.key, id);
    } catch (err) {
      logger.error({ err, driveId: drive.id, module: m.key }, 'Drive paper build failed');
    }
  }
  return built;
}
