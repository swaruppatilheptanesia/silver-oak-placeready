/**
 * PlaceReady front-end FIXTURES — mirrors the prototype's buildData() demo dataset.
 * Used to render every design-first screen exactly, with no backend dependency.
 * Swapped domain-by-domain to real API as backend phases land. Isolated under src/mock/.
 */

export type ReadinessStatus = "On track" | "Needs work" | "At risk";

export interface MockStudent {
  id: string;
  name: string;
  roll: string;
  college: string;
  stream: string;
  batch: string;
  email: string;
  cgpa: number;
  readiness: number;
  status: ReadinessStatus;
  target: string;
  activeDrive: string | null;
  stages: { training: number; aptitude: number; technical: number; psychometric: number; voice: number };
}

const COLLEGES = ["Engineering", "Commerce", "Science"];
const STREAMS: Record<string, string[]> = {
  Engineering: ["CSE", "IT", "ECE", "Mechanical"],
  Commerce: ["B.Com", "BBA"],
  Science: ["B.Sc CS", "B.Sc Physics"],
};
const FIRST = ["Aarav", "Priya", "Rahul", "Sneha", "Vikram", "Ananya", "Rohan", "Isha", "Karan", "Meera", "Dev", "Nisha", "Arjun", "Tara", "Yash", "Diya", "Kabir", "Riya", "Manav", "Sara", "Aditya", "Neha", "Sahil", "Pooja"];
const LAST = ["Sharma", "Patel", "Mehta", "Nair", "Reddy", "Iyer", "Shah", "Gupta", "Desai", "Rao", "Jain", "Bose"];

function statusFor(readiness: number): ReadinessStatus {
  if (readiness >= 75) return "On track";
  if (readiness >= 58) return "Needs work";
  return "At risk";
}

function seeded(i: number): number {
  // deterministic pseudo-random so the dataset is stable across renders
  const x = Math.sin(i * 99.13) * 10000;
  return x - Math.floor(x);
}

export const MOCK_COMPANIES = [
  { id: "co-tcs", name: "TCS", sector: "Information Technology" },
  { id: "co-infosys", name: "Infosys", sector: "Information Technology" },
  { id: "co-goldman", name: "Goldman Sachs", sector: "Financial Services" },
  { id: "co-deloitte", name: "Deloitte", sector: "Consulting" },
];

export const MOCK_STUDENTS: MockStudent[] = Array.from({ length: 24 }, (_, i) => {
  const college = COLLEGES[i % COLLEGES.length];
  const streams = STREAMS[college];
  const stream = streams[i % streams.length];
  const readiness = Math.round(38 + seeded(i) * 55); // 38..93
  const batch = i % 3 === 0 ? "2025" : "2026";
  const first = FIRST[i % FIRST.length];
  const last = LAST[i % LAST.length];
  const name = `${first} ${last}`;
  return {
    id: `stu-${i + 1}`,
    name,
    roll: `SOU-${stream.replace(/[^A-Z]/g, "").slice(0, 3) || "GEN"}-${batch}-${String(i + 1).padStart(3, "0")}`,
    college,
    stream,
    batch,
    email: `${first.toLowerCase()}.${last.toLowerCase()}@silveroak.edu.in`,
    cgpa: Number((6 + seeded(i + 7) * 3.5).toFixed(2)),
    readiness,
    status: statusFor(readiness),
    target: MOCK_COMPANIES[i % MOCK_COMPANIES.length].name,
    activeDrive: i % 3 === 0 ? "TCS Digital" : i % 3 === 1 ? "Infosys SP" : null,
    stages: {
      training: Math.round(40 + seeded(i + 1) * 55),
      aptitude: Math.round(40 + seeded(i + 2) * 55),
      technical: Math.round(40 + seeded(i + 3) * 55),
      psychometric: Math.round(50 + seeded(i + 4) * 40),
      voice: Math.round(40 + seeded(i + 5) * 55),
    },
  };
});

