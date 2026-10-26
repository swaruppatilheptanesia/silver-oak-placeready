/**
 * Skill-wise ("topic-level") results (SR 38) — marks won and lost per skill, per test, per student.
 *
 * Source: the student's latest submitted attempt per assessment → its answers × the paper questions.
 * Each paper question carries the skill snapshot written by drive-paper `buildPaper` (`config.skills`);
 * papers built before skills existed fall back to the live bank question's `skill_ids`.
 * Auto-graded questions always count (unanswered = 0); AI/manual ones count once they have marks.
 * Questions without a skill still count toward the test total, just not toward any skill.
 */
import { prisma } from '../../config/database';

/** Below this share of marks a skill is flagged as a priority revision area (the client's orange bars). */
export const WEAK_SKILL_PCT = 70;

export interface SkillScore {
  skill: string;
  earned: number;
  possible: number;
  pct: number;
  weak: boolean;
}

export interface TestSkills {
  test: string; // drive stage key, or the practice test name
  drive_id: string | null;
  earned: number;
  possible: number;
  pct: number;
  skills: SkillScore[];
}

export interface CohortSkill {
  test: string;
  skill: string;
  students: number;
  mean_pct: number;
  weak_students: number;
}

type SkillRef = { id?: string; name?: string };

const round1 = (n: number) => Math.round(n * 10) / 10;
const pctOf = (earned: number, possible: number) => (possible ? Math.round((earned / possible) * 100) : 0);

function score(skill: string, earned: number, possible: number): SkillScore {
  const p = pctOf(earned, possible);
  return { skill, earned: round1(earned), possible, pct: p, weak: p < WEAK_SKILL_PCT };
}

/**
 * Per-student skill breakdown.
 * `driveId` set → that drive's tests only; null → every drive test; `practice: true` → drive-less
 * practice tests instead of drive tests.
 */
