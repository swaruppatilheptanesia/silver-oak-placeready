import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../core/auth.dart';
import '../core/pr_service.dart';
import '../core/video_launcher.dart';
import '../core/web_link.dart';
import '../mock/assessment_fixtures.dart' show StageStatus, FbReport;
import '../theme.dart';
import '../widgets/celebrate.dart';
import '../widgets/drive_bits.dart';
import '../widgets/ui.dart';
import 'assessment_player_screen.dart';
import 'drive_report_screen.dart';
import 'feedback_report_screen.dart';
import 'mock_interview_screen.dart';
import 'mock_review_screen.dart';
import 'voice_interview_screen.dart';

/// Student drive detail — header, this drive's readiness vs the cut-off, and the graded funnel as a
/// vertical stepper built from the student's LIVE per-stage progress (`/pr/drives/:id/mine`).
/// Assessment-linked stages launch the live player; AI stages the voice interview; the GD stage shows
/// the student's live feedback; attached "train" videos open externally. Returning from a round that
/// unlocks the next stage plays the unlock celebration.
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
    setState(() => _error = null);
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
    final pr = context.pr;
    final d = _drive;
    Widget body;
    if (_loading && d == null) {
      body = ListView(padding: const EdgeInsets.all(16), children: const [
        Skeleton(width: 56, height: 56, radius: 17),
        SizedBox(height: 14),
        Skeleton(height: 30, width: 220),
        SizedBox(height: 18),
        Skeleton(height: 130, radius: PR.radiusXl),
        SizedBox(height: 18),
        Skeleton(height: 320, radius: PR.radiusXl),
      ]);
    } else if (d == null) {
      body = Center(
        child: EmptyState(
          icon: Icons.cloud_off_rounded,
          tone: PrTone.red,
          title: 'Couldn’t load',
          body: _error ?? 'Drive not found.',
          actionLabel: 'Retry',
          onAction: _load,
        ),
      );
    } else {
      body = RefreshIndicator(
        onRefresh: _load,
        child: ListView(
          physics: const AlwaysScrollableScrollPhysics(),
          padding: const EdgeInsets.only(bottom: 40),
          children: [
            _header(d),
            if (!_practice)
              Padding(padding: const EdgeInsets.fromLTRB(16, 18, 16, 0), child: FadeUp(child: _driveReadiness(d)))
            else
              Padding(padding: const EdgeInsets.fromLTRB(16, 18, 16, 0), child: _practiceBanner()),
            if (!_practice) ...[
              SectionHeader('Stages · ${d.clearedCount} of ${d.totalStages} cleared', padding: const EdgeInsets.fromLTRB(20, 26, 20, 12)),
              FadeUp(delay: const Duration(milliseconds: 80), child: _funnel(context, d)),
            ],
            _trainVideos(context),
          ],
        ),
      );
    }

    return Scaffold(
      backgroundColor: pr.bg,
      body: SafeArea(
        bottom: false,
        child: Column(children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 6, 16, 0),
            child: Row(children: [
              CircleIconButton(icon: Icons.arrow_back_rounded, tooltip: 'Back', onTap: () => Navigator.of(context).maybePop()),
              Expanded(
                child: Text('Drive', textAlign: TextAlign.center, style: TextStyle(fontSize: 15, fontWeight: FontWeight.w600, color: pr.ink2)),
              ),
              const SizedBox(width: 42),
            ]),
          ),
          Expanded(child: body),
        ]),
      ),
    );
  }

  Widget _header(StudentDriveDto d) {
    final pr = context.pr;
    return Padding(
      padding: const EdgeInsets.fromLTRB(20, 18, 20, 0),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        DriveMonoTile(drive: d, size: 56),
        const SizedBox(height: 12),
        Text(d.name, style: TextStyle(fontSize: 28, fontWeight: FontWeight.w700, letterSpacing: -0.8, height: 1.1, color: pr.ink)),
        const SizedBox(height: 8),
        Text('${d.company}${d.eligible.isNotEmpty ? ' · ${d.eligible}' : ''}', style: TextStyle(fontSize: 14, color: pr.ink2)),
        const SizedBox(height: 12),
        Wrap(spacing: 6, runSpacing: 6, children: [
          StatusChip(d.status, tone: driveLive(d) ? PrTone.pri : PrTone.neutral, live: driveLive(d)),
          StatusChip(d.type, tone: _practice ? PrTone.amber : PrTone.neutral),
          StatusChip('${d.clearedCount}/${d.totalStages} cleared', icon: Icons.flag_outlined),
          if (!_practice && d.threshold > 0) StatusChip('Readiness ≥ ${d.threshold}', icon: Icons.speed_rounded),
        ]),
      ]),
    );
  }

  Widget _practiceBanner() {
    final pr = context.pr;
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(color: pr.amberSoft, borderRadius: BorderRadius.circular(PR.radiusLg)),
      child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Icon(Icons.all_inclusive_rounded, size: 20, color: pr.amberText),
        const SizedBox(width: 12),
        Expanded(
          child: Text('Unlimited attempts. Practice scores don\'t affect your official readiness.',
              style: TextStyle(fontSize: 14, height: 1.45, color: pr.amberText, fontWeight: FontWeight.w500)),
        ),
      ]),
    );
  }

  /// SR 22 — this drive's own readiness (weighted pillars over this drive's stages only), the
  /// cut-off marker, and the report link.
  Widget _driveReadiness(StudentDriveDto d) {
    final pr = context.pr;
    final r = d.driveReadiness;
    final meets = r != null && r.overall >= d.threshold;
    final msg = r == null
        ? 'Not scored yet — complete a stage to see it.'
        : d.threshold <= 0
            ? r.band
            : meets
                ? '${r.band} · meets the cut-off (≥ ${d.threshold})'
                : '${r.band} · ${d.threshold - r.overall} points to the cut-off (≥ ${d.threshold})';
    return PrCard(
      radius: PR.radiusXl,
      padding: const EdgeInsets.all(18),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(children: [
          RingGauge(value: r?.overall, size: 64, stroke: 7, numberStyle: PR.mono(19, color: pr.ink)),
          const SizedBox(width: 14),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text('Your readiness for this drive', style: TextStyle(fontSize: 13, color: pr.ink3)),
              const SizedBox(height: 3),
              Text(msg, style: TextStyle(fontSize: 15, fontWeight: FontWeight.w600, height: 1.35, color: pr.ink)),
            ]),
          ),
        ]),
        if (r != null && d.threshold > 0) ...[
          const SizedBox(height: 18),
          _CutoffBar(value: r.overall, threshold: d.threshold),
        ],
        const SizedBox(height: 14),
        Row(children: [
          Expanded(child: StageSegments(states: driveSegStates(d))),
          const SizedBox(width: 10),
          Text('${d.clearedCount}/${d.totalStages}', style: PR.mono(13, weight: FontWeight.w500, color: pr.ink3)),
        ]),
        const SizedBox(height: 16),
        PrimaryButton(
          label: 'View drive report',
          icon: Icons.assessment_outlined,
          variant: ButtonVariant.secondary,
          height: 46,
          onPressed: () => _open(context, DriveReportScreen(driveId: d.id, driveName: d.name)),
        ),
      ]),
    );
  }

  // ---- funnel (live stages) ----
  Widget _funnel(BuildContext context, StudentDriveDto d) {
    final pr = context.pr;
    final stages = d.stages;
    if (stages.isEmpty) {
      return const Padding(padding: EdgeInsets.symmetric(horizontal: 16), child: EmptyState(icon: Icons.layers_outlined, title: 'No stages yet', body: 'Your coordinator hasn’t set up the rounds for this drive.'));
    }
    // "up next" = first actionable, not-yet-cleared, unlocked stage (a backed assessment OR an
    // AI voice interview — both are launchable in the app).
    String? upNext;
    for (final s in stages) {
      if (!s.locked && !s.cleared && !s.failed && (s.assessmentId != null || s.kind == 'ai' || _mockStartable(s))) {
        upNext = s.key;
        break;
      }
    }
    return Container(
      margin: const EdgeInsets.symmetric(horizontal: 16),
      padding: const EdgeInsets.fromLTRB(18, 8, 18, 8),
      decoration: BoxDecoration(color: pr.surface, borderRadius: BorderRadius.circular(PR.radiusXl), border: Border.all(color: pr.line)),
      child: Column(children: [
        for (int i = 0; i < stages.length; i++) ...[
          if (i > 0 && stages[i - 1].isGate) _gateDivider(stages[i - 1].cleared),
          _stageRow(context, i, stages[i], stages[i].key == upNext, last: i == stages.length - 1),
        ],
      ]),
    );
  }

  /// SR 54 — a TPO Communication Practice stage the student can still record (no session yet, or one in progress).
  bool _mockStartable(PrStageDto s) {
    final mi = s.mockInterview;
    if (s.kind != 'mock' || mi == null) return false;
    final st = mi.sessionStatus;
    if (st == null) return mi.status == 'Published';
    return st == 'in_progress' && mi.status == 'Published';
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
    final pr = context.pr;
    final t = cleared ? pr.tone(PrTone.pri) : pr.tone(PrTone.neutral);
    return Row(children: [
      SizedBox(
        width: 32,
        child: Center(child: Container(width: 2, height: 34, color: cleared ? pr.pri : pr.line2)),
      ),
      const SizedBox(width: 14),
      Container(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
        decoration: BoxDecoration(color: t.soft, borderRadius: BorderRadius.circular(99)),
        child: Row(mainAxisSize: MainAxisSize.min, children: [
          Icon(cleared ? Icons.lock_open_rounded : Icons.lock_outline_rounded, size: 12, color: t.text),
          const SizedBox(width: 5),
          Text(cleared ? 'GATE CLEARED' : 'GATE LOCKED',
              style: TextStyle(fontSize: 11, fontWeight: FontWeight.w600, letterSpacing: 0.6, color: t.text)),
        ]),
      ),
      Expanded(child: Padding(padding: const EdgeInsets.only(left: 10), child: Divider(height: 1, color: pr.line))),
    ]);
  }

  Widget _stageRow(BuildContext context, int index, PrStageDto s, bool upNext, {required bool last}) {
    final pr = context.pr;
    final status = _mapStatus(s);
    // An AI interview or a test with attempts left can be retaken even after it's completed/passed/failed
    // (the backend enforces the attempt budget; the latest attempt's score is what counts).
    final iv = s.kind == 'ai' ? s.interview : s.attempts;
    final retake = iv != null &&
        !s.locked &&
        !iv.exhausted &&
        (status == StageStatus.completed || status == StageStatus.passed || status == StageStatus.failed);
    // SR 54 — a reviewed communication test with attempts left can be re-recorded.
    final mockRetake = s.kind == 'mock' && !s.locked && (s.mockInterview?.canRetake ?? false);
    final locked = (status == StageStatus.locked || status == StageStatus.failed) && !retake && !mockRetake;

    final (String label, PrTone tone) = switch (status) {
      StageStatus.passed => ('Passed · ${s.score ?? 0}', PrTone.pri),
      StageStatus.completed => ('Completed', PrTone.pri),
      StageStatus.pendingReview => ('Awaiting review', PrTone.amber),
      StageStatus.failed => ('Failed', PrTone.red),
      StageStatus.locked => ('Locked', PrTone.neutral),
      StageStatus.readonly => ('Read-only', PrTone.neutral),
      StageStatus.notStarted => (upNext ? 'Up next' : 'Not started', upNext ? PrTone.pri : PrTone.neutral),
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
                ? 'All ${iv.attemptsAllowed} attempt${iv.attemptsAllowed == 1 ? '' : 's'} used — contact your TPO for another try.'
                : 'TPO action required — no self-retry on a graded drive.',
            StageStatus.locked => s.lockReason == 'manual'
                ? (s.kind == 'ai' ? 'Waiting for approval to start this interview.' : 'Waiting for your TPO to unlock this stage for you.')
                : 'Clears when you pass the gate.',
            StageStatus.pendingReview => s.isGate
                ? 'Submitted — your written answers are being graded. The next stages unlock once you pass.'
                : 'Submitted — your written answers are being graded.',
            _ => null,
          };

    // SR 54 — a TPO Communication Practice stage: record once, then a reviewer scores it.
    final mi = s.kind == 'mock' ? s.mockInterview : null;
    String? mockReason;
    if (s.kind == 'mock' && !s.locked) {
      if (mi == null || (mi.sessionId == null && mi.status != 'Published')) {
        mockReason = "This round isn't open yet. Your TPO will open it.";
      } else if (mi.sessionStatus == 'in_progress') {
        mockReason = 'You have started recording — continue where you left off.';
      } else if (mi.sessionStatus == null) {
        mockReason = '${mi.questionCount} question${mi.questionCount == 1 ? '' : 's'} · ${(mi.timeLimitSec / 60).round().clamp(1, 99)} min each. Record one answer per question; a reviewer scores it.';
      } else if (mockRetake) {
        final left = mi.attemptsLeft;
        mockReason = '${status == StageStatus.failed ? 'Below the ${s.gateThreshold}% needed. ' : ''}'
            '${left == null ? 'You can record it again' : '$left of ${mi.attemptsAllowed} attempt${mi.attemptsAllowed == 1 ? '' : 's'} left'} — $counts.';
      } else if (status == StageStatus.pendingReview) {
        mockReason = s.isGate
            ? 'Submitted — a reviewer will score your answers. The next stages unlock once you pass.'
            : 'Submitted — a reviewer will score your answers.';
      } else if (status == StageStatus.failed) {
        mockReason = 'Reviewed — your score is below the ${s.gateThreshold}% needed and all attempts are used. Open it to read the feedback.';
      } else if (mi.sessionStatus == 'reviewed') {
        mockReason = 'Reviewed — open it to read the feedback.';
      }
    }

    // CTA: only a not-started, unlocked stage is startable. Assessment-linked stages launch the live
    // player; AI stages the voice interview. Passed/completed graded stages are terminal.
    String? ctaText;
    VoidCallback? cta;
    // SR 54 — a second, lighter action (a communication test that can be retaken still links its feedback).
    String? cta2Text;
    VoidCallback? cta2;
    // SR 17 — a stage with coding / SQL questions is taken in the web app; the phone only links there.
    final webOnlyHere = s.webOnly && !kIsWeb && s.kind != 'ai';
    if (s.kind == 'mock') {
      if (!s.locked && mi != null) {
        if (_mockStartable(s)) {
          ctaText = mi.sessionStatus == 'in_progress' ? 'Continue' : 'Start round';
          cta = () => _launch(context, s);
        } else if (mockRetake) {
          final left = mi.attemptsLeft;
          ctaText = left == null ? 'Retake' : 'Retake ($left left)';
          cta = () => _launch(context, s, retake: true);
          cta2Text = 'View feedback';
          cta2 = () => _launch(context, s);
        } else if (mi.sessionId != null && mi.sessionStatus != 'in_progress') {
          ctaText = mi.sessionStatus == 'reviewed' ? 'View feedback' : 'View answers';
          cta = () => _launch(context, s);
        }
      }
    } else if (!locked) {
      if (status == StageStatus.readonly) {
        ctaText = 'View feedback';
        cta = _openGdFeedback;
      } else if (status == StageStatus.notStarted || retake) {
        if (webOnlyHere) {
          ctaText = 'Open on web';
          cta = () => openStudentWeb(context, s.webUrl);
        } else {
          ctaText = status == StageStatus.notStarted ? 'Start round' : 'Retake';
          cta = () => _launch(context, s);
        }
      }
    }

    // Stepper node.
    final cleared = status == StageStatus.passed || status == StageStatus.completed;
    Widget node;
    if (cleared) {
      node = Container(
        width: 32,
        height: 32,
        decoration: BoxDecoration(color: pr.pri, shape: BoxShape.circle),
        child: Icon(Icons.check_rounded, size: 18, color: pr.priInk),
      );
    } else if (status == StageStatus.failed && !retake && !mockRetake) {
      node = Container(
        width: 32,
        height: 32,
        decoration: BoxDecoration(color: pr.redSoft, shape: BoxShape.circle),
        child: Icon(Icons.close_rounded, size: 17, color: pr.redText),
      );
    } else if (status == StageStatus.pendingReview) {
      node = Container(
        width: 32,
        height: 32,
        decoration: BoxDecoration(color: pr.amberSoft, shape: BoxShape.circle),
        child: Icon(Icons.hourglass_top_rounded, size: 16, color: pr.amberText),
      );
    } else if (locked) {
      node = Container(
        width: 32,
        height: 32,
        decoration: BoxDecoration(color: pr.surface2, shape: BoxShape.circle),
        child: Icon(Icons.lock_outline_rounded, size: 15, color: pr.ink3),
      );
    } else {
      final current = upNext || retake || mockRetake;
      node = _CurrentNode(number: index + 1, active: current);
    }

    return InkWell(
      onTap: cta,
      borderRadius: BorderRadius.circular(16),
      child: IntrinsicHeight(
        child: Row(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          SizedBox(
            width: 32,
            child: Column(children: [
              const SizedBox(height: 14),
              node,
              if (!last)
                Expanded(
                  child: AnimatedContainer(
                    duration: const Duration(milliseconds: 600),
                    width: 2,
                    margin: const EdgeInsets.only(top: 4),
                    decoration: BoxDecoration(color: cleared ? pr.pri : pr.line2, borderRadius: BorderRadius.circular(1)),
                  ),
                ),
            ]),
          ),
          const SizedBox(width: 14),
          Expanded(
            child: Opacity(
              opacity: locked ? 0.7 : 1,
              child: Padding(
                padding: const EdgeInsets.fromLTRB(0, 16, 0, 18),
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Row(children: [
                    Flexible(
                      child: Text(s.key,
                          style: TextStyle(fontSize: 16, fontWeight: FontWeight.w600, color: locked ? pr.ink2 : pr.ink)),
                    ),
                    if (s.isGate) ...[
                      const SizedBox(width: 8),
                      Text('GATE ≥ ${s.gateThreshold}', style: PR.mono(11, weight: FontWeight.w500, color: pr.ink3)),
                    ],
                  ]),
                  const SizedBox(height: 6),
                  Wrap(spacing: 6, runSpacing: 6, children: [
                    StatusChip(label, tone: tone, dense: true),
                    if (s.kind == 'ai') const StatusChip('AI interview', icon: Icons.mic_none_rounded, dense: true),
                    if (s.kind == 'mock') const StatusChip('Communication', icon: Icons.record_voice_over_outlined, dense: true),
                  ]),
                  if ((mockReason ?? reason) != null) ...[
                    const SizedBox(height: 8),
                    Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Padding(
                        padding: const EdgeInsets.only(top: 2),
                        child: Icon(retake ? Icons.replay_rounded : Icons.info_outline_rounded, size: 14, color: pr.ink3),
                      ),
                      const SizedBox(width: 6),
                      Expanded(child: Text((mockReason ?? reason)!, style: TextStyle(fontSize: 13.5, height: 1.4, color: pr.ink2))),
                    ]),
                  ],
                  if (webOnlyHere) ...[
                    const SizedBox(height: 8),
                    Row(children: [
                      Icon(Icons.laptop_mac_rounded, size: 14, color: pr.priText),
                      const SizedBox(width: 6),
                      Flexible(child: Text('Available on web only', style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w600, color: pr.priText))),
                    ]),
                  ],
                  if (cta != null) ...[
                    const SizedBox(height: 12),
                    Wrap(spacing: 10, runSpacing: 8, children: [
                      PrimaryButton(
                        label: ctaText!,
                        onPressed: cta,
                        expand: false,
                        height: 42,
                        variant: upNext || retake || mockRetake || webOnlyHere ? ButtonVariant.primary : ButtonVariant.secondary,
                        trailingIcon: webOnlyHere ? Icons.open_in_new_rounded : Icons.arrow_forward_rounded,
                      ),
                      if (cta2 != null)
                        PrimaryButton(label: cta2Text!, onPressed: cta2, expand: false, height: 42, variant: ButtonVariant.secondary),
                    ]),
                  ],
                ]),
              ),
            ),
          ),
        ]),
      ),
    );
  }

  /// Snapshot of each stage's (cleared, locked) state — diffed after a round to spot an unlock.
  Map<String, (bool, bool)> _snapshot() => {for (final s in _drive?.stages ?? const <PrStageDto>[]) s.key: (s.cleared, s.locked)};

  /// After returning from a round: a stage that was locked and is now open (or a gate that just
  /// cleared) gets the celebration.
  void _maybeCelebrate(Map<String, (bool, bool)> before) {
    final d = _drive;
    if (d == null || !mounted || before.isEmpty) return;
    PrStageDto? unlocked;
    PrStageDto? clearedGate;
    for (final s in d.stages) {
      final b = before[s.key];
      if (b == null) continue;
      if (b.$2 && !s.locked && unlocked == null) unlocked = s;
      if (!b.$1 && s.cleared && s.isGate && clearedGate == null) clearedGate = s;
    }
    if (unlocked == null && clearedGate == null) return;
    final where = d.company.isEmpty ? d.name : d.company;
    final gate = clearedGate;
    showUnlockCelebration(
      context,
      eyebrow: unlocked != null ? 'Stage unlocked' : 'Gate cleared',
      title: unlocked?.key ?? gate!.key,
      body: gate != null ? 'You cleared the ${gate.key} gate for $where.' : 'The next round of $where is open.',
      scoreLine: gate?.score != null ? '${gate!.score} / ${gate.gateThreshold}' : null,
    );
  }

  /// Launch a stage: a live assessment when linked. Stages without a backing assessment (manual/GD or
  /// a not-yet-configured stage) can't be self-taken in the app — show an honest message rather than a
  /// fake test.
  Future<void> _launch(BuildContext context, PrStageDto s, {bool retake = false}) async {
    if (s.webOnly && !kIsWeb && s.kind != 'ai') {
      await openStudentWeb(context, s.webUrl); // SR 17 — never open a coding paper on the phone
      return;
    }
    if (s.assessmentId != null) {
      final before = _snapshot();
      await Navigator.push(
        context,
        MaterialPageRoute(
          builder: (_) => AssessmentPlayerScreen(assessmentId: s.assessmentId, driveId: widget.driveId, title: s.key),
        ),
      );
      await _load(); // refresh the funnel after an attempt
      _maybeCelebrate(before);
      return;
    }
    if (s.kind == 'mock') {
      final mi = s.mockInterview;
      if (mi == null) return;
      final before = _snapshot();
      final recording = retake || mi.sessionId == null || mi.sessionStatus == 'in_progress';
      await Navigator.push(
        context,
        MaterialPageRoute(
          builder: (_) => recording
              ? MockInterviewScreen(interviewId: mi.id, interviewName: mi.name, retake: retake)
              : MockReviewScreen(sessionId: mi.sessionId!, interviewName: mi.name),
        ),
      );
      await _load(); // refresh the funnel after recording / reading feedback
      _maybeCelebrate(before);
      return;
    }
    if (s.kind == 'ai') {
      final before = _snapshot();
      await Navigator.push(
        context,
        MaterialPageRoute(
          builder: (_) => VoiceInterviewScreen(driveId: widget.driveId, moduleKey: s.key, interview: s.interview),
        ),
      );
      await _load(); // refresh the funnel after the interview
      _maybeCelebrate(before);
      return;
    }
    if (!context.mounted) return;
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
      competencies: [for (final d in gd.dimensions) (d.label, (d.score / 5 * 100).round().clamp(0, 100))],
    );
  }

  // ---- train for this drive (live — the drive's attached practice videos) ----
  Widget _trainVideos(BuildContext context) {
    final videos = _drive?.videos ?? const [];
    if (videos.isEmpty) return const SizedBox.shrink();
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      const SectionHeader('Train for this drive', padding: EdgeInsets.fromLTRB(20, 26, 20, 12)),
      ListGroup(children: [for (final v in videos) _videoRow(v)]),
    ]);
  }

  Widget _videoRow(DriveVideoDto v) {
    final pr = context.pr;
    final meta = [v.source, v.duration, v.note].where((s) => s != null && s.isNotEmpty).join(' · ');
    return ListRow(
      leading: Container(
        width: 52,
        height: 40,
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(10),
          gradient: LinearGradient(colors: [driveTint(v.title), const Color(0xFF0B1A12)], begin: Alignment.topLeft, end: Alignment.bottomRight),
        ),
        child: const Icon(Icons.play_arrow_rounded, size: 20, color: Colors.white),
      ),
      title: v.title,
      subtitle: meta,
      trailing: Icon(Icons.open_in_new_rounded, size: 16, color: pr.ink3),
      onTap: () {
        _pr.recordVideoView(v.videoId);
        openVideo(context, v.url);
      },
    );
  }
}

