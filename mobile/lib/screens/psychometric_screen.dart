import 'package:flutter/material.dart';
import '../mock/assessment_fixtures.dart';
import '../theme.dart';

/// Psychometric profile: intro → 5-dot Likert run → trait read-out result.
/// One-time, no pass/fail. Mirrors the prototype.
class PsychometricScreen extends StatefulWidget {
  final String context;
  final bool practice;
  const PsychometricScreen({super.key, this.context = 'your target role', this.practice = false});
  @override
  State<PsychometricScreen> createState() => _PsychometricScreenState();
}

enum _Phase { intro, run, result }

class _PsychometricScreenState extends State<PsychometricScreen> {
  _Phase _phase = _Phase.intro;
  final Map<int, int> _ans = {};
  final _items = mockPsychStatements;

  bool get _canSubmit => _ans.length >= _items.length;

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
    return Padding(
      padding: const EdgeInsets.fromLTRB(18, 14, 18, 22),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Align(alignment: Alignment.centerLeft, child: TextButton.icon(onPressed: () => Navigator.pop(context), icon: const Icon(Icons.arrow_back, size: 16), label: const Text('Back'), style: TextButton.styleFrom(foregroundColor: PRColors.muted, padding: EdgeInsets.zero))),
        const SizedBox(height: 8),
        Text('Psychometric profile', style: PR.serif(24)),
        const SizedBox(height: 16),
        const Text('A one-time set of quick statements. No right or wrong answers — it builds a trait read-out interpreted against your target JD.', style: TextStyle(fontSize: 14, color: PRColors.muted, height: 1.5)),
        const Spacer(),
        SizedBox(width: double.infinity, height: 50, child: FilledButton(onPressed: () => setState(() => _phase = _Phase.run), style: FilledButton.styleFrom(backgroundColor: PRColors.primary, foregroundColor: Colors.white, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14))), child: const Text('Begin', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w600)))),
      ]),
    );
  }

  Widget _run() {
    return ListView(padding: const EdgeInsets.all(18), children: [
      for (int i = 0; i < _items.length; i++) ...[_likert(i), const SizedBox(height: 20)],
      SizedBox(height: 48, child: FilledButton(
        onPressed: _canSubmit ? () => setState(() => _phase = _Phase.result) : null,
        style: FilledButton.styleFrom(backgroundColor: PRColors.primary, foregroundColor: Colors.white, disabledBackgroundColor: PRColors.muted.withValues(alpha: 0.3), shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14))),
        child: Text(_canSubmit ? 'Submit' : 'Answer all ${_items.length} statements', style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w600)),
      )),
    ]);
  }

  Widget _likert(int i) {
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Text(_items[i], style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w500, color: PRColors.foreground)),
      const SizedBox(height: 12),
      Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
        for (int v = 0; v < psychLikertLabels.length; v++)
          GestureDetector(
            onTap: () => setState(() => _ans[i] = v),
            child: Tooltip(
              message: psychLikertLabels[v],
              child: Container(
                width: 26,
                height: 26,
                decoration: BoxDecoration(shape: BoxShape.circle, color: _ans[i] == v ? PRColors.primary : Colors.transparent, border: Border.all(color: _ans[i] == v ? PRColors.primary : PRColors.border, width: 2)),
              ),
            ),
          ),
      ]),
      const SizedBox(height: 5),
      const Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
        Text('Disagree', style: TextStyle(fontSize: 10, color: PRColors.muted)),
        Text('Agree', style: TextStyle(fontSize: 10, color: PRColors.muted)),
      ]),
    ]);
  }

  Widget _result() {
    return Padding(
      padding: const EdgeInsets.fromLTRB(18, 20, 18, 22),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text('Your trait read-out', style: PR.serif(22)),
        const SizedBox(height: 12),
        Text.rich(TextSpan(style: const TextStyle(fontSize: 13, color: PRColors.muted, height: 1.5), children: [
          TextSpan(text: 'Interpreted against ${widget.context}. No pass or fail — this informs your coaching.'),
          if (widget.practice) const TextSpan(text: '\nPractice run — this result stays out of your readiness score.'),
        ])),
        const SizedBox(height: 18),
        for (final t in mockPsychTraits) ...[_traitBar(t), const SizedBox(height: 14)],
        const Spacer(),
        SizedBox(width: double.infinity, height: 48, child: FilledButton(onPressed: () => Navigator.pop(context), style: FilledButton.styleFrom(backgroundColor: PRColors.primary, foregroundColor: Colors.white, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14))), child: const Text('Back to drive', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w600)))),
      ]),
    );
  }

  Widget _traitBar(PsychTrait t) => Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
          Text(t.label, style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w500, color: PRColors.foreground)),
          Text('${t.value}', style: PR.mono(12, weight: FontWeight.w400, color: PRColors.muted)),
        ]),
        const SizedBox(height: 5),
        ClipRRect(borderRadius: BorderRadius.circular(999), child: LinearProgressIndicator(value: t.value / 100, minHeight: 8, backgroundColor: PRColors.muted.withValues(alpha: 0.35), color: PRColors.chart1)),
      ]);
}
