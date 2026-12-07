/// PlaceReady — GRADED ASSESSMENT JOURNEY fixtures.
/// Mirrors the prototype's buildStudentView() question catalog, assessment player,
/// aptitude / psychometric / technical / voice / feedback data and the drive funnel.
/// Design-first demo data. Owned by the assessment journey screens; kept separate
/// from lib/mock/fixtures.dart (owned elsewhere). No backend dependency.
library;

// ============================================================================
// Multi-format question model (mirrors qtCatalog + renderQuestion + gradePlayerQ)
// ============================================================================

enum QEval { auto, ai, manual }

enum QFamily {
  single,
  multi,
  short,
  long,
  match,
  order,
  code,
  sql,
  upload,
  record,
  dragdrop,
  hotspot,
  matrix,
  rating,
  passage,
}

class HotRegion {
  final double x, y, w, h;
  final String label;
  const HotRegion(this.x, this.y, this.w, this.h, this.label);
}

/// A visible sample test of a coding question (SR 17): input fed on stdin + the expected output.
class SampleTest {
  final String input;
  final String expected;
  const SampleTest(this.input, this.expected);
}

/// One assessment question of any family. All family-specific config lives here
/// with sensible defaults, mirroring the prototype's `cfg` object per type.
class AItem {
  final String qid;
  final String section;
  final QFamily fam;
  final QEval ev;
  final String prompt;
  final int marks;

  // single / multi / likert / dropdown
  final List<String> options;
  final int? correct; // single
  final List<int> correctMulti; // multi
  final bool dropdown;

  // short
  final String? answerKey; // auto-match key
  final String? placeholder;
  final String? snippet;
  final String? blank;
  final String? suffix;

  // long
  final String? scenario;
  final String? figure; // bars / flow / diagram

  // match
  final List<String> left;
  final List<String> right;

  // order
  final List<String> orderItems;

  // code / sql
  final String lang;
  final int tests;
  final String starter;
  // SR 17 — live coding / SQL config (server-driven). `languages` = catalog ids the student may pick;
  // `starters` = per-language starter code ('_' = any); `sampleTests` = the visible tests; hidden ones
  // only arrive as a count. SQL: `schemaSql` (+ `expectedOutput` only when the author shows it).
  final List<String> languages;
  final Map<String, String> starters;
  final List<SampleTest> sampleTests;
  final int hiddenTests;
  final int timeLimitSec;
  final String? schemaSql;
  final bool showExpected;
  final String? expectedOutput;

  // upload / record
  final String uploadKind; // file / image / video / audio
  final String uploadHint;
  final String? uploadSample;
  final String recordLimit;

  // dragdrop
  final List<String> ddLabels;
  final List<String> ddTargets;

  // hotspot
  final List<HotRegion> regions;
  final int? hotspotCorrect;

  // matrix
  final List<String> matrixRows;
  final int matrixScale;

  // rating
  final int ratingMax;

  // passage
  final String? passage;
  final bool passageAudio;
  final String? sub;
  final List<String> subOptions;
  final int? subCorrect;

  const AItem({
    required this.qid,
    required this.section,
    required this.fam,
    required this.ev,
    required this.prompt,
    this.marks = 1,
    this.options = const [],
    this.correct,
    this.correctMulti = const [],
    this.dropdown = false,
    this.answerKey,
    this.placeholder,
    this.snippet,
    this.blank,
    this.suffix,
    this.scenario,
    this.figure,
    this.left = const [],
    this.right = const [],
    this.orderItems = const [],
    this.lang = 'Code',
    this.tests = 0,
    this.starter = '',
    this.languages = const [],
    this.starters = const {},
    this.sampleTests = const [],
    this.hiddenTests = 0,
    this.timeLimitSec = 2,
    this.schemaSql,
    this.showExpected = false,
    this.expectedOutput,
    this.uploadKind = 'file',
    this.uploadHint = '',
    this.uploadSample,
    this.recordLimit = '2 min',
    this.ddLabels = const [],
    this.ddTargets = const [],
    this.regions = const [],
    this.hotspotCorrect,
    this.matrixRows = const [],
    this.matrixScale = 5,
    this.ratingMax = 5,
    this.passage,
    this.passageAudio = false,
    this.sub,
    this.subOptions = const [],
    this.subCorrect,
  });
}

