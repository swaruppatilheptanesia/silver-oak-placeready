import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../core/auth.dart';
import '../core/pr_service.dart';
import '../theme.dart';
import '../widgets/pr_widgets.dart';

/// Student Progress — live readiness ring + per-pillar breakdown (drive-graded), plus the
/// student's self-serve practice history (which never feeds the official readiness).
class ProgressScreen extends StatefulWidget {
  const ProgressScreen({super.key});
  @override
  State<ProgressScreen> createState() => _ProgressScreenState();
}

class _ProgressScreenState extends State<ProgressScreen> {
  late final PrService _pr;
  bool _loading = true;
  String? _error;
  ReadinessDto? _readiness;
  List<PracticeAttemptDto> _history = const [];

  @override
  void initState() {
    super.initState();
    _pr = PrService(context.read<AuthController>().prApi.dio);
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final readiness = await _pr.myReadiness();
      // Practice history is a best-effort extra — don't blank the whole tab if it fails.
      List<PracticeAttemptDto> history = const [];
      try {
        history = await _pr.myPracticeHistory();
      } catch (_) {/* best-effort */}
      if (!mounted) return;
      setState(() {
        _readiness = readiness;
        _history = history;
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e is PrApiException ? e.message : 'Could not load your progress.';
        _loading = false;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_loading) return const Center(child: CircularProgressIndicator());
    if (_error != null) return _errorView();
    return RefreshIndicator(onRefresh: _load, child: _content());
  }

  Widget _errorView() => ListView(padding: const EdgeInsets.all(18), children: [
        const SizedBox(height: 80),
        const Icon(Icons.cloud_off_rounded, size: 40, color: PRColors.muted),
        const SizedBox(height: 12),
        Center(child: Text(_error!, textAlign: TextAlign.center, style: const TextStyle(fontSize: 13.5, color: PRColors.muted))),
        const SizedBox(height: 16),
        Center(child: OutlinedButton(onPressed: _load, child: const Text('Retry'))),
      ]);

  Widget _content() {
    final r = _readiness!;
    final hasReadiness = r.stagesTotal > 0;
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        // Readiness ring
        PRCard(
          padding: const EdgeInsets.all(22),
          child: Column(children: [
            ReadinessRing(value: r.overall, size: 128, color: PRColors.band(r.overall), sub: 'readiness'),
            const SizedBox(height: 16),
            if (hasReadiness) Pill.tone(r.band, PRColors.band(r.overall)),
            const SizedBox(height: 10),
            Text(
              hasReadiness
                  ? '${r.stagesTotal} graded stage${r.stagesTotal == 1 ? '' : 's'} across ${r.drivesTotal} drive${r.drivesTotal == 1 ? '' : 's'}.'
                  : 'No graded results yet. Clear stages in your drives to build your readiness.',
              textAlign: TextAlign.center,
              style: const TextStyle(fontSize: 13, color: PRColors.muted, height: 1.5),
            ),
          ]),
        ),
        const SizedBox(height: 16),

        // Pillars
        const SectionLabel('Contribution by pillar'),
        const SizedBox(height: 10),
        PRCard(
          child: r.pillars.isEmpty
              ? const Text('Complete graded drive stages to see your pillar breakdown.',
                  style: TextStyle(fontSize: 12.5, color: PRColors.muted, height: 1.45))
              : Column(children: [
                  for (int i = 0; i < r.pillars.length; i++) ...[
                    _pillarRow(r.pillars[i], i),
                    if (i < r.pillars.length - 1) const SizedBox(height: 15),
                  ],
                ]),
        ),
        const SizedBox(height: 12),
        const Text('Graded pillars only — practice runs are excluded from your official readiness.',
            style: TextStyle(fontSize: 12, color: PRColors.muted, height: 1.4)),

        const SizedBox(height: 22),
        // Practice history
        const SectionLabel('Practice activity'),
        const SizedBox(height: 10),
        if (_history.isEmpty)
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 14),
            decoration: BoxDecoration(color: PRColors.background, border: Border.all(color: PRColors.border), borderRadius: BorderRadius.circular(12)),
            child: const Text("You haven't taken any practice tests yet. Open the Practice hub from Today to start.",
                style: TextStyle(fontSize: 12.5, color: PRColors.muted, height: 1.45)),
          )
        else ...[
          _categorySummary(),
          const SizedBox(height: 12),
          for (final a in _history.take(12)) ...[_attemptRow(a), const SizedBox(height: 8)],
        ],
      ],
    );
  }

  Widget _pillarRow(ReadinessPillarDto p, int i) {
    final chart = [PRColors.chart1, PRColors.chart2, PRColors.chart3, PRColors.chart4, PRColors.chart5][i % 5];
    return Row(children: [
      SizedBox(width: 132, child: Text(p.label, style: const TextStyle(fontSize: 13, color: PRColors.foreground))),
      const SizedBox(width: 12),
      Expanded(child: ClipRRect(
        borderRadius: BorderRadius.circular(999),
        child: LinearProgressIndicator(value: (p.score.clamp(0, 100)) / 100, minHeight: 10, backgroundColor: PRColors.muted.withValues(alpha: 0.2), color: chart),
      )),
      const SizedBox(width: 12),
      SizedBox(width: 32, child: Text('${p.score}', textAlign: TextAlign.right, style: PR.mono(13, weight: FontWeight.w600))),
    ]);
  }

  /// Per-category best / average over the practice history.
  Widget _categorySummary() {
    final agg = <String, List<int>>{};
    for (final a in _history) {
      agg.putIfAbsent(a.category, () => []).add(a.pct);
    }
    return Wrap(
      spacing: 8,
      runSpacing: 8,
      children: agg.entries.map((e) {
        final best = e.value.reduce((a, b) => a > b ? a : b);
        final avg = (e.value.reduce((a, b) => a + b) / e.value.length).round();
        return Container(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
          decoration: BoxDecoration(color: PRColors.card, border: Border.all(color: PRColors.border), borderRadius: BorderRadius.circular(12)),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
            Text(e.key, style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w700, color: PRColors.foreground)),
            const SizedBox(height: 3),
            Text('${e.value.length} attempt${e.value.length == 1 ? '' : 's'} · best $best% · avg $avg%', style: const TextStyle(fontSize: 11, color: PRColors.muted)),
          ]),
        );
      }).toList(),
    );
  }

  Widget _attemptRow(PracticeAttemptDto a) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 11),
        decoration: BoxDecoration(color: PRColors.card, border: Border.all(color: PRColors.border), borderRadius: BorderRadius.circular(12)),
        child: Row(children: [
          Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(a.name, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: PRColors.foreground)),
            const SizedBox(height: 2),
            Text('${a.category}${a.submittedAt != null ? ' · ${_fmtDate(a.submittedAt!)}' : ''}', style: const TextStyle(fontSize: 11, color: PRColors.muted)),
          ])),
          const SizedBox(width: 10),
          Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
            Text('${a.pct}%', style: PR.mono(14, weight: FontWeight.w700)),
            if (a.band != null) ...[const SizedBox(height: 2), Text(a.band!, style: TextStyle(fontSize: 10.5, fontWeight: FontWeight.w600, color: PRColors.band(a.pct)))],
          ]),
        ]),
      );

  static String _fmtDate(String iso) {
    final t = DateTime.tryParse(iso);
    if (t == null) return '';
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return '${t.day} ${months[t.month - 1]}';
  }
}