/// Readiness bar with a cut-off tick.
class _CutoffBar extends StatelessWidget {
  final int value;
  final int threshold;
  const _CutoffBar({required this.value, required this.threshold});
  @override
  Widget build(BuildContext context) {
    final pr = context.pr;
    final v = (value / 100).clamp(0.0, 1.0);
    final t = (threshold / 100).clamp(0.0, 1.0);
    return LayoutBuilder(builder: (context, c) {
      final w = c.maxWidth;
      return SizedBox(
        height: 36,
        child: Stack(clipBehavior: Clip.none, children: [
          Positioned(
            top: 5,
            left: 0,
            right: 0,
            child: ClipRRect(
              borderRadius: BorderRadius.circular(99),
              child: Stack(children: [
                Container(height: 10, color: pr.surface2),
                TweenAnimationBuilder<double>(
                  tween: Tween(begin: context.reduceMotion ? v : 0, end: v),
                  duration: const Duration(milliseconds: 900),
                  curve: Curves.easeOutCubic,
                  builder: (_, x, _) => Container(height: 10, width: w * x, decoration: BoxDecoration(color: value >= threshold ? pr.pri : pr.amber, borderRadius: BorderRadius.circular(99))),
                ),
              ]),
            ),
          ),
          Positioned(left: (w * t - 1).clamp(0, w - 2), top: 0, child: Container(width: 2, height: 20, decoration: BoxDecoration(color: pr.ink, borderRadius: BorderRadius.circular(1)))),
          Positioned(
            left: 0,
            right: 0,
            top: 22,
            child: Align(
              alignment: Alignment(t * 2 - 1, 0),
              child: Text('Cut-off $threshold', style: TextStyle(fontSize: 12, color: pr.ink3)),
            ),
          ),
        ]),
      );
    });
  }
}