/// Per-question evaluation label + which of the three tones to use.
/// Mirrors prototype `pEvMeta`.
(String, QEval) evalMeta(QEval ev) => switch (ev) {
      QEval.auto => ('Auto-scored', QEval.auto),
      QEval.ai => ('AI-evaluated', QEval.ai),
      QEval.manual => ('Manual review', QEval.manual),
    };

/// Grading outcome for one question (mirrors prototype `gradePlayerQ`).
class AsmGrade {
  final bool auto;
  final bool ai;
  final bool review;
  final double frac; // 0..1, only meaningful when auto
  const AsmGrade({this.auto = false, this.ai = false, this.review = false, this.frac = 0});
}

String _norm(Object? x) => (x?.toString() ?? '').toLowerCase().replaceAll(RegExp(r'[^a-z0-9]'), '');

bool asmAnswered(AItem q, Map<String, dynamic> r) {
  if (r.isEmpty) return false;
  final v = r['v'];
  if (v != null && v != '') return true;
  if ((r['multi'] as List?)?.isNotEmpty ?? false) return true;
  if (r['spot'] != null) return true;
  if (r['rec'] == true) return true;
  if (r['file'] != null) return true;
  if ((r['match'] as Map?)?.isNotEmpty ?? false) return true;
  if ((r['order'] as List?)?.isNotEmpty ?? false) return true;
  if ((r['matrix'] as Map?)?.isNotEmpty ?? false) return true;
  if ((r['assign'] as Map?)?.isNotEmpty ?? false) return true;
  return false;
}

AsmGrade gradeAsmItem(AItem q, Map<String, dynamic> r) {
  switch (q.fam) {
    case QFamily.single:
      if (q.correct != null) return AsmGrade(auto: true, frac: r['v'] == q.correct ? 1 : 0);
      break;
    case QFamily.multi:
      if (q.correctMulti.isNotEmpty) {
        final want = q.correctMulti;
        final got = List<int>.from((r['multi'] as List?) ?? const []);
        if (got.isEmpty) return const AsmGrade(auto: true, frac: 0);
        final inter = got.where(want.contains).length;
        final wrong = got.where((x) => !want.contains(x)).length;
        if (inter == want.length && wrong == 0) return const AsmGrade(auto: true, frac: 1);
        final frac = ((inter - wrong) / want.length).clamp(0.0, 1.0);
        return AsmGrade(auto: true, frac: frac);
      }
      break;
    case QFamily.hotspot:
      if (q.hotspotCorrect != null) return AsmGrade(auto: true, frac: r['spot'] == q.hotspotCorrect ? 1 : 0);
      break;
    case QFamily.passage:
      if (q.subOptions.isNotEmpty && q.subCorrect != null) {
        return AsmGrade(auto: true, frac: r['v'] == q.subCorrect ? 1 : 0);
      }
      break;
    case QFamily.short:
      if (q.answerKey != null) {
        final ok = r['v'] != null && _norm(r['v']) == _norm(q.answerKey);
        return AsmGrade(auto: true, frac: ok ? 1 : 0);
      }
      break;
    case QFamily.code:
    case QFamily.sql:
      final v = r['v']?.toString().trim() ?? '';
      return AsmGrade(auto: true, frac: v.length > 8 ? 1 : 0);
    default:
      break;
  }
  if (q.ev == QEval.ai) return const AsmGrade(ai: true);
  return const AsmGrade(review: true);
}

// ============================================================================
// The multi-format graded assessment (mirrors studentAssessment + expands it
// into a true multi-format showcase: MCQ, coding, SQL, audio & more).
// ============================================================================

