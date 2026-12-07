import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../core/auth.dart';
import '../core/pr_service.dart';
import '../theme.dart';
import '../widgets/drive_bits.dart';
import '../widgets/shell.dart';
import '../widgets/ui.dart';
import 'drive_detail_screen.dart';

/// Student Drives list (live, from the PlaceReady service) with an All / Graded / Practice filter,
/// a name/company search and client-side pages ([myDrives] returns the whole list).
class DrivesScreen extends StatefulWidget {
  const DrivesScreen({super.key});
  @override
  State<DrivesScreen> createState() => _DrivesScreenState();
}

class _DrivesScreenState extends State<DrivesScreen> {
  static const _filters = ['All', 'Graded', 'Practice'];
  static const int _pageSize = 8;
  late final PrService _pr;
  final TextEditingController _searchCtrl = TextEditingController();
  final ScrollController _scroll = ScrollController();
  int _filter = 0;
  int _page = 1;
  String _query = '';
  bool _loading = true;
  String? _error;
  List<StudentDriveDto> _drives = const [];

  @override
  void initState() {
    super.initState();
    _pr = PrService(context.read<AuthController>().prApi.dio);
    _load();
  }

  @override
  void dispose() {
    _searchCtrl.dispose();
    _scroll.dispose();
    super.dispose();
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

  /// Drives matching the search box (name or company), before the type filter.
  List<StudentDriveDto> get _searched {
    final q = _query.trim().toLowerCase();
    if (q.isEmpty) return _drives;
    return _drives.where((d) => d.name.toLowerCase().contains(q) || d.company.toLowerCase().contains(q)).toList();
  }

  int _count(List<StudentDriveDto> list, String f) => f == 'All' ? list.length : list.where((d) => d.type == f).length;

  void _onSearch(String v) => setState(() {
        _query = v;
        _page = 1;
      });

  void _goToPage(int p) {
    setState(() => _page = p);
    if (_scroll.hasClients) {
      _scroll.animateTo(0, duration: const Duration(milliseconds: 350), curve: Curves.easeOutCubic);
    }
  }

  void _clearSearch() {
    _searchCtrl.clear();
    _onSearch('');
  }

  @override
  Widget build(BuildContext context) {
    final pr = context.pr;
    final f = _filters[_filter];
    final searched = _searched;
    final drives = searched.where((d) => f == 'All' || d.type == f).toList();
    final totalPages = drives.isEmpty ? 1 : (drives.length / _pageSize).ceil();
    final page = _page.clamp(1, totalPages);
    final pageRows = drives.skip((page - 1) * _pageSize).take(_pageSize).toList();
    final searching = _query.trim().isNotEmpty;
    final top = MediaQuery.paddingOf(context).top;
    return RefreshIndicator(
      onRefresh: _load,
      edgeOffset: top,
      child: ListView(
        controller: _scroll,
        padding: EdgeInsets.fromLTRB(0, top, 0, kTabClearance),
        physics: const AlwaysScrollableScrollPhysics(),
        children: [
          const TabHeader('Drives'),
          Padding(
            padding: const EdgeInsets.fromLTRB(20, 20, 20, 0),
            child: SegmentedTabs(
              items: [for (final x in _filters) SegItem(x, count: _loading ? null : _count(searched, x))],
              index: _filter,
              onChanged: (i) => setState(() {
                _filter = i;
                _page = 1;
              }),
            ),
          ),
          if (!_loading && _error == null && _drives.isNotEmpty) ...[
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 14, 16, 0),
              child: TextField(
                controller: _searchCtrl,
                onChanged: _onSearch,
                textInputAction: TextInputAction.search,
                decoration: InputDecoration(
                  prefixIcon: Icon(Icons.search_rounded, size: 20, color: pr.ink3),
                  suffixIcon: _searchCtrl.text.isEmpty
                      ? null
                      : IconButton(tooltip: 'Clear search', icon: Icon(Icons.close_rounded, size: 18, color: pr.ink3), onPressed: _clearSearch),
                  hintText: 'Search drives or companies…',
                ),
              ),
            ),
            if (drives.isNotEmpty)
              Padding(
                padding: const EdgeInsets.fromLTRB(20, 14, 20, 0),
                child: Text(
                  '${drives.length} drive${drives.length == 1 ? '' : 's'}${totalPages > 1 ? ' · page $page of $totalPages' : ''}',
                  style: TextStyle(fontSize: 13, color: pr.ink3),
                ),
              ),
          ],
          if (_loading)
            const SkeletonList()
          else if (_error != null)
            EmptyState(icon: Icons.cloud_off_rounded, tone: PrTone.red, title: 'Couldn’t load drives', body: _error, actionLabel: 'Retry', onAction: () {
              setState(() => _loading = true);
              _load();
            })
          else if (drives.isEmpty && searching)
            EmptyState(
              icon: Icons.search_off_rounded,
              title: 'No drives match “${_query.trim()}”',
              body: 'Try a different drive or company name.',
              actionLabel: 'Clear search',
              onAction: _clearSearch,
            )
          else if (drives.isEmpty)
            EmptyState(
              icon: Icons.business_center_outlined,
              title: _drives.isEmpty ? 'No drives yet' : 'Nothing here',
              body: _drives.isEmpty ? 'No drives assigned to you yet.' : 'No ${f.toLowerCase()} drives assigned to you.',
            )
          else ...[
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 12, 16, 0),
              child: Column(children: [
                for (var i = 0; i < pageRows.length; i++) ...[
                  if (i > 0) const SizedBox(height: 12),
                  FadeUp(
                    key: ValueKey('${pageRows[i].id}-$page'),
                    delay: Duration(milliseconds: 40 * (i < 6 ? i : 6)),
                    child: _DriveCard(drive: pageRows[i], onReturn: _load),
                  ),
                ],
              ]),
            ),
            if (totalPages > 1)
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 20, 16, 0),
                child: PagerBar(
                  page: page,
                  totalPages: totalPages,
                  onPrev: page > 1 ? () => _goToPage(page - 1) : null,
                  onNext: page < totalPages ? () => _goToPage(page + 1) : null,
                ),
              ),
            const SizedBox(height: 16),
          ],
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
