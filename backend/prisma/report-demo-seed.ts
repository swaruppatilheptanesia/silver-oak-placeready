/**
 * Employability Report demo data — LOCAL DB ONLY.
 *
 * Seeds a realistic cohort so the TPO "Employability Report" (Reports → Drive / Practice tabs), the
 * per-student card + PDF and the Student History page all have something to show — for one student and
 * for the whole group. Every score is derived from per-question answers, so cards, rounds, skill bars and
 * readiness agree with each other.
 *
 * What it creates (nothing else is touched — unlike demo-seed.ts it never wipes tenant data):
 *   - 32 students (User + pr_students), emails @rptdemo.local, 3 CRM cohorts copied from real values
 *   - 2 graded drives (fixed ids) with modules, registrations and stage results across every band
 *   - drive papers with skill-tagged questions + graded attempts/answers (skill breakdown, weak skills)
 *   - scored AI HR interviews (breakdown, strengths/improvements, transcript) and GD scores
 *   - practice tests, a practice mock interview (reviewed sessions) and video views
 *   - readiness (rebuilt by ensureTenantReadiness) + back-dated readiness snapshots (history chart)
 *
 * Run (from placeready/backend):
 *   npx tsx prisma/report-demo-seed.ts                  # dry run — prints what it would do
 *   npx tsx prisma/report-demo-seed.ts --apply          # (re)create the demo data (idempotent)
 *   npx tsx prisma/report-demo-seed.ts --remove --apply # delete everything this script created
 */
import { PrismaClient, Prisma } from '@prisma/client';
import { hashPassword } from '../src/shared/utils/password';
import { ensureTenantReadiness, bandFor } from '../src/modules/pr-readiness/pr-readiness.service';

const prisma = new PrismaClient();

const APPLY = process.argv.includes('--apply');
const REMOVE = process.argv.includes('--remove');
const TENANT_SLUG = process.env.PR_DEMO_TENANT_SLUG || 'silver-oak-university';
const EMAIL_DOMAIN = 'rptdemo.local';
const ENROLL_PREFIX = '24020399';

// Fixed ids → clean, re-runnable, removable without tagging anything the client sees.
const DRIVE_A = 'a7d0e000-0000-4000-8000-00000000000a';
const DRIVE_B = 'a7d0e000-0000-4000-8000-00000000000b';
const MOCK_ID = 'a7d0e000-0000-4000-8000-0000000000c1';
const ASSESS = {
  aApt: 'a7d0e000-0000-4000-8000-0000000000a1',
  aTech: 'a7d0e000-0000-4000-8000-0000000000a2',
  aCode: 'a7d0e000-0000-4000-8000-0000000000a3',
  bApt: 'a7d0e000-0000-4000-8000-0000000000b1',
  bTech: 'a7d0e000-0000-4000-8000-0000000000b2',
  pApt: 'a7d0e000-0000-4000-8000-0000000000e1',
  pTech: 'a7d0e000-0000-4000-8000-0000000000e2',
};
const ASSESSMENT_IDS = Object.values(ASSESS);
const DRIVE_IDS = [DRIVE_A, DRIVE_B];

// ---------------------------------------------------------------------------------------------------
// Deterministic randomness (same data on every run)
// ---------------------------------------------------------------------------------------------------
function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rnd = mulberry32(20261209);
const between = (lo: number, hi: number) => lo + rnd() * (hi - lo);
const clamp = (v: number, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, v));
const pick = <T>(arr: T[]) => arr[Math.floor(rnd() * arr.length)];
const at = (iso: string, plusMin = 0) => new Date(new Date(iso).getTime() + plusMin * 60_000);

// ---------------------------------------------------------------------------------------------------
// Cohort
// ---------------------------------------------------------------------------------------------------
const COHORTS = [
  {
    institute: 'SILVER OAK COLLEGE OF ENGINEERING & TECHNOLOGY',
    course: 'BACHELOR OF TECHNOLOGY INFORMATION TECHNOLOGY',
    branch: 'BACHELOR OF TECHNOLOGY INFORMATION TECHNOLOGY',
    batch: '2024-28',
  },
  {
    institute: 'ADITYA SILVER OAK INSTITUTE OF TECHNOLOGY',
    course: 'BACHELOR OF TECHNOLOGY COMPUTER SCIENCE & ENGINEERING',
    branch: 'BACHELOR OF TECHNOLOGY COMPUTER SCIENCE & ENGINEERING',
    batch: '2024-28',
  },
  {
    institute: 'SILVER OAK COLLEGE OF COMPUTER APPLICATION',
    course: 'BACHELOR OF COMPUTER APPLICATION',
    branch: 'BACHELOR OF COMPUTER APPLICATION',
    batch: '2024-27',
  },
];