class AsmSection {
  final String name;
  final List<AItem> questions;
  const AsmSection(this.name, this.questions);
}

class AsmMetaX {
  final String name;
  final int durationMin;
  final int cutoff; // percent
  final List<AsmSection> sections;
  /// SR 39 proctoring: auto-submit after this many app switches (0 = warn + log only).
  final int maxViolations;
  /// SR 17 — holds coding / SQL questions → can only be taken in the web app (`webUrl` = where).
  final bool webOnly;
  final String? webUrl;
  /// Whether the backend has a code runner (the Run button works).
  final bool codeRunner;
  const AsmMetaX({
    required this.name,
    required this.durationMin,
    required this.cutoff,
    required this.sections,
    this.maxViolations = 3,
    this.webOnly = false,
    this.webUrl,
    this.codeRunner = false,
  });

  List<AItem> get flat => [for (final s in sections) ...s.questions];
  int get totalMarks => flat.fold(0, (a, q) => a + q.marks);
}

const _fibStarter =
    'public class Main {\n  public static void main(String[] args) {\n    // print the Fibonacci series\n  }\n}';

const mockGradedAssessment = AsmMetaX(
  name: 'TCS Digital — Technical Round',
  durationMin: 20,
  cutoff: 60,
  sections: [
    AsmSection('Aptitude', [
      AItem(
        qid: 'pa1',
        section: 'Aptitude',
        fam: QFamily.single,
        ev: QEval.auto,
        prompt: 'What is the capital of India?',
        marks: 1,
        options: ['Mumbai', 'Delhi', 'Kolkata', 'Chennai'],
        correct: 1,
      ),
      AItem(
        qid: 'pa2',
        section: 'Aptitude',
        fam: QFamily.short,
        ev: QEval.auto,
        prompt: 'What is 25 × 16?',
        marks: 1,
        answerKey: '400',
        placeholder: 'Enter a number',
      ),
      AItem(
        qid: 'pa3',
        section: 'Aptitude',
        fam: QFamily.short,
        ev: QEval.auto,
        prompt: 'Find the next number: 2, 4, 8, 16, ?',
        marks: 1,
        answerKey: '32',
        placeholder: 'Next number',
      ),
    ]),
    AsmSection('Technical', [
      AItem(
        qid: 'pt1',
        section: 'Technical',
        fam: QFamily.multi,
        ev: QEval.auto,
        prompt: 'Which of the following are programming languages?',
        marks: 2,
        options: ['Java', 'Python', 'HTML', 'C++'],
        correctMulti: [0, 1, 3],
      ),
      AItem(
        qid: 'pt2',
        section: 'Technical',
        fam: QFamily.short,
        ev: QEval.auto,
        prompt: 'What is the output of the snippet below?',
        marks: 2,
        answerKey: '1010',
        snippet: 'System.out.println(5 + 5 + "10");',
        placeholder: 'Predicted output',
      ),
      AItem(
        qid: 'pt3',
        section: 'Technical',
        fam: QFamily.code,
        ev: QEval.auto,
        prompt: 'Write a program to print the Fibonacci series up to n terms.',
        marks: 6,
        lang: 'Java',
        tests: 5,
        starter: _fibStarter,
      ),
      AItem(
        qid: 'pt4',
        section: 'Technical',
        fam: QFamily.sql,
        ev: QEval.auto,
        prompt: 'Display all employees with salary greater than ₹50,000.',
        marks: 4,
        lang: 'SQL',
        tests: 1,
        starter: '-- Employee(id, name, salary, dept)\n',
      ),
      AItem(
        qid: 'pt5',
        section: 'Technical',
        fam: QFamily.match,
        ev: QEval.auto,
        prompt: 'Match each item with its category.',
        marks: 2,
        left: ['Java', 'HTML', 'MySQL'],
        right: ['Programming Language', 'Markup Language', 'Database'],
      ),
      AItem(
        qid: 'pt6',
        section: 'Technical',
        fam: QFamily.order,
        ev: QEval.auto,
        prompt: 'Arrange the SDLC phases in the correct order.',
        marks: 2,
        orderItems: ['Testing', 'Requirement', 'Deployment', 'Development'],
      ),
    ]),
    AsmSection('Communication', [
      AItem(
        qid: 'pc1',
        section: 'Communication',
        fam: QFamily.short,
        ev: QEval.auto,
        prompt: 'Correct the sentence: "He go to school."',
        marks: 1,
        answerKey: 'He goes to school.',
        placeholder: 'Corrected sentence',
      ),
      AItem(
        qid: 'pc2',
        section: 'Communication',
        fam: QFamily.long,
        ev: QEval.ai,
        prompt: 'Explain cloud computing in your own words.',
        marks: 5,
        placeholder: 'Write in your own words — the AI scores clarity, accuracy & depth…',
      ),
      AItem(
        qid: 'pc3',
        section: 'Communication',
        fam: QFamily.passage,
        ev: QEval.auto,
        prompt: 'Read the passage and answer.',
        marks: 2,
        passage:
            'Cloud computing delivers computing services — servers, storage, databases and software — over the internet, letting organisations pay only for what they use instead of owning infrastructure.',
        sub: 'What is the core benefit described in the passage?',
        subOptions: [
          'Pay only for what you use',
          'Faster internet speed',
          'Free software forever',
          'Unlimited storage guaranteed',
        ],
        subCorrect: 0,
      ),
      AItem(
        qid: 'pc4',
        section: 'Communication',
        fam: QFamily.single,
        ev: QEval.manual,
        prompt: '"I enjoy working through problems with a team."',
        marks: 1,
        options: ['Strongly disagree', 'Disagree', 'Neutral', 'Agree', 'Strongly agree'],
      ),
      AItem(
        qid: 'pc5',
        section: 'Communication',
        fam: QFamily.rating,
        ev: QEval.manual,
        prompt: 'Rate your overall confidence going into this drive (1–10).',
        marks: 1,
        ratingMax: 10,
      ),
    ]),
  ],
);

