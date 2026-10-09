/**
 * PlaceReady TPO Drives — ISOLATED fixtures for the drive builder + drive-detail
 * surfaces (JD authoring, audience flow, video library/analytics, per-stage student
 * matrix, grading workspace). Mirrors the prototype's buildTpoView() demo dataset.
 *
 * This file is additive on top of src/mock/fixtures.ts (which it reads, never mutates).
 * Everything here is in-memory demo data — this domain is NOT wired to a live backend.
 */

import { MOCK_STUDENTS, type MockDrive, type MockStudent } from "@/mock/fixtures";

/* ------------------------------------------------------------------ *
 * Deterministic hashing (stable across renders, no fixtures coupling) *
 * ------------------------------------------------------------------ */
function hashStr(str: string): number {
  let h = 0;
  for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) | 0;
  return Math.abs(h);
}

/* ------------------------------------------------------------------ *
 * JD authoring — mock AI extraction + per-field confidence            *
 * ------------------------------------------------------------------ */
export type JdConfidence = "High" | "Medium" | "Low";

export interface JdFieldDef {
  key: string;
  label: string;
}

/** Field order for both the extract-review panel and the manual form. */
export const JD_FIELD_DEFS: JdFieldDef[] = [
  { key: "company", label: "Company" },
  { key: "role", label: "Role title" },
  { key: "skills", label: "Key skills" },
  { key: "eligibility", label: "Eligibility" },
  { key: "ctc", label: "CTC band" },
  { key: "location", label: "Location" },
  { key: "competencies", label: "Key competencies" },
];

/** Per-field extraction confidence the mock AI reports. */
export const JD_CONFIDENCE: Record<string, JdConfidence> = {
  company: "High",
  role: "High",
  skills: "High",
  eligibility: "Medium",
  ctc: "Medium",
  location: "High",
  competencies: "Medium",
};

export type JdFields = Record<string, string>;

export const EMPTY_JD_FIELDS: JdFields = {
  company: "",
  role: "",
  skills: "",
  eligibility: "",
  ctc: "",
  location: "",
  competencies: "",
};

/**
 * Mock AI extraction result. Company is seeded from the linked campus drive so the
 * JD "derives" from it, matching the prototype's `parsedJd()` shape.
 */
export function parsedJdFor(company: string): JdFields {
  return {
    company: company || "Accenture",
    role: "Associate Software Engineer",
    skills: "Java, SQL, OOP, REST APIs, Cloud fundamentals",
    eligibility: "B.Tech CSE/IT · 60%+ aggregate · No active backlogs",
    ctc: "₹4.5–6.5 LPA",
    location: "Pune / Bengaluru · Hybrid",
    competencies: "Problem solving, Communication, Ownership",
  };
}

/** Overall extraction confidence badge shown on the review panel. */
export const JD_EXTRACT_CONFIDENCE = 94;

/** A sample JD blob students/TPO can paste to try the extractor. */
export const SAMPLE_JD_TEXT = `Associate Software Engineer — Accenture (2026 batch)

We are hiring B.Tech CSE/IT graduates (2026) with 60%+ aggregate and no active
backlogs. You will build and maintain enterprise applications using Java, SQL and
REST APIs with exposure to cloud fundamentals.

CTC: ₹4.5–6.5 LPA. Locations: Pune / Bengaluru (hybrid).
We value problem solving, communication and ownership.`;

/* ------------------------------------------------------------------ *
 * Campus-drive → company derivation (company is NOT free-typed)       *
 * ------------------------------------------------------------------ */
export const CAMPUS_COMPANY: Record<string, string> = {
  "cd-accenture": "Accenture",
  "cd-tcs": "TCS",
  "cd-goldman": "Goldman Sachs",
};