/** [name, gender, ability] — ability drives every score. null = registered but never assessed. */
const STUDENTS: [string, 'Male' | 'Female', number | null][] = [
  ['Aarav Mehta', 'Male', 95], ['Ishita Patel', 'Female', 93], ['Rohan Desai', 'Male', 92], ['Ananya Shah', 'Female', 91],
  ['Kavya Joshi', 'Female', 86], ['Vihaan Trivedi', 'Male', 84], ['Diya Parmar', 'Female', 82], ['Arjun Chauhan', 'Male', 80],
  ['Saanvi Bhatt', 'Female', 79], ['Krish Panchal', 'Male', 78], ['Mira Solanki', 'Female', 78], ['Dev Rathod', 'Male', 77],
  ['Priya Vaghela', 'Female', 74], ['Yash Prajapati', 'Male', 72], ['Nisha Thakkar', 'Female', 70], ['Harsh Raval', 'Male', 69],
  ['Riya Kapadia', 'Female', 67], ['Aditya Pandya', 'Male', 66], ['Pooja Mistry', 'Female', 65], ['Kunal Dave', 'Male', 63],
  ['Sneha Rana', 'Female', 62], ['Manav Soni', 'Male', 57], ['Tanvi Gohil', 'Female', 54], ['Jay Barot', 'Male', 52],
  ['Hetal Makwana', 'Female', 49], ['Parth Jadeja', 'Male', 46], ['Khushi Modi', 'Female', 44], ['Neel Vyas', 'Male', 36],
  ['Bhavya Kotak', 'Female', 31], ['Om Upadhyay', 'Male', 25], ['Zara Qureshi', 'Female', null], ['Rahul Varma', 'Male', null],
];
/** The student to show the client one-on-one: Placement Ready, improving, with a couple of weak skills. */
const SHOWCASE_INDEX = 7; // Arjun Chauhan

// ---------------------------------------------------------------------------------------------------
// Papers (skill-tagged questions)
// ---------------------------------------------------------------------------------------------------
type QSpec = { skill: string; family: string; marks: number; prompt: string };
const repeat = (skill: string, n: number, family: string, marks: number, prompts: string[]): QSpec[] =>
  Array.from({ length: n }, (_, i) => ({ skill, family, marks, prompt: prompts[i % prompts.length] }));

const APTITUDE_PAPER: QSpec[] = [
  ...repeat('Quantitative Aptitude', 8, 'single', 1, [
    'A train 150 m long passes a pole in 15 seconds. What is its speed in km/h?',
    'The ratio of two numbers is 3:5 and their sum is 96. Find the larger number.',
    'A shopkeeper sells an item at 20% profit. If the cost price is ₹450, what is the selling price?',
    'If 12 workers finish a job in 10 days, how many days will 15 workers take?',
    'Simple interest on ₹8,000 at 6% p.a. for 3 years is?',
    'Find the average of the first 20 natural numbers.',
    'A pipe fills a tank in 6 hours and another empties it in 9 hours. How long to fill it with both open?',
    'What is 35% of 480?',
  ]),
  ...repeat('Logical Reasoning', 7, 'single', 1, [
    'Find the next number in the series: 3, 7, 15, 31, ?',
    'If CODE is written as DPEF, how is GAME written?',
    'Pointing to a man, Riya said "He is my mother\'s only son\'s son." How is he related to Riya?',
    'All pens are books. Some books are bags. Which conclusion follows?',
    'Which figure completes the pattern?',
    'A is taller than B, C is shorter than B. Who is the shortest?',
    'Find the odd one out: 121, 144, 169, 196, 210',
  ]),
  ...repeat('Verbal Ability', 5, 'single', 1, [
    'Choose the synonym of "Meticulous".',
    'Fill in the blank: She has been working here ___ 2019.',
    'Identify the grammatically correct sentence.',
    'Choose the antonym of "Transparent".',
    'Arrange the jumbled sentences into a coherent paragraph.',
  ]),
];
const TECHNICAL_PAPER: QSpec[] = [
  ...repeat('Data Structures', 6, 'single', 1, [
    'What is the time complexity of searching in a balanced BST?',
    'Which data structure is used for BFS traversal?',
    'What is the worst-case complexity of quicksort?',
    'Which structure gives O(1) average lookup by key?',
    'A stack follows which order?',
    'Minimum number of edges in a connected graph with n vertices?',
  ]),
  ...repeat('DBMS & SQL', 5, 'single', 1, [
    'Which normal form removes transitive dependency?',
    'Which SQL clause filters groups after aggregation?',
    'What does ACID stand for?',
    'Which join returns only matching rows from both tables?',
    'What is a primary key?',
  ]),
  ...repeat('Object-Oriented Programming', 5, 'single', 1, [
    'Which OOP concept allows the same method name with different parameters?',
    'What is encapsulation?',
    'Can an abstract class have a constructor?',
    'What is the difference between an interface and an abstract class?',
    'Which principle says "depend on abstractions, not concretions"?',
  ]),
  ...repeat('Operating Systems', 4, 'single', 1, [
    'What is a deadlock?',
    'Which scheduling algorithm can cause starvation?',
    'What is the purpose of virtual memory?',
    'Difference between a process and a thread?',
  ]),
];
const CODING_PAPER: QSpec[] = [
  { skill: 'Arrays & Strings', family: 'code', marks: 10, prompt: 'Return the length of the longest substring without repeating characters.' },
  { skill: 'Arrays & Strings', family: 'code', marks: 10, prompt: 'Rotate an array to the right by k steps in place.' },
  { skill: 'Algorithms', family: 'code', marks: 10, prompt: 'Find the number of islands in a 2-D grid of 0s and 1s.' },
  { skill: 'SQL Queries', family: 'sql', marks: 10, prompt: 'List the second-highest salary from the employees table.' },
];
const SKILL_SECTIONS: Record<string, string> = {
  'Quantitative Aptitude': 'Quantitative',
  'Logical Reasoning': 'Reasoning',
  'Verbal Ability': 'Verbal',
  'Data Structures': 'Core CS',
  'DBMS & SQL': 'Core CS',
  'Object-Oriented Programming': 'Core CS',
  'Operating Systems': 'Core CS',
  'Arrays & Strings': 'Coding',
  Algorithms: 'Coding',
  'SQL Queries': 'Coding',
};