// ============================================================================
// Drive funnel (mirrors sFunnel / metas). Eight stages + a gate divider.
// ============================================================================

enum StageStatus { passed, completed, pendingReview, failed, notStarted, locked, readonly }

class GStage {
  final String key; // aptitude / psychometric / technical / hr / techdef / comm / gd
  final String label;
  final String tag;
  final bool post; // post-gate
  final bool readonly;
  final String? voice; // hr / techdef / comm
  final bool gateBefore; // render the gate divider above this stage
  const GStage({
    required this.key,
    required this.label,
    required this.tag,
    this.post = false,
    this.readonly = false,
    this.voice,
    this.gateBefore = false,
  });
}

/// The canonical graded funnel (CSE / coding student). Technical is a coding stage.
const mockGradedFunnel = <GStage>[
  GStage(key: 'aptitude', label: 'Aptitude', tag: 'S3'),
  GStage(key: 'psychometric', label: 'Psychometric', tag: 'S6'),
  GStage(key: 'technical', label: 'Technical Test · Coding', tag: 'S4', post: true, gateBefore: true),
  GStage(key: 'hr', label: 'AI HR Interview', tag: 'S7', post: true, voice: 'hr'),
  GStage(key: 'techdef', label: 'AI Technical Defence', tag: 'S8', post: true, voice: 'techdef'),
  GStage(key: 'comm', label: 'AI Communication', tag: 'S9', post: true, voice: 'comm'),
  GStage(key: 'gd', label: 'Group Discussion', tag: 'GD', post: true, readonly: true),
];

class StageProg {
  final String status; // passed / completed / failed / none
  final int score;
  const StageProg(this.status, [this.score = 0]);
  bool get done => status == 'passed' || status == 'completed';
  bool get failed => status == 'failed';
}

