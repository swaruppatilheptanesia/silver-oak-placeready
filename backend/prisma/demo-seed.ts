/**
 * PlaceReady demo data — PlaceReady side.
 *
 * Reads the SOU "[PRDEMO]" campus drives + their enrolled students (via the service-account API, so SOU
 * must be running) and builds a fully-populated PlaceReady demo on top: mirrored local students, question
 * banks+questions, drives (modules from the test-type master, linked to the SOU events), registrations,
 * stage results with scores (→ matrix / funnel / eligibility / readiness), gate overrides, eligibility
 * decisions, GD + manual grading, practice videos, nudges, and a mock interview.
 *
 * Idempotent: wipes the tenant's existing drives + derived rows (+ prior [PRDEMO] banks/nudges/mocks/
 * readiness) and recreates. SOU data is never modified.
 *
 * Run (with SOU :3000 up):  cd placeready/backend && npx tsx prisma/demo-seed.ts
 */
import { PrismaClient, Prisma } from '@prisma/client';
import { hashPassword } from '../src/shared/utils/password';
import { souGetEvents, souGetEvent, souGetAdminStudent } from '../src/shared/utils/sou-client';
import { ensureTenantReadiness } from '../src/modules/pr-readiness/pr-readiness.service';

const prisma = new PrismaClient();
const TAG = '[PRDEMO]';
const GATE = 60;

// Deterministic pseudo-score in [lo,hi] from two indices, so re-runs are stable.
function scoreOf(a: number, b: number, lo = 48, hi = 95): number {
  const h = Math.abs(Math.sin((a + 1) * 12.9898 + (b + 1) * 78.233) * 43758.5453);
  return Math.round(lo + (h - Math.floor(h)) * (hi - lo));
}

type SouStudentFull = {
  student_id?: string;
  full_name?: string;
  enrollment_number?: string;
  email?: string | null;
  branch?: string | null;
  department?: string | null;
  institute_name?: string | null;
  course_name?: string | null;
  batch_year?: string | null;
  academicProfile?: { cgpa?: number | null } | null;
};

