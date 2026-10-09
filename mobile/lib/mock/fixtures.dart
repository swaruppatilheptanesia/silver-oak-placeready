/// PlaceReady student-app FIXTURES — mirrors the prototype's buildData() student view.
/// Design-first demo data so every screen renders exactly with no backend dependency.
/// Swapped to the real API per backend phase later. Isolated under lib/mock/.
library;

class StudentProfile {
  final String name;
  final String roll;
  final String cohort;
  final double cgpa;
  final int readiness;
  final String batch;
  final String email;
  final int projects;
  final List<String> skills; // synced from the university portal
  final Map<String, int> stages; // training / aptitude / technical / psychometric / voice
  const StudentProfile({
    required this.name,
    required this.roll,
    required this.cohort,
    required this.cgpa,
    required this.readiness,
    required this.batch,
    required this.email,
    required this.projects,
    required this.skills,
    required this.stages,
  });
  String get firstName => name.split(' ').first;
}

const mockStudent = StudentProfile(
  name: 'Aarav Sharma',
  roll: 'SOU-CSE-2026-001',
  cohort: 'Engineering · CSE · 2026',
  cgpa: 8.2,
  readiness: 72,
  batch: '2026',
  email: 'aarav.sharma@silveroak.edu.in',
  projects: 3,
  skills: ['Java', 'DSA', 'React', 'SQL'],
  stages: {'training': 80, 'aptitude': 74, 'technical': 68, 'psychometric': 82, 'voice': 61},
);

/// The "do this first" graded drive on the Today screen.
class FocusDrive {
  final String drive;
  final String test;
  final String meta;
  final List<bool> steps; // completed flags
  final String stepLabel;
  final String cta;
  final bool live;
  const FocusDrive({
    required this.drive,
    required this.test,
    required this.meta,
    required this.steps,
    required this.stepLabel,
    required this.cta,
    required this.live,
  });
}

const mockFocus = FocusDrive(
  drive: 'TCS Digital',
  test: 'Aptitude Test',
  meta: '25 questions · 30 min · gate ≥ 60',
  steps: [true, true, false, false, false],
  stepLabel: 'Stage 3 of 5 · Technical up next',
  cta: 'Resume test',
  live: true,
);

class TodoItem {
  final String title;
  final String pill;
  final String meta;
  final String cta;
  final String icon; // key
  const TodoItem(this.title, this.pill, this.meta, this.cta, this.icon);
}

const mockTodo = <TodoItem>[
  TodoItem('Infosys SP · Aptitude', 'Graded', 'Registration open · closes 20 Oct', 'Register', 'edit'),
  TodoItem('Psychometric profile', 'One-time', 'Takes ~15 min · counts once', 'Start', 'brain'),
];

class PracticeVideo {
  final String title;
  final String meta;
  const PracticeVideo(this.title, this.meta);
}

const mockTodayVideos = <PracticeVideo>[
  PracticeVideo('Time & Work — shortcut methods', 'Aptitude · 12:40'),
  PracticeVideo('STAR method for HR rounds', 'Interview · 09:22'),
];
const mockVidRecCount = 4;
const mockVidLibCount = 36;
const mockVidDriveName = 'TCS Digital';

class MockType {
  final String label;
  final String sub;
  const MockType(this.label, this.sub);
}

const mockMiTypes = <MockType>[
  MockType('HR round', '6 behavioural questions'),
  MockType('Technical', '5 role-specific questions'),
  MockType('Managerial', '5 situational questions'),
  MockType('Aptitude viva', '4 reasoning questions'),
];

class StudentDrive {
  final String id;
  final String name;
  final String company;
  final String eligible;
  final String type; // Graded / Practice
  final String progressText;
  final String date;
  final List<String> stages;
  final int threshold; // readiness threshold to clear the drive (0 = practice, no gate)
  const StudentDrive({
    required this.id,
    required this.name,
    required this.company,
    required this.eligible,
    required this.type,
    required this.progressText,
    required this.date,
    required this.stages,
    this.threshold = 0,
  });
}

const mockStudentDrives = <StudentDrive>[
  StudentDrive(id: 'tcs', name: 'TCS Digital', company: 'TCS', eligible: 'CGPA ≥ 6.0', type: 'Graded', progressText: '2 of 5 stages cleared', date: 'Closes 12 Oct', stages: ['Aptitude', 'Technical', 'Technical Defence', 'HR'], threshold: 65),
  StudentDrive(id: 'infosys', name: 'Infosys SP', company: 'Infosys', eligible: 'CGPA ≥ 6.5', type: 'Graded', progressText: 'Registration open', date: 'Closes 20 Oct', stages: ['Aptitude', 'Technical', 'HR'], threshold: 60),
  StudentDrive(id: 'sprint', name: 'Mock Aptitude Sprint', company: 'PlaceReady', eligible: 'All students', type: 'Practice', progressText: 'Unlimited attempts', date: 'Always on', stages: ['Aptitude'], threshold: 0),
];

