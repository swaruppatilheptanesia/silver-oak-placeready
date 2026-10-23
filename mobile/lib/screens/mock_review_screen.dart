import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:url_launcher/url_launcher.dart';
import '../core/auth.dart';
import '../core/pr_service.dart';
import '../theme.dart';
import '../widgets/pr_widgets.dart';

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

  @override
  Widget build(BuildContext context) {
    final s = _session;
    return Scaffold(
      appBar: AppBar(
        backgroundColor: PRColors.card,
        surfaceTintColor: Colors.transparent,
        elevation: 0,
        title: Text(widget.interviewName, style: PR.serif(18)),
        bottom: const PreferredSize(preferredSize: Size.fromHeight(1), child: Divider(height: 1, color: PRColors.border)),
      ),
      body: _error != null
          ? Center(
              child: Padding(
                padding: const EdgeInsets.all(28),
                child: Column(mainAxisSize: MainAxisSize.min, children: [
                  const Icon(Icons.error_outline, size: 40, color: PRColors.muted),
                  const SizedBox(height: 12),
                  Text(_error!, textAlign: TextAlign.center, style: const TextStyle(fontSize: 13, color: PRColors.muted)),
                  const SizedBox(height: 16),
                  FilledButton(onPressed: _load, child: const Text('Try again')),
                ]),
              ),
            )
          : s == null
              ? const Center(child: CircularProgressIndicator())
              : RefreshIndicator(
                  onRefresh: _load,
                  child: ListView(padding: const EdgeInsets.all(16), children: [
                    _banner(s),
                    const SizedBox(height: 14),
                    for (var i = 0; i < s.answers.length; i++) ...[
                      _answerCard(i, s.answers[i], s.reviewed),
                      const SizedBox(height: 10),
                    ],
                    if (s.answers.isEmpty)
                      const Padding(padding: EdgeInsets.all(20), child: Text('No recordings in this session.', textAlign: TextAlign.center, style: TextStyle(color: PRColors.muted))),
                  ]),
                ),
    );
  }

  Widget _banner(MockSessionDetailDto s) {
    if (!s.reviewed) {
      return PRCard(
        child: Row(children: [
          const Icon(Icons.hourglass_top_rounded, color: PRColors.accentFg),
          const SizedBox(width: 12),
          const Expanded(
            child: Text('Submitted — awaiting review. Your coordinator\'s score and comments will appear here.',
                style: TextStyle(fontSize: 13, height: 1.45, color: PRColors.foreground)),
          ),
        ]),
      );
    }
    return PRCard(
      child: Row(children: [
        Container(
          width: 58,
          height: 58,
          alignment: Alignment.center,
          decoration: BoxDecoration(color: PRColors.primary.withValues(alpha: 0.12), shape: BoxShape.circle),
          child: Text('${s.overallScore ?? '—'}', style: PR.mono(20, weight: FontWeight.w700, color: PRColors.primary)),
        ),
        const SizedBox(width: 14),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text('Reviewed', style: PR.serif(17)),
            const SizedBox(height: 2),
            Text('Overall score out of 100${s.reviewedAt != null ? ' · ${s.reviewedAt!.toLocal().toString().substring(0, 10)}' : ''}',
                style: const TextStyle(fontSize: 12, color: PRColors.muted)),
          ]),
        ),
      ]),
    );
  }

  Widget _answerCard(int i, MockSessionAnswerDto a, bool reviewed) {
    return PRCard(
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text('Q${i + 1}', style: PR.mono(11, color: PRColors.primary)),
        const SizedBox(height: 6),
        Text(a.prompt, style: PR.serif(15.5, weight: FontWeight.w400)),
        const SizedBox(height: 10),
        if (a.mediaUrl != null)
          OutlinedButton.icon(
            onPressed: () => _play(a.mediaUrl!),
            icon: Icon(a.mediaKind == 'audio' ? Icons.headphones_rounded : Icons.play_circle_outline, size: 18),
            label: Text('Play my answer${a.durationSec != null ? ' · ${_fmt(a.durationSec!)}' : ''}'),
            style: OutlinedButton.styleFrom(foregroundColor: PRColors.foreground, side: const BorderSide(color: PRColors.border)),
          ),
        if (reviewed) ...[
          const SizedBox(height: 10),
          if (a.comments.isEmpty)
            const Text('No comments on this answer.', style: TextStyle(fontSize: 12, color: PRColors.muted))
          else
            for (final c in a.comments)
              Container(
                margin: const EdgeInsets.only(top: 6),
                padding: const EdgeInsets.only(left: 10),
                decoration: const BoxDecoration(border: Border(left: BorderSide(color: PRColors.primary, width: 2))),
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(c.author ?? 'Coordinator', style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w700, color: PRColors.primary)),
                  const SizedBox(height: 2),
                  Text(c.body, style: const TextStyle(fontSize: 13, height: 1.45, color: PRColors.foreground)),
                ]),
              ),
        ],
      ]),
    );
  }
}