/** Derive the company for a campus drive from its id, falling back to its label. */
export function companyForCampus(id: string, label?: string): string {
  if (CAMPUS_COMPANY[id]) return CAMPUS_COMPANY[id];
  if (!label) return "";
  // strip a trailing year + common programme words
  return label.replace(/\b(19|20)\d{2}\b/g, "").replace(/\b(ASE|Digital|Analyst|SP)\b/g, "").trim();
}

/* ------------------------------------------------------------------ *
 * Audience — eligible-student resolution from an eligibility string    *
 * ------------------------------------------------------------------ */
/**
 * Resolve the eligible cohort for a drive from its `eligible` string + min CGPA.
 * Mirrors the prototype's `fetchedAll` filter over the in-scope students.
 */
export function resolveEligibleStudents(
  eligible: string,
  cgpaMin: number,
  students: MockStudent[] = MOCK_STUDENTS,
): MockStudent[] {
  const elig = (eligible || "All").toLowerCase();
  const streamHints: string[] = [];
  if (elig.includes("cse")) streamHints.push("CSE");
  if (elig.includes("it")) streamHints.push("IT");
  if (elig.includes("ece")) streamHints.push("ECE");
  const all = elig.includes("all");
  return students.filter((st) => {
    if (!isNaN(cgpaMin) && cgpaMin > 0 && st.cgpa < cgpaMin) return false;
    if (all || streamHints.length === 0) return true;
    return streamHints.includes(st.stream);
  });
}

/** 5-step audience-flow pill labels (prototype `audFlowSteps`). */
export const AUDIENCE_FLOW_STEPS = [
  "Select campus drive",
  "Fetch target audience",
  "Review student list",
  "Exclude if required",
  "Confirm & assign",
];

/* ------------------------------------------------------------------ *
 * Video library — categories, sub-categories, videos (Step 3 picker)  *
 * ------------------------------------------------------------------ */
export interface VideoSub {
  id: string;
  name: string;
}
export interface VideoCat {
  id: string;
  name: string;
  subs: VideoSub[];
}
export interface LibVideo {
  id: string;
  title: string;
  src: string;
  dur: string;
  cat: string;
  sub: string;
  note: string;
}

export const VIDEO_CATEGORIES: VideoCat[] = [
  {
    id: "cat-tech",
    name: "Technical Videos",
    subs: [
      { id: "sub-java", name: "Java Videos" },
      { id: "sub-mern", name: "MERN Stack Videos" },
      { id: "sub-py", name: "Python Videos" },
      { id: "sub-toth", name: "Other Technical Topics" },
    ],
  },
  {
    id: "cat-apt",
    name: "Aptitude Videos",
    subs: [
      { id: "sub-lr", name: "Logical Reasoning" },
      { id: "sub-qa", name: "Quantitative Aptitude" },
      { id: "sub-va", name: "Verbal Ability" },
      { id: "sub-aoth", name: "Other Aptitude Topics" },
    ],
  },
  {
    id: "cat-interview",
    name: "Interview Videos",
    subs: [
      { id: "sub-hr", name: "HR & Behavioural" },
      { id: "sub-gd", name: "Group Discussion" },
    ],
  },
];

