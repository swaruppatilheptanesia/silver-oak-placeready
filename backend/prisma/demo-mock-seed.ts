/**
 * PlaceReady demo data — mock interviews with real (synthesised) recordings for admin review.
 *
 * Creates 3 "[MOCKDEMO]" mock interviews (2 drive-linked, 1 standalone) with sessions in a mix of
 * submitted (awaiting review) / reviewed / in_progress, and a spoken audio answer per question,
 * generated with the macOS `say` + `afconvert` tools (so this script is macOS-only).
 *
 * Idempotent: a re-run deletes ONLY the "[MOCKDEMO]" interviews (cascade → questions, sessions,
 * answers, comments) and the `mockdemo-*` media files, then recreates them. The main demo-seed's
 * "[PRDEMO]" mock and every other row are untouched.
 *
 * Run:  cd placeready/backend && npx tsx prisma/demo-mock-seed.ts
 */
import { PrismaClient } from '@prisma/client';
import { execFileSync } from 'child_process';
import { randomUUID } from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { env } from '../src/config/env';

const prisma = new PrismaClient();
const TAG = '[MOCKDEMO]';
const FILE_PREFIX = 'mockdemo-';
const VOICES = ['Aman', 'Samantha', 'Rishi', 'Daniel', 'Tara', 'Karen'];

type Quality = 'strong' | 'average' | 'weak';
// One scripted answer per quality tier — the tier drives the score a reviewed session gets.
type Q = { prompt: string; answers: Record<Quality, string> };
type MockDef = { name: string; driveName: string | null; questions: Q[] };

