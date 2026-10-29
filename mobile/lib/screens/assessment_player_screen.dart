import 'dart:async';
import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../core/auth.dart';
import '../core/pr_service.dart';
import '../core/test_proctor.dart';
import '../mock/assessment_fixtures.dart';
import '../theme.dart';
import '../widgets/pr_widgets.dart';
import 'assessment_common.dart';

/// Multi-format graded assessment player: intro → timed run (any of ~15 question
/// families, per-question evaluation pill) → 5-tier result.
///
/// Two modes: **live** (when [assessmentId] is set) fetches the definition from the PlaceReady
/// service, starts an attempt, and renders the server-scored result on submit; **fixture** (the
/// default) uses [assessment] with local grading.
class AssessmentPlayerScreen extends StatefulWidget {
  final AsmMetaX assessment;
  final String? assessmentId; // set → live mode
  final String? driveId;
  final String? title;
  const AssessmentPlayerScreen({
    super.key,
    this.assessment = mockGradedAssessment,
    this.assessmentId,
    this.driveId,
    this.title,
  });
  @override
  State<AssessmentPlayerScreen> createState() => _AssessmentPlayerScreenState();
}

enum _Phase { loading, intro, run, result }

class _AssessmentPlayerScreenState extends State<AssessmentPlayerScreen> {
  late _Phase _phase = _isLive ? _Phase.loading : _Phase.intro;
  int _idx = 0;
  final Map<String, Map<String, dynamic>> _resp = {};
  int _seconds = 0;
  Timer? _timer;

  // Live mode
  PrService? _pr;
  AsmMetaX? _def; // fetched definition
  String? _attemptId;
  String? _loadError;
  bool _submitting = false;
  AttemptResultDto? _serverResult;

  // Proctoring (SR 39) — app switches count toward the stage's limit; blocked pastes are only logged.
  AppSwitchWatcher? _watcher;
  int _violations = 0;
  int? _serverMax; // limit confirmed by the server (falls back to the definition's)
  bool _autoSubmitted = false;
  DateTime? _lastPasteReport;
  int get _maxViolations => _serverMax ?? _asm.maxViolations;

  bool get _isLive => widget.assessmentId != null;
  AsmMetaX get _asm => _isLive ? (_def ?? widget.assessment) : widget.assessment;
  List<AItem> get _flat => _asm.flat;

  @override
  void initState() {
    super.initState();
    _watcher = AppSwitchWatcher(onReturn: _onAppSwitch);
    if (_isLive) {
      _pr = PrService(context.read<AuthController>().prApi.dio);
      _loadDefinition();
    }
  }

  Future<void> _loadDefinition() async {
    setState(() {
      _phase = _Phase.loading;
      _loadError = null;
    });
    try {
      final def = await _pr!.assessmentDefinition(widget.assessmentId!);
      if (!mounted) return;
      setState(() {
        _def = def;
        _phase = _Phase.intro;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _loadError = e is PrApiException ? e.message : 'Could not load this assessment.';
        _phase = _Phase.loading;
      });
    }
  }

  @override
  void dispose() {
    _timer?.cancel();
    _watcher?.dispose();
    if (_guardsOn) unawaited(setBrowserTestGuards(false));
    super.dispose();
  }

  bool _guardsOn = false;
  bool get _hasCode => _flat.any((q) => q.fam == QFamily.code || q.fam == QFamily.sql);

  /// SR 17 — run a coding answer on the server (only in live mode with a runner configured).
  Future<CodeRunResultDto> Function(AItem q, String language, String source, String? stdin)? get _runCode {
    if (!_isLive || _attemptId == null || !_asm.codeRunner) return null;
    return (q, language, source, stdin) => _pr!.runCode(widget.assessmentId!, _attemptId!, questionId: q.qid, language: language, source: source, stdin: stdin);
  }

