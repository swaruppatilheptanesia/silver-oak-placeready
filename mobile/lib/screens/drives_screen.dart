import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../core/auth.dart';
import '../core/pr_service.dart';
import '../theme.dart';
import '../widgets/pr_widgets.dart';
import 'drive_detail_screen.dart';

/// Student Drives list (live, from the PlaceReady service) with All / Graded / Practice filter.
class DrivesScreen extends StatefulWidget {
  const DrivesScreen({super.key});
  @override
  State<DrivesScreen> createState() => _DrivesScreenState();
}

class _DrivesScreenState extends State<DrivesScreen> {
  late final PrService _pr;
  String _filter = 'All';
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
    setState(() {
      _loading = true;
      _error = null;
    });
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

  @override
  Widget build(BuildContext context) {
    final drives = _drives.where((d) => _filter == 'All' || d.type == _filter).toList();
    return RefreshIndicator(
      onRefresh: _load,
      child: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Container(
            padding: const EdgeInsets.all(4),
            decoration: BoxDecoration(color: PRColors.muted.withValues(alpha: 0.15), borderRadius: BorderRadius.circular(10)),
            child: Row(children: [
              for (final f in ['All', 'Graded', 'Practice']) Expanded(child: _seg(f)),
            ]),
          ),
          const SizedBox(height: 14),
          if (_loading)
            const Padding(padding: EdgeInsets.only(top: 60), child: Center(child: CircularProgressIndicator()))
          else if (_error != null)
            _stateCard(_error!, retry: true)
          else if (drives.isEmpty)
            _stateCard('No drives assigned to you yet.')
          else
            for (final d in drives) ...[_driveCard(d), const SizedBox(height: 12)],
        ],
      ),
    );
  }

  Widget _stateCard(String msg, {bool retry = false}) => Padding(
        padding: const EdgeInsets.only(top: 40),
        child: Column(children: [
          Text(msg, textAlign: TextAlign.center, style: const TextStyle(fontSize: 13, color: PRColors.muted)),
          if (retry) ...[
            const SizedBox(height: 12),
            TextButton(onPressed: _load, child: const Text('Retry')),
          ],
        ]),
      );

  Widget _seg(String label) {
    final on = _filter == label;
    return GestureDetector(
      onTap: () => setState(() => _filter = label),
      child: Container(
        height: 34,
        alignment: Alignment.center,
        decoration: BoxDecoration(color: on ? PRColors.card : Colors.transparent, borderRadius: BorderRadius.circular(8), boxShadow: on ? PR.shadowSm : null),
        child: Text(label, style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: on ? PRColors.foreground : PRColors.muted)),
      ),
    );
  }

  Widget _driveCard(StudentDriveDto d) {
    final graded = d.type == 'Graded';
    final progress = graded ? '${d.clearedCount} of ${d.totalStages} stages cleared' : 'Practice · unlimited attempts';
    return PRCard(
      onTap: () async {
        await Navigator.push(context, MaterialPageRoute(builder: (_) => DriveDetailScreen(driveId: d.id, driveName: d.name)));
        _load(); // refresh progress after returning from the funnel
      },
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(d.name, style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w600, color: PRColors.foreground)),
            const SizedBox(height: 2),
            Text('${d.company}${d.eligible.isNotEmpty ? ' · ${d.eligible}' : ''}', style: const TextStyle(fontSize: 12, color: PRColors.muted)),
          ])),
          Pill.tone(d.type, graded ? PRColors.primary : PRColors.chart3),
        ]),
        const SizedBox(height: 10),
        Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
          Text(progress, style: const TextStyle(fontSize: 11.5, color: PRColors.muted)),
          Text(d.status, style: const TextStyle(fontSize: 11.5, color: PRColors.muted)),
        ]),
        // SR 22 — this drive's own readiness score.
        if (graded && d.driveReadiness != null) ...[
          const SizedBox(height: 10),
          Row(children: [
            const Text('DRIVE READINESS', style: PR.labelCaps),
            const Spacer(),
            Text('${d.driveReadiness!.overall}', style: PR.mono(14, color: PRColors.band(d.driveReadiness!.overall))),
            const SizedBox(width: 8),
            Pill.tone(d.driveReadiness!.band, PRColors.band(d.driveReadiness!.overall)),
          ]),
        ],
      ]),
    );
  }
}