const MOCKS: MockDef[] = [
  {
    name: `${TAG} HR Mock Interview`,
    driveName: 'InnovateSoft Full-Stack Drive',
    questions: [
      {
        prompt: 'Tell me about yourself.',
        answers: {
          strong: "Sure. I'm a final year computer engineering student. Over the last two years I've focused on full stack development, mainly React and Node. During my internship at a fintech startup I built a dashboard that cut report generation time by about forty percent. Outside academics I lead our college coding club, where I organise weekly practice contests. I'm now looking for a role where I can grow as a product engineer.",
          average: "Hello, my name is as you can see on my resume. I am studying engineering, I like coding and I have done some projects in web development. I also did an internship last summer. My hobbies are cricket and reading. I think I am a hard working person.",
          weak: "Um, okay. So, I am a student. I am from Ahmedabad. I like, uh, computers. I have done some projects. Yeah, that's it I think.",
        },
      },
      {
        prompt: 'Why do you want to join our company?',
        answers: {
          strong: "I've followed your work on developer tooling, especially the open source libraries your team maintains. I like that engineers here own features end to end, from design to deployment. My internship experience with React and Node lines up well with your stack, and I'd value the mentorship your graduate program offers.",
          average: "Your company is a good company with good growth. I want to learn new technologies and I think this company will give me good opportunities to learn and grow my career.",
          weak: "Because it is a good company and the package is good. Also my friends told me about it.",
        },
      },
      {
        prompt: 'What are your strengths and weaknesses?',
        answers: {
          strong: "My main strength is breaking big problems into small, testable steps. That helped me ship my capstone project two weeks early. A weakness I'm working on is public speaking. I used to avoid presenting, so I volunteered to run our club's workshops, and I've done six sessions this semester.",
          average: "My strength is that I am hard working and a quick learner. My weakness is that I sometimes take too much stress, but I am trying to improve it.",
          weak: "Strength is, uh, I am good at coding. Weakness, I don't have any major weakness actually.",
        },
      },
      {
        prompt: 'Where do you see yourself in five years?',
        answers: {
          strong: "In five years I'd like to be a senior engineer who can own a product area, mentor juniors, and make solid architecture decisions. I also want to deepen my knowledge of distributed systems, possibly through a certification alongside work.",
          average: "I see myself in a good position in this company, maybe as a team lead, and with more knowledge of technologies.",
          weak: "I am not sure. Maybe I will do MBA, or maybe a job. Let's see.",
        },
      },
    ],
  },
  {
    name: `${TAG} Technical Mock Interview`,
    driveName: 'Google STEP Internship Drive',
    questions: [
      {
        prompt: 'Explain the four pillars of object oriented programming with an example.',
        answers: {
          strong: "The four pillars are encapsulation, abstraction, inheritance and polymorphism. Take a payments system. A Payment class encapsulates its amount and status behind methods. Callers only see an abstract pay method. Card payment and UPI payment inherit from Payment, and polymorphism lets the checkout call pay on any of them without knowing the concrete type.",
          average: "OOP has four pillars, encapsulation, inheritance, polymorphism and abstraction. Inheritance means a child class gets properties of the parent class. Polymorphism means many forms, like method overloading.",
          weak: "OOP is object oriented programming. It has classes and objects. Uh, inheritance is one of them. I don't remember the other ones exactly.",
        },
      },
      {
        prompt: 'Walk me through a project you built and the hardest problem you solved.',
        answers: {
          strong: "I built a real time attendance app using Flutter and Firebase. The hardest problem was duplicate check ins when the network flickered. I fixed it by making the check in idempotent with a client generated request ID and a server side uniqueness rule, which brought duplicates to zero.",
          average: "I made an e-commerce website in MERN stack. It had login, cart and payment. The hardest part was the payment integration, but I watched tutorials and completed it.",
          weak: "I made a library management system in Java. It was a group project. I did the front end mostly.",
        },
      },
      {
        prompt: 'What is the difference between REST and GraphQL?',
        answers: {
          strong: "REST exposes multiple endpoints, one per resource, and the server decides the response shape. GraphQL exposes a single endpoint where the client asks for exactly the fields it needs, which avoids over fetching. The trade off is that GraphQL makes caching and rate limiting harder, so REST is often simpler for public APIs.",
          average: "REST uses different URLs and HTTP methods like GET and POST. GraphQL uses one URL and queries. GraphQL is newer and more flexible.",
          weak: "Both are used for APIs. GraphQL is by Facebook I think. I have mostly used REST.",
        },
      },
      {
        prompt: 'How do you debug a bug that only happens in production?',
        answers: {
          strong: "First I'd check logs, metrics and error tracking around the time it happened to narrow down the request path. Then I'd try to reproduce it with production-like data in staging. If that fails I'd add targeted logging behind a flag, ship it, and once I've found the cause, add a regression test.",
          average: "I will check the logs and try to reproduce the bug locally. Then I will fix it and deploy again.",
          weak: "I will ask my senior, or check on Stack Overflow.",
        },
      },
    ],
  },
  {
    name: `${TAG} Communication Practice`,
    driveName: null,
    questions: [
      {
        prompt: 'Describe a time you worked in a team that disagreed. What did you do?',
        answers: {
          strong: "In our capstone, two teammates disagreed on using a SQL or a NoSQL database. I set up a short meeting where each wrote down their requirements, and we scored both options against them. SQL won on our reporting needs, and because the decision was transparent, nobody felt overruled.",
          average: "In a college project my team had different opinions. We discussed it and finally agreed on one idea. Teamwork is important.",
          weak: "We had some fights in the group, but then the teacher told us what to do.",
        },
      },
      {
        prompt: 'Explain a technical concept of your choice to a non-technical person.',
        answers: {
          strong: "Think of the cloud like electricity from the grid. Instead of running your own generator at home, you plug in and pay for what you use. Companies do the same with computing power. They rent servers from providers like AWS instead of buying and maintaining their own.",
          average: "An API is like a waiter in a restaurant. You give the order to the waiter and he brings the food from the kitchen.",
          weak: "Machine learning is when computers learn things. Like, they use data and algorithms to learn.",
        },
      },
      {
        prompt: 'Tell me about a mistake you made and what you learned.',
        answers: {
          strong: "During my internship I pushed a config change without testing it on staging and it broke the login page for ten minutes. I owned it immediately, rolled it back, and then proposed a pre-deploy checklist that the team still uses. I learned that speed without verification costs more time later.",
          average: "Once I submitted an assignment late because I did not manage time properly. I learned to plan my work in advance.",
          weak: "I don't really remember any big mistake.",
        },
      },
    ],
  },
];