/// Numbered stepper node; the active one pulses green.
class _CurrentNode extends StatefulWidget {
  final int number;
  final bool active;
  const _CurrentNode({required this.number, required this.active});
  @override
  State<_CurrentNode> createState() => _CurrentNodeState();
}

class _CurrentNodeState extends State<_CurrentNode> with SingleTickerProviderStateMixin {
  late final AnimationController _c = AnimationController(vsync: this, duration: const Duration(seconds: 2));

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (widget.active && !context.reduceMotion) {
      if (!_c.isAnimating) _c.repeat();
    } else {
      _c.stop();
    }
  }

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final pr = context.pr;
    return AnimatedBuilder(
      animation: _c,
      builder: (context, _) {
        final t = _c.value;
        final spread = widget.active && t < 0.7 ? t / 0.7 * 12 : 0.0;
        final a = widget.active && t < 0.7 ? 0.45 * (1 - t / 0.7) : 0.0;
        return Container(
          width: 32,
          height: 32,
          alignment: Alignment.center,
          decoration: BoxDecoration(
            color: pr.surface,
            shape: BoxShape.circle,
            border: Border.all(color: widget.active ? pr.pri : pr.line2, width: widget.active ? 2.5 : 1.5),
            boxShadow: [BoxShadow(color: pr.pri.withValues(alpha: a), spreadRadius: spread)],
          ),
          child: Text('${widget.number}', style: PR.mono(14, color: widget.active ? pr.priText : pr.ink3)),
        );
      },
    );
  }
}
