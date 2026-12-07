import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:url_launcher/url_launcher.dart';
import '../core/auth.dart';
import '../core/pr_service.dart';
import '../theme.dart';
import '../widgets/ui.dart';

/// A student's submitted practice interview — their recordings, and once the coordinator has reviewed
/// it, the overall score and per-answer comments. Read-only.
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
                            SectionHeader('Your answers', trailing: '${s.answers.length}', padding: const EdgeInsets.fromLTRB(4, 24, 4, 10)),
                            for (var i = 0; i < s.answers.length; i++)
                              Padding(
                                padding: const EdgeInsets.only(bottom: 12),
                                child: FadeUp(delay: Duration(milliseconds: 40 * (i + 1).clamp(0, 6)), child: _answerCard(i, s.answers[i], s.reviewed)),
                              ),
                            if (s.answers.isEmpty)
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
          Text('Submitted. Your coordinator\'s score and comments will appear here.', style: TextStyle(fontSize: 15, height: 1.45, color: pr.ink2)),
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
          color: score == null ? pr.ink3 : pr.band(score).solid,
          sub: 'out of 100',
          numberStyle: PR.mono(44, color: pr.ink),
        ),
        const SizedBox(height: 16),
        Text('Reviewed', textAlign: TextAlign.center, style: PR.serif(32, color: pr.ink)),
        const SizedBox(height: 10),
        Wrap(alignment: WrapAlignment.center, spacing: 8, runSpacing: 8, crossAxisAlignment: WrapCrossAlignment.center, children: [
          if (score != null) StatusChip(pr.band(score).label, tone: PrTone.pri),
          if (s.reviewedAt != null) Text('Reviewed ${_date(s.reviewedAt!)}', style: TextStyle(fontSize: 13, color: pr.ink3)),
        ]),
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
