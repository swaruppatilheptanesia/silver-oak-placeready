import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../core/auth.dart';
import '../core/pr_service.dart';
import '../core/video_launcher.dart';
import '../theme.dart';
import '../widgets/pr_widgets.dart';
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

const _amber = PRColors.chart3;
const _green = PRColors.chart1;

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
    final r = _r;
    return Scaffold(
      appBar: AppBar(
        backgroundColor: PRColors.card,
        surfaceTintColor: Colors.transparent,
        elevation: 0,
        title: Text('Drive report', style: PR.serif(18)),
        bottom: const PreferredSize(preferredSize: Size.fromHeight(1), child: Divider(height: 1, color: PRColors.border)),
      ),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : _error != null || r == null
              ? Center(
                  child: Padding(
                    padding: const EdgeInsets.all(32),
                    child: Column(mainAxisSize: MainAxisSize.min, children: [
                      Text(_error ?? 'Report not found.', textAlign: TextAlign.center, style: const TextStyle(fontSize: 13, color: PRColors.muted)),
                      const SizedBox(height: 12),
                      TextButton(onPressed: _load, child: const Text('Retry')),
                    ]),
                  ),
                )
              : RefreshIndicator(onRefresh: _load, child: _content(r)),
    );
  }

  Widget _content(DriveReportDto r) {
    return ListView(padding: const EdgeInsets.all(16), children: [
      _header(r),
      if (!r.assessed) ...[
        const SizedBox(height: 14),
        PRCard(child: const Text('No scored stage in this drive yet — complete a stage to see your drive report.', style: TextStyle(fontSize: 13, color: PRColors.muted, height: 1.4))),
      ],
      if (r.pillars.isNotEmpty) ...[const SizedBox(height: 18), const SectionLabel('Where you stand'), const SizedBox(height: 10), _pillars(r)],
      if (r.workOn.isNotEmpty) ...[const SizedBox(height: 18), const SectionLabel('What to work on'), const SizedBox(height: 10), _workOn(r)],
      if (r.aiSummary != null) ...[const SizedBox(height: 18), const SectionLabel('AI SWOT analysis'), const SizedBox(height: 10), _swot(r.aiSummary!)],
      if (r.rounds.isNotEmpty) ...[const SizedBox(height: 18), const SectionLabel('Round by round'), const SizedBox(height: 10), for (final rd in r.rounds) ...[_round(rd), const SizedBox(height: 10)]],
      if (r.written != null && r.live != null) ...[const SizedBox(height: 8), _writtenVsSpoken(r.written!, r.live!)],
      if (r.testScores.isNotEmpty) ...[const SizedBox(height: 18), const SectionLabel('Test scores'), const SizedBox(height: 10), _tiles(r)],
      if (r.skills.any((t) => t.skills.isNotEmpty)) ...[const SizedBox(height: 18), const SectionLabel('Topic-level diagnostic'), const SizedBox(height: 10), _skills(r)],
      if (r.mocks.isNotEmpty) ...[const SizedBox(height: 18), const SectionLabel('Mock interviews'), const SizedBox(height: 10), _mocks(r)],
      if (r.videos.isNotEmpty) ...[const SizedBox(height: 18), const SectionLabel('Videos for this drive'), const SizedBox(height: 10), _videos(r)],
      const SizedBox(height: 24),
    ]);
  }

  Widget _header(DriveReportDto r) {
    final score = r.overall ?? 0;
    final threshold = r.threshold > 0
        ? (r.meetsThreshold == true ? 'Meets the drive cut-off (≥ ${r.threshold})' : r.assessed ? '${r.gap} points to the cut-off (≥ ${r.threshold})' : 'Cut-off ≥ ${r.threshold}')
        : null;
    return PRCard(
      radius: 14,
      background: const Color(0xFF161616),
      borderColor: const Color(0xFF161616),
      child: Row(children: [
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            const Text('YOUR DRIVE REPORT', style: TextStyle(fontSize: 10.5, fontWeight: FontWeight.w700, letterSpacing: 0.8, color: Color(0xFFF26B21))),
            const SizedBox(height: 4),
            Text(r.driveName, style: PR.serif(20, color: Colors.white)),
            const SizedBox(height: 4),
            Text('${r.company} · ${r.clearedCount}/${r.totalStages} stages cleared', style: const TextStyle(fontSize: 12, color: Color(0xFFC9CBD1))),
            if (threshold != null) ...[
              const SizedBox(height: 6),
              Text(threshold, style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: r.meetsThreshold == true ? const Color(0xFF7BD8A2) : const Color(0xFFF5B98A))),
            ],
          ]),
        ),
        const SizedBox(width: 12),
        Column(children: [
          Container(
            width: 72,
            height: 72,
            alignment: Alignment.center,
            decoration: const BoxDecoration(color: Color(0xFFF26B21), shape: BoxShape.circle),
            child: Text(r.assessed ? '$score' : '—', style: PR.mono(24, color: Colors.white)),
          ),
          const SizedBox(height: 4),
          Text(r.band ?? 'Not assessed', style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w700, color: Color(0xFFF26B21))),
        ]),
      ]),
    );
  }

  Widget _bar(int pct, Color color) => ClipRRect(
        borderRadius: BorderRadius.circular(99),
        child: LinearProgressIndicator(value: pct.clamp(0, 100) / 100, minHeight: 8, backgroundColor: PRColors.muted.withValues(alpha: 0.18), color: color),
      );

  Widget _pillars(DriveReportDto r) => PRCard(
        child: Column(children: [
          for (final p in r.pillars)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 5),
              child: Row(children: [
                SizedBox(width: 116, child: Text(p.label, style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600))),
                Expanded(child: _bar(p.score, PRColors.band(p.score))),
                SizedBox(width: 36, child: Text('${p.score}', textAlign: TextAlign.right, style: PR.mono(13))),
              ]),
            ),
        ]),
      );

  Widget _workOn(DriveReportDto r) => PRCard(
        child: Column(children: [
          for (var i = 0; i < r.workOn.length; i++)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 5),
              child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Container(
                  width: 20,
                  height: 20,
                  alignment: Alignment.center,
                  decoration: const BoxDecoration(color: Color(0xFFF26B21), shape: BoxShape.circle),
                  child: Text('${i + 1}', style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w700, color: Colors.white)),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: Text.rich(TextSpan(children: [
                    TextSpan(text: r.workOn[i].title, style: const TextStyle(fontWeight: FontWeight.w700)),
                    if (r.workOn[i].detail.isNotEmpty) TextSpan(text: ' — ${r.workOn[i].detail}', style: const TextStyle(color: PRColors.muted)),
                  ]), style: const TextStyle(fontSize: 13, height: 1.4, color: PRColors.foreground)),
                ),
              ]),
            ),
        ]),
      );

  Widget _swot(AiSwotDto a) {
    Widget box(String t, List<String> xs, Color bg, Color fg) => Container(
          width: double.infinity,
          padding: const EdgeInsets.all(12),
          decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(10)),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(t, style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700, color: fg)),
            const SizedBox(height: 4),
            for (final x in xs.isEmpty ? ['—'] : xs) Text('• $x', style: const TextStyle(fontSize: 12.5, height: 1.4)),
          ]),
        );
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      if (a.verdict.isNotEmpty) Padding(padding: const EdgeInsets.only(bottom: 10), child: Text(a.verdict, style: const TextStyle(fontSize: 13, height: 1.4))),
      box('Strengths', a.strengths, const Color(0xFFE3F4EC), _green),
      const SizedBox(height: 8),
      box('Weaknesses', a.weaknesses, const Color(0xFFFDF0DC), const Color(0xFFB7791F)),
      const SizedBox(height: 8),
      box('Opportunities', a.opportunities, const Color(0xFFE4EEFA), const Color(0xFF2F6DB0)),
      const SizedBox(height: 8),
      box('Threats', a.threats, const Color(0xFFFBE4E4), PRColors.destructive),
    ]);
  }

  Widget _round(ReportRoundDto rd) => PRCard(
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Row(children: [
            Expanded(child: Text(rd.kind == 'gd' ? rd.stageKey : '${rd.stageKey} panel', style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w700))),
            if (rd.score != null) Text('${rd.score}', style: PR.mono(15)),
          ]),
          const SizedBox(height: 8),
          for (final d in rd.dims)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 3),
              child: Row(children: [
                SizedBox(width: 128, child: Text(d.label, style: const TextStyle(fontSize: 12, color: PRColors.muted))),
                Expanded(child: _bar(d.score10 * 10, rd.kind == 'gd' ? const Color(0xFF5B2BB5) : const Color(0xFFF26B21))),
                SizedBox(width: 40, child: Text('${d.score10}/10', textAlign: TextAlign.right, style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700))),
              ]),
            ),
          if (rd.summary != null && rd.summary!.isNotEmpty) ...[
            const SizedBox(height: 8),
            Text(rd.summary!, style: const TextStyle(fontSize: 12.5, height: 1.4)),
          ],
          if (rd.improvements.isNotEmpty) ...[
            const SizedBox(height: 6),
            for (final x in rd.improvements.take(3)) Text('↗ $x', style: const TextStyle(fontSize: 12, color: PRColors.muted, height: 1.4)),
          ],
        ]),
      );

  Widget _writtenVsSpoken(int written, int live) {
    final tail = live < written - 5
        ? 'Strong on paper — the gap is in saying it out loud, under pressure.'
        : live > written + 5
            ? 'Your delivery is ahead of your test scores — firm up the fundamentals.'
            : 'Your written and spoken performance are consistent.';
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(color: const Color(0xFFFBE8DD), borderRadius: BorderRadius.circular(12)),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        const Text('Written vs spoken', style: TextStyle(fontSize: 13, fontWeight: FontWeight.w700)),
        const SizedBox(height: 3),
        Text('Written tests $written% · live communication $live/100. $tail', style: const TextStyle(fontSize: 12.5, height: 1.4)),
      ]),
    );
  }

  Widget _tiles(DriveReportDto r) => Wrap(spacing: 10, runSpacing: 10, children: [
        for (final t in r.testScores)
          Container(
            width: (MediaQuery.of(context).size.width - 32 - 10) / 2,
            padding: const EdgeInsets.all(14),
            decoration: BoxDecoration(color: PRColors.card, border: Border.all(color: PRColors.border), borderRadius: BorderRadius.circular(12)),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text('${t.score}%', style: PR.mono(24, color: t.score >= 70 ? _green : t.score >= 41 ? _amber : PRColors.destructive)),
              const SizedBox(height: 4),
              Text(t.stage, style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700)),
            ]),
          ),
      ]);

  Widget _skills(DriveReportDto r) => PRCard(
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          for (final t in r.skills.where((t) => t.skills.isNotEmpty)) ...[
            Text('${t.test} · ${_fmt(t.earned)}/${t.possible}', style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w700)),
            const SizedBox(height: 6),
            for (final s in t.skills)
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 3),
                child: Row(children: [
                  SizedBox(width: 128, child: Text(s.skill, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 12, color: PRColors.muted))),
                  Expanded(child: _bar(s.pct, s.weak ? _amber : _green)),
                  SizedBox(width: 44, child: Text('${_fmt(s.earned)}/${s.possible}', textAlign: TextAlign.right, style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: s.weak ? _amber : _green))),
                ]),
              ),
            const SizedBox(height: 10),
          ],
          const Text('Amber = priority revision areas (below 70% of that topic\'s marks).', style: TextStyle(fontSize: 11, color: PRColors.muted)),
        ]),
      );

  String _fmt(num n) => n == n.roundToDouble() ? n.toInt().toString() : n.toStringAsFixed(1);

  Widget _mocks(DriveReportDto r) => Column(children: [
        for (final m in r.mocks)
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: PRCard(
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
              onTap: m.status == 'in_progress'
                  ? null
                  : () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => MockReviewScreen(sessionId: m.sessionId, interviewName: m.name))),
              child: Row(children: [
                Expanded(
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text(m.name, style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600)),
                    const SizedBox(height: 2),
                    Text(m.status == 'reviewed' ? 'Reviewed' : m.status == 'submitted' ? 'Awaiting review' : 'In progress', style: const TextStyle(fontSize: 11.5, color: PRColors.muted)),
                  ]),
                ),
                if (m.score != null) Text('${m.score}', style: PR.mono(15)),
                const SizedBox(width: 6),
                if (m.status != 'in_progress') const Icon(Icons.chevron_right, color: PRColors.muted),
              ]),
            ),
          ),
      ]);

  Widget _videos(DriveReportDto r) => PRCard(
        padding: const EdgeInsets.all(14),
        child: Column(children: [
          for (final v in r.videos)
            InkWell(
              onTap: () {
                _pr.recordVideoView(v.videoId);
                openVideo(context, v.url);
              },
              child: Padding(
                padding: const EdgeInsets.symmetric(vertical: 6),
                child: Row(children: [
                  Icon(v.opened ? Icons.check_circle : Icons.play_circle_outline, size: 20, color: v.opened ? _green : PRColors.muted),
                  const SizedBox(width: 10),
                  Expanded(child: Text(v.title, style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600))),
                  if (v.duration != null) Text(v.duration!, style: const TextStyle(fontSize: 11, color: PRColors.muted)),
                ]),
              ),
            ),
        ]),
      );
}