export interface MockDrive {
  id: string;
  name: string;
  company: string;
  type: "Graded" | "Practice";
  status: "Published" | "Registration open" | "Draft" | "Closed";
  registered: number;
  eligibleCount: number;
  cgpaMin: number;
  stages: string[];
  gates: Record<string, number>;
  threshold: number;
  eligible: string;
  date: string;
}

export const MOCK_DRIVES: MockDrive[] = [
  {
    id: "drv-tcs",
    name: "TCS Digital",
    company: "TCS",
    type: "Graded",
    status: "Published",
    registered: 142,
    eligibleCount: 210,
    cgpaMin: 6.0,
    stages: ["Training", "Aptitude", "Technical", "Technical Defence", "HR"],
    gates: { Aptitude: 60, Technical: 55 },
    threshold: 65,
    eligible: "B.Tech CSE/IT · 2026 · CGPA ≥ 6.0",
    date: "2026-10-12",
  },
  {
    id: "drv-infosys",
    name: "Infosys SP",
    company: "Infosys",
    type: "Graded",
    status: "Registration open",
    registered: 88,
    eligibleCount: 160,
    cgpaMin: 6.5,
    stages: ["Aptitude", "Technical", "HR"],
    gates: { Aptitude: 65 },
    threshold: 60,
    eligible: "B.Tech · 2026 · CGPA ≥ 6.5",
    date: "2026-10-20",
  },
  {
    id: "drv-mock-apt",
    name: "Mock Aptitude Sprint",
    company: "PlaceReady",
    type: "Practice",
    status: "Published",
    registered: 320,
    eligibleCount: 420,
    cgpaMin: 0,
    stages: ["Aptitude"],
    gates: {},
    threshold: 0,
    eligible: "All students",
    date: "2026-10-05",
  },
];

export interface DriveTemplate {
  id: string;
  name: string;
  tag: string;
  desc: string;
  modules: string[];
}

export const DRIVE_TEMPLATES: DriveTemplate[] = [
  { id: "tpl-fullstack", name: "Full-stack hiring", tag: "Popular", desc: "Aptitude → Technical → Technical Defence → HR. Balanced for product/service companies.", modules: ["Aptitude", "Technical", "Technical Defence", "HR"] },
  { id: "tpl-aptitude", name: "Aptitude-first mass drive", tag: "High volume", desc: "Single graded aptitude gate to shortlist large cohorts fast.", modules: ["Aptitude", "HR"] },
  { id: "tpl-analyst", name: "Analyst / consulting", tag: "GD", desc: "Aptitude → Group Discussion → Case → HR, with a manual GD rubric stage.", modules: ["Aptitude", "Group Discussion", "Technical", "HR"] },
];

/** Catalog of modules the builder can toggle. */
export const DRIVE_MODULE_CATALOG = [
  { key: "Training", kind: "auto" as const },
  { key: "Aptitude", kind: "auto" as const },
  { key: "Technical", kind: "auto" as const },
  { key: "Psychometric", kind: "auto" as const },
  { key: "Group Discussion", kind: "manual" as const },
  { key: "Technical Defence", kind: "ai" as const },
  { key: "HR", kind: "ai" as const },
];

export const CAMPUS_DRIVES = [
  { id: "cd-accenture", label: "Accenture ASE 2026", eligible: "B.Tech CSE/IT · 2026", cgpa: "6.0", regOpen: "18 Sep", regClose: "02 Oct", count: 210 },
  { id: "cd-tcs", label: "TCS Digital 2026", eligible: "B.Tech · 2026 · CGPA ≥ 6.0", cgpa: "6.0", regOpen: "12 Sep", regClose: "28 Sep", count: 260 },
  { id: "cd-goldman", label: "Goldman Sachs Analyst", eligible: "All streams · 2026 · CGPA ≥ 7.0", cgpa: "7.0", regOpen: "20 Sep", regClose: "05 Oct", count: 90 },
];

export interface PracticeInterview {
  id: string;
  name: string;
  drive: string;
  bank: string;
  status: "Published" | "Draft" | "Closed";
  assigned: number;
  submitted: number;
}