// ---------------------------------------------------------------------------------------------------
// Text templates
// ---------------------------------------------------------------------------------------------------
const INTERVIEW_TEXT = {
  high: {
    summary: 'Confident, well-structured answers with concrete examples from projects. Explained trade-offs clearly and asked thoughtful questions about the role.',
    strengths: ['Clear, structured communication (STAR format)', 'Strong grasp of fundamentals with real project examples', 'Good energy and professional presence'],
    improvements: ['Keep answers slightly shorter in the opening introduction', 'Quantify project impact with numbers where possible'],
  },
  mid: {
    summary: 'Answered most questions correctly with reasonable clarity. Examples were generic in places and some answers needed prompting to reach the key point.',
    strengths: ['Polite and composed throughout', 'Good understanding of academic projects'],
    improvements: ['Use specific examples instead of general statements', 'Structure answers: situation → action → result', 'Research the company before the interview'],
  },
  low: {
    summary: 'Answers were brief and often incomplete. The candidate struggled to explain projects and lost confidence on follow-up questions.',
    strengths: ['Willing to attempt every question', 'Honest about gaps in knowledge'],
    improvements: ['Practise a 60-second self-introduction', 'Revise core subjects and be able to explain your own project end-to-end', 'Maintain eye contact and speak at a steady pace'],
  },
};
const GD_NOTES = {
  high: 'Initiated the discussion with a clear framing, built on others\' points and summarised the group\'s conclusion well.',
  mid: 'Made relevant points and listened well; could contribute earlier and back points with data.',
  low: 'Spoke rarely and mostly agreed with others; needs to practise putting forward an independent view.',
};
const MOCK_FEEDBACK = {
  high: 'Excellent presence on camera. Answers were crisp and well paced — ready for HR rounds.',
  mid: 'Good content, but pace was fast and a few answers lacked a clear ending. One more practice round recommended.',
  low: 'Answers were very short and eye contact was limited. Practise the common HR questions aloud before the next attempt.',
};
const tier = (s: number) => (s >= 76 ? 'high' : s >= 55 ? 'mid' : 'low') as 'high' | 'mid' | 'low';
const GD_AT = new Date('2026-10-24T14:30:00+05:30');

// ---------------------------------------------------------------------------------------------------
// Removal
// ---------------------------------------------------------------------------------------------------
async function demoStudentIds(tenantId: string): Promise<string[]> {
  const users = await prisma.user.findMany({
    where: { tenant_id: tenantId, email: { endsWith: `@${EMAIL_DOMAIN}` } },
    select: { student: { select: { id: true } } },
  });
  return users.map((u) => u.student?.id).filter((x): x is string => !!x);
}

async function removeDemo(tenantId: string) {
  const ids = await demoStudentIds(tenantId);
  const byStudent = { tenant_id: tenantId, student_id: { in: ids } };
  const byDrive = { tenant_id: tenantId, drive_id: { in: DRIVE_IDS } };
  const counts: Record<string, number> = {};
  const run = async (label: string, fn: () => Promise<{ count: number }>) => {
    try {
      counts[label] = (await fn()).count;
    } catch (e) {
      console.warn(`  ! ${label}: ${(e as Error).message.split('\n')[0]}`);
    }
  };
  await run('attempts', () => prisma.prAttempt.deleteMany({ where: { OR: [byStudent, { assessment_id: { in: ASSESSMENT_IDS } }] } }));
  await run('interview sessions', () => prisma.prInterviewSession.deleteMany({ where: { OR: [byStudent, byDrive] } }));
  await run('gd scores', () => prisma.prGdScore.deleteMany({ where: { OR: [byStudent, byDrive] } }));
  await run('grade submissions', () => prisma.prGradeSubmission.deleteMany({ where: { OR: [byStudent, byDrive] } }));
  await run('stage results', () => prisma.prStageResult.deleteMany({ where: { OR: [byStudent, byDrive] } }));
  await run('mock sessions', () => prisma.prMockSession.deleteMany({ where: { OR: [byStudent, { interview_id: MOCK_ID }] } }));
  await run('mock interview', () => prisma.prMockInterview.deleteMany({ where: { id: MOCK_ID } }));
  await run('video views', () => prisma.prVideoView.deleteMany({ where: byStudent }));
  await run('readiness', () => prisma.prReadiness.deleteMany({ where: byStudent }));
  await run('readiness snapshots', () => prisma.prReadinessSnapshot.deleteMany({ where: byStudent }));
  await run('ai summaries', () =>
    prisma.prAiSummary.deleteMany({
      where: { tenant_id: tenantId, OR: [{ student_id: { in: ids } }, ...DRIVE_IDS.map((d) => ({ scope_key: { contains: d } }))] },
    }),
  );
  // Rows other features may have written for these students/drives (best effort).
  await run('eligibility decisions', () => prisma.prEligibilityDecision.deleteMany({ where: byStudent }));
  await run('gate overrides', () => prisma.prGateOverride.deleteMany({ where: byStudent }));
  await run('stage unlocks', () => prisma.prStageUnlock.deleteMany({ where: byStudent }));
  await run('attempt resets', () => prisma.prAttemptReset.deleteMany({ where: byStudent }));
  await run('assessments', () => prisma.prAssessment.deleteMany({ where: { id: { in: ASSESSMENT_IDS } } })); // sections/questions cascade
  await run('drives', () => prisma.prDrive.deleteMany({ where: { id: { in: DRIVE_IDS } } })); // modules/registrations cascade
  await run('users (+students)', () => prisma.user.deleteMany({ where: { tenant_id: tenantId, email: { endsWith: `@${EMAIL_DOMAIN}` } } }));
  return counts;
}

