import 'package:flutter/material.dart';

import '../mock/assessment_fixtures.dart';
import '../theme.dart';
import '../widgets/ui.dart';

/// Structured feedback report: score ring, AI confidence, takeaway, competency bars, strengths,
/// areas to work on, session examples and a note. GD renders as a read-only rubric (no score ring).
class FeedbackReportScreen extends StatelessWidget {
  final FbReport report;
  const FeedbackReportScreen({super.key, required this.report});

  PrTone get _confTone => switch (report.confidence) {
        'High' => PrTone.pri,
        'Medium' => PrTone.amber,
        _ => PrTone.neutral,
      };

  @override
  Widget build(BuildContext context) {
    final pr = context.pr;
    final r = report;
    final barColors = [pr.pri, pr.blue, pr.violet, pr.amber, pr.red];
    return Scaffold(
      backgroundColor: pr.bg,
      body: SafeArea(
        bottom: false,
        child: Column(children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 6, 16, 0),
            child: Row(children: [
              CircleIconButton(icon: Icons.arrow_back_rounded, tooltip: 'Back', onTap: () => Navigator.pop(context)),
              const SizedBox(width: 12),
              Text(r.readonly ? 'Rubric' : 'Feedback', style: TextStyle(fontSize: 17, fontWeight: FontWeight.w600, color: pr.ink)),
            ]),
          ),
          Expanded(
            child: ListView(
              padding: EdgeInsets.fromLTRB(16, 18, 16, 24 + MediaQuery.paddingOf(context).bottom),
              children: [
                FadeUp(
                  child: PrCard(
                    radius: PR.radiusHero,
                    padding: const EdgeInsets.all(22),
                    child: Column(children: [
                      if (r.score != null) ...[
                        RingGauge(value: r.score, size: 150, stroke: 11, color: pr.band(r.score!).solid, sub: 'out of 100', numberStyle: PR.mono(44, color: pr.ink)),
                        const SizedBox(height: 16),
                      ],
                      Text(r.title, textAlign: TextAlign.center, style: PR.serif(32, color: pr.ink)),
                      const SizedBox(height: 12),
                      Wrap(alignment: WrapAlignment.center, spacing: 8, runSpacing: 8, crossAxisAlignment: WrapCrossAlignment.center, children: [
                        if (r.confidence != '—') StatusChip('AI confidence · ${r.confidence}', tone: _confTone, icon: Icons.verified_outlined),
                        if (!r.readonly) Text('Generated just now', style: TextStyle(fontSize: 13, color: pr.ink3)),
                      ]),
                    ]),
                  ),
                ),
                const SizedBox(height: 12),
                FadeUp(
                  delay: const Duration(milliseconds: 60),
                  child: Container(
                    padding: const EdgeInsets.all(18),
                    decoration: BoxDecoration(color: pr.priSoft, borderRadius: BorderRadius.circular(PR.radiusLg)),
                    child: Text(r.takeaway, style: TextStyle(fontSize: 16, color: pr.ink, height: 1.5)),
                  ),
                ),
                if (r.competencies.isNotEmpty) ...[
                  const SectionHeader('Competencies', padding: EdgeInsets.fromLTRB(4, 24, 4, 10)),
                  FadeUp(
                    delay: const Duration(milliseconds: 120),
                    child: PrCard(
                      shadow: false,
                      child: Column(children: [
                        for (var i = 0; i < r.competencies.length; i++) ...[
                          if (i > 0) const SizedBox(height: 14),
                          ScoreBar(label: r.competencies[i].$1, value: r.competencies[i].$2, color: barColors[i % barColors.length]),
                        ],
                      ]),
                    ),
                  ),
                ],
                if (r.strengths.isNotEmpty) _list(context, 'What went well', PrTone.pri, r.strengths, Icons.check_rounded),
                if (r.improve.isNotEmpty) _list(context, 'Work on', PrTone.amber, r.improve, Icons.arrow_forward_rounded),
                if (r.examples.isNotEmpty) ...[
                  const SectionHeader('From your session', padding: EdgeInsets.fromLTRB(4, 24, 4, 10)),
                  for (final x in r.examples)
                    Padding(
                      padding: const EdgeInsets.only(bottom: 10),
                      child: Container(
                        padding: const EdgeInsets.only(left: 12),
                        decoration: BoxDecoration(border: Border(left: BorderSide(color: pr.line2, width: 2))),
                        child: Text('“$x”', style: PR.serif(19, color: pr.ink2, italic: true, height: 1.3)),
                      ),
                    ),
                ],
                if (r.note != null) ...[
                  const SizedBox(height: 16),
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 15, vertical: 13),
                    decoration: BoxDecoration(color: pr.surface2, borderRadius: BorderRadius.circular(PR.radius)),
                    child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Icon(Icons.sticky_note_2_outlined, size: 18, color: pr.ink3),
                      const SizedBox(width: 10),
                      Expanded(child: Text(r.note!, style: TextStyle(fontSize: 14, color: pr.ink2, height: 1.45))),
                    ]),
                  ),
                ],
                const SizedBox(height: 24),
                PrimaryButton(label: 'Back to drive', height: 56, onPressed: () => Navigator.pop(context)),
              ],
            ),
          ),
        ]),
      ),
    );
  }

  Widget _list(BuildContext context, String heading, PrTone tone, List<String> items, IconData icon) {
    final pr = context.pr;
    final t = pr.tone(tone);
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      SectionHeader(heading, padding: const EdgeInsets.fromLTRB(4, 24, 4, 10)),
      PrCard(
        shadow: false,
        child: Column(children: [
          for (var i = 0; i < items.length; i++) ...[
            if (i > 0) const SizedBox(height: 12),
            Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Container(
                width: 24,
                height: 24,
                decoration: BoxDecoration(color: t.soft, shape: BoxShape.circle),
                child: Icon(icon, size: 14, color: t.text),
              ),
              const SizedBox(width: 12),
              Expanded(child: Padding(padding: const EdgeInsets.only(top: 2), child: Text(items[i], style: TextStyle(fontSize: 15, color: pr.ink, height: 1.4)))),
            ]),
          ],
        ]),
      ),
    ]);
  }
}