export const VIDEO_LIBRARY: LibVideo[] = [
  { id: "vid-1", title: "Java Collections — complete walkthrough", src: "YouTube", dur: "41:12", cat: "cat-tech", sub: "sub-java", note: "Covers List, Set, Map and iteration order." },
  { id: "vid-2", title: "OOP in Java for placement interviews", src: "YouTube", dur: "28:05", cat: "cat-tech", sub: "sub-java", note: "Inheritance, polymorphism, abstraction with viva-style questions." },
  { id: "vid-3", title: "MERN stack project structure explained", src: "YouTube", dur: "52:40", cat: "cat-tech", sub: "sub-mern", note: "Folder layout, API wiring and deployment basics." },
  { id: "vid-4", title: "Python for coding rounds — crash course", src: "YouTube", dur: "1:04:20", cat: "cat-tech", sub: "sub-py", note: "Idioms that save time under a timer." },
  { id: "vid-5", title: "Blood relations and seating arrangement", src: "YouTube", dur: "34:18", cat: "cat-apt", sub: "sub-lr", note: "Standard TCS and Infosys reasoning patterns." },
  { id: "vid-6", title: "Time, speed and distance shortcuts", src: "YouTube", dur: "26:55", cat: "cat-apt", sub: "sub-qa", note: "Ratio method for the most common question shapes." },
  { id: "vid-7", title: "Percentages and profit-loss in 30 minutes", src: "YouTube", dur: "30:02", cat: "cat-apt", sub: "sub-qa", note: "Aptitude cut-off essentials." },
  { id: "vid-8", title: "Reading comprehension — elimination technique", src: "YouTube", dur: "22:47", cat: "cat-apt", sub: "sub-va", note: "How to read the passage once and answer fast." },
  { id: "vid-9", title: "STAR method for HR interview rounds", src: "YouTube", dur: "18:33", cat: "cat-interview", sub: "sub-hr", note: "Structure behavioural answers with impact." },
  { id: "vid-10", title: "Group discussion — how to enter and lead", src: "YouTube", dur: "24:09", cat: "cat-interview", sub: "sub-gd", note: "Framing, turn-taking and closing a GD." },
];

export function videoCatName(catId: string): string {
  return VIDEO_CATEGORIES.find((c) => c.id === catId)?.name ?? "";
}
export function videoSubName(catId: string, subId: string): string {
  const c = VIDEO_CATEGORIES.find((x) => x.id === catId);
  return c?.subs.find((x) => x.id === subId)?.name ?? "";
}

/* ------------------------------------------------------------------ *
 * Video analytics — per-video engagement + per-drive attachments      *
 * ------------------------------------------------------------------ */
export interface VideoStat {
  clicks: number;
  watched: number;
}

/** Deterministic per-video engagement stats. */
export function videoStat(id: string): VideoStat {
  const h = hashStr(id);
  const clicks = 60 + (h % 110);
  const watched = 30 + (hashStr(id + "w") % Math.max(1, clicks - 20));
  return { clicks, watched };
}

/** Videos attached to each drive (Videos tab analytics + prefilled builder). */
export const DRIVE_ATTACHED_VIDEOS: Record<string, string[]> = {
  "drv-tcs": ["vid-1", "vid-2", "vid-5", "vid-9"],
  "drv-infosys": ["vid-4", "vid-6", "vid-10"],
  "drv-mock-apt": ["vid-5", "vid-6", "vid-7", "vid-8"],
};

/* ------------------------------------------------------------------ *
 * Drive-detail: per-stage student progress matrix                     *
 * ------------------------------------------------------------------ */
export type StageCellState = "passed" | "active" | "dropped" | "locked";
export type MatrixBucket = "cleared" | "inprogress" | "dropped" | "notstarted";

export interface StageCell {
  stage: string;
  state: StageCellState;
  label: string;
}
export interface MatrixRow {
  id: string;
  name: string;
  roll: string;
  cohort: string;
  readiness: number;
  depth: number;
  bucket: MatrixBucket;
  cells: StageCell[];
  cleared: string;
  statusLabel: string;
  granted: boolean;
  grantReason: string;
}

const CELL_META: Record<StageCellState, string> = {
  passed: "Cleared",
  active: "In progress",
  dropped: "Dropped off",
  locked: "Not started",
};

/**
 * Build the per-stage matrix rows for a drive over a student pool.
 * `grants` maps studentId → override reason (a granted student advances one stage
 * and can never be shown as dropped). Deterministic on drive id + student index.
 */
