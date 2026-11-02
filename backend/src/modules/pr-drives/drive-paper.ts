/**
 * Drive test papers — turns a drive module's question-bank config (bank sources + per-bank question count
 * + easy/medium/hard mix + time + gate threshold) into a real PrAssessment the student app can launch.
 *
 * Papers are built lazily the first time a registered student opens a published drive, ONE paper per
 * (drive, module) shared by every student (product decision: comparable scores). A Postgres advisory lock
 * makes concurrent first opens build it exactly once.
 *
 * Paper layout (SR 29–32):
 *  - one section per bank, in the admin's bank order (e.g. Aptitude → Technical);
 *  - inside a section, the bank's MANDATORY questions come first in their mandatory order, then the
 *    remaining slots are filled at random by the module's difficulty mix (applied within each bank).
 *
 * Auto-gradable question types that carry a usable answer key are drawn (single / multi / short
 * families, plus coding / SQL questions with test cases — SR 17, graded by the code runner on submit).
 * When the module's "Auto-graded questions only" toggle is OFF (`auto_only: false`), written
 * questions (long-answer family, catalog evaluation `manual`) join the pool too: they are stored with
 * `eval: 'manual'`, deferred to review on submit, and scored in the drive's Grading tab.
 *
 * `checkModuleSupply` (SR 12) runs the same selection rules to report what a bank can't supply, so the
 * builder warns on draft save and refuses to publish a drive whose papers would come out short.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../../config/database';
import { logger } from '../../config/logger';
import { CODE_TYPE_KEYS, getQuestionType } from '../pr-question-banks/question-type-catalog';
import { codingConfigGradable, normalizeCodingConfig, normalizeSqlConfig, sqlConfigGradable } from '../../shared/code-config';
import { skillNameMap } from '../pr-skills/pr-skill.service';

export type BankSource = { bank_id: string; num_questions: number };
export type Mix = { easy: number; medium: number; hard: number };

type DriveModule = {
  key: string;
  kind: string;
  enabled: boolean;
  bank_id: string | null;
  bank_sources: Prisma.JsonValue;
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
  skill_ids: string[];
  mandatory_order: number | null;
};

type PaperQuestion = {
  family: string;
  eval: 'auto' | 'manual';
  prompt: string;
  marks: number;
  config: Record<string, unknown>;
  source_question_id: string;
  difficulty: string;
  skill_ids: string[];
};

/** A builder/stored module reduced to what paper supply depends on. */
export type SupplyModule = { key: string; auto_only: boolean; sources: BankSource[]; mix: Mix };

/** One thing a module's banks can't supply. */
export type SupplyIssue = { module: string; bank_id: string | null; bank_name: string | null; message: string };

const DEFAULT_QUESTIONS = 10;
const DIFFICULTIES = ['easy', 'medium', 'hard'] as const;
const DIFFICULTY_LABEL: Record<string, string> = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };
const QUESTION_SELECT = {
  id: true,
  bank_id: true,
  text: true,
  question_type_key: true,
  difficulty: true,
  options: true,
  correct: true,
  marks: true,
  skill_ids: true,
  mandatory_order: true,
} as const;

/** Ordered bank sources of a stored module; legacy single-bank modules map to one source. */
export function moduleBankSources(m: { bank_sources: Prisma.JsonValue; bank_id: string | null; num_questions: number | null }): BankSource[] {
  const raw = Array.isArray(m.bank_sources) ? m.bank_sources : [];
  const sources = raw
    .map((r) => (r && typeof r === 'object' ? (r as Record<string, unknown>) : {}))
    .filter((r) => typeof r.bank_id === 'string' && r.bank_id)
    .map((r) => ({ bank_id: r.bank_id as string, num_questions: typeof r.num_questions === 'number' && r.num_questions > 0 ? r.num_questions : DEFAULT_QUESTIONS }));
  if (sources.length) return sources;
  return m.bank_id ? [{ bank_id: m.bank_id, num_questions: m.num_questions && m.num_questions > 0 ? m.num_questions : DEFAULT_QUESTIONS }] : [];
}