const mockReadinessNote = "You're on track — keep clearing graded stages to hold your score.";

/// Readiness pillars for the Progress screen (label + value + weight).
class Pillar {
  final String label;
  final int value;
  final String note;
  const Pillar(this.label, this.value, this.note);
}

const mockPillars = <Pillar>[
  Pillar('Training', 80, 'Foundational track'),
  Pillar('Aptitude', 74, 'Graded · counts'),
  Pillar('Technical', 68, 'Graded · counts'),
  Pillar('Psychometric', 82, 'One-time profile'),
  Pillar('Voice / AI rounds', 61, 'AI-assessed'),
];

/// A stage in a drive's funnel (student view).
enum StageState { done, current, locked }

class FunnelStage {
  final String label;
  final String tag;
  final StageState state;
  final String statusLabel;
  final String? reason; // when locked
  final String? gateBefore; // gate divider shown above this stage
  const FunnelStage({required this.label, required this.tag, required this.state, required this.statusLabel, this.reason, this.gateBefore});
}

const mockFunnel = <FunnelStage>[
  FunnelStage(label: 'Aptitude', tag: 'Graded', state: StageState.done, statusLabel: 'Cleared · 74'),
  FunnelStage(label: 'Technical', tag: 'Graded', state: StageState.current, statusLabel: 'Ready to start', gateBefore: 'Gate · Aptitude ≥ 60'),
  FunnelStage(label: 'Technical Defence', tag: 'AI round', state: StageState.locked, statusLabel: 'Locked', reason: 'Clears when you pass Technical'),
  FunnelStage(label: 'HR', tag: 'AI round', state: StageState.locked, statusLabel: 'Locked', reason: 'Final stage', gateBefore: 'Gate · Technical ≥ 55'),
];

/// Assessment (Gate-1) player fixtures.
class AsmQuestion {
  final String section;
  final String text;
  final List<String> options;
  final int correct;
  final int marks;
  const AsmQuestion({required this.section, required this.text, required this.options, required this.correct, this.marks = 2});
}

class AsmMeta {
  final String name;
  final int marks;
  final String duration;
  final String cutoff;
  final List<({String name, String meta})> sections;
  const AsmMeta({required this.name, required this.marks, required this.duration, required this.cutoff, required this.sections});
}

const mockAsmMeta = AsmMeta(
  name: 'TCS Digital — Technical',
  marks: 20,
  duration: '30 min',
  cutoff: 'Cut-off 55%',
  sections: [(name: 'Quantitative', meta: '4 questions · 8 marks'), (name: 'Logical', meta: '3 questions · 6 marks'), (name: 'Verbal', meta: '3 questions · 6 marks')],
);

const mockAsmQuestions = <AsmQuestion>[
  AsmQuestion(section: 'Quantitative', text: 'A train 180 m long crosses a platform 270 m long in 30 s. What is its speed?', options: ['48 km/h', '54 km/h', '60 km/h', '72 km/h'], correct: 1),
  AsmQuestion(section: 'Quantitative', text: 'If 3x + 7 = 22, what is the value of x?', options: ['3', '5', '7', '9'], correct: 1),
  AsmQuestion(section: 'Logical', text: 'Find the next term: 2, 6, 12, 20, 30, ?', options: ['36', '40', '42', '44'], correct: 2),
  AsmQuestion(section: 'Logical', text: 'Pointing to a photo, Ravi said, "She is my mother\'s only daughter." Who is she?', options: ['His sister', 'Himself', 'His mother', 'His cousin'], correct: 1),
  AsmQuestion(section: 'Verbal', text: 'Choose the word most similar in meaning to "Ephemeral".', options: ['Permanent', 'Fleeting', 'Colourful', 'Ancient'], correct: 1),
  AsmQuestion(section: 'Verbal', text: 'Identify the correctly spelt word.', options: ['Occassion', 'Occasion', 'Ocasion', 'Occassion'], correct: 1),
];

/// Practice-video library (student view).
class LibVideo {
  final String title;
  final String category;
  final String sub; // sub-category within the category (e.g. Quantitative under Aptitude)
  final bool recommended;
  final String src;
  final String dur;
  final String note;
  const LibVideo({required this.title, required this.category, required this.sub, required this.recommended, required this.src, required this.dur, required this.note});
}