// ---------------------------------------------------------------------------------------------------
// Builders
// ---------------------------------------------------------------------------------------------------
type Paper = { id: string; qs: { id: string; spec: QSpec }[] };

async function createPaper(
  tenantId: string,
  id: string,
  name: string,
  driveId: string | null,
  moduleKey: string,
  specs: QSpec[],
  duration: number,
): Promise<Paper> {
  await prisma.prAssessment.create({
    data: { id, tenant_id: tenantId, name, drive_id: driveId, module_key: moduleKey, duration_min: duration, cutoff: 60 },
  });
  const sectionIds = new Map<string, string>();
  let sOrder = 0;
  for (const spec of specs) {
    const sec = SKILL_SECTIONS[spec.skill] ?? 'General';
    if (!sectionIds.has(sec)) {
      const s = await prisma.prAssessmentSection.create({ data: { tenant_id: tenantId, assessment_id: id, name: sec, sort_order: sOrder++ } });
      sectionIds.set(sec, s.id);
    }
  }
  const qs: Paper['qs'] = [];
  let order = 0;
  for (const spec of specs) {
    const q = await prisma.prAssessmentQuestion.create({
      data: {
        tenant_id: tenantId,
        assessment_id: id,
        section_id: sectionIds.get(SKILL_SECTIONS[spec.skill] ?? 'General')!,
        family: spec.family,
        eval: 'auto',
        prompt: spec.prompt,
        marks: spec.marks,
        config: { skills: [{ name: spec.skill }] } as Prisma.InputJsonValue,
        sort_order: order++,
      },
    });
    qs.push({ id: q.id, spec });
  }
  return { id, qs };
}

/** Grade a paper for one student; per-skill strength = target ± the student's skill bias. Returns pct. */
async function gradeAttempt(
  tenantId: string,
  paper: Paper,
  studentId: string,
  driveId: string | null,
  target: number,
  skillBias: Map<string, number>,
  submittedAt: Date,
): Promise<number> {
  let earned = 0;
  let possible = 0;
  const sections: Record<string, { earned: number; possible: number }> = {};
  const answers: { question_id: string; awarded: number; auto_frac: number }[] = [];
  for (const { id, spec } of paper.qs) {
    const strength = clamp(target + (skillBias.get(spec.skill) ?? 0) + between(-8, 8)) / 100;
    const got = spec.marks === 1 ? (rnd() < strength ? 1 : 0) : Math.round(clamp(strength + between(-0.12, 0.12), 0, 1) * spec.marks);
    earned += got;
    possible += spec.marks;
    const sec = SKILL_SECTIONS[spec.skill] ?? 'General';
    sections[sec] = { earned: (sections[sec]?.earned ?? 0) + got, possible: (sections[sec]?.possible ?? 0) + spec.marks };
    answers.push({ question_id: id, awarded: got, auto_frac: got / spec.marks });
  }
  const pct = Math.round((earned / possible) * 100);
  const attempt = await prisma.prAttempt.create({
    data: {
      tenant_id: tenantId,
      assessment_id: paper.id,
      student_id: studentId,
      drive_id: driveId,
      status: 'graded',
      started_at: at(submittedAt.toISOString(), -35),
      submitted_at: submittedAt,
      earned,
      possible,
      pct,
      band: bandFor(pct),
      passed: pct >= 60,
      section_breakdown: sections as Prisma.InputJsonValue,
      submit_reason: 'manual',
    },
  });
  await prisma.prAnswer.createMany({
    data: answers.map((a) => ({
      tenant_id: tenantId,
      attempt_id: attempt.id,
      question_id: a.question_id,
      response: {},
      awarded: a.awarded,
      auto_frac: a.auto_frac,
      graded: true,
    })),
  });
  return pct;
}