/**
 * Map a bank question onto a paper question, or null when it can't be used. Auto-gradable types need a
 * usable answer key; written (long-family, manual) types are only allowed when `allowManual`.
 */
function toPaperQuestion(q: BankQuestion, allowManual: boolean): PaperQuestion | null {
  const type = getQuestionType(q.question_type_key);
  if (!type) return null;
  const difficulty = DIFFICULTY_LABEL[q.difficulty] ?? 'Medium';
  const meta = { source_question_id: q.id, difficulty: q.difficulty, skill_ids: q.skill_ids ?? [] };
  if (type.evaluation === 'manual' && type.family === 'long') {
    if (!allowManual || !q.text.trim()) return null;
    return { ...meta, family: 'long', eval: 'manual', prompt: q.text, marks: q.marks > 0 ? q.marks : 1, config: { difficulty } };
  }
  if (type.evaluation !== 'auto') return null;
  const base = { ...meta, eval: 'auto' as const, prompt: q.text, marks: q.marks > 0 ? q.marks : 1 };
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
  // SR 17 — coding / SQL questions need test cases (resp. schema + expected output) to be auto-graded;
  // legacy rows without them are left out (the supply check reports it).
  if (type.family === 'code') {
    const cfg = normalizeCodingConfig(q.correct);
    if (!codingConfigGradable(cfg)) return null;
    return { ...base, family: 'code', config: { difficulty, ...cfg } };
  }
  if (type.family === 'sql') {
    const cfg = normalizeSqlConfig(q.correct);
    if (!sqlConfigGradable(cfg)) return null;
    return { ...base, family: 'sql', config: { difficulty, ...cfg } };
  }
  return null; // match / order / passage / rating — not reliably auto-scored yet
}

// ---------------------------------------------------------------------------
// SR 17 — "web only": a stage whose questions include coding / SQL can only be taken in the web app.
// ---------------------------------------------------------------------------

/** Bank ids (of the given ones) holding at least one runnable coding / SQL question. */
export async function bankIdsWithCode(tenantId: string, bankIds: string[]): Promise<Set<string>> {
  const ids = Array.from(new Set(bankIds));
  if (!ids.length) return new Set();
  const rows = await prisma.prQuestion.findMany({
    where: { tenant_id: tenantId, bank_id: { in: ids }, question_type_key: { in: [...CODE_TYPE_KEYS] } },
    distinct: ['bank_id'],
    select: { bank_id: true },
  });
  return new Set(rows.map((r) => r.bank_id));
}

/** Paper (assessment) ids (of the given ones) holding at least one coding / SQL question. */
export async function paperIdsWithCode(assessmentIds: string[]): Promise<Set<string>> {
  const ids = Array.from(new Set(assessmentIds));
  if (!ids.length) return new Set();
  const rows = await prisma.prAssessmentQuestion.findMany({
    where: { assessment_id: { in: ids }, family: { in: ['code', 'sql'] } },
    distinct: ['assessment_id'],
    select: { assessment_id: true },
  });
  return new Set(rows.map((r) => r.assessment_id));
}

/**
 * Whether a stage is web-only. The built paper is authoritative; before a paper exists the module's
 * banks decide (a bank with any coding / SQL question makes the stage web-only).
 */
export function moduleWebOnly(
  m: { kind: string; bank_sources: Prisma.JsonValue; bank_id: string | null; num_questions: number | null },
  paperId: string | null | undefined,
  codePapers: Set<string>,
  codeBanks: Set<string>,
): boolean {
  if (m.kind !== 'auto') return false;
  if (paperId) return codePapers.has(paperId);
  return moduleBankSources(m).some((s) => codeBanks.has(s.bank_id));
}

