import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../core/auth.dart';
import '../core/pr_service.dart';
import '../theme.dart';
import '../widgets/pr_widgets.dart';
import 'drive_detail_screen.dart';
import 'practice_videos_screen.dart';
import 'practice_hub_screen.dart';
import 'mock_interview_screen.dart';
import 'mock_review_screen.dart';

/// Student Home — "Today": greeting, a live "To do" built from the student's drives, practice
/// (hub + videos + interview), and the live readiness summary.
class TodayScreen extends StatelessWidget {
  final VoidCallback onGoDrives;
  final VoidCallback onGoProgress;
  const TodayScreen({super.key, required this.onGoDrives, required this.onGoProgress});

  @override
  Widget build(BuildContext context) {
    final name = context.watch<AuthController>().user?.name ?? '';
    final first = name.trim().isEmpty ? 'there' : name.trim().split(' ').first;
    return ListView(
      padding: const EdgeInsets.fromLTRB(16, 18, 16, 24),
      children: [
        // Greeting
        const Text('Good morning', style: TextStyle(fontSize: 13, color: PRColors.muted)),
        const SizedBox(height: 2),
        Text("Hi $first — let's move the needle today.", style: PR.serif(23)),
        const SizedBox(height: 22),

        // To do (live, from drives)
        _TodoSection(onGoDrives: onGoDrives),

        const SizedBox(height: 12),
        // Practice
        const SectionLabel("Practice · doesn't affect your score"),
        const SizedBox(height: 10),
        _practiceHubCard(),
        const SizedBox(height: 10),
        const _VideosCard(),
        const SizedBox(height: 10),
        const _InterviewCard(),

        const SizedBox(height: 22),
        _ReadinessRow(onTap: onGoProgress),
      ],
    );
  }

  Widget _practiceHubCard() {
    return Builder(builder: (context) => PRCard(
      radius: 14,
      onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => const PracticeHubScreen())),
      child: Row(children: [
        Container(width: 40, height: 40, decoration: BoxDecoration(color: PRColors.primary.withValues(alpha: 0.1), borderRadius: BorderRadius.circular(12)), child: const Icon(Icons.fitness_center_rounded, color: PRColors.primary)),
        const SizedBox(width: 12),
        const Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text('Practice hub', style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w600, color: PRColors.foreground)),
          SizedBox(height: 2),
          Text('Aptitude, technical & psychometric tests — unlimited attempts', style: TextStyle(fontSize: 11.5, color: PRColors.muted)),
        ])),
        const Icon(Icons.chevron_right, color: PRColors.muted),
      ]),
    ));
  }
}

final _linkBtn = TextButton.styleFrom(
  padding: EdgeInsets.zero,
  minimumSize: const Size(0, 0),
  tapTargetSize: MaterialTapTargetSize.shrinkWrap,
  foregroundColor: PRColors.primary,
  textStyle: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600),
);

/// Live "To do" — the student's actionable drives. The first actionable graded drive becomes the
/// "Do this first" focus card; the rest become compact rows. All open the live drive detail.
class _TodoSection extends StatefulWidget {
  final VoidCallback onGoDrives;
  const _TodoSection({required this.onGoDrives});
  @override
  State<_TodoSection> createState() => _TodoSectionState();
}

