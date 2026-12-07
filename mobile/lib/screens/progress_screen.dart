import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../core/auth.dart';
import '../core/pr_service.dart';
import '../theme.dart';
import '../widgets/shell.dart';
import '../widgets/ui.dart';
import 'drive_detail_screen.dart';

/// Student "My Readiness" tab (SR 23) — overall readiness ring (with the nearest graded cut-off as a tick),
/// weighted pillars (tap → "Why this score"), and each graded drive's own readiness (SR 22).
/// Only drive-graded stages count; practice history lives in the Practice tab.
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
  List<StudentDriveDto> _drives = const [];

  @override
  void initState() {
    super.initState();
    _pr = PrService(context.read<AuthController>().prApi.dio);
    _load();
  }

  Future<void> _load() async {
    setState(() => _error = null);
    try {
      final readiness = await _pr.myReadiness();
      // Per-drive scores are a best-effort extra — don't blank the whole tab if they fail.
      List<StudentDriveDto> drives = const [];
      try {
        drives = await _pr.myDrives();
      } catch (_) {}
      if (!mounted) return;
      setState(() {
        _readiness = readiness;
        _drives = drives.where((d) => d.type == 'Graded').toList();
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e is PrApiException ? e.message : 'Could not load your readiness.';
        _loading = false;
      });
    }
  }

  /// The graded drive whose cut-off is closest above the student's own drive readiness (null when all are met).
  StudentDriveDto? get _nearestCutoff {
    StudentDriveDto? best;
    for (final d in _drives) {
      if (d.threshold <= 0) continue;
      final mine = d.driveReadiness?.overall ?? 0;
      if (mine >= d.threshold) continue;
      if (best == null || d.threshold - mine < best.threshold - (best.driveReadiness?.overall ?? 0)) best = d;
    }
    return best;
  }

  @override
  Widget build(BuildContext context) {
    final top = MediaQuery.paddingOf(context).top;
    return RefreshIndicator(
      onRefresh: _load,
      edgeOffset: top,
      child: ListView(
        padding: EdgeInsets.fromLTRB(0, top, 0, kTabClearance),
        physics: const AlwaysScrollableScrollPhysics(),
        children: [
          const TabHeader('My Readiness'),
          if (_loading) ...[
            const Padding(padding: EdgeInsets.fromLTRB(16, 20, 16, 0), child: Skeleton(height: 300, radius: PR.radiusHero)),
            const Padding(padding: EdgeInsets.fromLTRB(16, 16, 16, 0), child: Skeleton(height: 220, radius: PR.radiusXl)),
          ] else if (_error != null)
            EmptyState(icon: Icons.cloud_off_rounded, tone: PrTone.red, title: 'Couldn’t load readiness', body: _error, actionLabel: 'Retry', onAction: () {
              setState(() => _loading = true);
              _load();
            })
          else
            ..._content(_readiness!),
        ],
      ),
    );
  }

  List<Widget> _content(ReadinessDto r) {
    final pr = context.pr;
    return [
      FadeUp(child: Padding(padding: const EdgeInsets.fromLTRB(16, 20, 16, 0), child: _hero(r))),
      SectionHeader("What it's made of", trailing: r.pillars.isEmpty ? null : 'Tap for why'),
      if (r.pillars.isEmpty)
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 16),
          child: PrCard(
            child: Text('Complete graded drive stages to see your pillar breakdown.', style: TextStyle(fontSize: 14, color: pr.ink2, height: 1.45)),
          ),
        )
      else
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 16),
          child: PrCard(
            padding: const EdgeInsets.symmetric(vertical: 6),
            child: Column(children: [
              for (var i = 0; i < r.pillars.length; i++) ...[
                if (i > 0) Divider(height: 1, indent: 18, endIndent: 18, color: pr.line),
                _PillarRow(pillar: r.pillars[i], color: _pillarColor(pr, i), onTap: () => _openWhy(r, r.pillars[i], _pillarColor(pr, i))),
              ],
            ]),
          ),
        ),
      if (_drives.isNotEmpty) ...[
        const SectionHeader('By drive'),
        ListGroup(children: [for (final d in _drives) _driveRow(d)]),
      ],
      Padding(
        padding: const EdgeInsets.fromLTRB(24, 20, 24, 0),
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Icon(Icons.info_outline_rounded, size: 16, color: pr.ink3),
          const SizedBox(width: 8),
          Expanded(
            child: Text('Only graded drive stages count. Practice never changes this score.',
                style: TextStyle(fontSize: 13, color: pr.ink3, height: 1.4)),
          ),
        ]),
      ),
    ];
  }

  Widget _hero(ReadinessDto r) {
    final pr = context.pr;
    final has = r.stagesTotal > 0;
    final band = pr.band(r.overall);
    final cut = has ? _nearestCutoff : null;
    final caption = !has
        ? 'No graded results yet. Clear stages in your drives to build your readiness.'
        : cut != null
            ? 'Tick marks the ${cut.company.isNotEmpty ? cut.company : cut.name} cut-off (${cut.threshold}). '
                '${r.stagesTotal} graded stage${r.stagesTotal == 1 ? '' : 's'} across ${r.drivesTotal} drive${r.drivesTotal == 1 ? '' : 's'}.'
            : '${r.stagesTotal} graded stage${r.stagesTotal == 1 ? '' : 's'} across ${r.drivesTotal} drive${r.drivesTotal == 1 ? '' : 's'}.';
    return PrCard(
      radius: PR.radiusHero,
      padding: EdgeInsets.zero,
      child: ClipRRect(
        borderRadius: BorderRadius.circular(PR.radiusHero),
        child: Stack(children: [
          Positioned.fill(
            child: DecoratedBox(
              decoration: BoxDecoration(
                gradient: RadialGradient(
                  center: const Alignment(0, -0.35),
                  radius: 0.9,
                  colors: [(has ? band.solid : pr.ink3).withValues(alpha: pr.brightness == Brightness.dark ? 0.16 : 0.12), Colors.transparent],
                ),
              ),
            ),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(22, 24, 22, 24),
            child: Column(children: [
              CapsLabel('Across all drives', color: pr.ink3),
              const SizedBox(height: 18),
              RingGauge(
                value: has ? r.overall : null,
                size: 196,
                stroke: 14,
                color: band.solid,
                sub: 'out of 100',
                numberStyle: PR.mono(60, color: pr.ink),
                tick: cut?.threshold,
              ),
              const SizedBox(height: 18),
              if (has) StatusChip(r.band.isNotEmpty ? r.band : band.label, tone: _tone(r.overall)),
              const SizedBox(height: 12),
              Text(caption, textAlign: TextAlign.center, style: TextStyle(fontSize: 14, color: pr.ink2, height: 1.45)),
            ]),
          ),
        ]),
      ),
    );
  }

  Widget _driveRow(StudentDriveDto d) {
    final pr = context.pr;
    final r = d.driveReadiness;
    return ListRow(
      leading: RingGauge(
        value: r?.overall,
        size: 40,
        stroke: 4,
        color: r == null ? pr.line2 : pr.band(r.overall).solid,
        numberStyle: PR.mono(12, color: pr.ink),
        animate: false,
      ),
      title: d.name,
      subtitle: '${r == null ? 'Not scored yet' : (r.band.isNotEmpty ? r.band : pr.band(r.overall).label)} · ${d.clearedCount}/${d.totalStages} cleared',
      onTap: () async {
        await Navigator.push(context, MaterialPageRoute(builder: (_) => DriveDetailScreen(driveId: d.id, driveName: d.name)));
        _load();
      },
    );
  }

  void _openWhy(ReadinessDto r, ReadinessPillarDto p, Color color) {
    final shell = ShellScope.maybeOf(context);
    showPrSheet<void>(context, builder: (ctx) => _WhySheet(
          pillar: p,
          color: color,
          stages: r.stages.where((s) => s.pillar == p.label).toList(),
          onPractice: shell == null
              ? null
              : () {
                  Navigator.pop(ctx);
                  shell.goPractice(_practiceSegment(p.label));
                },
        ));
  }

  static int _practiceSegment(String pillar) {
    final l = pillar.toLowerCase();
    if (l.contains('communication')) return 1; // Interviews
    if (l.contains('group')) return 2; // Videos
    return 0; // Tests
  }

  static PrTone _tone(int v) => v >= 75 ? PrTone.pri : (v >= 58 ? PrTone.amber : PrTone.red);

  static Color _pillarColor(PrTokens pr, int i) => [pr.pri, pr.blue, pr.violet, pr.amber, pr.red][i % 5];
}