function shuffle<T>(xs: T[]): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** How many of `count` questions each difficulty should get from the mix (%). All zero when no mix. */
export function allocateMix(count: number, mix: Mix): Record<(typeof DIFFICULTIES)[number], number> {
  const total = mix.easy + mix.medium + mix.hard;
  if (total <= 0 || count <= 0) return { easy: 0, medium: 0, hard: 0 };
  const easy = Math.round((count * mix.easy) / total);
  const medium = Math.min(count - easy, Math.round((count * mix.medium) / total));
  return { easy, medium, hard: Math.max(0, count - easy - medium) };
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/**
 * Plan one bank section: mandatory questions (in order) + the mix-driven random fill, plus every shortfall
 * found on the way. Pure — `pick` is false for the supply check (no random draw needed).
 */
function planSection(questions: BankQuestion[], count: number, mix: Mix, autoOnly: boolean, pick: boolean) {
  const issues: string[] = [];
  const allowManual = !autoOnly;

  const mandatoryRaw = questions.filter((q) => q.mandatory_order !== null).sort((a, b) => a.mandatory_order! - b.mandatory_order!);
  const mandatory: PaperQuestion[] = [];
  let unusableMandatory = 0;
  for (const q of mandatoryRaw) {
    const pq = toPaperQuestion(q, allowManual);
    if (pq) mandatory.push(pq);
    else unusableMandatory++;
  }
  if (unusableMandatory) {
    issues.push(
      `${plural(unusableMandatory, 'mandatory question')} can't be used${autoOnly ? ' (written answers while "Auto-graded only" is ON, or missing an answer key / test cases)' : ' (missing an answer key / test cases, or unsupported type)'}`,
    );
  }
  if (mandatory.length > count) {
    issues.push(`has ${plural(mandatory.length, 'mandatory question')} but only ${count} requested`);
  }

  const pool: PaperQuestion[] = [];
  for (const q of questions) {
    if (q.mandatory_order !== null) continue;
    const pq = toPaperQuestion(q, allowManual);
    if (pq) pool.push(pq);
  }
  const remaining = Math.max(0, count - mandatory.length);
  const usableTotal = mandatory.length + pool.length;
  if (!usableTotal) {
    issues.push(autoOnly ? 'has no usable auto-graded questions ("Auto-graded only" is ON)' : 'has no usable questions');
  } else if (usableTotal < count) {
    issues.push(`asks ${count} questions, bank has ${usableTotal} usable`);
  }

  const want = allocateMix(remaining, mix);
  const byDifficulty = new Map<string, PaperQuestion[]>();
  for (const q of pool) byDifficulty.set(q.difficulty, [...(byDifficulty.get(q.difficulty) ?? []), q]);
  if (usableTotal >= count) {
    const short = DIFFICULTIES.filter((d) => (byDifficulty.get(d)?.length ?? 0) < want[d]).map(
      (d) => `${DIFFICULTY_LABEL[d]}: needs ${want[d]}, has ${byDifficulty.get(d)?.length ?? 0}`,
    );
    if (short.length) issues.push(`difficulty mix short — ${short.join(' · ')}`);
  }

  let picked: PaperQuestion[] = [];
  if (pick) {
    const chosen = new Set<PaperQuestion>();
    for (const d of DIFFICULTIES) for (const q of shuffle(byDifficulty.get(d) ?? []).slice(0, want[d])) chosen.add(q);
    // Best effort when a bucket is short (or no mix): top up from the rest of the bank.
    for (const q of shuffle(pool)) {
      if (chosen.size >= remaining) break;
      chosen.add(q);
    }
    picked = [...mandatory.slice(0, count), ...shuffle([...chosen]).slice(0, remaining)];
  }
  return { issues, picked };
}

async function loadBanks(tenantId: string, bankIds: string[]) {
  const ids = Array.from(new Set(bankIds));
  const [banks, questions] = await Promise.all([
    prisma.prQuestionBank.findMany({ where: { tenant_id: tenantId, id: { in: ids } }, select: { id: true, name: true } }),
    prisma.prQuestion.findMany({ where: { tenant_id: tenantId, bank_id: { in: ids } }, select: QUESTION_SELECT }),
  ]);
  const byBank = new Map<string, BankQuestion[]>();
  for (const q of questions) byBank.set(q.bank_id, [...(byBank.get(q.bank_id) ?? []), q]);
  return { names: new Map(banks.map((b) => [b.id, b.name])), byBank };
}

/**
 * Everything the modules' banks can't supply (SR 12). Empty = every paper can be built as configured.
 * Only enabled auto modules are checked.
 */
export async function checkModuleSupply(tenantId: string, modules: SupplyModule[]): Promise<SupplyIssue[]> {
  const { names, byBank } = await loadBanks(tenantId, modules.flatMap((m) => m.sources.map((s) => s.bank_id)));
  const issues: SupplyIssue[] = [];
  for (const m of modules) {
    if (!m.sources.length) {
      issues.push({ module: m.key, bank_id: null, bank_name: null, message: 'No question bank selected' });
      continue;
    }
    for (const s of m.sources) {
      const name = names.get(s.bank_id) ?? null;
      if (!name) {
        issues.push({ module: m.key, bank_id: s.bank_id, bank_name: null, message: 'Question bank not found' });
        continue;
      }
      const { issues: found } = planSection(byBank.get(s.bank_id) ?? [], s.num_questions, m.mix, m.auto_only, false);
      for (const message of found) issues.push({ module: m.key, bank_id: s.bank_id, bank_name: name, message });
    }
  }
  return issues;
}

/** Build the shared paper for one bank-backed module. Returns the new assessment id, or null. */
async function buildPaper(tenantId: string, driveId: string, driveName: string, m: DriveModule): Promise<string | null> {
  const sources = moduleBankSources(m);
  const mix: Mix = { easy: m.mix_easy ?? 0, medium: m.mix_medium ?? 0, hard: m.mix_hard ?? 0 };
  const { names, byBank } = await loadBanks(tenantId, sources.map((s) => s.bank_id));

  const sections: { name: string; questions: PaperQuestion[] }[] = [];
  for (const s of sources) {
    const name = names.get(s.bank_id);
    if (!name) continue;
    const { issues, picked } = planSection(byBank.get(s.bank_id) ?? [], s.num_questions, mix, m.auto_only !== false, true);
    if (issues.length) logger.warn({ driveId, module: m.key, bankId: s.bank_id, issues }, 'Drive paper: bank short of the configured supply — built best effort');
    if (picked.length) sections.push({ name, questions: picked });
  }
  if (!sections.length) {
    logger.warn({ driveId, module: m.key, sources, autoOnly: m.auto_only }, 'Drive paper: banks have no usable questions for this module');
    return null;
  }

  // Snapshot skill names on each question so skill-wise reports survive later bank edits.
  const skillNames = await skillNameMap(tenantId, sections.flatMap((s) => s.questions.flatMap((q) => q.skill_ids)));
  const withSkills = (q: PaperQuestion) => ({
    ...q.config,
    skills: q.skill_ids.filter((id) => skillNames.has(id)).map((id) => ({ id, name: skillNames.get(id)! })),
  });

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
    let order = 0;
    for (let si = 0; si < sections.length; si++) {
      // A single-bank paper keeps the module name as its section (unchanged from before multi-bank).
      const sectionName = sections.length === 1 ? m.key : sections[si].name;
      const section = await tx.prAssessmentSection.create({
        data: { tenant_id: tenantId, assessment_id: assessment.id, name: sectionName, sort_order: si },
      });
      await tx.prAssessmentQuestion.createMany({
        data: sections[si].questions.map((q) => ({
          tenant_id: tenantId,
          assessment_id: assessment.id,
          section_id: section.id,
          source_question_id: q.source_question_id,
          family: q.family,
          eval: q.eval,
          prompt: q.prompt,
          marks: q.marks,
          config: withSkills(q) as Prisma.InputJsonValue,
          sort_order: order++,
        })),
      });
    }
    logger.info({ driveId, module: m.key, assessmentId: assessment.id, sections: sections.length, questions: order }, 'Drive paper built from question banks');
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
  const todo = drive.modules.filter((m) => m.enabled && m.kind === 'auto' && moduleBankSources(m).length && !existingModuleKeys.has(m.key));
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