const REVIEW_COMMENTS: Record<Quality, string[]> = {
  strong: ['Clear structure and a concrete example — well done.', 'Confident delivery; quantified impact nicely.'],
  average: ['Decent answer but generic — add a specific example.', 'Good start; work on a stronger closing line.'],
  weak: ['Too short — use the STAR format (Situation, Task, Action, Result).', 'Sounded unsure; prepare this one in advance.'],
};
const SESSION_COMMENT: Record<Quality, string> = {
  strong: 'Overall a polished performance. Ready for the real round.',
  average: 'Reasonable effort. Practise specific examples and pacing.',
  weak: 'Needs significant preparation. Book a practice session with the placement cell.',
};
const SCORE_RANGE: Record<Quality, [number, number]> = { strong: [78, 88], average: [62, 72], weak: [48, 58] };

const daysAgo = (d: number, h = 0) => new Date(Date.now() - d * 86_400_000 - h * 3_600_000);
const randInt = (lo: number, hi: number) => lo + Math.floor(Math.random() * (hi - lo + 1));

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mockdemo-'));

/** Speak `text` with `voice` into `<mediaDir>/mockdemo-<uuid>.m4a`; returns { file, durationSec }. */
function synthesize(text: string, voice: string): { file: string; durationSec: number } {
  const id = randomUUID();
  const aiff = path.join(tmpDir, `${id}.aiff`);
  const file = `${FILE_PREFIX}${id}.m4a`;
  const out = path.join(env.mediaDir, file);
  execFileSync('say', ['-v', voice, '-r', '175', '-o', aiff, text]);
  execFileSync('afconvert', ['-f', 'm4af', '-d', 'aac', aiff, out]);
  fs.rmSync(aiff, { force: true });
  const info = execFileSync('afinfo', [out]).toString();
  const m = info.match(/estimated duration:\s*([\d.]+)/);
  return { file, durationSec: m ? Math.max(1, Math.round(Number(m[1]))) : 30 };
}

