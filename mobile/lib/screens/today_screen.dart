import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../core/auth.dart';
import '../core/pr_service.dart';
import '../theme.dart';
import '../widgets/mesh.dart';
import '../widgets/shell.dart';
import '../widgets/ui.dart';
import 'drive_detail_screen.dart';

/// Student Home — "Today": greeting, the one round that moves the student forward ("Next up"),
/// a readiness glance with the gap to the nearest cut-off, the other drives waiting on them, and
/// quick starts into Practice.
class TodayScreen extends StatefulWidget {
  final VoidCallback onGoDrives;
  final VoidCallback onGoProgress;
  const TodayScreen({super.key, required this.onGoDrives, required this.onGoProgress});

  @override
  State<TodayScreen> createState() => _TodayScreenState();
}

class _TodayScreenState extends State<TodayScreen> {
  bool _loading = true;
  bool _drivesFailed = false;
  List<StudentDriveDto> _drives = const [];
  ReadinessDto? _readiness;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final pr = PrService(context.read<AuthController>().prApi.dio);
    final res = await Future.wait<Object?>([
      pr.myDrives().then<Object?>((d) => d, onError: (_) => null),
      pr.myReadiness().then<Object?>((r) => r, onError: (_) => null),
    ]);
    if (!mounted) return;
    final drives = res[0] as List<StudentDriveDto>?;
    setState(() {
      _drivesFailed = drives == null;
      _drives = drives ?? _drives;
      _readiness = (res[1] as ReadinessDto?) ?? _readiness;
      _loading = false;
    });
  }

  /// First stage that's unlocked, not cleared, not failed — i.e. the student's next action.
  static PrStageDto? _nextStage(StudentDriveDto d) {
    for (final s in d.stages) {
      if (!s.locked && !s.cleared && !s.failed) return s;
    }
    return null;
  }

  void _open(StudentDriveDto d) => Navigator.push(
        context,
        MaterialPageRoute(builder: (_) => DriveDetailScreen(driveId: d.id, driveName: d.name)),
      ).then((_) => _load());

  @override
  Widget build(BuildContext context) {
    final pr = context.pr;
    final name = context.watch<AuthController>().user?.name ?? '';
    final first = name.trim().isEmpty ? 'there' : name.trim().split(RegExp(r'\s+')).first;

    final actionable = _drives.where((d) => _nextStage(d) != null).toList();
    // Prefer a Graded drive for the "Next up" hero.
    actionable.sort((a, b) => (a.type == 'Graded' ? 0 : 1).compareTo(b.type == 'Graded' ? 0 : 1));

    final lede = _loading
        ? ''
        : _drivesFailed
            ? 'We couldn’t reach your drives just now.'
            : actionable.isNotEmpty
                ? (actionable.length == 1
                    ? 'One drive is waiting on you. Here’s the round that moves you forward.'
                    : '${actionable.length} drives are waiting on you. Start with the one below.')
                : _drives.isEmpty
                    ? 'Your coordinator hasn’t published a drive for you yet.'
                    : 'You’re all caught up — nothing is waiting on you right now.';

    return RefreshIndicator(
      onRefresh: _load,
      edgeOffset: MediaQuery.paddingOf(context).top,
      child: ListView(
        padding: EdgeInsets.fromLTRB(0, MediaQuery.paddingOf(context).top, 0, kTabClearance),
        physics: const AlwaysScrollableScrollPhysics(),
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(20, 10, 20, 0),
            child: Row(children: [
              Expanded(child: Text(_dateLine(DateTime.now()).toUpperCase(), style: PR.caps(color: pr.ink3))),
              const ShellActions(),
            ]),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(20, 14, 20, 0),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text.rich(
                TextSpan(children: [
                  TextSpan(text: '${_greeting(DateTime.now())},\n'),
                  TextSpan(text: '$first.', style: PR.serif(42, italic: true, color: pr.priText, height: 1)),
                ]),
                style: PR.serif(42, color: pr.ink, height: 1),
              ),
              AnimatedSwitcher(
                duration: const Duration(milliseconds: 250),
                child: lede.isEmpty
                    ? const SizedBox(height: 10)
                    : Padding(
                        key: ValueKey(lede),
                        padding: const EdgeInsets.only(top: 10),
                        child: Text(lede, style: TextStyle(fontSize: 15, height: 1.45, color: pr.ink2)),
                      ),
              ),
            ]),
          ),

          // Next up
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 20, 16, 0),
            child: FadeUp(
              delay: const Duration(milliseconds: 80),
              child: _loading
                  ? const Skeleton(height: 280, radius: PR.radiusHero)
                  : _drivesFailed
                      ? _CalmCard(
                          icon: Icons.cloud_off_rounded,
                          tone: PrTone.red,
                          title: 'Couldn’t load your drives',
                          body: 'Check your connection and try again.',
                          action: 'Retry',
                          onTap: () {
                            setState(() => _loading = true);
                            _load();
                          },
                        )
                      : actionable.isEmpty
                          ? _CalmCard(
                              icon: _drives.isEmpty ? Icons.hourglass_empty_rounded : Icons.verified_outlined,
                              title: _drives.isEmpty ? 'No drives yet' : 'All caught up',
                              body: _drives.isEmpty
                                  ? 'You’ll see them here once your coordinator publishes one.'
                                  : 'Nothing is waiting on you right now. Keep sharp with some practice below.',
                              action: 'All drives',
                              onTap: widget.onGoDrives,
                            )
                          : _NextUpHero(drive: actionable.first, next: _nextStage(actionable.first)!, onTap: () => _open(actionable.first)),
            ),
          ),

          // Readiness glance
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 12, 16, 0),
            child: FadeUp(
              delay: const Duration(milliseconds: 160),
              child: _loading ? const Skeleton(height: 86, radius: PR.radiusLg) : _glance(),
            ),
          ),

          // After that
          if (!_loading && actionable.length > 1) ...[
            const SectionHeader('After that'),
            FadeUp(
              delay: const Duration(milliseconds: 220),
              child: ListGroup(children: [
                for (final d in actionable.skip(1))
                  ListRow(
                    icon: Icons.business_center_outlined,
                    title: d.name,
                    subtitle: '${_nextStage(d)?.key ?? 'In progress'} · ${d.clearedCount}/${d.totalStages} cleared',
                    trailing: Row(mainAxisSize: MainAxisSize.min, children: [
                      StatusChip(d.type, tone: d.type == 'Graded' ? PrTone.pri : PrTone.amber, dense: true),
                      const SizedBox(width: 6),
                      Icon(Icons.chevron_right_rounded, size: 18, color: pr.ink3),
                    ]),
                    onTap: () => _open(d),
                  ),
              ]),
            ),
          ],

          // Keep sharp
          const SectionHeader('Keep sharp', trailing: 'Never affects readiness'),
          SizedBox(
            height: 150,
            child: ListView(
              scrollDirection: Axis.horizontal,
              padding: const EdgeInsets.symmetric(horizontal: 16),
              children: [
                _QuickStart(icon: Icons.quiz_outlined, tone: PrTone.pri, title: 'Practice tests', sub: 'Unlimited attempts', segment: 0),
                _QuickStart(icon: Icons.videocam_outlined, tone: PrTone.amber, title: 'Mock interview', sub: 'Record your answers', segment: 1),
                _QuickStart(icon: Icons.play_circle_outline_rounded, tone: PrTone.blue, title: 'Videos', sub: 'Learn a topic', segment: 2),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _glance() {
    final pr = context.pr;
    final r = _readiness;
    final hasScore = r != null && r.stagesTotal > 0;
    final band = pr.band(r?.overall ?? 0);

    // Gap to the nearest graded-drive cut-off that the student is still below.
    String title;
    if (!hasScore) {
      title = 'Take graded drives to build your readiness.';
    } else {
      int? gap;
      String? where;
      var anyScored = false;
      for (final d in _drives.where((d) => d.type == 'Graded' && d.driveReadiness != null)) {
        anyScored = true;
        final g = d.threshold - d.driveReadiness!.overall;
        if (g > 0 && (gap == null || g < gap)) {
          gap = g;
          where = d.company.isEmpty ? d.name : d.company;
        }
      }
      if (gap != null) {
        title = '$gap point${gap == 1 ? '' : 's'} from $where’s cut-off';
      } else if (anyScored) {
        title = 'Above the cut-off on every graded drive';
      } else {
        title = '${r.stagesTotal} graded stage${r.stagesTotal == 1 ? '' : 's'} across ${r.drivesTotal} drive${r.drivesTotal == 1 ? '' : 's'}';
      }
    }

    return PrCard(
      onTap: widget.onGoProgress,
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
      child: Row(children: [
        RingGauge(value: hasScore ? r.overall : null, size: 56, stroke: 6, numberStyle: PR.mono(17, color: pr.ink)),
        const SizedBox(width: 14),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Row(children: [
              Text('Readiness', style: TextStyle(fontSize: 13, color: pr.ink3)),
              if (hasScore) ...[
                const SizedBox(width: 8),
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                  decoration: BoxDecoration(color: band.soft, borderRadius: BorderRadius.circular(99)),
                  child: Text(r.band.isEmpty ? band.label : r.band,
                      style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: band.text)),
                ),
              ],
            ]),
            const SizedBox(height: 3),
            Text(title, style: TextStyle(fontSize: 15, fontWeight: FontWeight.w600, color: pr.ink, height: 1.3)),
          ]),
        ),
        Icon(Icons.chevron_right_rounded, size: 20, color: pr.ink3),
      ]),
    );
  }

  static const _days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  static const _months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  static String _dateLine(DateTime d) => '${_days[d.weekday - 1]}, ${d.day} ${_months[d.month - 1]}';
  static String _greeting(DateTime d) => d.hour < 12 ? 'Good morning' : (d.hour < 17 ? 'Good afternoon' : 'Good evening');
}