/// Per-drive progress snapshots. `tcs` is mid-funnel (gate cleared → post-gate
/// stages actionable). `infosys` is an early/registration state (gate locked →
/// post-gate stages locked with reasons). Others fall back to `infosys`.
const Map<String, Map<String, StageProg>> mockDriveProgress = {
  'tcs': {
    'aptitude': StageProg('passed', 74),
    'psychometric': StageProg('completed', 78),
  },
  'infosys': {},
};

Map<String, StageProg> driveProgressFor(String driveId) =>
    mockDriveProgress[driveId] ?? const <String, StageProg>{};

bool gateClearedFor(Map<String, StageProg> prog) {
  final a = prog['aptitude'];
  final p = prog['psychometric'];
  return (a != null && a.status == 'passed') &&
      (p != null && (p.status == 'completed' || p.status == 'passed'));
}

// ============================================================================
// Aptitude (mirrors scripts.aptitude + aptitude screen values).
// ============================================================================

class AptQ {
  final String q;
  final List<String> opts;
  final int correct;
  const AptQ(this.q, this.opts, this.correct);
}

const mockAptitudeQs = <AptQ>[
  AptQ('A train travels 360 km in 4 hours. What is its average speed?', ['80 km/h', '90 km/h', '100 km/h', '120 km/h'], 1),
  AptQ('If 3x + 7 = 22, what is x?', ['3', '5', '7', '15'], 1),
  AptQ('Find the next number: 2, 6, 12, 20, 30, ?', ['36', '40', '42', '44'], 2),
  AptQ('A shirt marked ₹1200 is sold at 25% off. Sale price?', ['₹800', '₹900', '₹950', '₹1000'], 1),
  AptQ('Mouse : Pointer :: Keyboard : ?', ['Screen', 'Cursor', 'Monitor', 'Text input'], 3),
];

const aptitudePattern = 'Quantitative · Logical · Verbal';
const aptitudeAdaptiveNote = 'Difficulty adjusted to your pace';
const aptitudeTimerLabel = '10:00';
const aptitudeDurationSec = 600;
const aptitudeGateGraded = 60;
const aptitudeGatePractice = 50;

// ============================================================================
// Psychometric (mirrors scripts.psychometric + trait read-out).
// ============================================================================

const mockPsychStatements = <String>[
  'I stay calm when deadlines are tight.',
  'I prefer working through problems with a team.',
  'I adapt quickly when plans change.',
  'I double-check my work before submitting.',
  'I enjoy taking the lead on new tasks.',
  'I bounce back quickly after a setback.',
];

const psychLikertLabels = <String>['Strongly disagree', 'Disagree', 'Neutral', 'Agree', 'Strongly agree'];

class PsychTrait {
  final String label;
  final int value;
  const PsychTrait(this.label, this.value);
}

const mockPsychTraits = <PsychTrait>[
  PsychTrait('Resilience', 82),
  PsychTrait('Collaboration', 76),
  PsychTrait('Adaptability', 84),
  PsychTrait('Conscientiousness', 79),
];

// ============================================================================
// Technical (mirrors scripts.techAarav — coding path).
// ============================================================================

class CodeTest {
  final String name;
  final bool pass;
  const CodeTest(this.name, this.pass);
}

class TechMcq {
  final String q;
  final List<String> opts;
  final int correct;
  const TechMcq(this.q, this.opts, this.correct);
}

class TechShort {
  final String q;
  final String placeholder;
  const TechShort(this.q, this.placeholder);
}

const technicalTitle = 'Two Sum';
const technicalStatement =
    'Given an array nums and an integer target, return the indices of the two numbers that add up to target.';
const technicalSampleIn = 'nums = [2,7,11,15], target = 9';
const technicalSampleOut = '[0, 1]';
const technicalStarter = 'function twoSum(nums, target) {\n  // your code here\n}';

const mockTechTests = <CodeTest>[
  CodeTest('[2,7,11,15], 9', true),
  CodeTest('[3,2,4], 6', true),
  CodeTest('[3,3], 6', true),
  CodeTest('large input', false),
];