async function main() {
  const tenant = await prisma.tenant.findFirst({ where: { slug: 'silver-oak-university' } });
  if (!tenant) throw new Error('PlaceReady tenant "silver-oak-university" not found — run prisma/seed.ts first.');
  const tenantId = tenant.id;

  // --- Clean up previous run ---
  const removed = await prisma.prMockInterview.deleteMany({ where: { tenant_id: tenantId, name: { startsWith: TAG } } });
  fs.mkdirSync(env.mediaDir, { recursive: true });
  let removedFiles = 0;
  for (const f of fs.readdirSync(env.mediaDir)) {
    if (f.startsWith(FILE_PREFIX)) { fs.rmSync(path.join(env.mediaDir, f), { force: true }); removedFiles++; }
  }
  console.log(`Removed ${removed.count} previous ${TAG} interviews and ${removedFiles} media files.`);

  // Fallback cohort for the standalone interview = first 8 students of the first linked drive.
  let fallbackStudents: string[] = [];
  let totals = { sessions: 0, answers: 0, submitted: 0, reviewed: 0, in_progress: 0 };

  for (const def of MOCKS) {
    let driveId: string | null = null;
    let studentIds: string[];
    if (def.driveName) {
      const drive = await prisma.prDrive.findFirst({ where: { tenant_id: tenantId, name: def.driveName } });
      if (!drive) { console.warn(`Drive "${def.driveName}" not found — skipping ${def.name}.`); continue; }
      driveId = drive.id;
      const regs = await prisma.prDriveRegistration.findMany({
        where: { tenant_id: tenantId, drive_id: drive.id, excluded: false },
        select: { student_id: true },
        orderBy: { created_at: 'asc' },
      });
      studentIds = regs.map((r) => r.student_id);
      if (fallbackStudents.length === 0) fallbackStudents = studentIds.slice(0, 8);
    } else {
      studentIds = fallbackStudents;
    }
    if (studentIds.length === 0) { console.warn(`No students for ${def.name} — skipping.`); continue; }

    const mock = await prisma.prMockInterview.create({
      data: {
        tenant_id: tenantId,
        name: def.name,
        drive_id: driveId,
        module_key: 'Mock Interview',
        time_limit_sec: 120,
        status: 'Published',
        questions: { create: def.questions.map((q, i) => ({ tenant_id: tenantId, prompt: q.prompt, sort_order: i })) },
      },
      include: { questions: { orderBy: { sort_order: 'asc' } } },
    });

    for (const [idx, studentId] of studentIds.entries()) {
      // Status mix: ~60% submitted, ~25% reviewed, ~15% in progress.
      const slot = idx % 7;
      const status = slot === 6 ? 'in_progress' : slot === 2 || slot === 5 ? 'reviewed' : 'submitted';
      const quality: Quality = (['strong', 'average', 'weak'] as const)[idx % 3];
      const voice = VOICES[idx % VOICES.length];
      const startedDaysAgo = randInt(2, 10);
      const submittedAt = status === 'in_progress' ? null : daysAgo(startedDaysAgo - 1, randInt(0, 12));
      const reviewedAt = status === 'reviewed' ? daysAgo(Math.max(0, startedDaysAgo - 2), randInt(0, 6)) : null;
      const [lo, hi] = SCORE_RANGE[quality];

      const session = await prisma.prMockSession.create({
        data: {
          tenant_id: tenantId,
          interview_id: mock.id,
          student_id: studentId,
          status,
          started_at: daysAgo(startedDaysAgo),
          submitted_at: submittedAt,
          reviewed_at: reviewedAt,
          reviewed_by_name: status === 'reviewed' ? 'TPO Admin' : null,
          overall_score: status === 'reviewed' ? randInt(lo, hi) : null,
        },
      });

      const answered = status === 'in_progress' ? mock.questions.slice(0, Math.max(1, Math.floor(mock.questions.length / 2))) : mock.questions;
      const answerIds: string[] = [];
      for (const q of answered) {
        const script = def.questions[q.sort_order].answers[quality];
        const { file, durationSec } = synthesize(script, voice);
        const a = await prisma.prMockAnswer.create({
          data: {
            tenant_id: tenantId,
            session_id: session.id,
            question_id: q.id,
            media_url: `/api/pr/media/${file}`,
            media_kind: 'audio',
            duration_sec: durationSec,
            created_at: submittedAt ?? daysAgo(startedDaysAgo),
          },
        });
        answerIds.push(a.id);
        totals.answers++;
      }

      if (status === 'reviewed') {
        const comments = REVIEW_COMMENTS[quality];
        for (const [i, body] of comments.entries()) {
          if (!answerIds[i]) break;
          await prisma.prMockComment.create({ data: { tenant_id: tenantId, session_id: session.id, answer_id: answerIds[i], body, author_name: 'TPO Admin', created_at: reviewedAt! } });
        }
        await prisma.prMockComment.create({ data: { tenant_id: tenantId, session_id: session.id, body: SESSION_COMMENT[quality], author_name: 'TPO Admin', created_at: reviewedAt! } });
      }

      totals.sessions++;
      totals[status as 'submitted' | 'reviewed' | 'in_progress']++;
    }
    console.log(`Created ${def.name} (${mock.questions.length} questions, ${studentIds.length} sessions).`);
  }

  fs.rmSync(tmpDir, { recursive: true, force: true });
  console.log(
    `Done: ${totals.sessions} sessions (${totals.submitted} awaiting review, ${totals.reviewed} reviewed, ${totals.in_progress} in progress), ${totals.answers} recorded answers.`,
  );
  console.log('Note: reviewed demo sessions do not write stage results — review a submitted one in the console to feed readiness.');
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
