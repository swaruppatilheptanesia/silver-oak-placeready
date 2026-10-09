import 'dart:async';
import 'package:flutter/material.dart';
import '../mock/assessment_fixtures.dart';
import '../theme.dart';
import 'assessment_common.dart';

/// Aptitude assessment: intro (adaptive note, 10:00 timer, question count) →
/// timed run (MCQ + palette) → pass/fail gate-ring result. Mirrors the prototype.
class AptitudeScreen extends StatefulWidget {
  final bool practice;
  const AptitudeScreen({super.key, this.practice = false});
  @override
  State<AptitudeScreen> createState() => _AptitudeScreenState();
}

enum _Phase { intro, run, result }

class _AptitudeScreenState extends State<AptitudeScreen> {
  _Phase _phase = _Phase.intro;
  int _idx = 0;
  final Map<int, int> _ans = {};
  int _seconds = aptitudeDurationSec;
  Timer? _timer;

  final _qs = mockAptitudeQs;
  int get _gate => widget.practice ? aptitudeGatePractice : aptitudeGateGraded;

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }

  void _begin() {
    setState(() => _phase = _Phase.run);
    _timer = Timer.periodic(const Duration(seconds: 1), (_) {
      if (!mounted) return;
      setState(() => _seconds = _seconds > 0 ? _seconds - 1 : 0);
      if (_seconds == 0) _submit();
    });
  }

  void _submit() {
    _timer?.cancel();
    setState(() => _phase = _Phase.result);
  }

  int get _score {
    final correct = _qs.asMap().entries.where((e) => _ans[e.key] == e.value.correct).length;
    return (correct / _qs.length * 100).round();
  }

  bool get _passed => _score >= _gate;

  String get _clock {
    final m = (_seconds ~/ 60).toString().padLeft(2, '0');
    final s = (_seconds % 60).toString().padLeft(2, '0');
    return '$m:$s';
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: PRColors.background,
      body: SafeArea(
        child: switch (_phase) {
          _Phase.intro => _intro(),
          _Phase.run => _run(),
          _Phase.result => _result(),
        },
      ),
    );
  }

  Widget _intro() {
    return ListView(padding: const EdgeInsets.fromLTRB(18, 12, 18, 22), children: [
      Align(alignment: Alignment.centerLeft, child: TextButton.icon(onPressed: () => Navigator.pop(context), icon: const Icon(Icons.arrow_back, size: 16), label: const Text('Back'), style: TextButton.styleFrom(foregroundColor: PRColors.muted, padding: EdgeInsets.zero))),
      const SizedBox(height: 12),
      Text('Aptitude assessment', style: PR.serif(24)),
      const SizedBox(height: 16),
      _row('Pattern', aptitudePattern),
      const SizedBox(height: 10),
      _row('Questions', '${_qs.length}'),
      const SizedBox(height: 10),
      _row('Time limit', aptitudeTimerLabel, mono: true),
      const SizedBox(height: 14),
      Container(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
        decoration: BoxDecoration(color: PRColors.accent, borderRadius: BorderRadius.circular(10)),
        child: Row(children: const [
          Icon(Icons.auto_awesome, size: 16, color: PRColors.primary),
          SizedBox(width: 8),
          Expanded(child: Text(aptitudeAdaptiveNote, style: TextStyle(fontSize: 12, color: PRColors.primary, fontWeight: FontWeight.w500))),
        ]),
      ),
      if (widget.practice) ...[
        const SizedBox(height: 10),
        Text('Practice run — this score won’t affect your official readiness.', style: const TextStyle(fontSize: 12, color: PRColors.muted)),
      ],
      const SizedBox(height: 24),
      SizedBox(height: 50, child: FilledButton(onPressed: _begin, style: FilledButton.styleFrom(backgroundColor: PRColors.primary, foregroundColor: Colors.white, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14))), child: const Text('Begin assessment', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w600)))),
    ]);
  }

  Widget _row(String label, String value, {bool mono = false}) => Container(
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(color: PRColors.card, border: Border.all(color: PRColors.border), borderRadius: BorderRadius.circular(12)),
        child: Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
          Text(label, style: const TextStyle(fontSize: 13, color: PRColors.muted)),
          Text(value, style: mono ? PR.mono(13) : const TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: PRColors.foreground)),
        ]),
      );

  Widget _run() {
    final q = _qs[_idx];
    return Column(children: [
      Container(
        padding: const EdgeInsets.fromLTRB(18, 14, 18, 14),
        decoration: const BoxDecoration(color: PRColors.card, border: Border(bottom: BorderSide(color: PRColors.border))),
        child: Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
          Text('Question ${_idx + 1} / ${_qs.length}', style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: PRColors.foreground)),
          Row(mainAxisSize: MainAxisSize.min, children: [const Icon(Icons.schedule, size: 15, color: PRColors.secondary), const SizedBox(width: 6), Text(_clock, style: PR.mono(14, color: PRColors.secondary))]),
        ]),
      ),
      Expanded(child: ListView(padding: const EdgeInsets.all(18), children: [
        const Text(aptitudeAdaptiveNote, style: TextStyle(fontSize: 11, color: PRColors.primary, fontWeight: FontWeight.w600)),
        const SizedBox(height: 12),
        Text(q.q, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600, color: PRColors.foreground, height: 1.4)),
        const SizedBox(height: 16),
        for (int i = 0; i < q.opts.length; i++) ...[_opt(i, q.opts[i]), const SizedBox(height: 10)],
        const SizedBox(height: 8),
        Wrap(spacing: 8, runSpacing: 8, children: [for (int i = 0; i < _qs.length; i++) _pal(i)]),
      ])),
      Container(
        padding: const EdgeInsets.fromLTRB(18, 14, 18, 18),
        decoration: const BoxDecoration(border: Border(top: BorderSide(color: PRColors.border))),
        child: Row(children: [
          Expanded(child: SizedBox(height: 46, child: OutlinedButton(onPressed: _idx > 0 ? () => setState(() => _idx--) : null, style: OutlinedButton.styleFrom(side: const BorderSide(color: PRColors.border), foregroundColor: PRColors.foreground, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12))), child: const Text('Previous', style: TextStyle(fontWeight: FontWeight.w600))))),
          const SizedBox(width: 10),
          Expanded(child: SizedBox(height: 46, child: FilledButton(
            onPressed: _idx < _qs.length - 1 ? () => setState(() => _idx++) : _submit,
            style: FilledButton.styleFrom(backgroundColor: PRColors.primary, foregroundColor: Colors.white, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12))),
            child: Text(_idx < _qs.length - 1 ? 'Next' : 'Submit', style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w600)),
          ))),
        ]),
      ),
    ]);
  }

  Widget _opt(int i, String label) {
    final sel = _ans[_idx] == i;
    return InkWell(
      borderRadius: BorderRadius.circular(12),
      onTap: () => setState(() => _ans[_idx] = i),
      child: Container(
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(color: sel ? PRColors.primary.withValues(alpha: 0.08) : PRColors.card, border: Border.all(color: sel ? PRColors.primary : PRColors.border, width: 1.5), borderRadius: BorderRadius.circular(12)),
        child: Text(label, style: const TextStyle(fontSize: 14, color: PRColors.foreground)),
      ),
    );
  }

  Widget _pal(int i) {
    final cur = i == _idx;
    final answered = _ans.containsKey(i);
    return GestureDetector(
      onTap: () => setState(() => _idx = i),
      child: Container(
        width: 30,
        height: 30,
        alignment: Alignment.center,
        decoration: BoxDecoration(color: cur ? PRColors.primary : answered ? PRColors.primary.withValues(alpha: 0.15) : PRColors.card, border: Border.all(color: cur ? PRColors.primary : PRColors.border), borderRadius: BorderRadius.circular(8)),
        child: Text('${i + 1}', style: PR.mono(12, weight: FontWeight.w600, color: cur ? Colors.white : PRColors.foreground)),
      ),
    );
  }

  Widget _result() {
    final color = _passed ? PRColors.primary : PRColors.destructive;
    return Padding(
      padding: const EdgeInsets.fromLTRB(18, 24, 18, 22),
      child: Column(children: [
        const SizedBox(height: 16),
        ScoreRing(pct: _score, size: 120, color: color, sub: '/ 100', centerText: '$_score'),
        const SizedBox(height: 18),
        Text(_passed ? 'Passed' : 'Below the gate', style: PR.serif(22)),
        const SizedBox(height: 10),
        Text(
          widget.practice
              ? 'Practice run — this score does not affect your official readiness.'
              : _passed
                  ? 'You cleared the aptitude gate.'
                  : 'You did not clear the gate. On a graded drive, your TPO must review before a retry.',
          textAlign: TextAlign.center,
          style: const TextStyle(fontSize: 13.5, color: PRColors.muted, height: 1.5),
        ),
        const Spacer(),
        SizedBox(width: double.infinity, height: 48, child: FilledButton(onPressed: () => Navigator.pop(context), style: FilledButton.styleFrom(backgroundColor: PRColors.primary, foregroundColor: Colors.white, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14))), child: const Text('Back to drive', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w600)))),
      ]),
    );
  }
}