class _TodoSectionState extends State<_TodoSection> {
  bool _loading = true;
  List<StudentDriveDto> _drives = const [];

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final d = await PrService(context.read<AuthController>().prApi.dio).myDrives();
      if (!mounted) return;
      setState(() { _drives = d; _loading = false; });
    } catch (_) {
      if (!mounted) return;
      setState(() => _loading = false);
    }
  }

  /// First stage that's unlocked, not cleared, not failed — i.e. the student's next action.
  PrStageDto? _nextStage(StudentDriveDto d) {
    for (final s in d.stages) {
      if (!s.locked && !s.cleared && !s.failed) return s;
    }
    return null;
  }

  void _open(StudentDriveDto d) =>
      Navigator.push(context, MaterialPageRoute(builder: (_) => DriveDetailScreen(driveId: d.id, driveName: d.name))).then((_) => _load());

  @override
  Widget build(BuildContext context) {
    final actionable = _drives.where((d) => _nextStage(d) != null).toList();
    // Prefer a Graded drive for the hero focus card.
    actionable.sort((a, b) => (a.type == 'Graded' ? 0 : 1).compareTo(b.type == 'Graded' ? 0 : 1));
    final count = actionable.length;

    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      SectionLabel(_loading ? 'To do' : 'To do · $count',
          trailing: TextButton(onPressed: widget.onGoDrives, style: _linkBtn, child: const Text('All drives'))),
      const SizedBox(height: 10),
      if (_loading)
        _skeleton()
      else if (_drives.isEmpty)
        _infoCard('No drives yet — you’ll see them here once your coordinator publishes one.')
      else if (actionable.isEmpty)
        _infoCard("You're all caught up. Nothing waiting on you right now.")
      else ...[
        _focusCard(actionable.first),
        for (final d in actionable.skip(1)) ...[const SizedBox(height: 10), _todoRow(d)],
      ],
    ]);
  }

  Widget _skeleton() => Container(
        height: 120,
        decoration: BoxDecoration(color: PRColors.card, border: Border.all(color: PRColors.border), borderRadius: BorderRadius.circular(PR.radiusXl)),
        child: const Center(child: SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2))),
      );

  Widget _infoCard(String msg) => PRCard(
        radius: 14,
        onTap: widget.onGoDrives,
        child: Row(children: [
          Container(width: 38, height: 38, decoration: BoxDecoration(color: PRColors.accent, borderRadius: BorderRadius.circular(11)), child: const Icon(Icons.verified_outlined, size: 19, color: PRColors.accentFg)),
          const SizedBox(width: 12),
          Expanded(child: Text(msg, style: const TextStyle(fontSize: 13, color: PRColors.foreground, height: 1.4))),
          const Icon(Icons.chevron_right, color: PRColors.muted),
        ]),
      );

  Widget _focusCard(StudentDriveDto d) {
    final next = _nextStage(d);
    final live = d.status == 'Registration open' || d.status == 'Published';
    return Container(
      padding: const EdgeInsets.all(18),
      decoration: BoxDecoration(color: PRColors.primary, borderRadius: BorderRadius.circular(PR.radiusXl), boxShadow: PR.shadowMd),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(children: [
          Expanded(child: Text('DO THIS FIRST · ${d.type.toUpperCase()} DRIVE', style: const TextStyle(fontSize: 10.5, fontWeight: FontWeight.w700, letterSpacing: 0.8, color: Colors.white70))),
          if (live)
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 4),
              decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(999)),
              child: Row(mainAxisSize: MainAxisSize.min, children: [
                Container(width: 7, height: 7, decoration: const BoxDecoration(color: PRColors.secondary, shape: BoxShape.circle)),
                const SizedBox(width: 6),
                const Text('Live now', style: TextStyle(fontSize: 10.5, fontWeight: FontWeight.w700, color: PRColors.primary)),
              ]),
            ),
        ]),
        const SizedBox(height: 12),
        Text(d.company.isEmpty ? d.name : d.company, style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w600, color: Colors.white)),
        const SizedBox(height: 3),
        Text(next?.key ?? d.name, style: PR.serif(22, color: Colors.white)),
        const SizedBox(height: 6),
        Text('${d.clearedCount}/${d.totalStages} cleared${d.type == 'Graded' ? ' · readiness ≥ ${d.threshold}' : ''}', style: const TextStyle(fontSize: 12.5, color: Colors.white70)),
        const SizedBox(height: 14),
        if (d.totalStages > 0)
          Row(children: [
            for (int i = 0; i < d.stages.length; i++) ...[
              Expanded(child: Container(height: 6, decoration: BoxDecoration(color: d.stages[i].cleared ? Colors.white : Colors.white.withValues(alpha: 0.3), borderRadius: BorderRadius.circular(999)))),
              if (i < d.stages.length - 1) const SizedBox(width: 4),
            ],
          ]),
        const SizedBox(height: 14),
        SizedBox(
          height: 46,
          child: FilledButton(
            onPressed: () => _open(d),
            style: FilledButton.styleFrom(backgroundColor: Colors.white, foregroundColor: PRColors.primary, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12))),
            child: const Row(mainAxisAlignment: MainAxisAlignment.center, children: [Text('Open drive', style: TextStyle(fontWeight: FontWeight.w700)), SizedBox(width: 8), Icon(Icons.arrow_forward_rounded, size: 20)]),
          ),
        ),
      ]),
    );
  }

  Widget _todoRow(StudentDriveDto d) {
    final next = _nextStage(d);
    return PRCard(
      radius: 14,
      onTap: () => _open(d),
      child: Row(children: [
        Container(width: 38, height: 38, decoration: BoxDecoration(color: PRColors.accent, borderRadius: BorderRadius.circular(11)), child: const Icon(Icons.work_outline, size: 19, color: PRColors.accentFg)),
        const SizedBox(width: 12),
        Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Wrap(spacing: 7, crossAxisAlignment: WrapCrossAlignment.center, children: [
            Text(d.name, style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w600, color: PRColors.foreground)),
            Pill.tone(d.type, d.type == 'Graded' ? PRColors.primary : PRColors.chart3),
          ]),
          const SizedBox(height: 3),
          Text('${next?.key ?? 'In progress'} · ${d.clearedCount}/${d.totalStages} cleared', style: const TextStyle(fontSize: 11.5, color: PRColors.muted)),
        ])),
        const Icon(Icons.chevron_right, size: 18, color: PRColors.primary),
      ]),
    );
  }
}

