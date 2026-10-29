import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../core/auth.dart';
import '../core/pr_service.dart';
import '../core/web_link.dart';
import '../theme.dart';
import '../widgets/pr_widgets.dart';
import 'assessment_player_screen.dart';
import 'mock_interview_screen.dart';
import 'mock_review_screen.dart';
import 'practice_videos_screen.dart';

/// Student Practice hub — self-serve, readiness-neutral.
///
/// Lists the standalone practice tests (grouped by category) that staff authored in the web
/// console, launched through the live [AssessmentPlayerScreen]; plus the published mock interviews
/// (real recording → staff review), practice videos, and an "AI interview — coming soon" placeholder
/// for the deferred AI phase. Nothing here touches the official readiness score.
class PracticeHubScreen extends StatefulWidget {
  const PracticeHubScreen({super.key});
  @override
  State<PracticeHubScreen> createState() => _PracticeHubScreenState();
}

class _PracticeHubScreenState extends State<PracticeHubScreen> {
  late final PrService _pr;
  bool _loading = true;
  String? _error;
  List<PracticeTestDto> _tests = const [];
  List<MockInterviewDto> _interviews = const [];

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
      final tests = await _pr.practiceAssessments();
      // Mock interviews are a best-effort extra — a failure there shouldn't blank the whole hub.
      List<MockInterviewDto> interviews = const [];
      try {
        interviews = await _pr.mockInterviews();
      } catch (_) {/* best-effort */}
      if (!mounted) return;
      setState(() {
        _tests = tests;
        _interviews = interviews;
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e is PrApiException ? e.message : 'Could not load practice.';
        _loading = false;
      });
    }
  }

  /// Group tests by category, preserving first-seen order.
  Map<String, List<PracticeTestDto>> get _byCategory {
    final map = <String, List<PracticeTestDto>>{};
    for (final t in _tests) {
      map.putIfAbsent(t.category, () => []).add(t);
    }
    return map;
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        backgroundColor: PRColors.card,
        surfaceTintColor: Colors.transparent,
        elevation: 0,
        title: Text('Practice', style: PR.serif(18)),
        bottom: const PreferredSize(preferredSize: Size.fromHeight(1), child: Divider(height: 1, color: PRColors.border)),
      ),
      body: RefreshIndicator(
        onRefresh: _load,
        child: _loading
            ? const Center(child: CircularProgressIndicator())
            : _error != null
                ? _errorView()
                : _content(),
      ),
    );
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
    final groups = _byCategory;
    return ListView(
      padding: const EdgeInsets.fromLTRB(16, 16, 16, 28),
      children: [
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
          decoration: BoxDecoration(color: PRColors.accent, borderRadius: BorderRadius.circular(12)),
          child: const Text("Sharpen up with unlimited attempts — practice doesn't affect your readiness score.",
              style: TextStyle(fontSize: 12.5, color: PRColors.accentFg, height: 1.45)),
        ),
        const SizedBox(height: 20),

        // Tests, grouped by category
        if (groups.isEmpty) ...[
          const SectionLabel('Tests'),
          const SizedBox(height: 10),
          _emptyCard('No practice tests published yet. Check back once your coordinator adds some.'),
        ] else
          for (final entry in groups.entries) ...[
            SectionLabel(entry.key),
            const SizedBox(height: 10),
            for (final t in entry.value) ...[_testCard(t), const SizedBox(height: 10)],
            const SizedBox(height: 10),
          ],

        // Mock interviews (real recording → staff review)
        const SizedBox(height: 2),
        const SectionLabel('Mock interviews'),
        const SizedBox(height: 10),
        if (_interviews.isEmpty)
          _emptyCard('No practice interviews available yet.')
        else
          for (final it in _interviews) ...[_interviewCard(it), const SizedBox(height: 10)],

        const SizedBox(height: 12),
        // AI interview — deferred
        const SectionLabel('AI interview'),
        const SizedBox(height: 10),
        _comingSoonCard(),

        const SizedBox(height: 22),
        // Practice videos
        const SectionLabel('Learn'),
        const SizedBox(height: 10),
        PRCard(
          radius: 14,
          onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => const PracticeVideosScreen())),
          child: Row(children: [
            Container(width: 40, height: 40, decoration: BoxDecoration(color: PRColors.accent, borderRadius: BorderRadius.circular(12)), child: const Icon(Icons.play_circle_outline, color: PRColors.accentFg)),
            const SizedBox(width: 12),
            const Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text('Practice videos', style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w600, color: PRColors.foreground)),
              SizedBox(height: 2),
              Text('Curated prep videos by topic', style: TextStyle(fontSize: 11.5, color: PRColors.muted)),
            ])),
            const Icon(Icons.chevron_right, color: PRColors.muted),
          ]),
        ),
      ],
    );
  }

  Widget _testCard(PracticeTestDto t) {
    // SR 17 — coding / SQL practice tests are taken in the web app; the phone only links there.
    final webOnlyHere = t.webOnly && !kIsWeb;
    return PRCard(
      radius: 14,
      onTap: () => webOnlyHere
          ? openStudentWeb(context, t.webUrl)
          : Navigator.push(
              context,
              MaterialPageRoute(builder: (_) => AssessmentPlayerScreen(assessmentId: t.id, title: t.name)),
            ),
      child: Row(children: [
        Container(width: 40, height: 40, decoration: BoxDecoration(color: PRColors.primary.withValues(alpha: 0.1), borderRadius: BorderRadius.circular(12)), child: Icon(webOnlyHere ? Icons.laptop_mac : Icons.quiz_outlined, color: PRColors.primary)),
        const SizedBox(width: 12),
        Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(t.name, maxLines: 2, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w600, color: PRColors.foreground)),
          const SizedBox(height: 3),
          Text('${t.questionCount} question${t.questionCount == 1 ? '' : 's'} · ${t.durationMin} min · pass ${t.cutoff}%', style: const TextStyle(fontSize: 11.5, color: PRColors.muted)),
          if (webOnlyHere) ...[
            const SizedBox(height: 4),
            const Text('Available on web only · tap to open', style: TextStyle(fontSize: 11, fontWeight: FontWeight.w600, color: PRColors.accentFg)),
          ],
        ])),
        Icon(webOnlyHere ? Icons.open_in_new : Icons.play_arrow_rounded, color: PRColors.primary, size: webOnlyHere ? 18 : 24),
      ]),
    );
  }

  Widget _interviewCard(MockInterviewDto it) {
    final status = switch (it.sessionStatus) {
      'reviewed' => 'Reviewed',
      'submitted' => 'Submitted',
      'in_progress' => 'In progress',
      _ => null,
    };
    return PRCard(
      radius: 14,
      onTap: () => Navigator.push(
                context,
                MaterialPageRoute(
                  builder: (_) => it.sessionId != null && (it.sessionStatus == 'submitted' || it.sessionStatus == 'reviewed')
                      ? MockReviewScreen(sessionId: it.sessionId!, interviewName: it.name)
                      : MockInterviewScreen(interviewId: it.id, interviewName: it.name),
                ),
              ).then((_) => _load()),
      child: Row(children: [
        Container(width: 40, height: 40, decoration: BoxDecoration(color: PRColors.secondary.withValues(alpha: 0.12), borderRadius: BorderRadius.circular(12)), child: const Icon(Icons.mic_none_rounded, color: PRColors.secondary)),
        const SizedBox(width: 12),
        Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(it.name, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w600, color: PRColors.foreground)),
          const SizedBox(height: 2),
          Text('${it.questionCount} question${it.questionCount == 1 ? '' : 's'} · ${(it.timeLimitSec / 60).round()} min each', style: const TextStyle(fontSize: 11.5, color: PRColors.muted)),
        ])),
        if (status != null) ...[Pill.tone(status, it.sessionStatus == 'reviewed' ? PRColors.primary : PRColors.chart3), const SizedBox(width: 6)],
        const Icon(Icons.chevron_right, size: 18, color: PRColors.muted),
      ]),
    );
  }

  Widget _comingSoonCard() => Container(
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(color: PRColors.card, border: Border.all(color: PRColors.border), borderRadius: BorderRadius.circular(14)),
        child: Row(children: [
          Container(width: 40, height: 40, decoration: BoxDecoration(color: PRColors.muted.withValues(alpha: 0.12), borderRadius: BorderRadius.circular(12)), child: const Icon(Icons.auto_awesome_outlined, color: PRColors.muted)),
          const SizedBox(width: 12),
          const Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text('AI interview', style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w600, color: PRColors.foreground)),
            SizedBox(height: 2),
            Text('An AI interviewer that asks, listens, and scores your answers — coming soon.', style: TextStyle(fontSize: 11.5, color: PRColors.muted, height: 1.4)),
          ])),
          Pill.tone('Soon', PRColors.muted),
        ]),
      );

  Widget _emptyCard(String msg) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 14),
        decoration: BoxDecoration(color: PRColors.background, border: Border.all(color: PRColors.border), borderRadius: BorderRadius.circular(12)),
        child: Text(msg, style: const TextStyle(fontSize: 12.5, color: PRColors.muted, height: 1.45)),
      );
}
