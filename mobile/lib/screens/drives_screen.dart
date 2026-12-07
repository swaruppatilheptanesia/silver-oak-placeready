import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../core/auth.dart';
import '../core/pr_service.dart';
import '../theme.dart';
import '../widgets/drive_bits.dart';
import '../widgets/shell.dart';
import '../widgets/ui.dart';
import 'drive_detail_screen.dart';

/// Student Drives list (live, from the PlaceReady service) with an All / Graded / Practice filter.
class DrivesScreen extends StatefulWidget {
  const DrivesScreen({super.key});
  @override
  State<DrivesScreen> createState() => _DrivesScreenState();
}

class _DrivesScreenState extends State<DrivesScreen> {
  static const _filters = ['All', 'Graded', 'Practice'];
  late final PrService _pr;
  int _filter = 0;
  bool _loading = true;
  String? _error;
  List<StudentDriveDto> _drives = const [];

  @override
  void initState() {
    super.initState();
    _pr = PrService(context.read<AuthController>().prApi.dio);
    _load();
  }

  Future<void> _load() async {
    setState(() => _error = null);
    try {
      final drives = await _pr.myDrives();
      if (!mounted) return;
      setState(() {
        _drives = drives;
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e is PrApiException ? e.message : 'Could not load your drives.';
        _loading = false;
      });
    }
  }

  int _count(String f) => f == 'All' ? _drives.length : _drives.where((d) => d.type == f).length;

  @override
  Widget build(BuildContext context) {
    final f = _filters[_filter];
    final drives = _drives.where((d) => f == 'All' || d.type == f).toList();
    final top = MediaQuery.paddingOf(context).top;
    return RefreshIndicator(
      onRefresh: _load,
      edgeOffset: top,
      child: ListView(
        padding: EdgeInsets.fromLTRB(0, top, 0, kTabClearance),
        physics: const AlwaysScrollableScrollPhysics(),
        children: [
          const TabHeader('Drives'),
          Padding(
            padding: const EdgeInsets.fromLTRB(20, 20, 20, 0),
            child: SegmentedTabs(
              items: [for (final x in _filters) SegItem(x, count: _loading ? null : _count(x))],
              index: _filter,
              onChanged: (i) => setState(() => _filter = i),
            ),
          ),
          if (_loading)
            const SkeletonList()
          else if (_error != null)
            EmptyState(icon: Icons.cloud_off_rounded, tone: PrTone.red, title: 'Couldn’t load drives', body: _error, actionLabel: 'Retry', onAction: () {
              setState(() => _loading = true);
              _load();
            })
          else if (drives.isEmpty)
            EmptyState(
              icon: Icons.business_center_outlined,
              title: _drives.isEmpty ? 'No drives yet' : 'Nothing here',
              body: _drives.isEmpty ? 'No drives assigned to you yet.' : 'No ${f.toLowerCase()} drives assigned to you.',
            )
          else
            Padding(
              padding: const EdgeInsets.all(16),
              child: Column(children: [
                for (var i = 0; i < drives.length; i++) ...[
                  if (i > 0) const SizedBox(height: 12),
                  FadeUp(delay: Duration(milliseconds: 40 * (i < 6 ? i : 6)), child: _DriveCard(drive: drives[i], onReturn: _load)),
                ],
              ]),
            ),
        ],
      ),
    );
  }
}

class _DriveCard extends StatelessWidget {
  final StudentDriveDto drive;
  final VoidCallback onReturn;
  const _DriveCard({required this.drive, required this.onReturn});

  @override
  Widget build(BuildContext context) {
    final pr = context.pr;
    final d = drive;
    final graded = d.type == 'Graded';
    final next = driveNextStage(d);
    final failed = d.stages.where((s) => s.failed).firstOrNull;
    final nextText = d.totalStages == 0
        ? 'No stages yet'
        : next != null
            ? 'Next: ${next.key}'
            : d.clearedCount >= d.totalStages
                ? 'All stages cleared'
                : failed != null
                    ? 'Stopped at ${failed.key}'
                    : 'Waiting on your TPO';
    final progress = graded ? '${d.clearedCount} of ${d.totalStages} stages cleared' : 'Practice · unlimited attempts';
    final r = d.driveReadiness;

    return PrCard(
      radius: PR.radiusXl,
      padding: const EdgeInsets.all(18),
      onTap: () async {
        await Navigator.push(context, MaterialPageRoute(builder: (_) => DriveDetailScreen(driveId: d.id, driveName: d.name)));
        onReturn(); // refresh progress after returning from the funnel
      },
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(children: [
          DriveMonoTile(drive: d),
          const SizedBox(width: 12),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(d.name, maxLines: 2, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 16, fontWeight: FontWeight.w600, letterSpacing: -0.2, color: pr.ink)),
              const SizedBox(height: 2),
              Text('${d.company}${d.eligible.isNotEmpty ? ' · ${d.eligible}' : ''}',
                  maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 13, color: pr.ink2)),
            ]),
          ),
          const SizedBox(width: 8),
          // Open drives read "Live" here; the exact status is on the detail header.
          StatusChip(driveLive(d) ? 'Live' : d.status, tone: driveLive(d) ? PrTone.pri : PrTone.neutral, live: driveLive(d)),
        ]),
        if (d.totalStages > 0) ...[
          const SizedBox(height: 16),
          StageSegments(states: driveSegStates(d)),
          const SizedBox(height: 8),
          Row(children: [
            Expanded(
              child: Text(nextText,
                  maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: pr.ink)),
            ),
            Text('${d.clearedCount}/${d.totalStages}', style: PR.mono(13, weight: FontWeight.w500, color: pr.ink3)),
          ]),
        ],
        const SizedBox(height: 12),
        Divider(height: 1, color: pr.line),
        const SizedBox(height: 12),
        Row(children: [
          Icon(graded ? Icons.flag_outlined : Icons.all_inclusive_rounded, size: 15, color: pr.ink2),
          const SizedBox(width: 6),
          Expanded(child: Text(progress, style: TextStyle(fontSize: 13, color: pr.ink2))),
          // SR 22 — this drive's own readiness score.
          if (graded && r != null) ...[
            Text('${r.overall}', style: PR.mono(13, color: pr.band(r.overall).text)),
            const SizedBox(width: 6),
            StatusChip(r.band, tone: r.overall >= 75 ? PrTone.pri : (r.overall >= 58 ? PrTone.amber : PrTone.red), dense: true),
          ] else
            Text(d.type, style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: pr.ink3)),
        ]),
      ]),
    );
  }
}
