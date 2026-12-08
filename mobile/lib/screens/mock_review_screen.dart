import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:url_launcher/url_launcher.dart';
import '../core/auth.dart';
import '../core/pr_service.dart';
import '../theme.dart';
import '../widgets/ui.dart';

/// A student's submitted mock interview — the recording (one video with question segments; older
/// sessions: one clip per question), and once the coordinator has reviewed it, the readiness score, the
/// 5-criterion rubric and the feedback (older sessions: per-answer comments). Read-only.
class MockReviewScreen extends StatefulWidget {
  final String sessionId;
  final String interviewName;
  const MockReviewScreen({super.key, required this.sessionId, required this.interviewName});
  @override
  State<MockReviewScreen> createState() => _MockReviewScreenState();
}

class _MockReviewScreenState extends State<MockReviewScreen> {
  late final PrService _pr;
  MockSessionDetailDto? _session;
  String? _error;

  @override
  void initState() {
    super.initState();
    _pr = PrService(context.read<AuthController>().prApi.dio);
    _load();
  }

  Future<void> _load() async {
    setState(() => _error = null);
    try {
      final s = await _pr.myMockSession(widget.sessionId);
      if (mounted) setState(() => _session = s);
    } catch (e) {
      if (mounted) setState(() => _error = e is PrApiException ? e.message : 'Could not load your submission.');
    }
  }

  Future<void> _play(String path) async {
    final ok = await launchUrl(Uri.parse(_pr.mediaUrl(path)), mode: LaunchMode.externalApplication);
    if (!ok && mounted) {
      ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Could not open the recording.'), duration: Duration(seconds: 2)));
    }
  }

  String _fmt(int s) => '${s ~/ 60}:${(s % 60).toString().padLeft(2, '0')}';

  String _date(DateTime d) {
    const m = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    final l = d.toLocal();
    return '${l.day} ${m[l.month - 1]} ${l.year}';
  }