const mockTechMcq = <TechMcq>[
  TechMcq('Time complexity of binary search on a sorted array?', ['O(n)', 'O(log n)', 'O(n log n)', 'O(1)'], 1),
  TechMcq('Which structure uses FIFO ordering?', ['Stack', 'Queue', 'Tree', 'Graph'], 1),
  TechMcq('In SQL, which clause filters grouped rows?', ['WHERE', 'HAVING', 'ORDER BY', 'LIMIT'], 1),
];

const mockTechShort = <TechShort>[
  TechShort('Your CV lists a sorting feature — walk us through the time complexity you chose.', 'Type your answer (CV-aware)…'),
  TechShort('You built a caching layer under load — what did you measure to prove it helped?', 'Type your answer (CV-aware)…'),
];

const technicalResultScore = 76;
const technicalResultNote = 'Your technical stage passed. The next post-gate stages are unlocked.';

// ============================================================================
// AI Voice interview (mirrors scripts.voice + voice screen states).
// ============================================================================

class VoiceTurn {
  final String ai;
  final String student;
  const VoiceTurn(this.ai, this.student);
}

class VoiceModule {
  final String key;
  final String title;
  final String context;
  final List<VoiceTurn> turns;
  const VoiceModule({required this.key, required this.title, required this.context, required this.turns});
}

const mockVoiceModules = <String, VoiceModule>{
  'hr': VoiceModule(
    key: 'hr',
    title: 'AI HR Interview',
    context: 'Prepping your HR round — CV, JD and company context loaded.',
    turns: [
      VoiceTurn('Tell me about yourself and why this role interests you.',
          'I’m a final-year student focused on building reliable software. This role excites me because it pairs problem-solving with real product impact.'),
      VoiceTurn('Describe a time you faced a setback. How did you handle it?',
          'Our project API kept failing under load. I led a root-cause review, added caching, and we shipped on time.'),
      VoiceTurn('Where do you see yourself in three years?', 'Owning a product area end-to-end and mentoring juniors.'),
      VoiceTurn('Do you have any questions for us?', 'Yes — what does success look like in the first six months?'),
    ],
  ),
  'techdef': VoiceModule(
    key: 'techdef',
    title: 'AI Technical Defence',
    context: 'Prepping your Technical Defence — your CV projects are in context.',
    turns: [
      VoiceTurn('Your CV mentions a sorting feature. Explain its time complexity.',
          'I used merge sort — O(n log n) time, O(n) space, chosen for stable ordering on large lists.'),
      VoiceTurn('Why merge sort over quicksort here?',
          'Worst-case stays O(n log n), and stability mattered for tie-breaking by timestamp.'),
      VoiceTurn('How would you scale this beyond memory?',
          'External merge sort — chunk to disk, sort chunks, then k-way merge.'),
      VoiceTurn('How did you test it?',
          'Unit tests on edge cases plus a randomised property test against a reference sort.'),
    ],
  ),
  'comm': VoiceModule(
    key: 'comm',
    title: 'AI Communication',
    context: 'Communication practice — this module assesses your spoken English, not just the content.',
    turns: [
      VoiceTurn('In a few sentences, describe your hometown.',
          'I’m from Ahmedabad, a vibrant city known for its textiles, food, and the Sabarmati riverfront.'),
      VoiceTurn('Now explain a hobby you enjoy and why.',
          'I enjoy cricket because it teaches teamwork and staying composed under pressure.'),
      VoiceTurn('Please answer in English: what did you do last weekend?',
          'I visited a local book fair with friends and we discussed a few novels we had read.'),
      VoiceTurn('Summarise our conversation in one sentence.',
          'We talked about my city, my hobby, and how I spent my weekend.'),
    ],
  ),
};

/// Simulated voice error states (title, message, recovery CTA).
class VoiceError {
  final String title;
  final String message;
  final String cta;
  const VoiceError(this.title, this.message, this.cta);
}