async function createInterview(
  tenantId: string,
  driveId: string,
  driveName: string,
  company: string,
  studentId: string,
  firstName: string,
  target: number,
  when: Date,
): Promise<number> {
  const t = tier(target);
  const dim = () => Math.round(clamp(target + between(-9, 9)));
  const breakdown = {
    communication: dim(),
    technical_accuracy: dim(),
    confidence: dim(),
    relevance: dim(),
    ...INTERVIEW_TEXT[t],
    note: `Scored on 4 rubric dimensions over ${t === 'low' ? 6 : 8} turns.`,
  };
  const score = Math.round((breakdown.communication + breakdown.technical_accuracy + breakdown.confidence + breakdown.relevance) / 4);
  const ts = (s: number) => at(when.toISOString(), s / 60).toISOString();
  const transcript = [
    { role: 'interviewer', text: `Hi ${firstName}, welcome. Could you start by telling me a little about yourself?`, ts: ts(0) },
    {
      role: 'candidate',
      text:
        t === 'low'
          ? `I am ${firstName}, I am studying in my college. I like coding.`
          : `Sure. I'm ${firstName}, a final-year student. Over the last year I built a placement-tracking web app with React and Node, and I enjoy solving problems on LeetCode.`,
      ts: ts(20),
    },
    { role: 'interviewer', text: `Why would you like to join ${company}?`, ts: ts(75) },
    {
      role: 'candidate',
      text:
        t === 'high'
          ? `${company} works on large-scale products, and I want to learn how systems are designed for millions of users. Your graduate training programme is also a big draw.`
          : `${company} is a good company and I can learn a lot there.`,
      ts: ts(95),
    },
    { role: 'interviewer', text: 'Tell me about a time you faced a difficult problem in a team project.', ts: ts(150) },
    {
      role: 'candidate',
      text:
        t === 'low'
          ? 'In our project there was a problem with the database but my friend fixed it.'
          : 'Our API was timing out before a demo. I profiled the queries, added an index and pagination, and response time dropped from 4 seconds to under 300 ms.',
      ts: ts(170),
    },
    { role: 'interviewer', text: 'Thank you, that is all from my side. Best of luck!', ts: ts(260) },
  ];
  await prisma.prInterviewSession.create({
    data: {
      tenant_id: tenantId,
      drive_id: driveId,
      module_key: 'AI HR Interview',
      student_id: studentId,
      status: 'scored',
      room_name: `pr-int-demo-${studentId.slice(0, 8)}-${driveId.slice(-2)}`,
      config_snapshot: { model: 'claude-haiku-4-5', provider: 'anthropic', company, drive_name: driveName, time_min: 15, max_turns: 10 },
      language: 'en-IN',
      started_at: when,
      ends_at: at(when.toISOString(), 15),
      ended_at: at(when.toISOString(), 5),
      duration_sec: 280,
      transcript: transcript as Prisma.InputJsonValue,
      model_used: 'claude-haiku-4-5',
      score,
      score_breakdown: { overall: score, ...breakdown } as Prisma.InputJsonValue,
      scored_at: at(when.toISOString(), 6),
    },
  });
  return score;
}