  @override
  Widget build(BuildContext context) {
    final pr = context.pr;
    final s = _session;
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
              Expanded(
                child: Text(widget.interviewName, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 17, fontWeight: FontWeight.w600, color: pr.ink)),
              ),
            ]),
          ),
          Expanded(
            child: _error != null
                ? EmptyState(icon: Icons.error_outline_rounded, title: 'Couldn\'t load', body: _error!, actionLabel: 'Try again', onAction: _load, tone: PrTone.red)
                : s == null
                    ? const Padding(padding: EdgeInsets.all(16), child: SkeletonList(count: 4, height: 120))
                    : RefreshIndicator(
                        onRefresh: _load,
                        child: ListView(
                          physics: const AlwaysScrollableScrollPhysics(),
                          padding: EdgeInsets.fromLTRB(16, 18, 16, 24 + MediaQuery.paddingOf(context).bottom),
                          children: [
                            FadeUp(child: _banner(s)),
                            if (s.isSingleVideo) ...[
                              if (s.reviewed && s.rubric.any((r) => r.score != null)) ...[
                                SectionHeader('Your scores', trailing: '${s.rubric.fold<int>(0, (n, r) => n + (r.score ?? 0))}/${s.rubric.length * 10}', padding: const EdgeInsets.fromLTRB(4, 24, 4, 10)),
                                FadeUp(delay: const Duration(milliseconds: 40), child: _rubricCard(s)),
                              ],
                              SectionHeader('Your interview', trailing: '1 video', padding: const EdgeInsets.fromLTRB(4, 24, 4, 10)),
                              FadeUp(delay: const Duration(milliseconds: 80), child: _videoCard(s)),
                            ] else ...[
                              SectionHeader('Your answers', trailing: '${s.answers.length}', padding: const EdgeInsets.fromLTRB(4, 24, 4, 10)),
                              for (var i = 0; i < s.answers.length; i++)
                                Padding(
                                  padding: const EdgeInsets.only(bottom: 12),
                                  child: FadeUp(delay: Duration(milliseconds: 40 * (i + 1).clamp(0, 6)), child: _answerCard(i, s.answers[i], s.reviewed)),
                                ),
                            ],
                            if (!s.isSingleVideo && s.answers.isEmpty)
                              Padding(
                                padding: const EdgeInsets.all(20),
                                child: Text('No recordings in this session.', textAlign: TextAlign.center, style: TextStyle(fontSize: 14, color: pr.ink3)),
                              ),
                          ],
                        ),
                      ),
          ),
        ]),
      ),
    );
  }

  Widget _banner(MockSessionDetailDto s) {
    final pr = context.pr;
    if (!s.reviewed) {
      return PrCard(
        radius: PR.radiusHero,
        padding: const EdgeInsets.all(22),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          IconBadge(Icons.hourglass_top_rounded, tone: PrTone.amber, size: 48),
          const SizedBox(height: 16),
          Text('Awaiting review', style: PR.serif(32, color: pr.ink)),
          const SizedBox(height: 8),
          Text('Submitted. Your coordinator\'s score and feedback will appear here.', style: TextStyle(fontSize: 15, height: 1.45, color: pr.ink2)),
          const SizedBox(height: 14),
          StatusChip('Submitted', tone: PrTone.amber, icon: Icons.schedule_rounded),
        ]),
      );
    }
    final score = s.overallScore;
    return PrCard(
      radius: PR.radiusHero,
      padding: const EdgeInsets.all(22),
      child: Column(children: [
        RingGauge(
          value: score,
          size: 150,
          stroke: 11,
          color: score == null ? pr.ink3 : pr.tone(_readiness(score).$2).solid,
          sub: 'out of 100',
          numberStyle: PR.mono(44, color: pr.ink),
        ),
        const SizedBox(height: 16),
        Text('Reviewed', textAlign: TextAlign.center, style: PR.serif(32, color: pr.ink)),
        const SizedBox(height: 10),
        Wrap(alignment: WrapAlignment.center, spacing: 8, runSpacing: 8, crossAxisAlignment: WrapCrossAlignment.center, children: [
          if (score != null) StatusChip(_readiness(score).$1, tone: _readiness(score).$2),
          if (s.reviewedAt != null) Text('Reviewed ${_date(s.reviewedAt!)}', style: TextStyle(fontSize: 13, color: pr.ink3)),
        ]),
      ]),
    );
  }

  /// The mock-interview readiness bands (same as the reviewer's console).
  (String, PrTone) _readiness(int pct) => pct >= 80
      ? ('Interview Ready', PrTone.pri)
      : pct >= 60
          ? ('Almost Ready', PrTone.pri)
          : pct >= 40
              ? ('Needs Practice', PrTone.amber)
              : ('Not Ready Yet', PrTone.red);

  /// The 5 rubric criteria as bars, then the reviewer's overall feedback.
  Widget _rubricCard(MockSessionDetailDto s) {
    final pr = context.pr;
    return PrCard(
      shadow: false,
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        for (var i = 0; i < s.rubric.length; i++) ...[
          if (i > 0) const SizedBox(height: 14),
          ScoreBar(
            label: s.rubric[i].label,
            value: s.rubric[i].score,
            max: 10,
            valueText: s.rubric[i].score == null ? '—' : '${s.rubric[i].score}/10',
            color: (s.rubric[i].score ?? 0) >= 7 ? pr.pri : ((s.rubric[i].score ?? 0) >= 5 ? pr.amber : pr.red),
          ),
        ],
        const SizedBox(height: 18),
        Container(
          width: double.infinity,
          padding: const EdgeInsets.fromLTRB(14, 12, 14, 12),
          decoration: BoxDecoration(color: pr.priSoft, borderRadius: BorderRadius.circular(PR.radius)),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Row(children: [
              Icon(Icons.chat_bubble_outline_rounded, size: 14, color: pr.priText),
              const SizedBox(width: 6),
              Text('Coordinator feedback', style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: pr.priText)),
            ]),
            const SizedBox(height: 4),
            Text((s.feedback ?? '').trim().isEmpty ? 'No written feedback.' : s.feedback!.trim(), style: TextStyle(fontSize: 14.5, height: 1.45, color: pr.ink)),
          ]),
        ),
        if (s.avLimited) ...[
          const SizedBox(height: 10),
          Text('Your coordinator noted that the audio/video quality limited this assessment.', style: TextStyle(fontSize: 13, height: 1.4, color: pr.ink3)),
        ],
      ]),
    );
  }

  /// The one recording + where each question starts in it.
  Widget _videoCard(MockSessionDetailDto s) {
    final pr = context.pr;
    return PrCard(
      shadow: false,
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Pressable(
          onTap: () => _play(s.videoUrl!),
          child: Container(
            padding: const EdgeInsets.fromLTRB(8, 8, 14, 8),
            decoration: BoxDecoration(color: pr.surface2, borderRadius: BorderRadius.circular(PR.radius)),
            child: Row(children: [
              Container(
                width: 40,
                height: 40,
                decoration: BoxDecoration(color: pr.pri, shape: BoxShape.circle),
                child: Icon(s.videoKind == 'audio' ? Icons.headphones_rounded : Icons.play_arrow_rounded, size: 22, color: pr.priInk),
              ),
              const SizedBox(width: 12),
              Expanded(child: Text('Play my interview', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w600, color: pr.ink))),
              if (s.durationSec != null) Text(_fmt(s.durationSec!), style: PR.mono(13, color: pr.ink3)),
              const SizedBox(width: 6),
              Icon(Icons.open_in_new_rounded, size: 16, color: pr.ink3),
            ]),
          ),
        ),
        const SizedBox(height: 14),
        CapsLabel('Questions in this video', color: pr.priText),
        for (var i = 0; i < s.segments.length; i++)
          Container(
            padding: const EdgeInsets.symmetric(vertical: 10),
            decoration: BoxDecoration(border: i < s.segments.length - 1 ? Border(bottom: BorderSide(color: pr.line)) : null),
            child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
              SizedBox(width: 30, child: Text('#${i + 1}', style: PR.mono(12.5, color: pr.priText))),
              Expanded(child: Text(s.segments[i].prompt, style: TextStyle(fontSize: 14.5, height: 1.35, color: pr.ink))),
              const SizedBox(width: 8),
              Text('${_fmt(s.segments[i].startSec)}–${_fmt(s.segments[i].endSec)}', style: PR.mono(12, weight: FontWeight.w500, color: pr.ink3)),
            ]),
          ),
      ]),
    );
  }

  Widget _answerCard(int i, MockSessionAnswerDto a, bool reviewed) {
    final pr = context.pr;
    return PrCard(
      shadow: false,
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        CapsLabel('Question ${i + 1}', color: pr.priText),
        const SizedBox(height: 6),
        Text(a.prompt, style: PR.serif(21, color: pr.ink, height: 1.2)),
        if (a.mediaUrl != null) ...[
          const SizedBox(height: 14),
          Pressable(
            onTap: () => _play(a.mediaUrl!),
            child: Container(
              padding: const EdgeInsets.fromLTRB(8, 8, 14, 8),
              decoration: BoxDecoration(color: pr.surface2, borderRadius: BorderRadius.circular(PR.radius)),
              child: Row(children: [
                Container(
                  width: 40,
                  height: 40,
                  decoration: BoxDecoration(color: pr.pri, shape: BoxShape.circle),
                  child: Icon(a.mediaKind == 'audio' ? Icons.headphones_rounded : Icons.play_arrow_rounded, size: 22, color: pr.priInk),
                ),
                const SizedBox(width: 12),
                Expanded(child: Text('Play my answer', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w600, color: pr.ink))),
                if (a.durationSec != null) Text(_fmt(a.durationSec!), style: PR.mono(13, color: pr.ink3)),
                const SizedBox(width: 6),
                Icon(Icons.open_in_new_rounded, size: 16, color: pr.ink3),
              ]),
            ),
          ),
        ],
        if (reviewed) ...[
          const SizedBox(height: 14),
          if (a.comments.isEmpty)
            Text('No comments on this answer.', style: TextStyle(fontSize: 13.5, color: pr.ink3))
          else
            for (final c in a.comments)
              Container(
                width: double.infinity,
                margin: const EdgeInsets.only(top: 8),
                padding: const EdgeInsets.fromLTRB(14, 12, 14, 12),
                decoration: BoxDecoration(color: pr.priSoft, borderRadius: BorderRadius.circular(PR.radius)),
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Row(children: [
                    Icon(Icons.chat_bubble_outline_rounded, size: 14, color: pr.priText),
                    const SizedBox(width: 6),
                    Text(c.author ?? 'Coordinator', style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: pr.priText)),
                  ]),
                  const SizedBox(height: 4),
                  Text(c.body, style: TextStyle(fontSize: 14.5, height: 1.45, color: pr.ink)),
                ]),
              ),
        ],
      ]),
    );
  }
}