/// Live practice-videos card — shows the library size + a couple of titles; opens the full library.
class _VideosCard extends StatefulWidget {
  const _VideosCard();
  @override
  State<_VideosCard> createState() => _VideosCardState();
}

class _VideosCardState extends State<_VideosCard> {
  bool _loading = true;
  List<PrVideoDto> _videos = const [];

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final v = await PrService(context.read<AuthController>().prApi.dio).videos();
      if (!mounted) return;
      setState(() { _videos = v; _loading = false; });
    } catch (_) {
      if (!mounted) return;
      setState(() => _loading = false);
    }
  }

  void _openLibrary() => Navigator.push(context, MaterialPageRoute(builder: (_) => const PracticeVideosScreen()));

  @override
  Widget build(BuildContext context) {
    final preview = _videos.take(2).toList();
    return PRCard(
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(children: [
          Container(width: 40, height: 40, decoration: BoxDecoration(color: PRColors.accent, borderRadius: BorderRadius.circular(12)), child: const Icon(Icons.play_circle_outline, color: PRColors.accentFg)),
          const SizedBox(width: 12),
          Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            const Text('Practice videos', style: TextStyle(fontSize: 14.5, fontWeight: FontWeight.w700, color: PRColors.foreground)),
            const SizedBox(height: 2),
            Text(_loading ? 'Loading the library…' : '${_videos.length} in the library', style: const TextStyle(fontSize: 11.5, color: PRColors.muted)),
          ])),
        ]),
        const SizedBox(height: 12),
        for (final v in preview) ...[
          InkWell(
            borderRadius: BorderRadius.circular(11),
            onTap: _openLibrary,
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
              decoration: BoxDecoration(color: PRColors.background, border: Border.all(color: PRColors.border), borderRadius: BorderRadius.circular(11)),
              child: Row(children: [
                Container(width: 28, height: 28, decoration: BoxDecoration(color: PRColors.primary.withValues(alpha: 0.1), borderRadius: BorderRadius.circular(8)), child: const Icon(Icons.play_arrow_rounded, size: 18, color: PRColors.primary)),
                const SizedBox(width: 10),
                Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(v.title, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600, color: PRColors.foreground)),
                  if (v.categoryName != null && v.categoryName!.isNotEmpty) ...[
                    const SizedBox(height: 1),
                    Text(v.categoryName!, style: const TextStyle(fontSize: 11, color: PRColors.muted)),
                  ],
                ])),
              ]),
            ),
          ),
          const SizedBox(height: 6),
        ],
        const SizedBox(height: 6),
        OutlinedButton(
          onPressed: _openLibrary,
          style: OutlinedButton.styleFrom(minimumSize: const Size.fromHeight(42), side: const BorderSide(color: PRColors.primary, width: 1.5), foregroundColor: PRColors.primary, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(11))),
          child: const Text('Browse all videos', style: TextStyle(fontWeight: FontWeight.w600)),
        ),
      ]),
    );
  }
}

/// Practice-interview card — lists the published mock interviews from the backend and launches the
/// record flow.
class _InterviewCard extends StatefulWidget {
  const _InterviewCard();
  @override
  State<_InterviewCard> createState() => _InterviewCardState();
}