/// Green "Next up" hero for the student's next round.
class _NextUpHero extends StatelessWidget {
  final StudentDriveDto drive;
  final PrStageDto next;
  final VoidCallback onTap;
  const _NextUpHero({required this.drive, required this.next, required this.onTap});

  static String _kindLabel(String kind) => switch (kind) {
        'ai' => 'AI interview',
        'manual' => 'Coordinator-led',
        _ => 'Online test',
      };

  @override
  Widget build(BuildContext context) {
    final d = drive;
    final live = d.status == 'Registration open' || d.status == 'Published';
    final idx = d.stages.indexOf(next);
    final metas = <(IconData, String)>[
      (Icons.flag_outlined, '${d.clearedCount}/${d.totalStages} cleared'),
      (next.kind == 'ai' ? Icons.mic_none_rounded : (next.kind == 'manual' ? Icons.groups_outlined : Icons.edit_note_rounded), _kindLabel(next.kind)),
      if (d.type == 'Graded') (Icons.speed_rounded, 'Cut-off ${d.threshold}'),
      if (next.webOnly) (Icons.language_rounded, 'Web only'),
    ];
    final segs = [
      for (final s in d.stages)
        s.cleared
            ? SegState.done
            : s.failed
                ? SegState.failed
                : identical(s, next)
                    ? SegState.current
                    : SegState.locked,
    ];

    return Semantics(
      button: true,
      label: 'Next up: ${next.key}, ${d.company.isEmpty ? d.name : d.company}. Open drive',
      child: Pressable(
        onTap: onTap,
        child: Container(
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(PR.radiusHero),
            boxShadow: const [BoxShadow(color: Color(0xA617723F), blurRadius: 48, spreadRadius: -18, offset: Offset(0, 26))],
          ),
          child: MeshBackground(
            color: PrTokens.heroGreen,
            blobs: MeshBackground.heroBlobs,
            borderRadius: BorderRadius.circular(PR.radiusHero),
            child: Stack(children: [
              const Positioned(right: -70, top: 120, child: _Circles()),
              Padding(
                padding: const EdgeInsets.all(22),
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
                  Row(children: [
                    const Expanded(
                      child: Text('NEXT UP',
                          style: TextStyle(fontSize: 11, fontWeight: FontWeight.w600, letterSpacing: 1.5, color: Color(0xD9FFFFFF))),
                    ),
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
                      decoration: BoxDecoration(color: const Color(0xF2FFFFFF), borderRadius: BorderRadius.circular(99)),
                      child: Row(mainAxisSize: MainAxisSize.min, children: [
                        if (live) ...[const PulseDot(color: Color(0xFFC9403A)), const SizedBox(width: 6)],
                        Text(live ? 'Live now' : '${d.type} drive',
                            style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: PrTokens.heroText)),
                      ]),
                    ),
                  ]),
                  const SizedBox(height: 18),
                  Text(
                    '${d.company.isEmpty ? d.name : d.company} · Stage ${idx + 1} of ${d.totalStages}',
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w500, color: Color(0xE0FFFFFF)),
                  ),
                  const SizedBox(height: 2),
                  Text(next.key, style: PR.serif(40, color: Colors.white, height: 1.02)),
                  const SizedBox(height: 12),
                  Wrap(spacing: 14, runSpacing: 6, children: [
                    for (final m in metas)
                      Row(mainAxisSize: MainAxisSize.min, children: [
                        Icon(m.$1, size: 16, color: const Color(0xE6FFFFFF)),
                        const SizedBox(width: 6),
                        Text(m.$2, style: const TextStyle(fontSize: 13.5, color: Color(0xE6FFFFFF))),
                      ]),
                  ]),
                  if (segs.isNotEmpty) ...[
                    const SizedBox(height: 18),
                    StageSegments(states: segs, onHero: true, gap: 5),
                  ],
                  const SizedBox(height: 18),
                  Container(
                    height: 52,
                    decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(16)),
                    child: const Row(mainAxisAlignment: MainAxisAlignment.center, children: [
                      Text('Open drive', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w600, color: PrTokens.heroText)),
                      SizedBox(width: 8),
                      Icon(Icons.arrow_forward_rounded, size: 20, color: PrTokens.heroText),
                    ]),
                  ),
                ]),
              ),
            ]),
          ),
        ),
      ),
    );
  }
}

