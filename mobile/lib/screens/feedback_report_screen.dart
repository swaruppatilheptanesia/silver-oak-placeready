import 'package:flutter/material.dart';
import '../mock/assessment_fixtures.dart';
import '../theme.dart';

/// Structured feedback report: score, AI confidence, takeaway, strengths,
/// areas to improve, session examples and a note. GD renders as a read-only
/// rubric (no score). Mirrors the prototype's buildReport view.
class FeedbackReportScreen extends StatelessWidget {
  final FbReport report;
  const FeedbackReportScreen({super.key, required this.report});

  Color get _confColor => switch (report.confidence) {
        'High' => PRColors.primary,
        'Medium' => PRColors.accentFg,
        _ => PRColors.muted,
      };

  @override
  Widget build(BuildContext context) {
    final r = report;
    return Scaffold(
      backgroundColor: PRColors.background,
      appBar: AppBar(
        backgroundColor: PRColors.card,
        surfaceTintColor: Colors.transparent,
        elevation: 0,
        title: Text(r.readonly ? 'Rubric' : 'Feedback', style: PR.serif(18)),
        bottom: const PreferredSize(preferredSize: Size.fromHeight(1), child: Divider(height: 1, color: PRColors.border)),
      ),
      body: ListView(padding: const EdgeInsets.all(18), children: [
        Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Expanded(child: Text(r.title, style: PR.serif(20))),
          if (r.score != null) ...[const SizedBox(width: 10), Text('${r.score}', style: PR.mono(24, color: PRColors.primary))],
        ]),
        const SizedBox(height: 14),
        Row(children: [
          Icon(Icons.check_circle_outline, size: 15, color: _confColor),
          const SizedBox(width: 6),
          Text('AI confidence · ${r.confidence}', style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w600, color: _confColor)),
          const SizedBox(width: 14),
          const Text('Generated just now', style: TextStyle(fontSize: 12, color: PRColors.muted)),
        ]),
        const SizedBox(height: 16),
        Container(
          padding: const EdgeInsets.all(16),
          decoration: BoxDecoration(color: PRColors.accent, border: Border.all(color: PRColors.border), borderRadius: BorderRadius.circular(14)),
          child: Text(r.takeaway, style: const TextStyle(fontSize: 14, color: PRColors.foreground, height: 1.5)),
        ),
        const SizedBox(height: 18),
        _list('STRENGTHS', PRColors.primary, r.strengths, Icons.check),
        const SizedBox(height: 18),
        _list('AREAS TO IMPROVE', PRColors.secondary, r.improve, Icons.arrow_forward),
        if (r.examples.isNotEmpty) ...[
          const SizedBox(height: 18),
          const Text('FROM YOUR SESSION', style: PR.labelCaps),
          const SizedBox(height: 8),
          for (final x in r.examples)
            Padding(
              padding: const EdgeInsets.only(bottom: 7),
              child: Container(
                padding: const EdgeInsets.only(left: 10),
                decoration: const BoxDecoration(border: Border(left: BorderSide(color: PRColors.border, width: 2))),
                child: Text('"$x"', style: const TextStyle(fontSize: 13, color: PRColors.muted, fontStyle: FontStyle.italic, height: 1.45)),
              ),
            ),
        ],
        if (r.note != null) ...[
          const SizedBox(height: 16),
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 13, vertical: 11),
            decoration: BoxDecoration(color: PRColors.accent.withValues(alpha: 0.5), borderRadius: BorderRadius.circular(10)),
            child: Text(r.note!, style: const TextStyle(fontSize: 12, color: PRColors.muted, height: 1.45)),
          ),
        ],
        const SizedBox(height: 20),
        SizedBox(height: 48, child: FilledButton(onPressed: () => Navigator.pop(context), style: FilledButton.styleFrom(backgroundColor: PRColors.primary, foregroundColor: Colors.white, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14))), child: const Text('Back to drive', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w600)))),
      ]),
    );
  }

  Widget _list(String heading, Color color, List<String> items, IconData icon) => Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(heading, style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600, letterSpacing: 0.5, color: color)),
        const SizedBox(height: 8),
        for (final x in items)
          Padding(
            padding: const EdgeInsets.only(bottom: 7),
            child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Padding(padding: const EdgeInsets.only(top: 1), child: Icon(icon, size: 15, color: color)),
              const SizedBox(width: 9),
              Expanded(child: Text(x, style: const TextStyle(fontSize: 13, color: PRColors.foreground, height: 1.4))),
            ]),
          ),
      ]);
}