export const MOCK_PRACTICE_INTERVIEWS: PracticeInterview[] = [
  { id: "pi-tcs-hr", name: "TCS Digital — HR practice round", drive: "TCS Digital", bank: "HR & Behavioural", status: "Published", assigned: 142, submitted: 96 },
  { id: "pi-inf-tech", name: "Infosys SP — Technical rehearsal", drive: "Infosys SP", bank: "DSA Fundamentals", status: "Published", assigned: 88, submitted: 41 },
  { id: "pi-gd-analyst", name: "Analyst GD warm-up", drive: "Mock Aptitude Sprint", bank: "Group Discussion prompts", status: "Draft", assigned: 0, submitted: 0 },
];

export const MOCK_QUESTION_BANKS_SHORT = [
  { id: "b-hr", name: "HR & Behavioural", size: 40 },
  { id: "b-dsa", name: "DSA Fundamentals", size: 120 },
  { id: "b-gd", name: "Group Discussion prompts", size: 24 },
];

export interface MockSession {
  id: string;
  interviewId: string;
  student: string;
  roll: string;
  answers: number;
  comments: number;
  when: string;
  status: "Awaiting review" | "Reviewed";
  segments: { num: string; text: string; dur: string }[];
}

const PI_QUESTIONS = [
  "Tell me about yourself and why this role.",
  "Describe a time you handled conflict in a team.",
  "Walk me through a project you're proud of.",
];

export const MOCK_SESSIONS: MockSession[] = MOCK_STUDENTS.slice(0, 8).map((s, i) => ({
  id: `sess-${i + 1}`,
  interviewId: i % 2 === 0 ? "pi-tcs-hr" : "pi-inf-tech",
  student: s.name,
  roll: s.roll,
  answers: 3,
  comments: i % 3 === 0 ? 2 : 0,
  when: `${i + 1}d ago`,
  status: i % 3 === 0 ? "Reviewed" : "Awaiting review",
  segments: PI_QUESTIONS.map((text, qi) => ({ num: `Q${qi + 1}`, text, dur: `0:${(45 + qi * 7).toString().padStart(2, "0")}` })),
}));

// --------- Dashboard rollups (derived) ---------
export function readinessMix(students: MockStudent[] = MOCK_STUDENTS) {
  const onTrack = students.filter((s) => s.status === "On track").length;
  const needsWork = students.filter((s) => s.status === "Needs work").length;
  const atRisk = students.filter((s) => s.status === "At risk").length;
  return { onTrack, needsWork, atRisk };
}

export function avgReadiness(students: MockStudent[] = MOCK_STUDENTS): number {
  if (!students.length) return 0;
  return Math.round(students.reduce((a, s) => a + s.readiness, 0) / students.length);
}

export function collegeRollup() {
  return COLLEGES.map((college) => {
    const inCollege = MOCK_STUDENTS.filter((s) => s.college === college);
    return {
      college,
      students: inCollege.length,
      avg: avgReadiness(inCollege),
      atRisk: inCollege.filter((s) => s.status === "At risk").length,
    };
  });
}

export interface Band {
  onTrack: number;
  needsWork: number;
  atRisk: number;
  total: number;
}

export function bandOf(students: MockStudent[]): Band {
  const mix = readinessMix(students);
  return { onTrack: mix.onTrack, needsWork: mix.needsWork, atRisk: mix.atRisk, total: students.length };
}

/** Distinct streams within a college, in dataset order. */
export function streamsIn(college: string): string[] {
  const out: string[] = [];
  for (const s of MOCK_STUDENTS) {
    if (s.college === college && !out.includes(s.stream)) out.push(s.stream);
  }
  return out;
}

/** Cross-college comparison rows (TPO Head). */
export function crossCollege() {
  return COLLEGES.map((college) => {
    const list = MOCK_STUDENTS.filter((s) => s.college === college);
    const b = bandOf(list);
    return {
      college,
      total: list.length,
      avg: avgReadiness(list),
      atRisk: b.atRisk,
      onTrackPct: list.length ? Math.round((b.onTrack / list.length) * 100) : 0,
    };
  });
}

/** Deterministic small trend (-3..+5) used by the drill-down cards. */
export function trendFor(key: string): number {
  return Math.round((seeded(key.length + 3) * 8) - 3);
}