export function buildStudentMatrix(
  drive: MockDrive,
  pool: MockStudent[],
  grants: Record<string, string> = {},
): MatrixRow[] {
  const stages = drive.stages;
  const n = stages.length;
  const seed = hashStr(drive.id);
  return pool.map((st, i) => {
    const rd = st.readiness;
    const k = i + seed;
    const notStarted = k % 7 === 2;
    let depth = notStarted ? 0 : Math.max(1, Math.min(n, Math.round(n * (rd / 100)) + ((k % 3) - 1)));
    let dropped = !notStarted && depth > 0 && depth < n && k % 4 === 1;
    const grant = grants[st.id];
    if (grant) {
      dropped = false;
      depth = Math.min(n, depth + 1);
    }
    const cells: StageCell[] = stages.map((sg, si) => {
      const state: StageCellState =
        si < depth ? "passed" : si === depth && depth > 0 ? (dropped ? "dropped" : "active") : "locked";
      return { stage: sg, state, label: CELL_META[state] };
    });
    const bucket: MatrixBucket =
      depth >= n ? "cleared" : dropped ? "dropped" : depth === 0 ? "notstarted" : "inprogress";
    const atStage = stages[Math.min(depth, n - 1)];
    const statusLabel =
      bucket === "cleared"
        ? "Cleared all stages"
        : bucket === "dropped"
          ? `Dropped at ${atStage}`
          : bucket === "notstarted"
            ? "Registered · not started"
            : `At ${atStage}`;
    return {
      id: st.id,
      name: st.name,
      roll: st.roll,
      cohort: `${st.stream} · Batch ${st.batch} · CGPA ${st.cgpa}`,
      readiness: rd,
      depth,
      bucket,
      cells,
      cleared: `${depth}/${n}`,
      statusLabel,
      granted: !!grant,
      grantReason: grant ? `Gate override · ${grant}` : "",
    };
  });
}

/* ------------------------------------------------------------------ *
 * Grading workspace — question set + per-student test submissions     *
 * ------------------------------------------------------------------ */
export interface GradingQuestion {
  id: string;
  q: string;
  type: string;
  max: number;
  scenario?: string;
  ref: string;
  answer: string;
}
export interface GradingTest {
  module: string;
  qs: GradingQuestion[];
  /** Pre-graded scores (already submitted by a faculty coordinator), else null. */
  pre: Record<string, number> | null;
}
export interface GradingStudent {
  id: string;
  name: string;
  roll: string;
  cohort: string;
  cand: string;
  tests: GradingTest[];
}

interface QDef {
  id: string;
  pref: string[];
  q: string;
  type: string;
  max: number;
  scenario?: string;
  ref: string;
  answers: string[];
}