/// Faint concentric circles decorating the hero.
class _Circles extends StatelessWidget {
  const _Circles();
  @override
  Widget build(BuildContext context) => IgnorePointer(
        child: Opacity(opacity: 0.18, child: CustomPaint(size: const Size(260, 260), painter: _CirclesPainter())),
      );
}

class _CirclesPainter extends CustomPainter {
  @override
  void paint(Canvas canvas, Size size) {
    final p = Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = 1.2
      ..color = Colors.white;
    final c = size.center(Offset.zero);
    for (final r in [120.0, 90.0, 60.0]) {
      canvas.drawCircle(c, r * math.min(size.width, size.height) / 260, p);
    }
  }

  @override
  bool shouldRepaint(_CirclesPainter old) => false;
}

/// Quiet card used when there's no round to do (empty / caught up / error).
class _CalmCard extends StatelessWidget {
  final IconData icon;
  final String title;
  final String body;
  final String action;
  final VoidCallback onTap;
  final PrTone tone;
  const _CalmCard({
    required this.icon,
    required this.title,
    required this.body,
    required this.action,
    required this.onTap,
    this.tone = PrTone.pri,
  });

  @override
  Widget build(BuildContext context) {
    final pr = context.pr;
    return PrCard(
      onTap: onTap,
      radius: PR.radiusHero,
      padding: const EdgeInsets.all(22),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        IconBadge(icon, tone: tone, size: 48),
        const SizedBox(height: 16),
        Text(title, style: PR.serif(32, color: pr.ink)),
        const SizedBox(height: 6),
        Text(body, style: TextStyle(fontSize: 15, height: 1.45, color: pr.ink2)),
        const SizedBox(height: 16),
        Row(children: [
          Text(action, style: TextStyle(fontSize: 15, fontWeight: FontWeight.w600, color: pr.priText)),
          const SizedBox(width: 6),
          Icon(Icons.arrow_forward_rounded, size: 18, color: pr.priText),
        ]),
      ]),
    );
  }
}

/// "Keep sharp" quick start → a Practice tab segment.
class _QuickStart extends StatelessWidget {
  final IconData icon;
  final PrTone tone;
  final String title;
  final String sub;
  final int segment;
  const _QuickStart({required this.icon, required this.tone, required this.title, required this.sub, required this.segment});

  @override
  Widget build(BuildContext context) {
    final pr = context.pr;
    return Padding(
      padding: const EdgeInsets.only(right: 10, bottom: 4),
      child: SizedBox(
        width: 150,
        child: PrCard(
          shadow: false,
          onTap: () => ShellScope.maybeOf(context)?.goPractice(segment),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
            IconBadge(icon, tone: tone, size: 40),
            Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(title, style: TextStyle(fontSize: 15, fontWeight: FontWeight.w600, color: pr.ink)),
              const SizedBox(height: 2),
              Text(sub, style: TextStyle(fontSize: 13, color: pr.ink2)),
            ]),
          ]),
        ),
      ),
    );
  }
}