class _PillarRow extends StatelessWidget {
  final ReadinessPillarDto pillar;
  final Color color;
  final VoidCallback onTap;
  const _PillarRow({required this.pillar, required this.color, required this.onTap});

  @override
  Widget build(BuildContext context) {
    final pr = context.pr;
    final p = pillar;
    return Pressable(
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.fromLTRB(18, 14, 12, 14),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Row(children: [
            Expanded(
              child: Text.rich(TextSpan(children: [
                TextSpan(text: p.label, style: TextStyle(fontSize: 15, fontWeight: FontWeight.w600, color: pr.ink)),
                TextSpan(text: '  ${p.weight}% weight', style: TextStyle(fontSize: 12.5, color: pr.ink3)),
              ])),
            ),
            Text(p.count == 0 ? '—' : '${p.score}', style: PR.mono(16, color: pr.ink)),
            const SizedBox(width: 2),
            Icon(Icons.chevron_right_rounded, size: 20, color: pr.ink3),
          ]),
          const SizedBox(height: 10),
          Padding(
            padding: const EdgeInsets.only(right: 22),
            child: _Bar(value: p.count == 0 ? 0 : p.score, color: color),
          ),
        ]),
      ),
    );
  }
}

class _Bar extends StatelessWidget {
  final int value;
  final Color color;
  const _Bar({required this.value, required this.color});