export async function skillBreakdown(
  tenantId: string,
  studentIds: string[],
  opts: { driveId?: string | null; practice?: boolean } = {},
): Promise<Map<string, TestSkills[]>> {
  const out = new Map<string, TestSkills[]>();
  if (!studentIds.length) return out;

  const attempts = await prisma.prAttempt.findMany({
    where: {
      tenant_id: tenantId,
      student_id: { in: studentIds },
      status: { in: ['submitted', 'graded'] },
      drive_id: opts.practice ? null : opts.driveId ? opts.driveId : { not: null },
    },
    orderBy: { submitted_at: 'desc' },
    select: { id: true, student_id: true, assessment_id: true, drive_id: true },
  });
  // Latest attempt per (student, assessment).
  const latest = new Map<string, (typeof attempts)[number]>();
  for (const a of attempts) {
    const k = `${a.student_id}:${a.assessment_id}`;
    if (!latest.has(k)) latest.set(k, a);
  }
  if (!latest.size) return out;

  const assessmentIds = [...new Set([...latest.values()].map((a) => a.assessment_id))];
  const [assessments, questions, answers] = await Promise.all([
    prisma.prAssessment.findMany({ where: { id: { in: assessmentIds } }, select: { id: true, name: true, module_key: true } }),
    prisma.prAssessmentQuestion.findMany({
      where: { assessment_id: { in: assessmentIds } },
      select: { id: true, assessment_id: true, eval: true, marks: true, config: true, source_question_id: true },
    }),
    prisma.prAnswer.findMany({
      where: { attempt_id: { in: [...latest.values()].map((a) => a.id) } },
      select: { attempt_id: true, question_id: true, awarded: true, auto_frac: true },
    }),
  ]);

  // Skill names per paper question (snapshot first, live bank question as the fallback).
  const skillsOf = new Map<string, string[]>();
  const needLive: { qid: string; source: string }[] = [];
  for (const q of questions) {
    const snap = ((q.config as Record<string, unknown> | null)?.skills ?? null) as SkillRef[] | null;
    if (Array.isArray(snap) && snap.length) skillsOf.set(q.id, snap.map((s) => s.name ?? '').filter(Boolean));
    else if (q.source_question_id) needLive.push({ qid: q.id, source: q.source_question_id });
  }
  if (needLive.length) {
    const bankQs = await prisma.prQuestion.findMany({
      where: { id: { in: [...new Set(needLive.map((n) => n.source))] } },
      select: { id: true, skill_ids: true },
    });
    const ids = [...new Set(bankQs.flatMap((b) => b.skill_ids))];
    const skills = ids.length ? await prisma.prSkill.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }) : [];
    const skillName = new Map(skills.map((s) => [s.id, s.name]));
    const bankSkills = new Map(bankQs.map((b) => [b.id, b.skill_ids.map((id) => skillName.get(id)).filter((n): n is string => !!n)]));
    for (const n of needLive) skillsOf.set(n.qid, bankSkills.get(n.source) ?? []);
  }

  const testName = new Map(assessments.map((a) => [a.id, opts.practice ? a.name : a.module_key ?? a.name]));
  const questionsBy = new Map<string, typeof questions>();
  for (const q of questions) questionsBy.set(q.assessment_id, [...(questionsBy.get(q.assessment_id) ?? []), q]);
  const answerBy = new Map(answers.map((a) => [`${a.attempt_id}:${a.question_id}`, a]));

  for (const att of latest.values()) {
    let earned = 0;
    let possible = 0;
    const bySkill = new Map<string, { earned: number; possible: number }>();
    for (const q of questionsBy.get(att.assessment_id) ?? []) {
      const ans = answerBy.get(`${att.id}:${q.id}`);
      let got: number | null;
      if (ans?.awarded !== null && ans?.awarded !== undefined) got = ans.awarded;
      else if (ans?.auto_frac !== null && ans?.auto_frac !== undefined) got = ans.auto_frac * q.marks;
      else got = q.eval === 'auto' ? 0 : null; // ungraded AI/manual answers don't count yet
      if (got === null) continue;
      earned += got;
      possible += q.marks;
      for (const skill of skillsOf.get(q.id) ?? []) {
        const cur = bySkill.get(skill) ?? { earned: 0, possible: 0 };
        cur.earned += got;
        cur.possible += q.marks;
        bySkill.set(skill, cur);
      }
    }
    if (!possible) continue;
    const list = out.get(att.student_id) ?? [];
    list.push({
      test: testName.get(att.assessment_id) ?? 'Test',
      drive_id: att.drive_id,
      earned: round1(earned),
      possible,
      pct: pctOf(earned, possible),
      skills: [...bySkill].map(([skill, v]) => score(skill, v.earned, v.possible)).sort((a, b) => a.skill.localeCompare(b.skill)),
    });
    out.set(att.student_id, list);
  }
  for (const list of out.values()) list.sort((a, b) => a.test.localeCompare(b.test));
  return out;
}

/** Cohort roll-up: mean % and weak-student count per (test, skill). */
export function cohortSkills(perStudent: Map<string, TestSkills[]>): CohortSkill[] {
  const agg = new Map<string, { test: string; skill: string; pcts: number[]; weak: number }>();
  for (const tests of perStudent.values()) {
    for (const t of tests) {
      for (const s of t.skills) {
        const k = `${t.test}\u0000${s.skill}`;
        const cur = agg.get(k) ?? { test: t.test, skill: s.skill, pcts: [], weak: 0 };
        cur.pcts.push(s.pct);
        if (s.weak) cur.weak += 1;
        agg.set(k, cur);
      }
    }
  }
  return [...agg.values()]
    .map((v) => ({ test: v.test, skill: v.skill, students: v.pcts.length, mean_pct: Math.round(v.pcts.reduce((a, b) => a + b, 0) / v.pcts.length), weak_students: v.weak }))
    .sort((a, b) => a.test.localeCompare(b.test) || a.mean_pct - b.mean_pct);
}
