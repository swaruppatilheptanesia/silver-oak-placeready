import 'dart:async';
import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../core/auth.dart';
import '../core/pr_service.dart';
import '../core/test_proctor.dart';
import '../mock/assessment_fixtures.dart';
import '../theme.dart';
import '../widgets/ui.dart';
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
      builder: (ctx) {
        final pr = ctx.pr;
        return AlertDialog(
          icon: Icon(Icons.warning_amber_rounded, color: pr.amber, size: 32),
          title: Text(max > 0 ? 'Warning $_violations of $max' : 'You left the test'),
          content: Text(
            max > 0
                ? '${kIsWeb ? 'You switched away from the test tab.' : 'You left the test app.'} This is recorded for your TPO. If you leave $max time${max == 1 ? '' : 's'}, the test is submitted automatically.'
                : '${kIsWeb ? 'You switched away from the test tab.' : 'You left the test app.'} This is recorded and visible to your TPO.',
            style: TextStyle(fontSize: 14, height: 1.5, color: pr.ink2),
          ),
          actions: [FilledButton(onPressed: () => Navigator.pop(ctx), child: const Text('Continue test'))],
        );
      },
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
          style: TextStyle(fontSize: 14, height: 1.5, color: ctx.pr.ink2),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Keep going')),
          FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Submit & exit')),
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
        backgroundColor: context.pr.bg,
        body: SafeArea(
          child: AnimatedSwitcher(
            duration: MediaQuery.maybeDisableAnimationsOf(context) ?? false ? Duration.zero : const Duration(milliseconds: 300),
            child: KeyedSubtree(
              key: ValueKey(_phase),
              child: switch (_phase) {
                _Phase.loading => _loadingOrError(),
                _Phase.intro => _intro(),
                _Phase.run => _run(),
                _Phase.result => _isLive && _serverResult != null ? _resultLive(_serverResult!) : _result(),
              },
            ),
          ),
        ),
      ),
    );
  }

  bool get _isDrive => widget.driveId != null;

  // ---- loading / load error (live mode) ----
  Widget _loadingOrError() {
    if (_loadError == null) {
      return ListView(padding: const EdgeInsets.all(20), children: const [
        Skeleton(width: 42, height: 42, radius: 21),
        SizedBox(height: 28),
        Skeleton(width: 160, height: 14),
        SizedBox(height: 12),
        Skeleton(width: 260, height: 36),
        SizedBox(height: 24),
        Skeleton(height: 86, radius: 16),
        SizedBox(height: 16),
        Skeleton(height: 160, radius: 22),
      ]);
    }
    return Column(children: [
      Align(alignment: Alignment.centerLeft, child: Padding(padding: const EdgeInsets.fromLTRB(16, 6, 16, 0), child: CircleIconButton(icon: Icons.arrow_back_rounded, tooltip: 'Back', onTap: () => Navigator.pop(context)))),
      Expanded(
        child: Center(
          child: EmptyState(icon: Icons.cloud_off_rounded, tone: PrTone.red, title: 'Couldn’t load this test', body: _loadError, actionLabel: 'Retry', onAction: _loadDefinition),
        ),
      ),
    ]);
  }

  // ---- intro (stage briefing) ----
  Widget _intro() {
    final pr = context.pr;
    final checks = <String>[
      'One timed attempt — answers save as you go and submit when time runs out.',
      'Objective questions are scored instantly; written, coding and spoken answers go for AI or faculty evaluation.',
      'Proctored: copy-paste is disabled, and ${kIsWeb ? 'switching tabs or windows' : 'leaving the app'} is recorded for your TPO.'
          '${_asm.maxViolations > 0 ? ' After ${_asm.maxViolations} time${_asm.maxViolations == 1 ? '' : 's'}, the test is submitted automatically.' : ''}',
      if (_hasCode) 'Includes coding questions — write your answer in the editor${_asm.codeRunner ? ' and run it against sample tests' : ''}.',
    ];
    return Column(children: [
      Expanded(
        child: ListView(
          padding: const EdgeInsets.fromLTRB(20, 6, 20, 20),
          children: [
            Align(alignment: Alignment.centerLeft, child: CircleIconButton(icon: Icons.arrow_back_rounded, tooltip: 'Back', onTap: () => Navigator.pop(context))),
            const SizedBox(height: 24),
            FadeUp(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                CapsLabel(_isDrive ? 'Graded round${widget.title != null && widget.title != _asm.name ? ' · ${widget.title}' : ''}' : 'Practice · not graded'),
                const SizedBox(height: 8),
                Text(_asm.name, style: PR.serif(36, color: pr.ink)),
                const SizedBox(height: 18),
                Row(children: [
                  _statTile('${_flat.length}', 'questions'),
                  const SizedBox(width: 8),
                  _statTile('${_asm.durationMin}', 'minutes'),
                  const SizedBox(width: 8),
                  _statTile('${_asm.cutoff}%', 'to clear'),
                ]),
              ]),
            ),
            if (_asm.sections.isNotEmpty) ...[
              const SectionHeader('Sections', padding: EdgeInsets.fromLTRB(4, 24, 4, 10)),
              FadeUp(
                delay: const Duration(milliseconds: 60),
                child: Container(
                  decoration: BoxDecoration(color: pr.surface, border: Border.all(color: pr.line), borderRadius: BorderRadius.circular(PR.radiusLg)),
                  child: Column(children: [
                    for (var i = 0; i < _asm.sections.length; i++) ...[
                      if (i > 0) Divider(height: 1, indent: 16, endIndent: 16, color: pr.line),
                      Padding(
                        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
                        child: Row(children: [
                          Expanded(child: Text(_asm.sections[i].name, style: TextStyle(fontSize: 15, fontWeight: FontWeight.w600, color: pr.ink))),
                          Text(
                            '${_asm.sections[i].questions.length} Q · ${_asm.sections[i].questions.fold(0, (a, q) => a + q.marks)} marks',
                            style: PR.mono(13, weight: FontWeight.w500, color: pr.ink3),
                          ),
                        ]),
                      ),
                    ],
                  ]),
                ),
              ),
              Padding(
                padding: const EdgeInsets.fromLTRB(4, 8, 4, 0),
                child: Text('${_asm.totalMarks} marks in total', style: TextStyle(fontSize: 13, color: pr.ink3)),
              ),
            ],
            const SizedBox(height: 22),
            Text('Before you start', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w600, color: pr.ink)),
            const SizedBox(height: 10),
            for (final c in checks)
              Padding(
                padding: const EdgeInsets.only(bottom: 10),
                child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Padding(padding: const EdgeInsets.only(top: 1), child: Icon(Icons.check_rounded, size: 18, color: pr.priText)),
                  const SizedBox(width: 10),
                  Expanded(child: Text(c, style: TextStyle(fontSize: 14.5, height: 1.4, color: pr.ink2))),
                ]),
              ),
          ],
        ),
      ),
      Padding(
        padding: const EdgeInsets.fromLTRB(20, 8, 20, 16),
        child: PrimaryButton(label: _isDrive ? 'Begin round' : 'Begin test', trailingIcon: Icons.arrow_forward_rounded, height: 56, loading: _starting, onPressed: _starting ? null : _beginTapped),
      ),
    ]);
  }

  bool _starting = false;
  Future<void> _beginTapped() async {
    setState(() => _starting = true);
    await _begin();
    if (mounted) setState(() => _starting = false);
  }

  Widget _statTile(String v, String l) {
    final pr = context.pr;
    return Expanded(
      child: Container(
        padding: const EdgeInsets.all(12),
        decoration: BoxDecoration(color: pr.surface2, borderRadius: BorderRadius.circular(PR.radius)),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(v, style: PR.mono(20, color: pr.ink)),
          const SizedBox(height: 2),
          Text(l, style: TextStyle(fontSize: 12.5, color: pr.ink2)),
        ]),
      ),
    );
  }

  // ---- run ----
  Widget _run() {
    final pr = context.pr;
    final q = _flat[_idx];
    final last = _idx >= _flat.length - 1;
    final lowTime = _seconds <= 60;
    final many = _flat.length > 20;
    return Column(children: [
      Padding(
        padding: const EdgeInsets.fromLTRB(16, 6, 16, 0),
        child: Row(children: [
          CircleIconButton(icon: Icons.close_rounded, size: 40, tooltip: 'Exit test', onTap: _confirmExit),
          const SizedBox(width: 12),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(_asm.name, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 15, fontWeight: FontWeight.w600, color: pr.ink)),
              Text('$_answered of ${_flat.length} answered', style: TextStyle(fontSize: 12.5, color: pr.ink3)),
            ]),
          ),
          const SizedBox(width: 8),
          Semantics(
            label: 'Time left $_clock',
            child: AnimatedContainer(
              duration: const Duration(milliseconds: 300),
              height: 36,
              padding: const EdgeInsets.symmetric(horizontal: 12),
              decoration: BoxDecoration(
                color: lowTime ? pr.redSoft : pr.surface,
                border: Border.all(color: lowTime ? pr.red.withValues(alpha: 0.4) : pr.line),
                borderRadius: BorderRadius.circular(12),
              ),
              child: Row(mainAxisSize: MainAxisSize.min, children: [
                Icon(Icons.schedule_rounded, size: 15, color: lowTime ? pr.redText : pr.ink3),
                const SizedBox(width: 6),
                Text(_clock, style: PR.mono(15, color: lowTime ? pr.redText : pr.ink)),
              ]),
            ),
          ),
        ]),
      ),
      Padding(
        padding: const EdgeInsets.fromLTRB(16, 16, 16, 0),
        child: many
            ? Row(children: [
                Expanded(
                  child: ClipRRect(
                    borderRadius: BorderRadius.circular(3),
                    child: LinearProgressIndicator(value: _flat.isEmpty ? 0 : _answered / _flat.length, minHeight: 6, backgroundColor: pr.line2, color: pr.pri),
                  ),
                ),
                const SizedBox(width: 10),
                TextButton.icon(
                  onPressed: _openPalette,
                  icon: const Icon(Icons.grid_view_rounded, size: 16),
                  label: const Text('All questions'),
                  style: TextButton.styleFrom(visualDensity: VisualDensity.compact),
                ),
              ])
            : Row(children: [
                for (int i = 0; i < _flat.length; i++) ...[
                  if (i > 0) const SizedBox(width: 5),
                  Expanded(
                    child: Semantics(
                      button: true,
                      label: 'Question ${i + 1}${asmAnswered(_flat[i], _resp[_flat[i].qid] ?? const {}) ? ', answered' : ''}',
                      child: GestureDetector(
                        key: ValueKey('q-seg-$i'),
                        behavior: HitTestBehavior.opaque,
                        onTap: () => setState(() => _idx = i),
                        child: Padding(
                          padding: const EdgeInsets.symmetric(vertical: 8),
                          child: AnimatedContainer(
                            duration: const Duration(milliseconds: 300),
                            height: 6,
                            decoration: BoxDecoration(
                              color: i == _idx ? pr.ink : (asmAnswered(_flat[i], _resp[_flat[i].qid] ?? const {}) ? pr.pri : pr.line2),
                              borderRadius: BorderRadius.circular(3),
                            ),
                          ),
                        ),
                      ),
                    ),
                  ),
                ],
              ]),
      ),
      Padding(
        padding: EdgeInsets.fromLTRB(20, many ? 4 : 4, 20, 0),
        child: Row(children: [
          Expanded(
            child: Text('Q${_idx + 1} / ${_flat.length} · ${q.section}'.toUpperCase(),
                maxLines: 1, overflow: TextOverflow.ellipsis, style: PR.caps(color: pr.ink3)),
          ),
          if (_violations > 0) ...[
            StatusChip(_maxViolations > 0 ? '$_violations/$_maxViolations warnings' : '$_violations left', tone: PrTone.amber, dense: true),
            const SizedBox(width: 8),
          ],
          const _ProctoredBadge(),
        ]),
      ),
      Expanded(
        child: ListView(
          key: PageStorageKey('q-${q.qid}'),
          padding: const EdgeInsets.fromLTRB(20, 14, 20, 24),
          children: [
            Row(children: [
              EvalPill(q.ev),
              const SizedBox(width: 8),
              Text('${q.marks} mark${q.marks == 1 ? '' : 's'}', style: PR.mono(12.5, weight: FontWeight.w500, color: pr.ink3)),
            ]),
            const SizedBox(height: 12),
            Text(q.prompt, style: TextStyle(fontSize: 22, fontWeight: FontWeight.w500, height: 1.35, letterSpacing: -0.3, color: pr.ink)),
            const SizedBox(height: 22),
            QuestionRenderer(key: ValueKey(q.qid), q: q, resp: _resp[q.qid] ?? const {}, onSet: (patch) => _set(q.qid, patch), onPasteBlocked: _onPasteBlocked, onRunCode: _runCode),
          ],
        ),
      ),
      Container(
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 16),
        decoration: BoxDecoration(color: pr.bg, border: Border(top: BorderSide(color: pr.line))),
        child: Row(children: [
          Opacity(
            opacity: _idx > 0 ? 1 : 0.4,
            child: SizedBox(
              width: 56,
              height: 56,
              child: Material(
                color: pr.surface,
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18), side: BorderSide(color: pr.line2)),
                child: InkWell(
                  borderRadius: BorderRadius.circular(18),
                  onTap: _idx > 0 && !_submitting ? () => setState(() => _idx--) : null,
                  child: Tooltip(message: 'Previous question', child: Icon(Icons.chevron_left_rounded, color: pr.ink)),
                ),
              ),
            ),
          ),
          const SizedBox(width: 10),
          Expanded(
            child: PrimaryButton(
              height: 56,
              loading: _submitting,
              label: _submitting ? (_hasCode ? 'Grading your code…' : 'Submitting…') : (last ? 'Submit test' : 'Next question'),
              trailingIcon: _submitting ? null : (last ? Icons.check_rounded : Icons.arrow_forward_rounded),
              onPressed: _submitting ? null : (last ? _submit : () => setState(() => _idx++)),
            ),
          ),
        ]),
      ),
    ]);
  }

  void _openPalette() {
    showPrSheet<void>(context, builder: (ctx) {
      final pr = ctx.pr;
      return SingleChildScrollView(
        padding: const EdgeInsets.fromLTRB(20, 18, 20, 24),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
          Text('All questions', style: TextStyle(fontSize: 22, fontWeight: FontWeight.w700, color: pr.ink)),
          const SizedBox(height: 4),
          Text('$_answered of ${_flat.length} answered', style: TextStyle(fontSize: 14, color: pr.ink3)),
          const SizedBox(height: 16),
          Wrap(spacing: 8, runSpacing: 8, children: [
            for (int i = 0; i < _flat.length; i++)
              _paletteTile(ctx, i),
          ]),
        ]),
      );
    });
  }

  Widget _paletteTile(BuildContext ctx, int i) {
    final pr = ctx.pr;
    final answered = asmAnswered(_flat[i], _resp[_flat[i].qid] ?? const {});
    final current = i == _idx;
    return Semantics(
      button: true,
      label: 'Question ${i + 1}${answered ? ', answered' : ''}',
      child: GestureDetector(
        onTap: () {
          setState(() => _idx = i);
          Navigator.pop(ctx);
        },
        child: Container(
          width: 44,
          height: 44,
          alignment: Alignment.center,
          decoration: BoxDecoration(
            color: current ? pr.ink : answered ? pr.priSoft : pr.surface,
            border: Border.all(color: current ? pr.ink : answered ? pr.pri : pr.line2, width: 1.5),
            borderRadius: BorderRadius.circular(12),
          ),
          child: Text('${i + 1}', style: PR.mono(13, color: current ? pr.bg : answered ? pr.priText : pr.ink)),
        ),
      ),
    );
  }

  // ---- result (fixture mode: local, marks-weighted) ----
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
    return _resultView(
      pct: pct,
      band: bandLabelFor(pct),
      pending: false,
      passed: pct >= _asm.cutoff,
      correctN: correctN,
      autoN: autoN,
      cutoff: _asm.cutoff,
      sections: [
        for (final s in _asm.sections)
          (name: s.name, frac: (secAgg[s.name]?.p ?? 0) > 0 ? secAgg[s.name]!.e / secAgg[s.name]!.p : null),
      ],
      proctorNote: _autoSubmitted || _violations > 0
          ? (_autoSubmitted
              ? 'Submitted automatically — you left the app $_violations time${_violations == 1 ? '' : 's'}.'
              : 'You left the app $_violations time${_violations == 1 ? '' : 's'} during this test.')
          : null,
      aiN: aiN,
      reviewN: reviewN,
    );
  }

  // ---- result (live, server-scored) ----
  Widget _resultLive(AttemptResultDto r) => _resultView(
        pct: r.pct,
        band: r.band,
        // Written answers still to grade → pass/fail isn't known yet (the stage is held as "Awaiting review").
        pending: r.hasPending,
        passed: r.passed,
        correctN: r.correctN,
        autoN: r.autoN,
        cutoff: r.cutoff,
        sections: [for (final s in r.sections) (name: s.name, frac: s.possible > 0 ? s.pct / 100 : null)],
        proctorNote: r.submitReason == 'violations' || r.violationCount > 0
            ? (r.submitReason == 'violations'
                ? 'Submitted automatically — you left the app ${r.violationCount} time${r.violationCount == 1 ? '' : 's'}.'
                : 'You left the app ${r.violationCount} time${r.violationCount == 1 ? '' : 's'} during this test. This is visible to your TPO.')
            : null,
        aiN: r.aiN,
        reviewN: r.reviewN,
      );

  Widget _resultView({
    required int pct,
    required String band,
    required bool pending,
    required bool passed,
    required int correctN,
    required int autoN,
    required int cutoff,
    required List<({String name, double? frac})> sections,
    required String? proctorNote,
    required int aiN,
    required int reviewN,
  }) {
    final pr = context.pr;
    final tone = pr.band(pct);
    final glow = pending ? pr.amberSoft : (passed ? pr.priSoft : pr.redSoft);
    final title = pending ? 'Awaiting review' : (passed ? 'Cleared the cut-off' : 'Below the cut-off');
    final sub = pending
        ? 'Your auto-scored part is in. The full score updates once the remaining answers are graded.'
        : passed
            ? (_isDrive ? 'Nicely done — you scored above the $cutoff% pass mark.' : 'You scored above the $cutoff% pass mark. Practice never changes your readiness.')
            : (_isDrive ? 'You scored below the $cutoff% pass mark this time.' : 'Below the $cutoff% pass mark — practice as often as you like.');
    return Stack(children: [
      Positioned(
        top: -140,
        left: 0,
        right: 0,
        child: Center(
          child: Container(width: 420, height: 420, decoration: BoxDecoration(shape: BoxShape.circle, gradient: RadialGradient(colors: [glow, glow.withValues(alpha: 0)], stops: const [0, 0.7]))),
        ),
      ),
      Column(children: [
        Expanded(
          child: ListView(
            padding: const EdgeInsets.fromLTRB(24, 48, 24, 20),
            children: [
              Center(
                child: RingGauge(value: pct, size: 188, stroke: 12, color: tone.solid, sub: 'score', numberStyle: PR.mono(56, color: pr.ink)),
              ),
              const SizedBox(height: 26),
              FadeUp(delay: const Duration(milliseconds: 250), child: Text(title, textAlign: TextAlign.center, style: PR.serif(38, color: pr.ink))),
              const SizedBox(height: 10),
              FadeUp(
                delay: const Duration(milliseconds: 330),
                child: Text(sub, textAlign: TextAlign.center, style: TextStyle(fontSize: 15, height: 1.5, color: pr.ink2)),
              ),
              if (band.isNotEmpty) ...[
                const SizedBox(height: 14),
                Center(child: StatusChip(band, tone: pct >= 75 ? PrTone.pri : (pct >= 58 ? PrTone.amber : PrTone.red))),
              ],
              const SizedBox(height: 26),
              FadeUp(
                delay: const Duration(milliseconds: 420),
                child: Row(children: [
                  _resultTile('$correctN / $autoN', 'correct'),
                  const SizedBox(width: 8),
                  _resultTile('$pct%', 'score'),
                  const SizedBox(width: 8),
                  _resultTile('$cutoff%', 'cut-off'),
                ]),
              ),
              if (sections.isNotEmpty) ...[
                const SizedBox(height: 12),
                FadeUp(
                  delay: const Duration(milliseconds: 480),
                  child: PrCard(
                    shadow: false,
                    child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      CapsLabel('By section', color: pr.ink3),
                      const SizedBox(height: 12),
                      for (var i = 0; i < sections.length; i++) ...[
                        if (i > 0) const SizedBox(height: 12),
                        ScoreBar(
                          label: sections[i].name,
                          value: sections[i].frac == null ? null : (sections[i].frac! * 100).round(),
                          color: pr.pri,
                          valueText: sections[i].frac == null ? '—' : '${(sections[i].frac! * 100).round()}%',
                        ),
                      ],
                      if (_isDrive) ...[
                        const SizedBox(height: 12),
                        Text('Cut-off $cutoff% · a gate unlocks the next stage', style: TextStyle(fontSize: 12.5, color: pr.ink3)),
                      ],
                    ]),
                  ),
                ),
              ],
              if (proctorNote != null) ...[const SizedBox(height: 12), _note(Icons.shield_outlined, PrTone.amber, Text(proctorNote, style: TextStyle(fontSize: 13.5, height: 1.45, color: pr.ink)))],
              if (pending || aiN + reviewN > 0) ...[
                const SizedBox(height: 12),
                _note(
                  Icons.auto_awesome_outlined,
                  PrTone.blue,
                  Text.rich(TextSpan(style: TextStyle(fontSize: 13.5, color: pr.ink, height: 1.45), children: [
                    TextSpan(text: '$aiN', style: const TextStyle(fontWeight: FontWeight.w700)),
                    const TextSpan(text: ' sent for AI evaluation · '),
                    TextSpan(text: '$reviewN', style: const TextStyle(fontWeight: FontWeight.w700)),
                    const TextSpan(text: ' for faculty review. Your full score updates once those are graded.'),
                  ])),
                ),
              ],
            ],
          ),
        ),
        Padding(
          padding: const EdgeInsets.fromLTRB(24, 8, 24, 16),
          child: PrimaryButton(label: _isDrive ? 'Back to drive' : 'Back to practice', height: 56, onPressed: () => Navigator.pop(context)),
        ),
      ]),
    ]);
  }

  Widget _resultTile(String v, String l) {
    final pr = context.pr;
    return Expanded(
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 14),
        decoration: BoxDecoration(color: pr.surface, border: Border.all(color: pr.line), borderRadius: BorderRadius.circular(18)),
        child: Column(children: [
          FittedBox(child: Text(v, style: PR.mono(18, color: pr.ink))),
          const SizedBox(height: 3),
          Text(l, textAlign: TextAlign.center, style: TextStyle(fontSize: 12, color: pr.ink3)),
        ]),
      ),
    );
  }

  Widget _note(IconData icon, PrTone tone, Widget child) {
    final t = context.pr.tone(tone);
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 15, vertical: 13),
      decoration: BoxDecoration(color: t.soft, borderRadius: BorderRadius.circular(PR.radius)),
      child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Icon(icon, size: 18, color: t.text),
        const SizedBox(width: 10),
        Expanded(child: child),
      ]),
    );
  }
}

/// Red pulsing "Proctored" marker shown while a test runs (SR 39).
class _ProctoredBadge extends StatelessWidget {
  const _ProctoredBadge();
  @override
  Widget build(BuildContext context) {
    final pr = context.pr;
    return Row(mainAxisSize: MainAxisSize.min, children: [
      PulseDot(color: pr.red, size: 6),
      const SizedBox(width: 5),
      Text('Proctored', style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600, color: pr.redText)),
    ]);
  }
}