class _InterviewCardState extends State<_InterviewCard> {
  bool _loading = true;
  List<MockInterviewDto> _items = const [];

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final items = await PrService(context.read<AuthController>().prApi.dio).mockInterviews();
      if (!mounted) return;
      setState(() { _items = items; _loading = false; });
    } catch (_) {
      if (!mounted) return;
      setState(() => _loading = false);
    }
  }

  String? _statusLabel(String? s) => switch (s) {
        'reviewed' => 'Reviewed',
        'submitted' => 'Submitted',
        'in_progress' => 'In progress',
        _ => null,
      };

  @override
  Widget build(BuildContext context) {
    return PRCard(
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(children: [
          Container(width: 40, height: 40, decoration: BoxDecoration(color: PRColors.secondary.withValues(alpha: 0.12), borderRadius: BorderRadius.circular(12)), child: const Icon(Icons.mic_none_rounded, color: PRColors.secondary)),
          const SizedBox(width: 12),
          const Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text('Practice interview', style: TextStyle(fontSize: 14.5, fontWeight: FontWeight.w700, color: PRColors.foreground)),
            SizedBox(height: 2),
            Text('Record a video answer to each question, then your coordinator reviews it.', style: TextStyle(fontSize: 11.5, color: PRColors.muted)),
          ])),
        ]),
        const SizedBox(height: 12),
        if (_loading)
          const Padding(padding: EdgeInsets.symmetric(vertical: 10), child: Center(child: SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2))))
        else if (_items.isEmpty)
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 12),
            decoration: BoxDecoration(color: PRColors.background, border: Border.all(color: PRColors.border), borderRadius: BorderRadius.circular(11)),
            child: const Text('No practice interviews available yet. Check back once your coordinator publishes one.', style: TextStyle(fontSize: 12, color: PRColors.muted, height: 1.45)),
          )
        else
          for (final it in _items) ...[
            InkWell(
              borderRadius: BorderRadius.circular(11),
              onTap: () => Navigator.push(
                context,
                MaterialPageRoute(
                  builder: (_) => it.sessionId != null && (it.sessionStatus == 'submitted' || it.sessionStatus == 'reviewed')
                      ? MockReviewScreen(sessionId: it.sessionId!, interviewName: it.name)
                      : MockInterviewScreen(interviewId: it.id, interviewName: it.name),
                ),
              ).then((_) => _load()),
              child: Container(
                padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 11),
                decoration: BoxDecoration(color: PRColors.background, border: Border.all(color: PRColors.border), borderRadius: BorderRadius.circular(11)),
                child: Row(children: [
                  Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text(it.name, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: PRColors.foreground)),
                    const SizedBox(height: 2),
                    Text('${it.questionCount} question${it.questionCount == 1 ? '' : 's'} · ${(it.timeLimitSec / 60).round()} min each', style: const TextStyle(fontSize: 11, color: PRColors.muted)),
                  ])),
                  if (_statusLabel(it.sessionStatus) != null) ...[
                    Pill.tone(_statusLabel(it.sessionStatus)!, it.sessionStatus == 'reviewed' ? PRColors.primary : PRColors.chart3),
                    const SizedBox(width: 6),
                  ],
                  const Icon(Icons.chevron_right, size: 18, color: PRColors.muted),
                ]),
              ),
            ),
            const SizedBox(height: 8),
          ],
      ]),
    );
  }
}

/// Live readiness summary — the student's own score + band (drive-graded only). Taps to My Readiness.
class _ReadinessRow extends StatefulWidget {
  final VoidCallback onTap;
  const _ReadinessRow({required this.onTap});
  @override
  State<_ReadinessRow> createState() => _ReadinessRowState();
}

class _ReadinessRowState extends State<_ReadinessRow> {
  bool _loading = true;
  ReadinessDto? _r;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final r = await PrService(context.read<AuthController>().prApi.dio).myReadiness();
      if (!mounted) return;
      setState(() { _r = r; _loading = false; });
    } catch (_) {
      if (!mounted) return;
      setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final r = _r;
    final value = r?.overall ?? 0;
    final note = _loading
        ? 'Loading your readiness…'
        : (r == null || r.stagesTotal == 0)
            ? 'Take graded drives to build your readiness.'
            : '${r.band} · ${r.stagesTotal} stage${r.stagesTotal == 1 ? '' : 's'} across ${r.drivesTotal} drive${r.drivesTotal == 1 ? '' : 's'}';
    return PRCard(
      onTap: widget.onTap,
      child: Row(children: [
        ReadinessRing(value: value, size: 64, color: PRColors.band(value)),
        const SizedBox(width: 16),
        Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          const Text('READINESS', style: PR.labelCaps),
          const SizedBox(height: 3),
          Text(note, style: const TextStyle(fontSize: 13, color: PRColors.foreground)),
        ])),
        const Icon(Icons.chevron_right, color: PRColors.muted),
      ]),
    );
  }
}