// --------- Faculty console (scoped to CSE department) ---------
export const FACULTY_SCOPE_STREAM = "CSE";

/** The faculty coordinator's mentees — CSE-stream students. */
export function facultyRoster(): MockStudent[] {
  return MOCK_STUDENTS.filter((s) => s.stream === FACULTY_SCOPE_STREAM);
}

export interface FacultyReview {
  id: string;
  studentId: string;
  student: string;
  roll: string;
  assessment: string;
  type: "subjective" | "code" | "voice";
  question: string;
  answer: string;
  maxScore: number;
  submitted: string;
  status: "pending" | "reviewed" | "returned";
  /** Awarded score, present once reviewed. */
  score?: number;
}

/** Fixed per-row states so the queue shows pending + reviewed(+score) + a returned example. */
const REVIEW_STATES: { status: FacultyReview["status"]; score?: number }[] = [
  { status: "reviewed", score: 7 },
  { status: "returned" },
  { status: "pending" },
  { status: "pending" },
  { status: "reviewed", score: 8 },
];

export const MOCK_REVIEWS: FacultyReview[] = facultyRoster().slice(0, 5).map((s, i) => {
  const kind = (["subjective", "code", "voice"] as const)[i % 3];
  const st = REVIEW_STATES[i];
  return {
    id: `rev-${i + 1}`,
    studentId: s.id,
    student: s.name,
    roll: s.roll,
    assessment: kind === "code" ? "TCS Digital · Technical" : kind === "voice" ? "Infosys SP · HR round" : "Mock Aptitude · Reasoning",
    type: kind,
    question:
      kind === "code" ? "Write a function that returns the longest palindromic substring of a given string."
      : kind === "voice" ? "Describe a time you led a team through a difficult deadline."
      : "Explain the trade-offs between normalization and denormalization in relational databases.",
    answer:
      kind === "code" ? "function longestPalindrome(s){\n  let start=0,end=0;\n  for(let i=0;i<s.length;i++){\n    const l=expand(s,i,i), r=expand(s,i,i+1);\n    const max=Math.max(l,r);\n    if(max>end-start){ start=i-((max-1)>>1); end=i+(max>>1); }\n  }\n  return s.slice(start,end+1);\n}"
      : kind === "voice" ? "[Audio transcript] In my final-year project we were two weeks behind. I split the work by strength, set daily 15-minute stand-ups, and personally took the integration layer. We shipped on time and I learned to delegate earlier."
      : "Normalization reduces redundancy and keeps data consistent, which is ideal for write-heavy transactional systems. Denormalization trades storage and update complexity for faster reads, which suits reporting and read-heavy workloads. The right choice depends on the read/write ratio and consistency needs.",
    maxScore: 10,
    submitted: `${i + 1}d ago`,
    status: st.status,
    score: st.score,
  };
});

// --------- Admin console (accounts / config / audit / deletion only) ---------
export const ADMIN_ROLES = [
  { key: "student", label: "Student", short: "Student" },
  { key: "faculty_coordinator", label: "College Placement Coordinator", short: "College Coordinator" },
  { key: "tpo_employee", label: "TPO Coordinator", short: "TPO Coordinator" },
  { key: "tpo_admin", label: "TPO Head", short: "TPO Head" },
  { key: "super_admin", label: "System Administrator", short: "System Admin" },
];
export const ADMIN_ROLE_LABEL: Record<string, string> = Object.fromEntries(ADMIN_ROLES.map((r) => [r.key, r.label]));
/** Short role labels — used in the users table, role filter chips and users-by-role list (prototype roleShort). */
export const ADMIN_ROLE_SHORT: Record<string, string> = Object.fromEntries(ADMIN_ROLES.map((r) => [r.key, r.short]));
/** Role filter chip order (prototype roleFilterBtns). "all" renders as "All roles". */
export const ADMIN_ROLE_FILTERS = ["all", "Student", "College Coordinator", "TPO Coordinator", "TPO Head", "System Admin"];

export interface AdminUser {
  id: string;
  name: string;
  email: string;
  role: string;
  scope: string;
  status: "active" | "suspended" | "invited";
}