const GRADING_Q: QDef[] = [
  {
    id: "q1",
    pref: ["Technical"],
    q: "What is polymorphism?",
    type: "Short answer",
    max: 4,
    ref: "The ability of one interface to take many forms. Compile-time polymorphism uses method overloading; runtime polymorphism uses overriding, e.g. a Shape reference calling draw() on a Circle or a Square.",
    answers: [
      "Polymorphism means one thing having many forms. In Java we do it with method overloading (same name, different parameters) and overriding (child class changes the parent method). Example: Animal a = new Dog(); a.sound() prints bark.",
      "It is when a class has many methods with the same name.",
      "Polymorphism lets objects of different classes be used through a common parent type. Runtime polymorphism is done using method overriding.",
    ],
  },
  {
    id: "q2",
    pref: ["Technical"],
    q: "What is the difference between a process and a thread?",
    type: "Short answer",
    max: 4,
    ref: "A process is an independent program with its own memory space; threads run inside a process and share its memory, so they are lighter to create and switch but need synchronisation.",
    answers: [
      "A process has its own memory. Threads are inside a process and share memory, so switching threads is faster but you need locks to avoid race conditions.",
      "Process is a big program and thread is a small program.",
      "Threads share the heap of the process they belong to. Processes are isolated from each other.",
    ],
  },
  {
    id: "q3",
    pref: ["Technical"],
    q: "Explain object-oriented programming with examples.",
    type: "Long answer",
    max: 10,
    ref: "Covers encapsulation, inheritance, polymorphism and abstraction, each with a short example, and explains why OOP helps with reuse and maintainability.",
    answers: [
      "OOP organises code around objects that hold data and behaviour.\n\nEncapsulation: a BankAccount keeps balance private and exposes deposit() and withdraw().\nInheritance: SavingsAccount extends BankAccount and adds interest.\nPolymorphism: an Account list can call calculateFee() and each type answers differently.\nAbstraction: callers use the Account interface without knowing how fees are stored.",
      "OOP is programming with classes and objects. A class is a blueprint and an object is an instance. For example Car is a class and myCar is an object. Inheritance means one class can get properties of another class like ElectricCar from Car.",
    ],
  },
  {
    id: "q4",
    pref: ["Aptitude", "HR"],
    q: "Analyse the case and recommend a course of action.",
    type: "Case study",
    max: 8,
    scenario:
      "A mid-size retailer's online orders fell 18% in the month after a checkout redesign. Support tickets mention the new OTP step failing on some phones.",
    ref: "Links the drop to the redesign, proposes checking funnel analytics by device, a short-term fallback or rollback, and measuring recovery with an A/B test.",
    answers: [
      "The drop lines up with the redesign, so the OTP step is the likely cause. I would check analytics to see where users abandon checkout and which devices fail. Short term, roll back to the old flow or add email OTP as a fallback. Then A/B test the fix and track conversion weekly.",
      "Sales are down so the company should run discounts and advertise more on social media to bring customers back.",
    ],
  },
  {
    id: "q5",
    pref: ["Aptitude", "HR"],
    q: "Two members of your project team disagree on the tech stack and the deadline is a week away. How will you handle it?",
    type: "Scenario",
    max: 6,
    ref: "Hears both sides, agrees on decision criteria (deadline, team familiarity, risk), makes or escalates a clear call, and keeps work moving.",
    answers: [
      "I would meet both of them together and ask each to explain their choice in five minutes. Then we compare on what matters this week: who already knows the stack and what is riskier to ship. I would pick the safer option and note the other idea for the next release.",
      "I will tell them to stop arguing and use whatever the senior member says.",
    ],
  },
];

/**
 * Build grading data for a drive: map each question to a matching manual/graded
 * stage, then produce per-student test submissions. Some are pre-graded (locked)
 * to exercise the "reopen / edit scores" flow. Mirrors the prototype `grData()`.
 */
export function buildGradingData(drive: MockDrive, pool: MockStudent[]): GradingStudent[] {
  const stages = drive.stages || [];
  const pick = (prefs: string[]): string => {
    for (const p of prefs) {
      const f = stages.find((x) => x.indexOf(p) > -1);
      if (f) return f;
    }
    return stages.find((x) => x !== "Training") || "Test";
  };
  const mods: { module: string; qs: QDef[] }[] = [];
  GRADING_Q.forEach((q) => {
    const m = pick(q.pref);
    let g = mods.find((x) => x.module === m);
    if (!g) {
      g = { module: m, qs: [] };
      mods.push(g);
    }
    g.qs.push(q);
  });
  return pool.slice(0, 10).map((st, si) => ({
    id: st.id,
    name: st.name,
    roll: st.roll,
    cohort: [st.college, st.stream].filter(Boolean).join(" · "),
    cand: String(4100 + (si + 1) * 37).slice(-4),
    tests: mods.map((g, gi) => {
      const qs: GradingQuestion[] = g.qs.map((q, qi) => ({
        id: q.id,
        q: q.q,
        type: q.type,
        max: q.max,
        scenario: q.scenario,
        ref: q.ref,
        answer: q.answers[(si + qi) % q.answers.length],
      }));
      let pre: Record<string, number> | null = null;
      if (si === 0 || (si === 1 && gi === 0)) {
        pre = {};
        qs.forEach((q, qi) => {
          pre![q.id] = Math.max(1, q.max - ((si + qi) % 3));
        });
      }
      return { module: g.module, qs, pre };
    }),
  }));
}