  @override
  Widget build(BuildContext context) {
    final pr = context.pr;
    final reduce = MediaQuery.maybeDisableAnimationsOf(context) ?? false;
    return ClipRRect(
      borderRadius: BorderRadius.circular(99),
      child: SizedBox(
        height: 8,
        child: Stack(fit: StackFit.expand, children: [
          ColoredBox(color: pr.surface2),
          TweenAnimationBuilder<double>(
            tween: Tween(begin: 0, end: value.clamp(0, 100) / 100),
            duration: reduce ? Duration.zero : const Duration(milliseconds: 900),
            curve: Curves.easeOutCubic,
            builder: (_, v, _) => FractionallySizedBox(
              widthFactor: v,
              heightFactor: 1,
              alignment: Alignment.centerLeft,
              child: DecoratedBox(decoration: BoxDecoration(color: color, borderRadius: BorderRadius.circular(99))),
            ),
          ),
        ]),
      ),
    );
  }
}

/// "Why this score" — the pillar's weight, its score, and the graded stages it was built from.
class _WhySheet extends StatelessWidget {
  final ReadinessPillarDto pillar;
  final Color color;
  final List<ReadinessStageDto> stages;
  final VoidCallback? onPractice;
  const _WhySheet({required this.pillar, required this.color, required this.stages, this.onPractice});

  static String _statusLabel(String s) => switch (s) {
        'passed' => 'Cleared',
        'completed' => 'Completed',
        'pending_review' => 'Awaiting review',
        'failed' => 'Below cut-off',
        'dropped' => 'Dropped',
        _ => s.isEmpty ? '' : s[0].toUpperCase() + s.substring(1).replaceAll('_', ' '),
      };

  @override
  Widget build(BuildContext context) {
    final pr = context.pr;
    final p = pillar;
    return SingleChildScrollView(
      padding: EdgeInsets.fromLTRB(22, 18, 22, 22 + MediaQuery.paddingOf(context).bottom),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
        CapsLabel('Why this score', color: pr.ink3),
        const SizedBox(height: 8),
        Row(crossAxisAlignment: CrossAxisAlignment.end, children: [
          Expanded(child: Text(p.label, style: PR.serif(34, color: pr.ink))),
          Text(p.count == 0 ? '—' : '${p.score}', style: PR.mono(34, color: pr.ink)),
        ]),
        const SizedBox(height: 14),
        Text('${p.weight}% of your readiness', style: TextStyle(fontSize: 14, color: pr.ink2)),
        const SizedBox(height: 8),
        _Bar(value: p.count == 0 ? 0 : p.score, color: color),
        const SizedBox(height: 22),
        CapsLabel('Built from', color: pr.ink3),
        const SizedBox(height: 10),
        if (stages.isEmpty)
          Text('No graded stages yet.', style: TextStyle(fontSize: 14, color: pr.ink2))
        else
          Container(
            decoration: BoxDecoration(color: pr.surface2, borderRadius: BorderRadius.circular(PR.radius)),
            child: Column(children: [
              for (var i = 0; i < stages.length; i++) ...[
                if (i > 0) Divider(height: 1, indent: 14, endIndent: 14, color: pr.line),
                Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                  child: Row(children: [
                    Expanded(
                      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Text(stages[i].stageKey, maxLines: 1, overflow: TextOverflow.ellipsis,
                            style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600, color: pr.ink)),
                        const SizedBox(height: 2),
                        Text(stages[i].drive, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 12.5, color: pr.ink3)),
                      ]),
                    ),
                    const SizedBox(width: 10),
                    if (stages[i].score != null)
                      Text('${stages[i].score}', style: PR.mono(15, color: pr.band(stages[i].score!).text))
                    else
                      Text(_statusLabel(stages[i].status), style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600, color: pr.ink3)),
                  ]),
                ),
              ],
            ]),
          ),
        if (onPractice != null) ...[
          const SizedBox(height: 22),
          PrimaryButton(label: 'Practice ${p.label}', trailingIcon: Icons.arrow_forward_rounded, onPressed: onPractice),
        ],
      ]),
    );
  }
}