const mockVideoCategories = ['All', 'Aptitude', 'Technical', 'Interview', 'Communication'];

const mockVideoLibrary = <LibVideo>[
  LibVideo(title: 'Time & Work — shortcut methods', category: 'Aptitude', sub: 'Quantitative', recommended: true, src: 'YouTube', dur: '12:40', note: 'Cover LCM tricks and efficiency ratios for speed.'),
  LibVideo(title: 'Probability crash course', category: 'Aptitude', sub: 'Quantitative', recommended: false, src: 'YouTube', dur: '18:05', note: 'Conditional probability with placement-style examples.'),
  LibVideo(title: 'STAR method for HR rounds', category: 'Interview', sub: 'HR & Behavioural', recommended: true, src: 'Vimeo', dur: '09:22', note: 'Structure behavioural answers that land.'),
  LibVideo(title: 'System design fundamentals', category: 'Technical', sub: 'System Design', recommended: true, src: 'YouTube', dur: '24:10', note: 'Scaling, caching and load balancing basics.'),
  LibVideo(title: 'DSA — two-pointer patterns', category: 'Technical', sub: 'Data Structures', recommended: false, src: 'YouTube', dur: '15:48', note: 'Recognise when to reach for two pointers.'),
  LibVideo(title: 'Speak with clarity & pace', category: 'Communication', sub: 'Spoken English', recommended: false, src: 'Uploaded', dur: '07:15', note: 'Intonation and filler-word drills.'),
];

/// Mock-interview questions for a round.
const mockMiQuestions = <String>[
  'Tell me about yourself and why this role interests you.',
  'Describe a time you handled conflict within a team.',
  'Walk me through a project you are most proud of.',
  'Where do you see yourself in three years?',
];
const mockMiTimeLimitSec = 120;

/// A student's past mock-interview session.
class MiSession {
  final String type;
  final String bank;
  final int answered;
  final int total;
  final String when;
  final String id;
  final String status; // Awaiting review / Reviewed
  const MiSession(this.type, this.bank, this.answered, this.total, this.when, this.id, this.status);
}

const mockMiSessions = <MiSession>[
  MiSession('HR round', 'HR & Behavioural', 6, 6, '2d ago', 'MI-2041', 'Reviewed'),
  MiSession('Technical', 'DSA Fundamentals', 5, 5, '5d ago', 'MI-2038', 'Awaiting review'),
];

/// Optional privacy consents (core consent is required, shown separately).
class ConsentItem {
  final String label;
  final String desc;
  final bool defaultOn;
  const ConsentItem(this.label, this.desc, this.defaultOn);
}

const mockConsentItems = <ConsentItem>[
  ConsentItem('Voice & video recording', 'Record answers in mock interviews for faculty review.', true),
  ConsentItem('AI evaluation', 'Let the AI engine score written and spoken answers.', true),
  ConsentItem('Cross-border AI processing', 'Allow AI processing outside the India region.', false),
  ConsentItem('Share reports with recruiters', 'Include your readiness report in recruiter shortlists.', true),
];

/// Onboarding baseline diagnostic (2 quick questions).
class DiagQuestion {
  final String label;
  final String question;
  final List<String> options;
  const DiagQuestion(this.label, this.question, this.options);
}

const mockDiagQuestions = <DiagQuestion>[
  DiagQuestion('Quantitative', 'How comfortable are you with timed aptitude questions?', ['Very comfortable', 'Somewhat', 'Need practice', 'Just starting']),
  DiagQuestion('Interview', 'How many mock interviews have you done before?', ['More than 5', '2–5', 'Just one', 'None yet']),
];

class StudentNotification {
  final String text;
  final String sub;
  final String when;
  final String icon;
  final bool unread;
  const StudentNotification(this.text, this.sub, this.when, this.icon, this.unread);
}

const mockNotifications = <StudentNotification>[
  StudentNotification('Technical stage unlocked', 'TCS Digital · you cleared the Aptitude gate', '12m ago', 'unlock', true),
  StudentNotification('Nudge from your coordinator', 'Aptitude closes in 2 days — complete it to stay eligible.', '2h ago', 'bell', true),
  StudentNotification('Mock interview reviewed', 'Prof. Anjali added comments to your HR practice round', '1d ago', 'mic', false),
  StudentNotification('Infosys SP registration open', 'You are eligible — register from the Drives tab', '2d ago', 'edit', false),
];