async function main() {
  console.log('PlaceReady demo seed — building drives/scores/readiness from SOU [PRDEMO] events...\n');

  const tenant = await prisma.tenant.findFirst({ where: { slug: 'silver-oak-university' } });
  if (!tenant) throw new Error('PlaceReady tenant "silver-oak-university" not found — run prisma/seed.ts first.');
  const tenantId = tenant.id;

  // --- 1. Read SOU [PRDEMO] campus drives + enrolled students (service account) ---
  const eventsResp = (await souGetEvents({ limit: 100 })) as { data?: { id: string; title?: string }[] };
  const demoEventStubs = (eventsResp.data ?? []).filter((e) => (e.title ?? '').startsWith(TAG));
  if (demoEventStubs.length === 0) throw new Error('No SOU [PRDEMO] events found — run the SOU demo seed (backend/prisma/demo-seed.ts) first.');

  type DemoEvent = { id: string; title: string; company: string; companyId: string | null; studentIds: string[] };
  const demoEvents: DemoEvent[] = [];
  const studentCache = new Map<string, SouStudentFull>();

  for (const stub of demoEventStubs) {
    const ev = (await souGetEvent(stub.id)) as {
      id: string; title?: string; company?: { id?: string; name?: string } | null; company_id?: string | null;
      assigned_students?: { student?: { id?: string } | null }[] | null;
    };
    const studentIds = (ev.assigned_students ?? []).map((a) => a.student?.id).filter((x): x is string => !!x);
    for (const sid of studentIds) {
      if (!studentCache.has(sid)) {
        try { studentCache.set(sid, (await souGetAdminStudent(sid)) as SouStudentFull); } catch { /* skip */ }
      }
    }
    demoEvents.push({
      id: ev.id, title: ev.title ?? stub.title ?? 'Drive',
      company: ev.company?.name ?? 'Company', companyId: ev.company?.id ?? ev.company_id ?? null,
      studentIds,
    });
  }
  console.log(`SOU: ${demoEvents.length} [PRDEMO] drives, ${studentCache.size} distinct enrolled students.`);

  // --- 2. Wipe tenant drive data + prior demo rows ---
  for (const del of [
    prisma.prStageResult.deleteMany({ where: { tenant_id: tenantId } }),
    prisma.prGateOverride.deleteMany({ where: { tenant_id: tenantId } }),
    prisma.prEligibilityDecision.deleteMany({ where: { tenant_id: tenantId } }),
    prisma.prGradeSubmission.deleteMany({ where: { tenant_id: tenantId } }),
    prisma.prGdScore.deleteMany({ where: { tenant_id: tenantId } }),
    prisma.prDriveVideo.deleteMany({ where: { tenant_id: tenantId } }),
    prisma.prNudgeRecipient.deleteMany({ where: { tenant_id: tenantId } }),
    prisma.prNudge.deleteMany({ where: { tenant_id: tenantId } }),
    prisma.prMockComment.deleteMany({ where: { tenant_id: tenantId } }),
    prisma.prMockAnswer.deleteMany({ where: { tenant_id: tenantId } }),
    prisma.prMockSession.deleteMany({ where: { tenant_id: tenantId } }),
    prisma.prMockQuestion.deleteMany({ where: { tenant_id: tenantId } }),
    prisma.prMockInterview.deleteMany({ where: { tenant_id: tenantId } }),
    prisma.prReadiness.deleteMany({ where: { tenant_id: tenantId } }),
    prisma.prDriveRegistration.deleteMany({ where: { tenant_id: tenantId } }),
  ]) await del;
  await prisma.prDrive.deleteMany({ where: { tenant_id: tenantId } }); // cascades modules
  // prior demo question banks (questions cascade)
  await prisma.prQuestionBank.deleteMany({ where: { tenant_id: tenantId, name: { startsWith: TAG } } });
  console.log('Wiped existing drives + derived rows for the tenant.');

  // --- 3. Mirror enrolled students into local User + Student (id = SOU student id) ---
  const pw = await hashPassword('Password@123');
  const usedEmails = new Set<string>();
  for (const [sid, s] of studentCache) {
    let email = (s.email && s.email.trim()) || `demo+${sid}@sou.local`;
    if (usedEmails.has(email.toLowerCase())) email = `demo+${sid}@sou.local`;
    usedEmails.add(email.toLowerCase());
    const user = await prisma.user.upsert({
      where: { tenant_id_email: { tenant_id: tenantId, email } },
      update: { name: s.full_name ?? 'Student', is_active: true },
      create: { tenant_id: tenantId, email, password_hash: pw, role: 'student', name: s.full_name ?? 'Student', is_active: true },
    });
    const cgpa = typeof s.academicProfile?.cgpa === 'number' ? s.academicProfile!.cgpa! : null;
    await prisma.student.upsert({
      where: { id: sid },
      update: {
        tenant_id: tenantId, user_id: user.id, full_name: s.full_name ?? 'Student',
        enrollment_number: s.enrollment_number ?? sid.slice(0, 10), branch: s.branch ?? null,
        department: s.department ?? null, institute: s.institute_name ?? null, course: s.course_name ?? null,
        batch: s.batch_year ?? null, current_semester_cgpa: cgpa, verification_status: 'verified',
      },
      create: {
        id: sid, tenant_id: tenantId, user_id: user.id, full_name: s.full_name ?? 'Student',
        enrollment_number: s.enrollment_number ?? sid.slice(0, 10), email: s.email ?? null, branch: s.branch ?? null,
        department: s.department ?? null, institute: s.institute_name ?? null, course: s.course_name ?? null,
        batch: s.batch_year ?? null, current_semester_cgpa: cgpa, skills: ['Communication', 'Teamwork'],
        verification_status: 'verified',
      },
    });
  }
  console.log(`Mirrored ${studentCache.size} students locally (id = SOU id).`);

  // --- 4. Question banks + questions (per standard test type) ---
  const testTypes = await prisma.prTestType.findMany({ where: { tenant_id: tenantId } });
  const ttByLabel = new Map(testTypes.map((t) => [t.label, t] as const));
  const bankByLabel = new Map<string, string>();
  const bankSpecs: { label: string; qs: { text: string; key: string; diff: string; options: { text: string; is_correct: boolean }[] }[] }[] = [
    { label: 'Aptitude Test', qs: [
      { text: 'If 3x + 7 = 22, what is x?', key: 'numerical', diff: 'easy', options: [{ text: '3', is_correct: false }, { text: '5', is_correct: true }, { text: '7', is_correct: false }, { text: '15', is_correct: false }] },
      { text: 'A train 120m long passes a pole in 6s. Its speed is?', key: 'single_choice', diff: 'medium', options: [{ text: '72 km/h', is_correct: true }, { text: '60 km/h', is_correct: false }, { text: '20 km/h', is_correct: false }, { text: '36 km/h', is_correct: false }] },
      { text: 'Next in series: 2, 6, 12, 20, ?', key: 'single_choice', diff: 'medium', options: [{ text: '28', is_correct: false }, { text: '30', is_correct: true }, { text: '32', is_correct: false }, { text: '42', is_correct: false }] },
      { text: '25% of 240 = ?', key: 'numerical', diff: 'easy', options: [{ text: '60', is_correct: true }, { text: '48', is_correct: false }, { text: '72', is_correct: false }, { text: '50', is_correct: false }] },
      { text: 'Odd one out:', key: 'single_choice', diff: 'easy', options: [{ text: 'Square', is_correct: false }, { text: 'Circle', is_correct: true }, { text: 'Triangle', is_correct: false }, { text: 'Rectangle', is_correct: false }] },
    ] },
    { label: 'Technical Test', qs: [
      { text: 'Time complexity of binary search?', key: 'single_choice', diff: 'easy', options: [{ text: 'O(n)', is_correct: false }, { text: 'O(log n)', is_correct: true }, { text: 'O(n log n)', is_correct: false }, { text: 'O(1)', is_correct: false }] },
      { text: 'Which are valid OOP pillars? (select all)', key: 'multiple_choice', diff: 'medium', options: [{ text: 'Encapsulation', is_correct: true }, { text: 'Inheritance', is_correct: true }, { text: 'Compilation', is_correct: false }, { text: 'Polymorphism', is_correct: true }] },
      { text: 'Reverse a linked list iteratively (write the function).', key: 'coding', diff: 'hard', options: [] },
      { text: 'Write a SQL query for the 2nd highest salary.', key: 'sql', diff: 'medium', options: [] },
      { text: 'A stack is LIFO.', key: 'true_false', diff: 'easy', options: [{ text: 'True', is_correct: true }, { text: 'False', is_correct: false }] },
    ] },
    { label: 'English Proficiency Test', qs: [
      { text: 'Choose the correctly spelled word:', key: 'single_choice', diff: 'easy', options: [{ text: 'Recieve', is_correct: false }, { text: 'Receive', is_correct: true }, { text: 'Receeve', is_correct: false }, { text: 'Recive', is_correct: false }] },
      { text: 'Synonym of "diligent":', key: 'single_choice', diff: 'medium', options: [{ text: 'Lazy', is_correct: false }, { text: 'Hardworking', is_correct: true }, { text: 'Careless', is_correct: false }, { text: 'Rude', is_correct: false }] },
      { text: 'Fill in: She ___ to college every day.', key: 'fill_blank', diff: 'easy', options: [] },
    ] },
  ];
  for (const spec of bankSpecs) {
    const tt = ttByLabel.get(spec.label);
    if (!tt) continue;
    const bank = await prisma.prQuestionBank.create({ data: { tenant_id: tenantId, name: `${TAG} ${spec.label} Bank`, test_type_id: tt.id, tags: ['demo'] } });
    bankByLabel.set(spec.label, bank.id);
    await prisma.prQuestion.createMany({
      data: spec.qs.map((q, i) => ({
        tenant_id: tenantId, bank_id: bank.id, text: q.text, question_type_key: q.key, difficulty: q.diff,
        options: q.options as unknown as Prisma.InputJsonValue,
        correct: (q.options.findIndex((o) => o.is_correct) >= 0 ? q.options.findIndex((o) => o.is_correct) : Prisma.JsonNull) as Prisma.InputJsonValue,
        marks: 1, sort_order: i,
      })),
    });
  }
  console.log(`Created ${bankByLabel.size} question banks.`);

  // --- 5..8. Per-drive: modules, registrations, stage results, extras ---
  const kindFor = (label: string) => ttByLabel.get(label)?.evaluation ?? 'auto';
  // module recipe: label → { gate?, kind }
  const DRIVE_MODULES = ['Aptitude Test', 'Technical Test', 'Group Discussion', 'AI HR Interview'];
  const PRACTICE_MODULES = ['Aptitude Test', 'English Proficiency Test'];

  let driveIdx = 0;
  for (const ev of demoEvents) {
    const isPractice = driveIdx === 2; // make the 3rd (Google) a Practice drive for variety
    const moduleLabels = isPractice ? PRACTICE_MODULES : DRIVE_MODULES;

    const drive = await prisma.prDrive.create({
      data: {
        tenant_id: tenantId, name: ev.title.replace(`${TAG} `, ''), company: ev.company, company_id: ev.companyId,
        sou_event_id: ev.id, type: isPractice ? 'Practice' : 'Graded', status: 'Published',
        cgpa_min: 6, threshold: 65, eligible: ev.company, eligible_count: ev.studentIds.length,
        overall_time_on: true, overall_time_min: 120, jd_attached: true,
        jd: { company: ev.company, role: 'See posting', skills: '', eligibility: '', ctc: '', location: 'Ahmedabad', competencies: '' } as unknown as Prisma.InputJsonValue,
        modules: {
          create: moduleLabels.map((label, i) => {
            const kind = kindFor(label);
            return {
              tenant_id: tenantId, key: label, kind, enabled: true,
              is_gate: !isPractice && label === 'Aptitude Test', gate_threshold: GATE,
              num_questions: kind === 'auto' ? 20 : null, time_min: kind === 'manual' ? null : 30,
              bank_id: kind === 'auto' ? bankByLabel.get(label) ?? null : null,
              attempts: kind === 'auto' ? 1 : null,
              mix_easy: kind === 'auto' ? 40 : null, mix_medium: kind === 'auto' ? 40 : null, mix_hard: kind === 'auto' ? 20 : null,
              auto_only: kind === 'auto', sort_order: i,
            };
          }),
        },
      },
      include: { modules: { orderBy: { sort_order: 'asc' } } },
    });

    // registrations + stage results
    await prisma.prDriveRegistration.createMany({
      data: ev.studentIds.map((sid) => ({ tenant_id: tenantId, drive_id: drive.id, student_id: sid, confirmed: true })),
      skipDuplicates: true,
    });

    const stageRows: Prisma.PrStageResultCreateManyInput[] = [];
    ev.studentIds.forEach((sid, sIdx) => {
      let gateBlocked = false;
      drive.modules.forEach((m, mIdx) => {
        if (gateBlocked) {
          stageRows.push({ tenant_id: tenantId, drive_id: drive.id, student_id: sid, stage_key: m.key, status: 'notStarted', score: null });
          return;
        }
        const score = scoreOf(sIdx, mIdx);
        // a few "in progress" for realism on the last module
        const isLast = mIdx === drive.modules.length - 1;
        const inProgress = isLast && sIdx % 7 === 0;
        let status: string;
        if (inProgress) status = 'active';
        else if (m.kind === 'manual') status = 'completed';
        else status = score >= GATE ? 'passed' : 'failed';
        stageRows.push({ tenant_id: tenantId, drive_id: drive.id, student_id: sid, stage_key: m.key, status, score: inProgress ? null : score });
        if (m.is_gate && status === 'failed') gateBlocked = true; // gate drop-off
      });
    });
    await prisma.prStageResult.createMany({ data: stageRows });

    // gate overrides for 1 gate-failed student (graded drives only)
    if (!isPractice) {
      const gateKey = drive.modules.find((m) => m.is_gate)?.key;
      const failed = ev.studentIds.filter((sid, i) => scoreOf(i, drive.modules.findIndex((m) => m.key === gateKey)) < GATE);
      if (failed[0]) {
        await prisma.prGateOverride.create({ data: { tenant_id: tenantId, drive_id: drive.id, student_id: failed[0], reason: 'Strong interview; TPO approved past the aptitude gate.' } });
      }
    }

    // eligibility decisions on the top/bottom few
    const decisions: { sid: string; action: string }[] = [];
    if (ev.studentIds[0]) decisions.push({ sid: ev.studentIds[0], action: 'approved' });
    if (ev.studentIds[1]) decisions.push({ sid: ev.studentIds[1], action: 'approved' });
    if (ev.studentIds[2]) decisions.push({ sid: ev.studentIds[2], action: 'hold' });
    if (ev.studentIds[ev.studentIds.length - 1]) decisions.push({ sid: ev.studentIds[ev.studentIds.length - 1], action: 'rejected' });
    for (const d of decisions) {
      await prisma.prEligibilityDecision.create({ data: { tenant_id: tenantId, drive_id: drive.id, student_id: d.sid, action: d.action } }).catch(() => {});
    }

    // manual GD grading + GD scores for the manual module (graded drives)
    const gdMod = drive.modules.find((m) => m.kind === 'manual');
    if (gdMod) {
      for (const sid of ev.studentIds.slice(0, 4)) {
        await prisma.prGradeSubmission.create({ data: { tenant_id: tenantId, drive_id: drive.id, student_id: sid, module_key: gdMod.key, scores: { overall: scoreOf(0, sid.length) } as unknown as Prisma.InputJsonValue, done: true } }).catch(() => {});
        await prisma.prGdScore.create({ data: { tenant_id: tenantId, drive_id: drive.id, student_id: sid, scores: { Communication: 4, Content: 3, Confidence: 4, Teamwork: 3 } as unknown as Prisma.InputJsonValue, notes: 'Clear articulation; led the discussion.' } }).catch(() => {});
      }
    }

    console.log(`✓ Drive "${drive.name}" (${isPractice ? 'Practice' : 'Graded'}) — ${ev.studentIds.length} students, ${drive.modules.length} modules, ${stageRows.length} stage results`);
    driveIdx += 1;
  }

  // --- 9. Practice videos + attach to first drive ---
  const cat = await prisma.prVideoCategory.upsert({
    where: { tenant_id_name: { tenant_id: tenantId, name: `${TAG} Placement Prep` } },
    update: {}, create: { tenant_id: tenantId, name: `${TAG} Placement Prep` },
  }).catch(() => null);
  const videoData = [
    { title: 'Cracking the Aptitude Round', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', duration: '12:30' },
    { title: 'DSA Interview Patterns', url: 'https://www.youtube.com/watch?v=RBSGKlAvoiM', duration: '24:10' },
    { title: 'HR Interview — Tell Me About Yourself', url: 'https://www.youtube.com/watch?v=hikpuBReMG4', duration: '08:45' },
    { title: 'Group Discussion Do’s and Don’ts', url: 'https://www.youtube.com/watch?v=kxPpCOSBH3c', duration: '10:05' },
  ];
  const videos = [];
  for (const v of videoData) {
    const row = await prisma.prPracticeVideo.create({ data: { tenant_id: tenantId, title: `${TAG} ${v.title}`, url: v.url, duration: v.duration, source: 'youtube', category_id: cat?.id ?? null, is_active: true } });
    videos.push(row);
  }
  const firstDrive = await prisma.prDrive.findFirst({ where: { tenant_id: tenantId }, orderBy: { created_at: 'asc' } });
  if (firstDrive) {
    await prisma.prDriveVideo.createMany({ data: videos.slice(0, 2).map((v, i) => ({ tenant_id: tenantId, drive_id: firstDrive.id, video_id: v.id, clicks: 20 + i * 8, watched: 9 + i * 3, sort_order: i })), skipDuplicates: true });
  }
  console.log(`Created ${videos.length} practice videos.`);

  // --- 10. Nudges ---
  const allStudentIds = [...studentCache.keys()];
  const n1 = await prisma.prNudge.create({ data: { tenant_id: tenantId, title: 'Keep practising!', message: 'Your readiness dipped this week — complete one aptitude set today.', audience_kind: 'cohort', audience_ref: 'at_risk', audience_label: 'At-risk students', recipient_count: Math.min(6, allStudentIds.length) } });
  await prisma.prNudgeRecipient.createMany({ data: allStudentIds.slice(0, 6).map((sid) => ({ tenant_id: tenantId, nudge_id: n1.id, student_id: sid })), skipDuplicates: true });
  if (firstDrive) {
    const n2 = await prisma.prNudge.create({ data: { tenant_id: tenantId, title: 'Drive reminder', message: 'Your TechCorp drive opens tomorrow — revise DSA and SQL.', audience_kind: 'drive', audience_ref: firstDrive.sou_event_id ?? '', audience_label: firstDrive.name, recipient_count: Math.min(8, allStudentIds.length) } });
    await prisma.prNudgeRecipient.createMany({ data: allStudentIds.slice(0, 8).map((sid) => ({ tenant_id: tenantId, nudge_id: n2.id, student_id: sid })), skipDuplicates: true });
  }
  console.log('Created 2 nudges.');

  // --- 11. Mock interview (drive-linked) + sessions ---
  if (firstDrive) {
    const mock = await prisma.prMockInterview.create({
      data: {
        tenant_id: tenantId, name: `${TAG} HR Mock Interview`, drive_id: firstDrive.id, module_key: 'AI HR Interview',
        time_limit_sec: 120, status: 'Published',
        questions: { create: [
          { tenant_id: tenantId, prompt: 'Tell me about yourself.', sort_order: 0 },
          { tenant_id: tenantId, prompt: 'Why do you want to join this company?', sort_order: 1 },
          { tenant_id: tenantId, prompt: 'Describe a challenge you overcame.', sort_order: 2 },
        ] },
      },
      include: { questions: true },
    });
    for (const sid of allStudentIds.slice(0, 2)) {
      const session = await prisma.prMockSession.create({ data: { tenant_id: tenantId, interview_id: mock.id, student_id: sid, status: 'reviewed', submitted_at: new Date(), reviewed_at: new Date(), reviewed_by_name: 'TPO Admin', overall_score: 72 } }).catch(() => null);
      if (session) {
        for (const q of mock.questions) {
          await prisma.prMockAnswer.create({ data: { tenant_id: tenantId, session_id: session.id, question_id: q.id, media_kind: 'video', duration_sec: 45 } }).catch(() => {});
        }
        await prisma.prMockComment.create({ data: { tenant_id: tenantId, session_id: session.id, body: 'Good structure; work on concise closing.', author_name: 'TPO Admin' } }).catch(() => {});
      }
    }
    console.log('Created 1 mock interview with 2 reviewed sessions.');
  }

  // --- 12. Recompute readiness for all mirrored students ---
  await ensureTenantReadiness(tenantId);
  const rc = await prisma.prReadiness.count({ where: { tenant_id: tenantId } });
  console.log(`Readiness recomputed: ${rc} student rows.`);

  console.log('\n✅ PlaceReady demo seed complete.');
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(() => prisma.$disconnect());