  Future<void> _begin() async {
    if (_isLive) {
      try {
        final attemptId = await _pr!.startAttempt(widget.assessmentId!);
        if (!mounted) return;
        _attemptId = attemptId;
      } catch (e) {
        if (!mounted) return;
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(e is PrApiException ? e.message : 'Could not start the attempt.')),
        );
        return;
      }
    }
    setState(() {
      _seconds = _asm.durationMin * 60;
      _phase = _Phase.run;
    });
    _watcher?.active = true;
    // Browser: no native context menu (right-click paste) + "leave page?" prompt while the test runs.
    _guardsOn = true;
    unawaited(setBrowserTestGuards(true));
    _timer = Timer.periodic(const Duration(seconds: 1), (_) {
      if (!mounted) return;
      setState(() => _seconds = _seconds > 0 ? _seconds - 1 : 0);
      if (_seconds == 0) _submit(reason: 'timeout');
    });
  }

  Future<void> _submit({String reason = 'manual'}) async {
    _timer?.cancel();
    _watcher?.active = false;
    if (_guardsOn) {
      _guardsOn = false;
      unawaited(setBrowserTestGuards(false));
    }
    if (_isLive) {
      if (_submitting) return;
      setState(() => _submitting = true);
      try {
        final result = await _pr!.submitAttempt(widget.assessmentId!, _attemptId!, _resp, submitReason: reason);
        if (!mounted) return;
        setState(() {
          _serverResult = result;
          _submitting = false;
          _phase = _Phase.result;
        });
      } catch (e) {
        if (!mounted) return;
        setState(() => _submitting = false);
        _watcher?.active = _phase == _Phase.run; // still taking the test → keep proctoring
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(e is PrApiException ? e.message : 'Could not submit — try again.')),
        );
      }
      return;
    }
    setState(() => _phase = _Phase.result);
  }

  // ---- proctoring (SR 39) ----

  /// The student came back after leaving the app. Logged on the attempt; warns, or auto-submits at the limit.
  Future<void> _onAppSwitch(int awaySec) async {
    if (!mounted || _phase != _Phase.run || _submitting) return;
    setState(() => _violations++);
    var autoSubmit = _maxViolations > 0 && _violations >= _maxViolations;
    if (_isLive && _attemptId != null) {
      try {
        final ack = await _pr!.reportViolation(widget.assessmentId!, _attemptId!, 'app_switch', awaySec: awaySec);
        if (!mounted) return;
        setState(() {
          _violations = ack.count > _violations ? ack.count : _violations;
          _serverMax = ack.max;
        });
        autoSubmit = ack.autoSubmit || (_maxViolations > 0 && _violations >= _maxViolations);
      } catch (_) {
        // Offline: keep the local count — the limit still applies.
      }
    }
    if (!mounted || _phase != _Phase.run) return;
    if (autoSubmit) {
      setState(() => _autoSubmitted = true);
      await _submit(reason: 'violations');
      return;
    }
    _showLeftWarning();
  }

  void _showLeftWarning() {
    final max = _maxViolations;
    showDialog<void>(
      context: context,
      builder: (ctx) => AlertDialog(
        icon: const Icon(Icons.warning_amber_rounded, color: PRColors.secondary, size: 32),
        title: Text(max > 0 ? 'Warning $_violations of $max' : 'You left the test'),
        content: Text(
          max > 0
              ? '${kIsWeb ? 'You switched away from the test tab.' : 'You left the test app.'} This is recorded for your TPO. If you leave $max time${max == 1 ? '' : 's'}, the test is submitted automatically.'
              : '${kIsWeb ? 'You switched away from the test tab.' : 'You left the test app.'} This is recorded and visible to your TPO.',
          style: const TextStyle(fontSize: 13, height: 1.5),
        ),
        actions: [
          FilledButton(
            onPressed: () => Navigator.pop(ctx),
            style: FilledButton.styleFrom(backgroundColor: PRColors.primary, foregroundColor: Colors.white),
            child: const Text('Continue test'),
          ),
        ],
      ),
    );
  }

  /// A paste into an answer was blocked. Logged for staff (throttled), never counted toward the limit.
  void _onPasteBlocked() {
    if (!mounted || _phase != _Phase.run) return;
    ScaffoldMessenger.of(context)
      ..hideCurrentSnackBar()
      ..showSnackBar(const SnackBar(content: Text('Paste is disabled during the test.'), duration: Duration(seconds: 2)));
    final now = DateTime.now();
    if (_lastPasteReport != null && now.difference(_lastPasteReport!).inSeconds < 3) return;
    _lastPasteReport = now;
    if (_isLive && _attemptId != null) {
      unawaited(_pr!.reportViolation(widget.assessmentId!, _attemptId!, 'paste_blocked').then((_) {}, onError: (_) {}));
    }
  }

  /// Leaving mid-test (Exit / system back) submits the attempt — an abandoned attempt still uses one up.
  Future<void> _confirmExit() async {
    if (_submitting) return;
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Submit and exit?'),
        content: Text(
          '$_answered of ${_flat.length} answered. Leaving now submits your test — you can\'t come back to this attempt.',
          style: const TextStyle(fontSize: 13, height: 1.5),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Keep going')),
          FilledButton(
            onPressed: () => Navigator.pop(ctx, true),
            style: FilledButton.styleFrom(backgroundColor: PRColors.primary, foregroundColor: Colors.white),
            child: const Text('Submit & exit'),
          ),
        ],
      ),
    );
    if (ok == true && mounted && _phase == _Phase.run) await _submit();
  }

  void _set(String qid, Map<String, dynamic> patch) {
    setState(() => _resp[qid] = {...?_resp[qid], ...patch});
  }

  String get _clock {
    final m = (_seconds ~/ 60).toString().padLeft(2, '0');
    final s = (_seconds % 60).toString().padLeft(2, '0');
    return '$m:$s';
  }

  int get _answered => _flat.where((q) => asmAnswered(q, _resp[q.qid] ?? const {})).length;

  @override
  Widget build(BuildContext context) {
    return PopScope(
      canPop: _phase != _Phase.run,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) _confirmExit();
      },
      child: Scaffold(
        backgroundColor: PRColors.background,
        body: SafeArea(
          child: switch (_phase) {
            _Phase.loading => _loadingOrError(),
            _Phase.intro => _intro(),
            _Phase.run => _run(),
            _Phase.result => _isLive && _serverResult != null ? _resultLive(_serverResult!) : _result(),
          },
        ),
      ),
    );
  }

  // ---- loading / load error (live mode) ----
  Widget _loadingOrError() {
    if (_loadError == null) return const Center(child: CircularProgressIndicator());
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(32),
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          Text(_loadError!, textAlign: TextAlign.center, style: const TextStyle(fontSize: 13, color: PRColors.muted)),
          const SizedBox(height: 14),
          Row(mainAxisAlignment: MainAxisAlignment.center, children: [
            TextButton(onPressed: () => Navigator.pop(context), child: const Text('Back')),
            const SizedBox(width: 8),
            FilledButton(
              onPressed: _loadDefinition,
              style: FilledButton.styleFrom(backgroundColor: PRColors.primary, foregroundColor: Colors.white),
              child: const Text('Retry'),
            ),
          ]),
        ]),
      ),
    );
  }

  // ---- intro ----
  Widget _intro() {
    return ListView(
      padding: const EdgeInsets.fromLTRB(18, 12, 18, 22),
      children: [
        Align(alignment: Alignment.centerLeft, child: TextButton.icon(onPressed: () => Navigator.pop(context), icon: const Icon(Icons.arrow_back, size: 16), label: const Text('Back'), style: TextButton.styleFrom(foregroundColor: PRColors.muted, padding: EdgeInsets.zero))),
        const SizedBox(height: 16),
        const Text('GATE · GRADED ASSESSMENT', style: TextStyle(fontSize: 11, fontWeight: FontWeight.w700, letterSpacing: 0.7, color: PRColors.primary)),
        const SizedBox(height: 8),
        Text(_asm.name, style: PR.serif(26)),
        const SizedBox(height: 16),
        Wrap(spacing: 8, runSpacing: 8, children: [
          _chip('${_flat.length} questions'),
          _chip('${_asm.totalMarks} marks'),
          _chip('${_asm.durationMin} min'),
          _chip('Cut-off ${_asm.cutoff}%', primary: true),
        ]),
        const SizedBox(height: 22),
        for (final s in _asm.sections) ...[
          PRCard(radius: 13, padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14), child: Row(children: [
            Expanded(child: Text(s.name, style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w600, color: PRColors.foreground))),
            Text('${s.questions.length} questions · ${s.questions.fold(0, (a, q) => a + q.marks)} marks', style: const TextStyle(fontSize: 11.5, color: PRColors.muted)),
          ])),
          const SizedBox(height: 9),
        ],
        const SizedBox(height: 9),
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 15, vertical: 13),
          decoration: BoxDecoration(color: PRColors.accent, border: Border.all(color: PRColors.border), borderRadius: BorderRadius.circular(12)),
          child: const Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Icon(Icons.info_outline, size: 18, color: PRColors.accentFg),
            SizedBox(width: 10),
            Expanded(child: Text('One timed attempt. Objective questions are scored instantly; written, coding and spoken answers are sent for AI or faculty evaluation.', style: TextStyle(fontSize: 12, color: PRColors.foreground, height: 1.5))),
          ]),
        ),
        const SizedBox(height: 10),
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 15, vertical: 13),
          decoration: BoxDecoration(color: PRColors.secondary.withValues(alpha: 0.07), border: Border.all(color: PRColors.secondary.withValues(alpha: 0.25)), borderRadius: BorderRadius.circular(12)),
          child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            const Icon(Icons.shield_outlined, size: 18, color: PRColors.secondary),
            const SizedBox(width: 10),
            Expanded(child: Text(
              'Proctored test: copy-paste is disabled, and ${kIsWeb ? 'switching tabs or windows' : 'leaving the app'} is recorded for your TPO.'
              '${_asm.maxViolations > 0 ? ' After ${_asm.maxViolations} time${_asm.maxViolations == 1 ? '' : 's'}, the test is submitted automatically.' : ''}',
              style: const TextStyle(fontSize: 12, color: PRColors.foreground, height: 1.5),
            )),
          ]),
        ),
        const SizedBox(height: 22),
        SizedBox(height: 52, child: FilledButton(onPressed: _begin, style: FilledButton.styleFrom(backgroundColor: PRColors.primary, foregroundColor: Colors.white, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14))), child: const Text('Start assessment', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w600)))),
      ],
    );
  }

  // ---- run ----
  Widget _run() {
    final q = _flat[_idx];
    return Column(children: [
      Container(
        padding: const EdgeInsets.fromLTRB(16, 14, 16, 12),
        decoration: const BoxDecoration(color: PRColors.card, border: Border(bottom: BorderSide(color: PRColors.border))),
        child: Column(children: [
          Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
            TextButton.icon(onPressed: _confirmExit, icon: const Icon(Icons.arrow_back, size: 16), label: const Text('Exit'), style: TextButton.styleFrom(foregroundColor: PRColors.muted, padding: EdgeInsets.zero)),
            Row(mainAxisSize: MainAxisSize.min, children: [
              if (_violations > 0) ...[
                Pill.tone(_maxViolations > 0 ? '$_violations/$_maxViolations warnings' : '$_violations left', PRColors.secondary),
                const SizedBox(width: 10),
              ],
              const Icon(Icons.schedule, size: 16, color: PRColors.foreground),
              const SizedBox(width: 6),
              Text(_clock, style: PR.mono(15)),
            ]),
          ]),
          const SizedBox(height: 8),
          Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
            Text('Question ${_idx + 1} of ${_flat.length}', style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: PRColors.foreground)),
            Text('$_answered of ${_flat.length} answered', style: const TextStyle(fontSize: 11, color: PRColors.muted)),
          ]),
        ]),
      ),
      Expanded(child: ListView(padding: const EdgeInsets.fromLTRB(16, 18, 16, 18), children: [
        Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
          Expanded(child: Text(q.section.toUpperCase(), style: PR.labelCaps)),
          Row(mainAxisSize: MainAxisSize.min, children: [EvalPill(q.ev), const SizedBox(width: 7), Text('${q.marks} mark${q.marks == 1 ? '' : 's'}', style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w600, color: PRColors.primary))]),
        ]),
        const SizedBox(height: 12),
        Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text('Q${_idx + 1}', style: PR.mono(13, color: PRColors.primary)),
          const SizedBox(width: 9),
          Expanded(child: Text(q.prompt, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600, color: PRColors.foreground, height: 1.45))),
        ]),
        const SizedBox(height: 16),
        QuestionRenderer(key: ValueKey(q.qid), q: q, resp: _resp[q.qid] ?? const {}, onSet: (patch) => _set(q.qid, patch), onPasteBlocked: _onPasteBlocked, onRunCode: _runCode),
        const SizedBox(height: 22),
        const Divider(color: PRColors.border),
        const SizedBox(height: 12),
        const Text('QUESTIONS', style: PR.labelCaps),
        const SizedBox(height: 9),
        Wrap(spacing: 7, runSpacing: 7, children: [for (int i = 0; i < _flat.length; i++) _palette(i)]),
      ])),
      Container(
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 18),
        decoration: const BoxDecoration(color: PRColors.card, border: Border(top: BorderSide(color: PRColors.border))),
        child: Row(children: [
          if (_idx > 0) ...[
            SizedBox(height: 48, child: OutlinedButton(onPressed: () => setState(() => _idx--), style: OutlinedButton.styleFrom(side: const BorderSide(color: PRColors.border), foregroundColor: PRColors.foreground, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)), padding: const EdgeInsets.symmetric(horizontal: 20)), child: const Text('Back', style: TextStyle(fontWeight: FontWeight.w600)))),
            const SizedBox(width: 10),
          ],
          Expanded(child: SizedBox(height: 48, child: FilledButton(
            onPressed: _submitting ? null : (_idx < _flat.length - 1 ? () => setState(() => _idx++) : _submit),
            style: FilledButton.styleFrom(backgroundColor: PRColors.primary, foregroundColor: Colors.white, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12))),
            child: _submitting
                ? Row(mainAxisAlignment: MainAxisAlignment.center, mainAxisSize: MainAxisSize.min, children: [
                    const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white)),
                    if (_hasCode) ...[const SizedBox(width: 10), const Text('Grading your code…', style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w600))],
                  ])
                : Text(_idx < _flat.length - 1 ? 'Next question' : 'Submit assessment', style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w600)),
          ))),
        ]),
      ),
    ]);
  }

  Widget _palette(int i) {
    final answered = asmAnswered(_flat[i], _resp[_flat[i].qid] ?? const {});
    final current = i == _idx;
    return GestureDetector(
      onTap: () => setState(() => _idx = i),
      child: Container(
        width: 34,
        height: 34,
        alignment: Alignment.center,
        decoration: BoxDecoration(
          color: current ? PRColors.primary : answered ? PRColors.primary.withValues(alpha: 0.14) : PRColors.card,
          border: Border.all(color: current ? PRColors.primary : answered ? PRColors.primary.withValues(alpha: 0.4) : PRColors.border, width: 1.5),
          borderRadius: BorderRadius.circular(9),
        ),
        child: Text('${i + 1}', style: PR.mono(12.5, color: current ? Colors.white : PRColors.foreground)),
      ),
    );
  }

  // ---- result (5-tier band, marks-weighted) ----
  Widget _result() {
    double earned = 0, possible = 0;
    int autoN = 0, aiN = 0, reviewN = 0, correctN = 0;
    final secAgg = <String, ({double e, double p})>{};
    for (final q in _flat) {
      final g = gradeAsmItem(q, _resp[q.qid] ?? const {});
      final agg = secAgg[q.section] ?? (e: 0.0, p: 0.0);
      if (g.auto) {
        autoN++;
        possible += q.marks;
        final e = q.marks * g.frac;
        earned += e;
        secAgg[q.section] = (e: agg.e + e, p: agg.p + q.marks);
        if (g.frac >= 0.999) correctN++;
      } else if (g.ai) {
        aiN++;
      } else {
        reviewN++;
      }
    }
    final pct = possible > 0 ? (earned / possible * 100).round() : 0;
    final band = bandLabelFor(pct);
    final bandColor = bandColorFor(pct);
    final passed = pct >= _asm.cutoff;
    final hasPending = (aiN + reviewN) > 0;

    return ListView(
      padding: const EdgeInsets.fromLTRB(18, 24, 18, 22),
      children: [
        const Center(child: Text('SUBMITTED', style: PR.labelCaps)),
        const SizedBox(height: 18),
        Center(child: ScoreRing(pct: pct, size: 132, color: bandColor, sub: 'auto-scored')),
        const SizedBox(height: 16),
        Center(child: Wrap(spacing: 8, runSpacing: 8, alignment: WrapAlignment.center, children: [
          Pill.tone(band, bandColor),
          Pill.tone(passed ? 'Cleared the cut-off' : 'Below the cut-off', passed ? PRColors.primary : PRColors.secondary),
        ])),
        const SizedBox(height: 22),
        PRCard(radius: 14, child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text('$correctN of $autoN auto-scored correct', style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600, color: PRColors.foreground)),
          const SizedBox(height: 3),
          Text('Cut-off ${_asm.cutoff}% · gate unlocks the next stage', style: const TextStyle(fontSize: 11.5, color: PRColors.muted)),
          const SizedBox(height: 16),
          for (final s in _asm.sections) ...[_secBreak(s.name, secAgg[s.name]), const SizedBox(height: 11)],
        ])),
        if (_autoSubmitted || _violations > 0) ...[
          const SizedBox(height: 14),
          _proctorNote(_autoSubmitted
              ? 'Submitted automatically — you left the app $_violations time${_violations == 1 ? '' : 's'}.'
              : 'You left the app $_violations time${_violations == 1 ? '' : 's'} during this test.'),
        ],
        if (hasPending) ...[
          const SizedBox(height: 14),
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 15, vertical: 13),
            decoration: BoxDecoration(color: PRColors.secondary.withValues(alpha: 0.07), border: Border.all(color: PRColors.secondary.withValues(alpha: 0.25)), borderRadius: BorderRadius.circular(12)),
            child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
              const Icon(Icons.auto_awesome, size: 18, color: PRColors.secondary),
              const SizedBox(width: 10),
              Expanded(child: Text.rich(TextSpan(style: const TextStyle(fontSize: 12, color: PRColors.foreground, height: 1.5), children: [
                TextSpan(text: '$aiN', style: const TextStyle(fontWeight: FontWeight.w700)),
                const TextSpan(text: ' sent for AI evaluation · '),
                TextSpan(text: '$reviewN', style: const TextStyle(fontWeight: FontWeight.w700)),
                const TextSpan(text: ' for faculty review. Your full score updates once those are graded.'),
              ]))),
            ]),
          ),
        ],
        const SizedBox(height: 20),
        SizedBox(height: 50, child: FilledButton(onPressed: () => Navigator.pop(context), style: FilledButton.styleFrom(backgroundColor: PRColors.primary, foregroundColor: Colors.white, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(13))), child: const Text('Back to drive', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w600)))),
      ],
    );
  }

  Widget _secBreak(String name, ({double e, double p})? agg) {
    final has = agg != null && agg.p > 0;
    final frac = has ? agg.e / agg.p : 0.0;
    final label = has ? '${(frac * 100).round()}%' : '—';
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
        Text(name, style: const TextStyle(fontSize: 12, color: PRColors.foreground)),
        Text(label, style: PR.mono(11.5, weight: FontWeight.w700)),
      ]),
      const SizedBox(height: 5),
      ClipRRect(borderRadius: BorderRadius.circular(999), child: LinearProgressIndicator(value: frac, minHeight: 7, backgroundColor: PRColors.muted.withValues(alpha: 0.35), color: PRColors.primary)),
    ]);
  }

  // ---- result (live, server-scored) ----
  Widget _resultLive(AttemptResultDto r) {
    final bandColor = bandColorFor(r.pct);
    return ListView(
      padding: const EdgeInsets.fromLTRB(18, 24, 18, 22),
      children: [
        const Center(child: Text('SUBMITTED', style: PR.labelCaps)),
        const SizedBox(height: 18),
        Center(child: ScoreRing(pct: r.pct, size: 132, color: bandColor, sub: 'auto-scored')),
        const SizedBox(height: 16),
        Center(child: Wrap(spacing: 8, runSpacing: 8, alignment: WrapAlignment.center, children: [
          if (r.band.isNotEmpty) Pill.tone(r.band, bandColor),
          // Written answers still to grade → pass/fail isn't known yet (the stage is held as "Awaiting review").
          if (r.hasPending)
            Pill.tone('Awaiting review', PRColors.accentFg)
          else
            Pill.tone(r.passed ? 'Cleared the cut-off' : 'Below the cut-off', r.passed ? PRColors.primary : PRColors.secondary),
        ])),
        const SizedBox(height: 22),
        PRCard(radius: 14, child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text('${r.correctN} of ${r.autoN} auto-scored correct', style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600, color: PRColors.foreground)),
          const SizedBox(height: 3),
          Text('Cut-off ${r.cutoff}% · gate unlocks the next stage', style: const TextStyle(fontSize: 11.5, color: PRColors.muted)),
          const SizedBox(height: 16),
          for (final s in r.sections) ...[_secBar(s.name, s.possible > 0 ? s.pct / 100 : null), const SizedBox(height: 11)],
        ])),
        if (r.submitReason == 'violations' || r.violationCount > 0) ...[
          const SizedBox(height: 14),
          _proctorNote(
            r.submitReason == 'violations'
                ? 'Submitted automatically — you left the app ${r.violationCount} time${r.violationCount == 1 ? '' : 's'}.'
                : 'You left the app ${r.violationCount} time${r.violationCount == 1 ? '' : 's'} during this test. This is visible to your TPO.',
          ),
        ],
        if (r.hasPending) ...[
          const SizedBox(height: 14),
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 15, vertical: 13),
            decoration: BoxDecoration(color: PRColors.secondary.withValues(alpha: 0.07), border: Border.all(color: PRColors.secondary.withValues(alpha: 0.25)), borderRadius: BorderRadius.circular(12)),
            child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
              const Icon(Icons.auto_awesome, size: 18, color: PRColors.secondary),
              const SizedBox(width: 10),
              Expanded(child: Text.rich(TextSpan(style: const TextStyle(fontSize: 12, color: PRColors.foreground, height: 1.5), children: [
                TextSpan(text: '${r.aiN}', style: const TextStyle(fontWeight: FontWeight.w700)),
                const TextSpan(text: ' sent for AI evaluation · '),
                TextSpan(text: '${r.reviewN}', style: const TextStyle(fontWeight: FontWeight.w700)),
                const TextSpan(text: ' for faculty review. Your full score updates once those are graded.'),
              ]))),
            ]),
          ),
        ],
        const SizedBox(height: 20),
        SizedBox(height: 50, child: FilledButton(onPressed: () => Navigator.pop(context), style: FilledButton.styleFrom(backgroundColor: PRColors.primary, foregroundColor: Colors.white, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(13))), child: const Text('Back to drive', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w600)))),
      ],
    );
  }

  /// A single section progress bar from a 0..1 fraction (null → not auto-scored).
  Widget _secBar(String name, double? frac) {
    final has = frac != null;
    final label = has ? '${(frac * 100).round()}%' : '—';
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
        Text(name, style: const TextStyle(fontSize: 12, color: PRColors.foreground)),
        Text(label, style: PR.mono(11.5, weight: FontWeight.w700)),
      ]),
      const SizedBox(height: 5),
      ClipRRect(borderRadius: BorderRadius.circular(999), child: LinearProgressIndicator(value: has ? frac : 0, minHeight: 7, backgroundColor: PRColors.muted.withValues(alpha: 0.35), color: PRColors.primary)),
    ]);
  }

  Widget _proctorNote(String text) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 15, vertical: 13),
        decoration: BoxDecoration(color: PRColors.secondary.withValues(alpha: 0.07), border: Border.all(color: PRColors.secondary.withValues(alpha: 0.25)), borderRadius: BorderRadius.circular(12)),
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          const Icon(Icons.shield_outlined, size: 18, color: PRColors.secondary),
          const SizedBox(width: 10),
          Expanded(child: Text(text, style: const TextStyle(fontSize: 12, color: PRColors.foreground, height: 1.5))),
        ]),
      );

  Widget _chip(String text, {bool primary = false}) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
        decoration: BoxDecoration(color: primary ? PRColors.primary.withValues(alpha: 0.1) : PRColors.accent, borderRadius: BorderRadius.circular(999)),
        child: Text(text, style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w600, color: primary ? PRColors.primary : PRColors.foreground)),
      );
}
