import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../core/auth.dart';
import '../core/pr_service.dart';
import '../core/video_launcher.dart';
import '../theme.dart';
import '../widgets/ui.dart';
import 'mock_review_screen.dart';

/// The student's own report for ONE drive (SR 22): drive readiness vs threshold, pillars, round-by-round
/// rubric, test scores, topic-level diagnostic, what to work on, AI SWOT, this drive's mock interviews and
/// videos. Same numbers as the TPO report card (backend `GET /pr/drives/:id/my-report`).
class DriveReportScreen extends StatefulWidget {
  final String driveId;
  final String driveName;
  const DriveReportScreen({super.key, required this.driveId, required this.driveName});
  @override
  State<DriveReportScreen> createState() => _DriveReportScreenState();
}

/// CEA report-card accent (SR 18/22) — kept on the score in both themes.
const _orange = Color(0xFFF26B21);

class _DriveReportScreenState extends State<DriveReportScreen> {
  late final PrService _pr;
  DriveReportDto? _r;
  bool _loading = true;
  String? _error;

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
      final r = await _pr.myDriveReport(widget.driveId);
      if (!mounted) return;
      setState(() {
        _r = r;
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e is PrApiException ? e.message : 'Could not load your drive report.';
        _loading = false;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final pr = context.pr;
    final r = _r;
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
              Text('Drive report', style: TextStyle(fontSize: 17, fontWeight: FontWeight.w600, color: pr.ink)),
            ]),
          ),
          Expanded(
            child: _loading
                ? const Padding(padding: EdgeInsets.all(16), child: SkeletonList(count: 4, height: 120))
                : _error != null || r == null
                    ? EmptyState(icon: Icons.error_outline_rounded, title: 'Couldn\'t load', body: _error ?? 'Report not found.', actionLabel: 'Retry', onAction: _load, tone: PrTone.red)
                    : RefreshIndicator(onRefresh: _load, child: _content(r)),
          ),
        ]),
      ),
    );
  }

  Widget _section(String title, Widget child) => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        SectionHeader(title, padding: const EdgeInsets.fromLTRB(4, 24, 4, 10)),
        child,
      ]);

  Widget _content(DriveReportDto r) {
    final pr = context.pr;
    return ListView(
      physics: const AlwaysScrollableScrollPhysics(),
      padding: EdgeInsets.fromLTRB(16, 18, 16, 24 + MediaQuery.paddingOf(context).bottom),
      children: [
        FadeUp(child: _header(r)),
        if (!r.assessed) ...[
          const SizedBox(height: 12),
          PrCard(
            shadow: false,
            child: Row(children: [
              Icon(Icons.info_outline_rounded, size: 18, color: pr.ink3),
              const SizedBox(width: 10),
              Expanded(child: Text('No scored stage in this drive yet — complete a stage to see your drive report.', style: TextStyle(fontSize: 14, color: pr.ink2, height: 1.45))),
            ]),
          ),
        ],
        if (r.pillars.isNotEmpty) _section('Where you stand', _pillars(r)),
        if (r.workOn.isNotEmpty) _section('What to work on', _workOn(r)),
        if (r.aiSummary != null) _section('AI SWOT analysis', _swot(r.aiSummary!)),
        if (r.rounds.isNotEmpty)
          _section('Round by round', Column(children: [for (final rd in r.rounds) Padding(padding: const EdgeInsets.only(bottom: 12), child: _round(rd))])),
        if (r.written != null && r.live != null) ...[const SizedBox(height: 4), _writtenVsSpoken(r.written!, r.live!)],
        if (r.testScores.isNotEmpty) _section('Test scores', _tiles(r)),
        if (r.skills.any((t) => t.skills.isNotEmpty)) _section('Topic-level diagnostic', _skills(r)),
        if (r.mocks.isNotEmpty) _section('Mock interviews', _mocks(r)),
        if (r.videos.isNotEmpty) _section('Videos for this drive', _videos(r)),
      ],
    );
  }

  Widget _header(DriveReportDto r) {
    final pr = context.pr;
    final threshold = r.threshold > 0
        ? (r.meetsThreshold == true ? 'Meets the drive cut-off (≥ ${r.threshold})' : r.assessed ? '${r.gap} points to the cut-off (≥ ${r.threshold})' : 'Cut-off ≥ ${r.threshold}')
        : null;
    return Container(
      clipBehavior: Clip.antiAlias,
      decoration: BoxDecoration(
        color: const Color(0xFF161616),
        borderRadius: BorderRadius.circular(PR.radiusHero),
        border: Border.all(color: pr.line),
      ),
      child: Stack(children: [
        Positioned(
          right: -80,
          top: -90,
          child: Container(
            width: 240,
            height: 240,
            decoration: BoxDecoration(shape: BoxShape.circle, gradient: RadialGradient(colors: [_orange.withValues(alpha: 0.35), _orange.withValues(alpha: 0)])),
          ),
        ),
        Padding(
          padding: const EdgeInsets.all(22),
          child: Row(children: [
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                CapsLabel('Your drive report', color: _orange, size: 12),
                const SizedBox(height: 6),
                Text(r.driveName, style: PR.serif(30, color: Colors.white, height: 1.05)),
                const SizedBox(height: 6),
                Text('${r.company} · ${r.clearedCount}/${r.totalStages} stages cleared', style: const TextStyle(fontSize: 14, color: Color(0xFFC9CBD1), height: 1.35)),
                if (threshold != null) ...[
                  const SizedBox(height: 10),
                  Row(children: [
                    Icon(r.meetsThreshold == true ? Icons.check_circle_rounded : Icons.flag_outlined, size: 16, color: r.meetsThreshold == true ? const Color(0xFF7BD8A2) : const Color(0xFFF5B98A)),
                    const SizedBox(width: 6),
                    Expanded(
                      child: Text(threshold,
                          style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w600, color: r.meetsThreshold == true ? const Color(0xFF7BD8A2) : const Color(0xFFF5B98A))),
                    ),
                  ]),
                ],
              ]),
            ),
            const SizedBox(width: 14),
            Column(children: [
              RingGauge(
                value: r.assessed ? r.overall ?? 0 : null,
                size: 96,
                stroke: 8,
                color: _orange,
                track: Colors.white.withValues(alpha: 0.12),
                tick: r.threshold > 0 ? r.threshold : null,
                tickColor: Colors.white,
                numberStyle: PR.mono(30, color: Colors.white),
              ),
              const SizedBox(height: 6),
              Text(r.band ?? 'Not assessed', style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600, color: _orange)),
            ]),
          ]),
        ),
      ]),
    );
  }

  Widget _bar(int pct, Color color) {
    final pr = context.pr;
    return ClipRRect(
      borderRadius: BorderRadius.circular(4),
      child: LinearProgressIndicator(value: pct.clamp(0, 100) / 100, minHeight: 8, backgroundColor: pr.surface2, color: color),
    );
  }

  Widget _pillars(DriveReportDto r) {
    final pr = context.pr;
    return PrCard(
      shadow: false,
      child: Column(children: [
        for (var i = 0; i < r.pillars.length; i++) ...[
          if (i > 0) const SizedBox(height: 14),
          ScoreBar(label: r.pillars[i].label, value: r.pillars[i].score, color: pr.band(r.pillars[i].score).solid),
        ],
      ]),
    );
  }

  Widget _workOn(DriveReportDto r) {
    final pr = context.pr;
    return PrCard(
      shadow: false,
      child: Column(children: [
        for (var i = 0; i < r.workOn.length; i++) ...[
          if (i > 0) const SizedBox(height: 12),
          Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Container(
              width: 24,
              height: 24,
              alignment: Alignment.center,
              decoration: const BoxDecoration(color: _orange, shape: BoxShape.circle),
              child: Text('${i + 1}', style: PR.mono(12, color: Colors.white)),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Padding(
                padding: const EdgeInsets.only(top: 2),
                child: Text.rich(
                  TextSpan(children: [
                    TextSpan(text: r.workOn[i].title, style: const TextStyle(fontWeight: FontWeight.w600)),
                    if (r.workOn[i].detail.isNotEmpty) TextSpan(text: ' — ${r.workOn[i].detail}', style: TextStyle(color: pr.ink2)),
                  ]),
                  style: TextStyle(fontSize: 15, height: 1.4, color: pr.ink),
                ),
              ),
            ),
          ]),
        ],
      ]),
    );
  }

  Widget _swot(AiSwotDto a) {
    final pr = context.pr;
    Widget box(String t, List<String> xs, IconData icon, Color bg, Color fg) => Container(
          width: double.infinity,
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(PR.radius)),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Row(children: [
              Icon(icon, size: 16, color: fg),
              const SizedBox(width: 6),
              Text(t, style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600, color: fg)),
            ]),
            const SizedBox(height: 6),
            for (final x in xs.isEmpty ? ['—'] : xs)
              Padding(
                padding: const EdgeInsets.only(top: 3),
                child: Text('• $x', style: TextStyle(fontSize: 14, height: 1.4, color: pr.ink)),
              ),
          ]),
        );
    final blue = pr.tone(PrTone.blue);
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      if (a.verdict.isNotEmpty)
        Padding(
          padding: const EdgeInsets.only(bottom: 12, left: 2, right: 2),
          child: Text(a.verdict, style: PR.serif(21, color: pr.ink, height: 1.25)),
        ),
      box('Strengths', a.strengths, Icons.trending_up_rounded, pr.priSoft, pr.priText),
      const SizedBox(height: 8),
      box('Weaknesses', a.weaknesses, Icons.trending_down_rounded, pr.amberSoft, pr.amberText),
      const SizedBox(height: 8),
      box('Opportunities', a.opportunities, Icons.lightbulb_outline_rounded, blue.soft, blue.text),
      const SizedBox(height: 8),
      box('Threats', a.threats, Icons.warning_amber_rounded, pr.redSoft, pr.redText),
    ]);
  }

  Widget _round(ReportRoundDto rd) {
    final pr = context.pr;
    final accent = rd.kind == 'gd' ? pr.violet : _orange;
    return PrCard(
      shadow: false,
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(children: [
          Expanded(child: Text(rd.kind == 'gd' ? rd.stageKey : '${rd.stageKey} panel', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w600, color: pr.ink))),
          if (rd.score != null) Text('${rd.score}', style: PR.mono(18, color: pr.ink)),
        ]),
        const SizedBox(height: 12),
        for (final d in rd.dims)
          Padding(
            padding: const EdgeInsets.symmetric(vertical: 5),
            child: Row(children: [
              SizedBox(width: 128, child: Text(d.label, style: TextStyle(fontSize: 13.5, color: pr.ink2))),
              Expanded(child: _bar(d.score10 * 10, accent)),
              SizedBox(width: 48, child: Text('${d.score10}/10', textAlign: TextAlign.right, style: PR.mono(13, color: pr.ink))),
            ]),
          ),
        if (rd.summary != null && rd.summary!.isNotEmpty) ...[
          const SizedBox(height: 10),
          Text(rd.summary!, style: TextStyle(fontSize: 14, height: 1.45, color: pr.ink)),
        ],
        if (rd.improvements.isNotEmpty) ...[
          const SizedBox(height: 8),
          for (final x in rd.improvements.take(3))
            Padding(
              padding: const EdgeInsets.only(top: 4),
              child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Icon(Icons.north_east_rounded, size: 14, color: pr.amberText),
                const SizedBox(width: 6),
                Expanded(child: Text(x, style: TextStyle(fontSize: 13.5, color: pr.ink2, height: 1.4))),
              ]),
            ),
        ],
      ]),
    );
  }

  Widget _writtenVsSpoken(int written, int live) {
    final pr = context.pr;
    final tail = live < written - 5
        ? 'Strong on paper — the gap is in saying it out loud, under pressure.'
        : live > written + 5
            ? 'Your delivery is ahead of your test scores — firm up the fundamentals.'
            : 'Your written and spoken performance are consistent.';
    return Container(
      margin: const EdgeInsets.only(top: 12),
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(color: _orange.withValues(alpha: 0.12), borderRadius: BorderRadius.circular(PR.radiusLg)),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(children: [
          const Icon(Icons.record_voice_over_outlined, size: 18, color: _orange),
          const SizedBox(width: 8),
          Text('Written vs spoken', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w600, color: pr.ink)),
        ]),
        const SizedBox(height: 6),
        Text('Written tests $written% · live communication $live/100. $tail', style: TextStyle(fontSize: 14, height: 1.45, color: pr.ink2)),
      ]),
    );
  }

  Widget _tiles(DriveReportDto r) {
    final pr = context.pr;
    return LayoutBuilder(
      builder: (context, c) => Wrap(spacing: 10, runSpacing: 10, children: [
        for (final t in r.testScores)
          Container(
            width: (c.maxWidth - 10) / 2,
            padding: const EdgeInsets.all(16),
            decoration: BoxDecoration(color: pr.surface, border: Border.all(color: pr.line), borderRadius: BorderRadius.circular(PR.radiusLg)),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text('${t.score}%', style: PR.mono(28, color: t.score >= 70 ? pr.priText : t.score >= 41 ? pr.amberText : pr.redText)),
              const SizedBox(height: 4),
              Text(t.stage, style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600, color: pr.ink)),
            ]),
          ),
      ]),
    );
  }

  Widget _skills(DriveReportDto r) {
    final pr = context.pr;
    return PrCard(
      shadow: false,
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        for (final t in r.skills.where((t) => t.skills.isNotEmpty)) ...[
          Row(children: [
            Expanded(child: Text(t.test, style: TextStyle(fontSize: 15, fontWeight: FontWeight.w600, color: pr.ink))),
            Text('${_fmt(t.earned)}/${t.possible}', style: PR.mono(14, color: pr.ink2)),
          ]),
          const SizedBox(height: 8),
          for (final s in t.skills)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 4),
              child: Row(children: [
                SizedBox(width: 128, child: Text(s.skill, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 13.5, color: pr.ink2))),
                Expanded(child: _bar(s.pct, s.weak ? pr.amber : pr.pri)),
                SizedBox(
                  width: 52,
                  child: Text('${_fmt(s.earned)}/${s.possible}', textAlign: TextAlign.right, style: PR.mono(13, color: s.weak ? pr.amberText : pr.priText)),
                ),
              ]),
            ),
          const SizedBox(height: 14),
        ],
        Text('Amber = priority revision areas (below 70% of that topic\'s marks).', style: TextStyle(fontSize: 12.5, color: pr.ink3)),
      ]),
    );
  }

  String _fmt(num n) => n == n.roundToDouble() ? n.toInt().toString() : n.toStringAsFixed(1);

  Widget _mocks(DriveReportDto r) {
    final pr = context.pr;
    return ListGroup(margin: EdgeInsets.zero, children: [
      for (final m in r.mocks)
        ListRow(
          icon: Icons.videocam_outlined,
          title: m.name,
          trailing: Row(mainAxisSize: MainAxisSize.min, children: [
            if (m.score != null) ...[Text('${m.score}', style: PR.mono(15, color: pr.ink)), const SizedBox(width: 8)],
            StatusChip(
              m.status == 'reviewed' ? 'Reviewed' : m.status == 'submitted' ? 'Awaiting review' : 'In progress',
              tone: m.status == 'reviewed' ? PrTone.pri : m.status == 'submitted' ? PrTone.amber : PrTone.neutral,
              dense: true,
            ),
            if (m.status != 'in_progress') ...[const SizedBox(width: 4), Icon(Icons.chevron_right_rounded, size: 20, color: pr.ink3)],
          ]),
          onTap: m.status == 'in_progress'
              ? null
              : () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => MockReviewScreen(sessionId: m.sessionId, interviewName: m.name))),
        ),
    ]);
  }

  Widget _videos(DriveReportDto r) {
    final pr = context.pr;
    return ListGroup(margin: EdgeInsets.zero, children: [
      for (final v in r.videos)
        ListRow(
          leading: IconBadge(v.opened ? Icons.check_rounded : Icons.play_arrow_rounded, tone: v.opened ? PrTone.pri : PrTone.neutral, size: 40),
          title: v.title,
          subtitle: v.opened ? 'Watched' : null,
          trailing: v.duration != null ? Text(v.duration!, style: PR.mono(13, color: pr.ink3)) : null,
          onTap: () {
            _pr.recordVideoView(v.videoId);
            openVideo(context, v.url);
          },
        ),
    ]);
  }
}