// ---------------------------------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------------------------------
async function main() {
  const tenant = await prisma.tenant.findUnique({ where: { slug: TENANT_SLUG } });
  if (!tenant) throw new Error(`Tenant "${TENANT_SLUG}" not found — set PR_DEMO_TENANT_SLUG.`);
  const tenantId = tenant.id;

  if (!APPLY) {
    console.log('DRY RUN — nothing written. Re-run with --apply (or --remove --apply).');
    console.log(`Tenant: ${tenant.name} (${tenantId})`);
    if (REMOVE) {
      console.log(`Would remove ${(await demoStudentIds(tenantId)).length} demo students and the 2 demo drives with all their rows.`);
    } else {
      console.log(`Would (re)create ${STUDENTS.length} students (@${EMAIL_DOMAIN}), 2 drives, papers, attempts, interviews, GD, practice, mock, video views and readiness.`);
    }
    return;
  }

  console.log('Removing previous demo rows…');
  const removed = await removeDemo(tenantId);
  console.log('  removed:', JSON.stringify(removed));
  if (REMOVE) {
    await ensureTenantReadiness(tenantId);
    console.log('Done — demo data removed.');
    return;
  }

  // --- Students ---
  const pw = await hashPassword('Password@123');
  type S = { id: string; name: string; first: string; ability: number | null; bias: Map<string, number>; pillarBias: Record<string, number> };
  const students: S[] = [];
  const allSkills = Object.keys(SKILL_SECTIONS);
  for (let i = 0; i < STUDENTS.length; i++) {
    const [name, gender, ability] = STUDENTS[i];
    const cohort = COHORTS[i % COHORTS.length];
    const [first, last] = name.split(' ');
    const email = `${first}.${last}`.toLowerCase() + `@${EMAIL_DOMAIN}`;
    const user = await prisma.user.create({
      data: { tenant_id: tenantId, email, password_hash: pw, role: 'student', name, is_active: true },
    });
    const cgpa = ability === null ? 7.1 : Math.round(clamp(5.9 + (ability / 100) * 3.6 + between(-0.25, 0.25), 5.5, 9.8) * 100) / 100;
    const student = await prisma.student.create({
      data: {
        tenant_id: tenantId,
        user_id: user.id,
        enrollment_number: `${ENROLL_PREFIX}${String(i + 1).padStart(4, '0')}`,
        full_name: name,
        email,
        gender,
        institute: cohort.institute,
        course: cohort.course,
        branch: cohort.branch,
        department: cohort.branch,
        batch: cohort.batch,
        current_semester: '6',
        current_semester_cgpa: cgpa,
        current_semester_cpi: cgpa,
        skills: ['Java', 'SQL', 'Communication'],
        verification_status: 'verified', overall_attendance_percentage: Math.round(clamp(72 + (ability ?? 60) / 5 + between(-4, 4), 60, 98) * 10) / 10, created_at: new Date('2026-08-20T10:00:00+05:30'),
      },
    });
    // 1–2 weak skills and 1 strong skill per student, plus a per-pillar tilt.
    const bias = new Map<string, number>();
    bias.set(pick(allSkills), -22);
    if (rnd() < 0.6) bias.set(pick(allSkills), -16);
    bias.set(pick(allSkills), +10);
    if (i === SHOWCASE_INDEX) {
      bias.clear();
      bias.set('DBMS & SQL', -24);
      bias.set('Verbal Ability', -18);
      bias.set('Data Structures', +12);
    }
    students.push({
      id: student.id,
      name,
      first,
      ability,
      bias,
      pillarBias: { apt: between(-7, 7), tech: between(-7, 7), comm: between(-7, 7), psy: between(-5, 5), gd: between(-7, 7) },
    });
  }
  console.log(`Created ${students.length} students.`);

  // --- Drives ---
  const driveA = await prisma.prDrive.create({
    data: {
      id: DRIVE_A,
      tenant_id: tenantId,
      name: 'TechCorp Solutions – Software Engineer 2026',
      company: 'TechCorp Solutions',
      academic_year: '2026',
      posting_type: 'Placement',
      type: 'Graded',
      status: 'Published',
      cgpa_min: 6,
      threshold: 60,
      eligible: 'CGPA ≥ 6.0 · B.Tech IT / CSE, BCA · 2026 batch',
      eligible_count: 32,
      close_date: new Date('2026-11-05T18:00:00+05:30'),
      jd: { company: 'TechCorp Solutions', role: 'Software Engineer', ctc: '8 – 12 LPA', location: 'Ahmedabad / Pune', skills: 'DSA, Java/Python, SQL' },
      jd_attached: true,
      modules: {
        create: [
          { tenant_id: tenantId, key: 'Aptitude Test', kind: 'auto', is_gate: false, num_questions: 20, time_min: 30, attempts: 1, sort_order: 0 },
          { tenant_id: tenantId, key: 'Technical Test', kind: 'auto', num_questions: 20, time_min: 30, attempts: 1, sort_order: 1 },
          { tenant_id: tenantId, key: 'Coding Round', kind: 'auto', num_questions: 4, time_min: 60, attempts: 1, sort_order: 2 },
          { tenant_id: tenantId, key: 'Psychometric Assessment', kind: 'auto', time_min: 20, attempts: 1, sort_order: 3 },
          { tenant_id: tenantId, key: 'Group Discussion', kind: 'manual', sort_order: 4 },
          { tenant_id: tenantId, key: 'AI HR Interview', kind: 'ai', attempts: 1, unlock_mode: 'manual', sort_order: 5 },
        ],
      },
    },
  });
  const driveB = await prisma.prDrive.create({
    data: {
      id: DRIVE_B,
      tenant_id: tenantId,
      name: 'InnovateSoft – Full-Stack Developer 2026',
      company: 'InnovateSoft Pvt Ltd',
      academic_year: '2026',
      posting_type: 'Placement',
      type: 'Graded',
      status: 'Published',
      cgpa_min: 6.5,
      threshold: 65,
      eligible: 'CGPA ≥ 6.5 · B.Tech IT / CSE · 2026 batch',
      eligible_count: 20,
      close_date: new Date('2026-11-25T18:00:00+05:30'),
      jd: { company: 'InnovateSoft Pvt Ltd', role: 'Full-Stack Developer', ctc: '6 – 9 LPA', location: 'Ahmedabad', skills: 'React, Node.js, SQL' },
      jd_attached: true,
      modules: {
        create: [
          { tenant_id: tenantId, key: 'Aptitude Test', kind: 'auto', num_questions: 20, time_min: 30, attempts: 1, sort_order: 0 },
          { tenant_id: tenantId, key: 'Technical Test', kind: 'auto', num_questions: 20, time_min: 30, attempts: 1, sort_order: 1 },
          { tenant_id: tenantId, key: 'AI HR Interview', kind: 'ai', attempts: 1, unlock_mode: 'manual', sort_order: 2 },
        ],
      },
    },
  });

  // --- Papers ---
  const pA = {
    apt: await createPaper(tenantId, ASSESS.aApt, 'TechCorp – Aptitude Test', DRIVE_A, 'Aptitude Test', APTITUDE_PAPER, 30),
    tech: await createPaper(tenantId, ASSESS.aTech, 'TechCorp – Technical Test', DRIVE_A, 'Technical Test', TECHNICAL_PAPER, 30),
    code: await createPaper(tenantId, ASSESS.aCode, 'TechCorp – Coding Round', DRIVE_A, 'Coding Round', CODING_PAPER, 60),
  };
  const pB = {
    apt: await createPaper(tenantId, ASSESS.bApt, 'InnovateSoft – Aptitude Test', DRIVE_B, 'Aptitude Test', APTITUDE_PAPER, 30),
    tech: await createPaper(tenantId, ASSESS.bTech, 'InnovateSoft – Technical Test', DRIVE_B, 'Technical Test', TECHNICAL_PAPER, 30),
  };
  const practice = {
    apt: await createPaper(tenantId, ASSESS.pApt, 'Aptitude Practice Set 1', null, 'Aptitude Practice', APTITUDE_PAPER.slice(0, 15), 20),
    tech: await createPaper(tenantId, ASSESS.pTech, 'Technical Practice Set 1', null, 'Technical Practice', TECHNICAL_PAPER.slice(0, 15), 20),
  };

  // --- Drive A: everyone registered ---
  const stage = (driveId: string, studentId: string, key: string, score: number | null, status?: string) =>
    prisma.prStageResult.create({
      data: { tenant_id: tenantId, drive_id: driveId, student_id: studentId, stage_key: key, score, status: status ?? (score !== null && score >= 60 ? 'passed' : 'failed') },
    });

  let gdAbsentDone = false;
  for (let i = 0; i < students.length; i++) {
    const s = students[i];
    await prisma.prDriveRegistration.create({ data: { tenant_id: tenantId, drive_id: DRIVE_A, student_id: s.id, confirmed: true, created_at: new Date('2026-10-02T11:00:00+05:30') } });
    if (s.ability === null) continue;
    const a = s.ability;
    const day = (d: string, hhmm: string) => new Date(`${d}T${hhmm}:00+05:30`);
    const apt = await gradeAttempt(tenantId, pA.apt, s.id, DRIVE_A, a + s.pillarBias.apt, s.bias, day('2026-10-14', '10:40'));
    await stage(DRIVE_A, s.id, 'Aptitude Test', apt);
    const tech = await gradeAttempt(tenantId, pA.tech, s.id, DRIVE_A, a + s.pillarBias.tech, s.bias, day('2026-10-16', '11:15'));
    await stage(DRIVE_A, s.id, 'Technical Test', tech);
    const code = await gradeAttempt(tenantId, pA.code, s.id, DRIVE_A, a + s.pillarBias.tech - 4, s.bias, day('2026-10-21', '12:30'));
    await stage(DRIVE_A, s.id, 'Coding Round', code);
    await stage(DRIVE_A, s.id, 'Psychometric Assessment', Math.round(clamp(a + s.pillarBias.psy + 6)), 'completed');

    // Group Discussion — one weak student was absent.
    if (!gdAbsentDone && a < 50) {
      gdAbsentDone = true;
      await prisma.prGdScore.create({ data: { tenant_id: tenantId, drive_id: DRIVE_A, student_id: s.id, absent: true, notes: 'Absent on the GD day.', created_at: GD_AT, updated_at: GD_AT } });
      await stage(DRIVE_A, s.id, 'Group Discussion', null, 'dropped');
    } else {
      const g = a + s.pillarBias.gd;
      const dim = () => Math.round(clamp((g + between(-10, 10)) / 20, 1, 5));
      const scores = { Content: dim(), Communication: dim(), Teamwork: dim(), Leadership: dim(), Confidence: dim() };
      const vals = Object.values(scores);
      await prisma.prGdScore.create({
        data: { tenant_id: tenantId, drive_id: DRIVE_A, student_id: s.id, scores, absent: false, notes: GD_NOTES[tier(g)], created_at: GD_AT, updated_at: GD_AT },
      });
      await prisma.prGradeSubmission.create({
        data: { tenant_id: tenantId, drive_id: DRIVE_A, student_id: s.id, module_key: 'Group Discussion', scores, done: true, released: true, created_at: GD_AT, updated_at: GD_AT },
      });
      await stage(DRIVE_A, s.id, 'Group Discussion', Math.round((vals.reduce((x, y) => x + y, 0) / vals.length / 5) * 100));
    }

    const hr = await createInterview(tenantId, DRIVE_A, driveA.name, driveA.company, s.id, s.first, a + s.pillarBias.comm, day('2026-10-28', `${String(10 + (i % 7)).padStart(2, '0')}:${String((i * 13) % 60).padStart(2, '0')}`));
    await stage(DRIVE_A, s.id, 'AI HR Interview', hr);
  }

  // --- Drive B: the two B.Tech cohorts (indices with cohort 0/1), incl. one unassessed ---
  const driveBStudents = students.filter((_, i) => i % COHORTS.length !== 2);
  for (let k = 0; k < driveBStudents.length; k++) {
    const s = driveBStudents[k];
    await prisma.prDriveRegistration.create({ data: { tenant_id: tenantId, drive_id: DRIVE_B, student_id: s.id, confirmed: true, created_at: new Date('2026-11-10T11:00:00+05:30') } });
    if (s.ability === null) continue;
    const a = s.ability + 3; // a second drive later in the term — slight improvement
    const apt = await gradeAttempt(tenantId, pB.apt, s.id, DRIVE_B, a + s.pillarBias.apt, s.bias, new Date('2026-11-18T10:30:00+05:30'));
    await stage(DRIVE_B, s.id, 'Aptitude Test', apt);
    const tech = await gradeAttempt(tenantId, pB.tech, s.id, DRIVE_B, a + s.pillarBias.tech, s.bias, new Date('2026-11-19T11:00:00+05:30'));
    await stage(DRIVE_B, s.id, 'Technical Test', tech);
    const hr = await createInterview(tenantId, DRIVE_B, driveB.name, driveB.company, s.id, s.first, a + s.pillarBias.comm, new Date(`2026-11-26T${String(10 + (k % 6)).padStart(2, '0')}:20:00+05:30`));
    await stage(DRIVE_B, s.id, 'AI HR Interview', hr);
  }
  console.log(`Drives: "${driveA.name}" (${students.length} registered), "${driveB.name}" (${driveBStudents.length} registered).`);

  // --- Practice: tests, mock interview, videos ---
  const mock = await prisma.prMockInterview.create({
    data: {
      id: MOCK_ID,
      tenant_id: tenantId,
      name: 'HR Interview Practice – Round 1',
      type: 'practice',
      status: 'Published',
      module_key: 'Mock Interview',
      questions: {
        create: [
          { tenant_id: tenantId, prompt: 'Tell me about yourself.', sort_order: 0 },
          { tenant_id: tenantId, prompt: 'What are your strengths and weaknesses?', sort_order: 1 },
          { tenant_id: tenantId, prompt: 'Where do you see yourself in five years?', sort_order: 2 },
        ],
      },
    },
  });
  const videos = await prisma.prPracticeVideo.findMany({ where: { tenant_id: tenantId, NOT: { title: { startsWith: '[' } } }, orderBy: { created_at: 'asc' }, take: 12, select: { id: true } });
  let practiceTests = 0;
  let mocks = 0;
  let views = 0;
  for (let i = 0; i < students.length; i++) {
    const s = students[i];
    if (s.ability === null) continue;
    const showcase = i === SHOWCASE_INDEX;
    if (showcase || i % 10 < 7) {
      await gradeAttempt(tenantId, practice.apt, s.id, null, s.ability - 6, s.bias, new Date('2026-10-05T19:30:00+05:30'));
      practiceTests++;
      if (showcase || i % 2 === 0) {
        await gradeAttempt(tenantId, practice.tech, s.id, null, s.ability - 3, s.bias, new Date('2026-10-09T20:10:00+05:30'));
        practiceTests++;
      }
    }
    if (showcase || i % 4 === 1) {
      const reviewed = showcase || i % 8 !== 5;
      const score = Math.round(clamp(s.ability + s.pillarBias.comm + between(-5, 5)));
      await prisma.prMockSession.create({
        data: {
          tenant_id: tenantId,
          interview_id: mock.id,
          student_id: s.id,
          status: reviewed ? 'reviewed' : 'submitted',
          started_at: new Date('2026-10-11T18:00:00+05:30'),
          submitted_at: new Date('2026-10-11T18:09:00+05:30'),
          reviewed_at: reviewed ? new Date('2026-10-13T12:00:00+05:30') : null,
          reviewed_by_name: reviewed ? 'Prof. Nirav Shah (TPO)' : null,
          overall_score: reviewed ? score : null,
          video_kind: 'video',
          duration_sec: 420,
          rubric: reviewed
            ? { soft_skills: Math.round(score / 10), role_knowledge: Math.round(clamp(score - 5) / 10), company_knowledge: Math.round(clamp(score - 10) / 10), job_role_knowledge: Math.round(score / 10), confidence: Math.round(clamp(score + 4) / 10) }
            : undefined,
          feedback: reviewed ? MOCK_FEEDBACK[tier(score)] : null,
          comments: reviewed ? { create: [{ tenant_id: tenantId, body: MOCK_FEEDBACK[tier(score)], author_name: 'Prof. Nirav Shah (TPO)' }] } : undefined,
        },
      });
      mocks++;
    }
    const n = showcase ? 8 : Math.min(videos.length, Math.floor(clamp(s.ability, 20, 100) / 15));
    for (let v = 0; v < n && v < videos.length; v++) {
      const done = rnd() < s.ability / 110;
      await prisma.prVideoView.create({
        data: {
          tenant_id: tenantId,
          student_id: s.id,
          video_id: videos[(v + i) % videos.length].id,
          progress_pct: done ? 100 : Math.round(between(15, 85)),
          completed: done,
          views: 1 + Math.floor(rnd() * 3),
          first_viewed_at: new Date(`2026-09-${String(10 + v).padStart(2, '0')}T20:00:00+05:30`),
          last_viewed_at: new Date(`2026-10-${String(5 + v * 2).padStart(2, '0')}T21:00:00+05:30`),
        },
      });
      views++;
    }
  }
  console.log(`Practice: ${practiceTests} test attempts, ${mocks} mock sessions, ${views} video views (${videos.length} videos available).`);

  // --- Readiness (rebuilt from stage results) + back-dated history ---
  await ensureTenantReadiness(tenantId);
  const ids = students.filter((s) => s.ability !== null).map((s) => s.id);
  const readiness = await prisma.prReadiness.findMany({ where: { tenant_id: tenantId, student_id: { in: ids } } });
  await prisma.prReadinessSnapshot.deleteMany({ where: { tenant_id: tenantId, student_id: { in: ids } } });
  const HISTORY = ['2026-09-15', '2026-10-10', '2026-11-05', '2026-11-30'];
  for (const r of readiness) {
    const showcase = r.student_id === students[SHOWCASE_INDEX].id;
    const gains = showcase ? [-21, -13, -6, 0] : [-between(6, 16), -between(3, 10), -between(0, 5), 0].map(Math.round);
    const pillars = (r.pillars ?? {}) as Record<string, { score: number; weight: number; count: number }>;
    for (let h = 0; h < HISTORY.length; h++) {
      const overall = Math.round(clamp(r.overall + gains[h]));
      const ratio = r.overall ? overall / r.overall : 1;
      const scaled = Object.fromEntries(
        Object.entries(pillars).map(([k, p]) => [k, { ...p, score: Math.round(clamp((p.score ?? 0) * ratio)) }]),
      );
      await prisma.prReadinessSnapshot.create({
        data: {
          tenant_id: tenantId,
          student_id: r.student_id,
          overall,
          band: bandFor(overall),
          pillars: scaled as Prisma.InputJsonValue,
          computed_at: new Date(`${HISTORY[h]}T09:00:00+05:30`),
        },
      });
    }
  }

  // --- Summary ---
  const bands = new Map<string, number>();
  for (const r of readiness) bands.set(r.band, (bands.get(r.band) ?? 0) + 1);
  const sc = students[SHOWCASE_INDEX];
  const scR = readiness.find((r) => r.student_id === sc.id);
  console.log('\nReadiness bands:', Object.fromEntries(bands), `(${students.length - ids.length} registered but not assessed)`);
  console.log(`Showcase student: ${sc.name} — id ${sc.id} — readiness ${scR?.overall} (${scR?.band})`);
  console.log(`Drive ids: A ${DRIVE_A} · B ${DRIVE_B}`);
  console.log('Student logins: <first>.<last>@rptdemo.local / Password@123');
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