export const MOCK_ADMIN_USERS: AdminUser[] = [
  { id: "u1", name: "Dr. Sanjay Rao", email: "sanjay.rao@silveroak.edu.in", role: "tpo_admin", scope: "All SOU", status: "active" },
  { id: "u2", name: "Karan Malhotra", email: "karan.tpo@silveroak.edu.in", role: "tpo_employee", scope: "Engineering College", status: "active" },
  { id: "u3", name: "Prof. Anjali Deshmukh", email: "anjali.d@silveroak.edu.in", role: "faculty_coordinator", scope: "CSE Department", status: "active" },
  { id: "u4", name: "Reena Nair", email: "reena.tpo@silveroak.edu.in", role: "tpo_employee", scope: "Commerce College", status: "suspended" },
  { id: "u5", name: "Ops Admin", email: "ops.admin@silveroak.edu.in", role: "super_admin", scope: "All SOU", status: "active" },
  { id: "u6", name: "Meera Iyer", email: "meera.faculty@silveroak.edu.in", role: "faculty_coordinator", scope: "IT Department", status: "invited" },
  ...MOCK_STUDENTS.slice(0, 10).map((s, i) => ({
    id: `su-${i + 1}`, name: s.name, email: s.email, role: "student",
    scope: `${s.college} · ${s.stream}`, status: (i % 7 === 0 ? "suspended" : "active") as AdminUser["status"],
  })),
];

export function adminRoleCounts() {
  // Short labels, in the prototype's fixed order (roleCountList).
  const order = ["Student", "College Coordinator", "TPO Coordinator", "TPO Head", "System Admin"];
  const counts: Record<string, number> = {};
  for (const u of MOCK_ADMIN_USERS) {
    const short = ADMIN_ROLE_SHORT[u.role] ?? "Student";
    counts[short] = (counts[short] ?? 0) + 1;
  }
  return order.map((role) => ({ role, count: counts[role] ?? 0 }));
}

export interface AuditEntry {
  id: string;
  ts: string;
  actor: string;
  role: string;
  action: string;
  target: string;
  reason?: string;
  tier: "standard" | "privileged";
}

export const MOCK_AUDIT: AuditEntry[] = [
  { id: "a1", ts: "20 Jun · 14:22", actor: "Dr. Sanjay Rao", role: "TPO Head", action: "Eligibility override granted", target: "Rahul Mehta · TCS Digital", reason: "Strong project portfolio; 0.2 below cut-off", tier: "privileged" },
  { id: "a2", ts: "20 Jun · 12:05", actor: "Ops Admin", role: "System Administrator", action: "Feature flag toggled: ai_assessments_enabled → ON", target: "Platform config", tier: "standard" },
  { id: "a3", ts: "19 Jun · 17:40", actor: "Karan Malhotra", role: "TPO Coordinator", action: "Readiness report exported (CSV)", target: "Engineering College · 2026", tier: "standard" },
  { id: "a4", ts: "19 Jun · 11:18", actor: "Ops Admin", role: "System Administrator", action: "Account deletion executed", target: "stu-legacy-114", reason: "Student-requested erasure; TPO-Head approved", tier: "privileged" },
  { id: "a5", ts: "18 Jun · 16:02", actor: "Prof. Anjali Deshmukh", role: "College Placement Coordinator", action: "Manual review submitted (7/10)", target: "Aarav Sharma · Technical", tier: "standard" },
  { id: "a6", ts: "18 Jun · 09:30", actor: "Dr. Sanjay Rao", role: "TPO Head", action: "Role changed → TPO Coordinator", target: "Reena Nair", reason: "Moved to Commerce placement cell", tier: "privileged" },
  { id: "a7", ts: "17 Jun · 15:47", actor: "Karan Malhotra", role: "TPO Coordinator", action: "Drive published: Infosys SP", target: "Infosys SP 2026", tier: "standard" },
];

