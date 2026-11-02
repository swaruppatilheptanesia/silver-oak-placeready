import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../core/auth.dart';
import '../core/pr_service.dart';
import '../core/video_launcher.dart';
import '../core/web_link.dart';
import '../mock/assessment_fixtures.dart' show StageStatus, FbReport;
import '../theme.dart';
import '../widgets/pr_widgets.dart';
import 'assessment_player_screen.dart';
import 'drive_report_screen.dart';
import 'feedback_report_screen.dart';
import 'voice_interview_screen.dart';

/// Student drive detail — header + the graded funnel built from the student's LIVE per-stage progress
/// (PlaceReady `/pr/drives/:id/mine`). Assessment-linked stages launch the live player; the GD stage
/// shows the student's live feedback; attached "train" videos open externally.
class DriveDetailScreen extends StatefulWidget {
  final String driveId;
  final String driveName;
  const DriveDetailScreen({super.key, required this.driveId, required this.driveName});

  @override
  State<DriveDetailScreen> createState() => _DriveDetailScreenState();
}

class _DriveDetailScreenState extends State<DriveDetailScreen> {
  late final PrService _pr;
  bool _loading = true;
  String? _error;
  StudentDriveDto? _drive;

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
      final d = await _pr.myDrive(widget.driveId);
      if (!mounted) return;
      setState(() {
        _drive = d;
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e is PrApiException ? e.message : 'Could not load this drive.';
        _loading = false;
      });
    }
  }

  bool get _practice => _drive?.type == 'Practice';

  @override
  Widget build(BuildContext context) {
    final d = _drive;
    return Scaffold(
      appBar: AppBar(
        backgroundColor: PRColors.card,
        surfaceTintColor: Colors.transparent,
        elevation: 0,
        title: Text(widget.driveName, style: PR.serif(18)),
        bottom: const PreferredSize(preferredSize: Size.fromHeight(1), child: Divider(height: 1, color: PRColors.border)),
      ),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : _error != null
              ? _errorView(_error!)
              : d == null
                  ? _errorView('Drive not found.')
                  : ListView(
                      padding: const EdgeInsets.all(16),
                      children: [
                        PRCard(radius: 14, child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                          Row(children: [
                            Expanded(child: Text(d.name, style: PR.serif(18))),
                            Pill.tone(d.type, _practice ? PRColors.chart3 : PRColors.primary),
                          ]),
                          const SizedBox(height: 6),
                          Text('${d.company}${d.eligible.isNotEmpty ? ' · ${d.eligible}' : ''}', style: const TextStyle(fontSize: 12.5, color: PRColors.muted)),
                          const SizedBox(height: 12),
                          Row(children: [
                            _meta('Progress', '${d.clearedCount}/${d.totalStages} cleared'),
                            const SizedBox(width: 24),
                            _meta('Readiness threshold', _practice ? '—' : '≥ ${d.threshold}'),
                          ]),
                        ])),
                        if (!_practice) ...[const SizedBox(height: 12), _driveReadiness(d)],
                        const SizedBox(height: 14),
                        if (_practice)
                          Container(
                            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                            decoration: BoxDecoration(color: PRColors.accent, border: Border.all(color: PRColors.border), borderRadius: BorderRadius.circular(12)),
                            child: const Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                              Icon(Icons.info_outline, size: 18, color: PRColors.accentFg),
                              SizedBox(width: 10),
                              Expanded(child: Text('Unlimited attempts. Practice scores don\'t affect your official readiness.', style: TextStyle(fontSize: 12.5, color: PRColors.foreground, height: 1.4))),
                            ]),
                          )
                        else
                          _funnel(context, d),
                        const SizedBox(height: 14),
                        _trainVideos(context),
                      ],
                    ),
    );
  }

  Widget _errorView(String msg) => Center(
        child: Padding(
          padding: const EdgeInsets.all(32),
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            Text(msg, textAlign: TextAlign.center, style: const TextStyle(fontSize: 13, color: PRColors.muted)),
            const SizedBox(height: 12),
            TextButton(onPressed: _load, child: const Text('Retry')),
          ]),
        ),
      );

  /// SR 22 — this drive's own readiness (weighted pillars over this drive's stages only) + report link.
  Widget _driveReadiness(StudentDriveDto d) {
    final r = d.driveReadiness;
    final pct = d.totalStages == 0 ? 0.0 : d.clearedCount / d.totalStages;
    final cutoff = r == null || d.threshold <= 0
        ? null
        : r.overall >= d.threshold
            ? 'Meets the cut-off (≥ ${d.threshold})'
            : '${d.threshold - r.overall} points to the cut-off (≥ ${d.threshold})';
    return PRCard(
      radius: 14,
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(children: [
          ReadinessRing(value: r?.overall ?? 0, size: 64, color: r == null ? PRColors.border : PRColors.band(r.overall)),
          const SizedBox(width: 14),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              const Text('YOUR READINESS FOR THIS DRIVE', style: PR.labelCaps),
              const SizedBox(height: 4),
              Text(r == null ? 'Not scored yet — complete a stage to see it.' : r.band, style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w600, color: PRColors.foreground)),
              if (cutoff != null) ...[
                const SizedBox(height: 2),
                Text(cutoff, style: TextStyle(fontSize: 12, color: r!.overall >= d.threshold ? PRColors.chart1 : PRColors.chart3, fontWeight: FontWeight.w600)),
              ],
            ]),
          ),
        ]),
        const SizedBox(height: 12),
        ClipRRect(
          borderRadius: BorderRadius.circular(99),
          child: LinearProgressIndicator(value: pct, minHeight: 7, backgroundColor: PRColors.muted.withValues(alpha: 0.18), color: PRColors.primary),
        ),
        const SizedBox(height: 4),
        Text('${d.clearedCount} of ${d.totalStages} stages cleared', style: const TextStyle(fontSize: 11.5, color: PRColors.muted)),
        const SizedBox(height: 12),
        SizedBox(
          width: double.infinity,
          child: OutlinedButton.icon(
            onPressed: () => _open(context, DriveReportScreen(driveId: d.id, driveName: d.name)),
            icon: const Icon(Icons.assessment_outlined, size: 18),
            label: const Text('View drive report'),
          ),
        ),
      ]),
    );
  }

  Widget _meta(String label, String value) => Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(label.toUpperCase(), style: const TextStyle(fontSize: 10.5, letterSpacing: 0.5, color: PRColors.muted)),
        const SizedBox(height: 2),
        Text(value, style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: PRColors.foreground)),
      ]);

  // ---- funnel (live stages) ----
  Widget _funnel(BuildContext context, StudentDriveDto d) {
    final stages = d.stages;
    // "up next" = first actionable, not-yet-cleared, unlocked stage (a backed assessment OR an
    // AI voice interview — both are launchable in the app).
    String? upNext;
    for (final s in stages) {
      if (!s.locked && !s.cleared && !s.failed && (s.assessmentId != null || s.kind == 'ai')) {
        upNext = s.key;
        break;
      }
    }
    return Column(children: [
      for (int i = 0; i < stages.length; i++) ...[
        if (i > 0 && stages[i - 1].isGate) _gateDivider(stages[i - 1].cleared),
        _stageCard(context, stages[i], stages[i].key == upNext),
        const SizedBox(height: 10),
      ],
    ]);
  }

  StageStatus _mapStatus(PrStageDto s) {
    switch (s.status) {
      case 'passed':
        return StageStatus.passed;
      case 'completed':
        return StageStatus.completed;
      case 'pending_review':
        return StageStatus.pendingReview;
      case 'failed':
      case 'dropped':
        return StageStatus.failed;
      case 'readonly':
        return StageStatus.readonly;
      case 'locked':
        return StageStatus.locked;
      default:
        return s.locked ? StageStatus.locked : StageStatus.notStarted;
    }
  }

  Widget _gateDivider(bool cleared) {
    final color = cleared ? PRColors.primary : PRColors.muted;
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 4),
      child: Row(children: [
        const Expanded(child: Divider(color: PRColors.border)),
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 10),
          child: Container(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
            decoration: BoxDecoration(color: color.withValues(alpha: cleared ? 0.14 : 0.18), borderRadius: BorderRadius.circular(999)),
            child: Row(mainAxisSize: MainAxisSize.min, children: [
              Icon(cleared ? Icons.lock_open : Icons.lock_outline, size: 12, color: color),
              const SizedBox(width: 5),
              Text(cleared ? 'GATE CLEARED' : 'GATE LOCKED', style: TextStyle(fontSize: 10.5, fontWeight: FontWeight.w700, letterSpacing: 0.5, color: color)),
            ]),
          ),
        ),
        const Expanded(child: Divider(color: PRColors.border)),
      ]),
    );
  }

  Widget _stageCard(BuildContext context, PrStageDto s, bool upNext) {
    final status = _mapStatus(s);
    // An AI interview or a test with attempts left can be retaken even after it's completed/passed/failed
    // (the backend enforces the attempt budget; the latest attempt's score is what counts).
    final iv = s.kind == 'ai' ? s.interview : s.attempts;
    final retake = iv != null &&
        !s.locked &&
        !iv.exhausted &&
        (status == StageStatus.completed || status == StageStatus.passed || status == StageStatus.failed);
    final locked = (status == StageStatus.locked || status == StageStatus.failed) && !retake;

    final (String label, Color pillColor) = switch (status) {
      StageStatus.passed => ('Passed · ${s.score ?? 0}', PRColors.primary),
      StageStatus.completed => ('Completed', PRColors.primary),
      StageStatus.pendingReview => ('Awaiting review', PRColors.accentFg),
      StageStatus.failed => ('Failed', PRColors.destructive),
      StageStatus.locked => ('Locked', PRColors.muted),
      StageStatus.readonly => ('Read-only', PRColors.muted),
      StageStatus.notStarted => ('Not started', PRColors.muted),
    };

    final noun = s.kind == 'ai' ? 'interview' : 'test';
    final counts = switch (s.scoreRule) {
      'average' => 'the average of your attempts counts',
      'latest' => 'your latest attempt counts',
      _ => 'your best attempt counts',
    };
    final reason = retake
        ? (iv.attemptsAllowed == null
            ? 'You can retake this $noun — $counts.'
            : '${iv.attemptsAllowed! - iv.attemptsUsed} of ${iv.attemptsAllowed} attempts left — $counts.')
        : switch (status) {
      StageStatus.failed => iv != null && iv.exhausted
          ? 'All ${iv.attemptsAllowed} attempts used — contact your TPO for another try.'
          : 'TPO action required — no self-retry on a graded drive.',
      StageStatus.locked => s.lockReason == 'manual'
          ? (s.kind == 'ai' ? 'Waiting for your TPO to unlock this interview for you.' : 'Waiting for your TPO to unlock this stage for you.')
          : 'Clears when you pass the gate.',
      StageStatus.pendingReview => s.isGate
          ? 'Submitted — your written answers are being graded. The next stages unlock once you pass.'
          : 'Submitted — your written answers are being graded.',
      _ => null,
    };

    // CTA: only a not-started, unlocked stage is startable. Assessment-linked stages launch the live
    // player; others fall back to the practice screens. Passed/completed graded stages are terminal.
    String? ctaText;
    VoidCallback? cta;
    // SR 17 — a stage with coding / SQL questions is taken in the web app; the phone only links there.
    final webOnlyHere = s.webOnly && !kIsWeb && s.kind != 'ai';
    if (!locked) {
      if (status == StageStatus.readonly) {
        ctaText = 'View feedback';
        cta = _openGdFeedback;
      } else if (status == StageStatus.notStarted || retake) {
        if (webOnlyHere) {
          ctaText = 'Open on web';
          cta = () => openStudentWeb(context, s.webUrl);
        } else {
          ctaText = status == StageStatus.notStarted ? 'Start' : 'Retake';
          cta = () => _launch(context, s);
        }
      }
    }

    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: PRColors.card,
        border: Border.all(color: upNext ? PRColors.primary : PRColors.border, width: upNext ? 1.5 : 1),
        borderRadius: BorderRadius.circular(14),
      ),
      child: Opacity(
        opacity: locked ? 0.62 : 1,
        child: Row(crossAxisAlignment: CrossAxisAlignment.center, children: [
          Container(width: 38, height: 38, decoration: BoxDecoration(color: PRColors.accent, borderRadius: BorderRadius.circular(11)), child: Icon(_stageIcon(s, status), size: 19, color: PRColors.accentFg)),
          const SizedBox(width: 12),
          Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Row(children: [
              Flexible(child: Text(s.key, style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w600, color: PRColors.foreground))),
              const SizedBox(width: 8),
              if (s.isGate) Text('GATE ≥ ${s.gateThreshold}', style: PR.mono(10, weight: FontWeight.w400, color: PRColors.muted)),
            ]),
            const SizedBox(height: 6),
            Pill.tone(label, pillColor),
            if (reason != null) ...[
              const SizedBox(height: 7),
              Row(children: [const Icon(Icons.lock_outline, size: 12, color: PRColors.muted), const SizedBox(width: 5), Flexible(child: Text(reason, style: const TextStyle(fontSize: 11.5, color: PRColors.muted)))]),
            ],
            if (webOnlyHere) ...[
              const SizedBox(height: 7),
              const Row(children: [Icon(Icons.laptop_mac, size: 12, color: PRColors.accentFg), SizedBox(width: 5), Flexible(child: Text('Available on web only', style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w600, color: PRColors.accentFg)))]),
            ],
          ])),
          if (cta != null) ...[
            const SizedBox(width: 8),
            FilledButton(
              onPressed: cta,
              style: FilledButton.styleFrom(backgroundColor: PRColors.primary, foregroundColor: Colors.white, minimumSize: const Size(0, 38), padding: const EdgeInsets.symmetric(horizontal: 16), shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(999))),
              child: Text(ctaText!, style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600)),
            ),
          ],
        ]),
      ),
    );
  }

  IconData _stageIcon(PrStageDto s, StageStatus status) {
    if (status == StageStatus.passed || status == StageStatus.completed) return Icons.check;
    if (status == StageStatus.locked || status == StageStatus.failed) return Icons.lock_outline;
    if (s.kind == 'ai') return Icons.mic;
    final k = s.key.toLowerCase();
    if (k.contains('technical') || k.contains('coding')) return Icons.description_outlined;
    if (k.contains('psychometric')) return Icons.auto_awesome;
    if (k.contains('group') || k.contains('gd')) return Icons.groups_outlined;
    return Icons.trending_up;
  }

  /// Launch a stage: a live assessment when linked. Stages without a backing assessment (manual/GD or
  /// a not-yet-configured stage) can't be self-taken in the app — show an honest message rather than a
  /// fake test.
  Future<void> _launch(BuildContext context, PrStageDto s) async {
    if (s.webOnly && !kIsWeb && s.kind != 'ai') {
      await openStudentWeb(context, s.webUrl); // SR 17 — never open a coding paper on the phone
      return;
    }
    if (s.assessmentId != null) {
      await Navigator.push(
        context,
        MaterialPageRoute(
          builder: (_) => AssessmentPlayerScreen(assessmentId: s.assessmentId, driveId: widget.driveId, title: s.key),
        ),
      );
      _load(); // refresh the funnel after an attempt
      return;
    }
    if (s.kind == 'ai') {
      await Navigator.push(
        context,
        MaterialPageRoute(
          builder: (_) => VoiceInterviewScreen(driveId: widget.driveId, moduleKey: s.key, interview: s.interview),
        ),
      );
      _load(); // refresh the funnel after the interview
      return;
    }
    const msg = "This stage isn't ready to take in the app yet. Your coordinator will enable it.";
    ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text(msg), duration: Duration(seconds: 2)));
  }

  void _open(BuildContext context, Widget screen) => Navigator.push(context, MaterialPageRoute(builder: (_) => screen));

  /// Fetch + show the student's live Group Discussion feedback (read-only). Maps the dimension
  /// scores + coordinator notes onto the shared [FeedbackReportScreen].
  Future<void> _openGdFeedback() async {
    final messenger = ScaffoldMessenger.of(context);
    GdFeedbackDto gd;
    try {
      gd = await _pr.myGdFeedback(widget.driveId);
    } catch (e) {
      messenger.showSnackBar(SnackBar(content: Text(e is PrApiException ? e.message : 'Could not load GD feedback.'), duration: const Duration(seconds: 2)));
      return;
    }
    if (!mounted) return;
    _open(context, FeedbackReportScreen(report: _gdReport(gd)));
  }

  /// Build the feedback card from live GD data (score bar is hidden — GD is rubric-only).
  FbReport _gdReport(GdFeedbackDto gd) {
    if (!gd.scored) {
      return const FbReport(
        module: 'gd',
        title: 'Group Discussion',
        takeaway: "Your coordinator hasn't scored this Group Discussion yet. Check back after the round.",
        strengths: [],
        improve: [],
        confidence: '—',
        readonly: true,
      );
    }
    if (gd.absent) {
      return const FbReport(
        module: 'gd',
        title: 'Group Discussion',
        takeaway: 'You were marked absent for this Group Discussion.',
        strengths: [],
        improve: [],
        confidence: '—',
        readonly: true,
      );
    }
    final strengths = gd.dimensions.where((d) => d.score >= 4).map((d) => '${d.label} — ${d.score}/5').toList();
    final improve = gd.dimensions.where((d) => d.score < 4).map((d) => '${d.label} — ${d.score}/5').toList();
    final overall = gd.overall;
    final overallText = overall == null
        ? null
        : (overall % 1 == 0 ? overall.toStringAsFixed(0) : overall.toStringAsFixed(1));
    final n = gd.dimensions.length;
    return FbReport(
      module: 'gd',
      title: 'Group Discussion',
      takeaway: overallText != null ? 'Overall $overallText/5 across $n dimension${n == 1 ? '' : 's'}.' : 'Scored by your coordinator.',
      strengths: strengths,
      improve: improve,
      confidence: '—',
      note: (gd.notes != null && gd.notes!.trim().isNotEmpty) ? gd.notes : null,
      readonly: true,
    );
  }

  // ---- train for this drive (live — the drive's attached practice videos) ----
  Widget _trainVideos(BuildContext context) {
    final videos = _drive?.videos ?? const [];
    if (videos.isEmpty) return const SizedBox.shrink();
    return PRCard(radius: 14, padding: const EdgeInsets.all(14), child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      const Text('TRAIN FOR THIS DRIVE', style: PR.labelCaps),
      const SizedBox(height: 12),
      for (int i = 0; i < videos.length; i++) ...[
        _videoRow(videos[i]),
        if (i < videos.length - 1) const SizedBox(height: 12),
      ],
    ]));
  }

  Widget _videoRow(DriveVideoDto v) {
    final meta = [v.source, v.duration].where((s) => s != null && s.isNotEmpty).join(' · ');
    return InkWell(
      borderRadius: BorderRadius.circular(8),
      onTap: () {
        _pr.recordVideoView(v.videoId);
        openVideo(context, v.url);
      },
      child: Row(children: [
        Container(width: 38, height: 32, alignment: Alignment.center, decoration: BoxDecoration(color: PRColors.accent, borderRadius: BorderRadius.circular(8)), child: const Icon(Icons.play_arrow_rounded, size: 18, color: PRColors.accentFg)),
        const SizedBox(width: 11),
        Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(v.title, style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600, color: PRColors.foreground, height: 1.35)),
          if (meta.isNotEmpty || (v.note != null && v.note!.isNotEmpty)) ...[
            const SizedBox(height: 2),
            Text([meta, v.note ?? ''].where((s) => s.isNotEmpty).join(' · '), style: const TextStyle(fontSize: 11, color: PRColors.muted)),
          ],
        ])),
        const Icon(Icons.open_in_new, size: 15, color: PRColors.muted),
      ]),
    );
  }
}