const mockVoiceErrors = <String, VoiceError>{
  'disconnect': VoiceError('Connection dropped', 'Your session is saved. Resume right where you left off — nothing is lost.', 'Resume session'),
  'stt': VoiceError('Didn’t catch that', 'We couldn’t transcribe your answer clearly. Could you repeat that?', 'Try again'),
  'down': VoiceError('Service busy', 'The practice service is briefly unavailable. Try again shortly — your progress is saved.', 'Retry'),
};

const voiceUnavailableMsg =
    'Voice practice is temporarily unavailable. Your coordinator has paused it — check back soon. Nothing you’ve done is lost.';

const studentInitials = 'AS';

// ============================================================================
// Feedback reports (mirrors buildReport). GD is a read-only rubric (score null).
// ============================================================================

class FbReport {
  final String module;
  final String title;
  final int? score;
  final String takeaway;
  final List<String> strengths;
  final List<String> improve;
  final List<String> examples;
  final String confidence;
  final String? note;
  final bool readonly;
  /// Competency bars (label, 0–100) — AI interview breakdown or GD dimensions (score/5 → %).
  final List<(String, int)> competencies;
  const FbReport({
    required this.module,
    required this.title,
    this.score,
    required this.takeaway,
    required this.strengths,
    required this.improve,
    this.examples = const [],
    required this.confidence,
    this.note,
    this.readonly = false,
    this.competencies = const [],
  });
}

const mockReports = <String, FbReport>{
  'hr': FbReport(
    module: 'hr',
    title: 'AI HR Interview — Feedback',
    score: 78,
    takeaway: 'A confident, well-structured round — you lead with impact.',
    strengths: ['Clear STAR structure on the setback question', 'Warm, steady tone throughout'],
    improve: ['Trim filler words like “um” and “like”', 'Quantify outcomes with concrete numbers'],
    examples: ['On the setback question you named the action and result clearly.'],
    confidence: 'High',
    note: 'Regional-speech answers are translated — meaning is assessed, not accent.',
  ),
  'techdef': FbReport(
    module: 'techdef',
    title: 'AI Technical Defence — Feedback',
    score: 80,
    takeaway: 'Strong command of your project’s design choices.',
    strengths: ['Correct complexity analysis (O(n log n))', 'Justified the merge-sort trade-off well'],
    improve: ['Mention space complexity earlier', 'Add a concrete test example'],
    examples: ['You explained external merge sort for out-of-memory data.'],
    confidence: 'High',
    note: 'Questions were drawn from your CV projects.',
  ),
  'comm': FbReport(
    module: 'comm',
    title: 'AI Communication — Feedback',
    score: 72,
    takeaway: 'Clear, understandable English with room to vary delivery.',
    strengths: ['Clear pronunciation', 'Good sentence variety'],
    improve: ['Vary intonation for emphasis', 'Reduce pauses before answers'],
    examples: ['Your hometown description used vivid, well-formed sentences.'],
    confidence: 'Medium',
    note: 'Assessed on spoken English, not just content.',
  ),
  'gd': FbReport(
    module: 'gd',
    title: 'Group Discussion — Rubric',
    score: null,
    takeaway: 'GD is graded live by a panel — this is the rubric they use.',
    strengths: ['Content & relevance', 'Clarity of expression'],
    improve: ['Listening & building on others', 'Leadership without dominating'],
    examples: [],
    confidence: '—',
    readonly: true,
  ),
};

// ============================================================================
// Train-for-this-drive recommended videos (mirrors sDriveVideos). Title + meta.
// ============================================================================

class DriveVideo {
  final String title;
  final String meta;
  final String peerLabel;
  const DriveVideo(this.title, this.meta, this.peerLabel);
}

const mockDriveVideos = <DriveVideo>[
  DriveVideo('Time & Work — shortcut methods', 'Aptitude · 12:40', '131 students watched'),
  DriveVideo('DSA — two-pointer patterns', 'Technical · 15:48', '88 students watched'),
  DriveVideo('STAR method for HR rounds', 'Interview · 09:22', 'Be the first to watch'),
];