export interface FeatureFlag { key: string; label: string; desc: string; off: string; on: boolean; }
export const MOCK_FLAGS: FeatureFlag[] = [
  { key: "voice_practice_enabled", label: "Voice practice", desc: "Student voice rounds (HR, Technical Defence, Communication).", off: "Students see a calm “temporarily unavailable” state — never an error.", on: true },
  { key: "ai_assessments_enabled", label: "AI assessments", desc: "AI grading & feedback across voice and assessment stages.", off: "AI-graded stages pause gracefully; manual stages keep working.", on: true },
  { key: "notifications_send_enabled", label: "Notifications send", desc: "In-app delivery of nudges and drive alerts.", off: "Composing still works; delivery is held until re-enabled.", on: true },
];

export interface DeletionRequest {
  id: string; student: string; college: string; requested: string;
  approver: string; approvedAt: string; reason: string; status: "approved" | "executed";
}
export const MOCK_DELETIONS: DeletionRequest[] = [
  { id: "DEL-2026-014", student: "Vikram Reddy", college: "Engineering · Mechanical", requested: "16 Jun", approver: "Dr. Sanjay Rao (TPO Head)", approvedAt: "18 Jun · 10:20", reason: "Graduated; requested account erasure under data-privacy policy.", status: "approved" },
  { id: "DEL-2026-011", student: "Sara Shah", college: "Commerce · BBA", requested: "10 Jun", approver: "Dr. Sanjay Rao (TPO Head)", approvedAt: "12 Jun · 14:05", reason: "Withdrew from placement process; no active drives.", status: "approved" },
];

/** Health tiles reflect flag state (prototype `health`): a disabled/paused flag shows amber, not down. */
export interface HealthTile { label: string; status: string; ok: boolean; }
export function systemHealth(flags: FeatureFlag[] = MOCK_FLAGS): HealthTile[] {
  const on = Object.fromEntries(flags.map((f) => [f.key, f.on])) as Record<string, boolean>;
  return [
    { label: "Voice stack", ok: !!on.voice_practice_enabled, status: on.voice_practice_enabled ? "Operational" : "Disabled by flag" },
    { label: "AI providers", ok: !!on.ai_assessments_enabled, status: on.ai_assessments_enabled ? "Operational" : "Disabled by flag" },
    { label: "Notifications", ok: !!on.notifications_send_enabled, status: on.notifications_send_enabled ? "Operational" : "Paused by flag" },
    { label: "Storage (India region)", ok: true, status: "Operational" },
  ];
}
export const MOCK_SYSTEM_HEALTH: HealthTile[] = systemHealth();

export const MOCK_ADMIN_ACTIVITY = [
  { id: "aa1", action: "Feature flag toggled: notifications_send_enabled → OFF", actor: "Ops Admin", ts: "just now" },
  { id: "aa2", action: "Role changed → TPO Coordinator (Reena Nair)", actor: "Dr. Sanjay Rao", ts: "2d ago" },
  { id: "aa3", action: "Account deletion executed (stu-legacy-114)", actor: "Ops Admin", ts: "3d ago" },
  { id: "aa4", action: "User invited: meera.faculty@silveroak.edu.in", actor: "Ops Admin", ts: "4d ago" },
];

export const MOCK_RECENT_ACTIVITY = [
  { id: "a1", text: "Aarav Sharma completed Technical Defence — scored 78", when: "12m ago" },
  { id: "a2", text: "TCS Digital: 14 new registrations", when: "1h ago" },
  { id: "a3", text: "Priya Patel submitted a mock interview for review", when: "2h ago" },
  { id: "a4", text: "Infosys SP moved to Registration open", when: "5h ago" },
];

export const MOCK_APPROVALS = [
  { id: "ap1", type: "retry" as const, student: "Rahul Mehta", cohort: "Engineering · CSE", when: "18m ago", detail: "Stage-retry request · Aptitude (failed 58)" },
  { id: "ap2", type: "retry" as const, student: "Sneha Nair", cohort: "Engineering · IT", when: "1h ago", detail: "Reopen Technical Defence · panel absent" },
  { id: "ap3", type: "deletion" as const, student: "Vikram Reddy", cohort: "Engineering · Mechanical", when: "3h ago", detail: "Data deletion request · routed to Admin" },
];
