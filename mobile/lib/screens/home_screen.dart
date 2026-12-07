import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../core/auth.dart';
import '../core/pr_service.dart';
import '../core/push_service.dart';
import '../theme.dart';
import '../widgets/shell.dart';
import '../widgets/ui.dart';
import 'drive_detail_screen.dart';
import 'drive_report_screen.dart';
import 'drives_screen.dart';
import 'mock_review_screen.dart';
import 'practice_hub_screen.dart';
import 'profile_screen.dart';
import 'progress_screen.dart';
import 'today_screen.dart';

/// Student app shell — four tabs (Today / Drives / My Readiness / Practice) in a floating glass bar.
/// Every tab header carries the notification bell and the avatar that opens Profile.
class HomeScreen extends StatefulWidget {
  const HomeScreen({super.key});
  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> {
  int _tab = 0;
  final _practiceSegment = ValueNotifier<int>(0);

  late final PrService _pr;
  int _unread = 0;
  AppLifecycleListener? _lifecycle;

  static const _tabs = [
    GlassTab('Today', Icons.wb_sunny_outlined, Icons.wb_sunny_rounded),
    GlassTab('Drives', Icons.business_center_outlined, Icons.business_center_rounded),
    GlassTab('My Readiness', Icons.donut_large_rounded, Icons.donut_large_rounded),
    GlassTab('Practice', Icons.track_changes_rounded, Icons.track_changes_rounded),
  ];

  @override
  void initState() {
    super.initState();
    final dio = context.read<AuthController>().prApi.dio;
    _pr = PrService(dio);
    _refreshUnread();
    // Batch J: push taps deep-link into the app; a push while open refreshes the badge.
    PushService.instance
      ..onOpen = _openTarget
      ..onMessage = _refreshUnread;
    PushService.instance.attach(dio);
    _lifecycle = AppLifecycleListener(onResume: _refreshUnread);
  }

  @override
  void dispose() {
    _lifecycle?.dispose();
    _practiceSegment.dispose();
    PushService.instance
      ..onOpen = null
      ..onMessage = null;
    super.dispose();
  }

  Future<void> _refreshUnread() async {
    try {
      final page = await _pr.myNotifications(limit: 1);
      if (mounted) setState(() => _unread = page.unread);
    } catch (_) {
      // badge stays as it was
    }
  }

  /// Open the screen a notification is about (from the inbox or a push tap).
  void _openTarget(Map<String, dynamic> data) {
    if (!mounted) return;
    final route = data['route']?.toString();
    final driveId = data['drive_id']?.toString();
    final sessionId = data['session_id']?.toString();
    final nav = Navigator.of(context);
    if (route == 'drive_report' && driveId != null) {
      nav.push(MaterialPageRoute(builder: (_) => DriveReportScreen(driveId: driveId, driveName: 'Drive report')));
    } else if ((route == 'drive' || route == 'drive_report') && driveId != null) {
      nav.push(MaterialPageRoute(builder: (_) => DriveDetailScreen(driveId: driveId, driveName: 'Drive')));
    } else if (route == 'mock' && sessionId != null) {
      nav.push(MaterialPageRoute(builder: (_) => MockReviewScreen(sessionId: sessionId, interviewName: 'Mock interview')));
    } else if (route == 'drives' || route == 'drive') {
      _go(1);
    } else {
      _openNotifications();
    }
    _refreshUnread();
  }

  void _go(int i) => setState(() => _tab = i);

  void _openProfile() => Navigator.of(context).push(MaterialPageRoute(
        builder: (_) => Scaffold(appBar: AppBar(title: const Text('Profile')), body: const ProfileScreen()),
      ));

  @override
  Widget build(BuildContext context) {
    final name = context.watch<AuthController>().user?.name ?? '';

    final pages = <Widget>[
      _LegacyTab(title: 'Today', child: TodayScreen(onGoDrives: () => _go(1), onGoProgress: () => _go(2))),
      const _LegacyTab(title: 'Drives', child: DrivesScreen()),
      const _LegacyTab(title: 'My Readiness', child: ProgressScreen()),
      const Padding(padding: EdgeInsets.only(bottom: kTabClearance), child: PracticeHubScreen()),
    ];

    return ShellScope(
      unread: _unread,
      userName: name,
      openNotifications: _openNotifications,
      openProfile: _openProfile,
      goTab: _go,
      practiceSegment: _practiceSegment,
      child: Scaffold(
        extendBody: true,
        body: IndexedStack(index: _tab, children: pages),
        bottomNavigationBar: GlassTabBar(tabs: _tabs, index: _tab, onTap: _go),
      ),
    );
  }

  void _openNotifications() {
    showPrSheet(
      context,
      maxHeightFactor: 0.88,
      builder: (_) => _InboxSheet(
        pr: _pr,
        onUnread: (n) {
          if (mounted) setState(() => _unread = n);
        },
        onOpen: (data) {
          Navigator.of(context).pop();
          _openTarget(data);
        },
      ),
    );
  }
}

/// Interim wrapper for a tab not yet redesigned: header with bell + avatar above the old body.
class _LegacyTab extends StatelessWidget {
  final String title;
  final Widget child;
  const _LegacyTab({required this.title, required this.child});
  @override
  Widget build(BuildContext context) => SafeArea(
        bottom: false,
        child: Column(children: [
          TabHeader(title),
          const SizedBox(height: 8),
          Expanded(child: Padding(padding: const EdgeInsets.only(bottom: kTabClearance), child: child)),
        ]),
      );
}

/// The notification inbox (Batch J): every notification type, grouped Today / Earlier, unread
/// highlighted, tap to open what it's about, pull to refresh, mark all read.
class _InboxSheet extends StatefulWidget {
  final PrService pr;
  final void Function(int unread) onUnread;
  final void Function(Map<String, dynamic> data) onOpen;
  const _InboxSheet({required this.pr, required this.onUnread, required this.onOpen});
  @override
  State<_InboxSheet> createState() => _InboxSheetState();
}

class _InboxSheetState extends State<_InboxSheet> {
  List<PrNotificationDto> _items = const [];
  int _unread = 0;
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final page = await widget.pr.myNotifications();
      if (!mounted) return;
      setState(() {
        _items = page.items;
        _unread = page.unread;
        _loading = false;
        _error = null;
      });
      widget.onUnread(page.unread);
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _error = 'Could not load notifications.';
      });
    }
  }

  void _markAll() {
    setState(() {
      _items = _items.map((n) => n.copyWith(read: true)).toList();
      _unread = 0;
    });
    widget.onUnread(0);
    widget.pr.markAllNotificationsRead().catchError((_) {});
  }

  void _tap(PrNotificationDto n) {
    if (!n.read) {
      widget.pr.markNotificationRead(n.id).catchError((_) {});
      final left = _unread > 0 ? _unread - 1 : 0;
      setState(() {
        _items = _items.map((x) => x.id == n.id ? x.copyWith(read: true) : x).toList();
        _unread = left;
      });
      widget.onUnread(left);
    }
    final route = n.data['route']?.toString();
    if (route != null && route != 'inbox') widget.onOpen(n.data);
  }

  static IconData _icon(String type) => switch (type) {
        'drive' || 'sou_event' => Icons.business_center_outlined,
        'stage' => Icons.lock_open_rounded,
        'result' => Icons.fact_check_outlined,
        'interview' => Icons.record_voice_over_outlined,
        'mock' => Icons.videocam_outlined,
        'eligibility' => Icons.verified_outlined,
        'nudge' => Icons.campaign_outlined,
        _ => Icons.notifications_none_rounded,
      };

  static PrTone _tone(String type) => switch (type) {
        'stage' || 'eligibility' => PrTone.pri,
        'result' => PrTone.blue,
        'interview' || 'mock' => PrTone.amber,
        'nudge' => PrTone.red,
        _ => PrTone.neutral,
      };

  static String _relTime(String? iso) {
    if (iso == null) return '';
    final t = DateTime.tryParse(iso);
    if (t == null) return '';
    final m = DateTime.now().difference(t).inMinutes;
    if (m < 1) return 'now';
    if (m < 60) return '${m}m';
    final h = (m / 60).round();
    if (h < 24) return '${h}h';
    return '${(h / 24).round()}d';
  }

  static bool _isToday(String? iso) {
    final t = DateTime.tryParse(iso ?? '')?.toLocal();
    if (t == null) return false;
    final n = DateTime.now();
    return t.year == n.year && t.month == n.month && t.day == n.day;
  }

  @override
  Widget build(BuildContext context) {
    final pr = context.pr;
    final today = _items.where((n) => _isToday(n.createdAt)).toList();
    final earlier = _items.where((n) => !_isToday(n.createdAt)).toList();

    Widget body;
    if (_loading) {
      body = const Padding(padding: EdgeInsets.fromLTRB(16, 8, 16, 16), child: SkeletonList(count: 4, height: 62, padding: EdgeInsets.zero));
    } else if (_error != null) {
      body = EmptyState(
        icon: Icons.cloud_off_rounded,
        tone: PrTone.red,
        title: 'Couldn’t load',
        body: _error,
        actionLabel: 'Retry',
        onAction: () {
          setState(() => _loading = true);
          _load();
        },
      );
    } else if (_items.isEmpty) {
      body = const EmptyState(
        icon: Icons.notifications_none_rounded,
        title: 'You’re all caught up',
        body: 'New drives, results and reviews will show up here.',
      );
    } else {
      body = RefreshIndicator(
        onRefresh: _load,
        child: ListView(
          shrinkWrap: true,
          physics: const AlwaysScrollableScrollPhysics(),
          padding: const EdgeInsets.fromLTRB(12, 0, 12, 12),
          children: [
            if (today.isNotEmpty) ...[_groupHead('Today'), for (final n in today) _row(n)],
            if (earlier.isNotEmpty) ...[_groupHead('Earlier'), for (final n in earlier) _row(n)],
          ],
        ),
      );
    }

    return SafeArea(
      top: false,
      child: Column(mainAxisSize: MainAxisSize.min, children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(20, 16, 16, 8),
          child: Row(children: [
            Expanded(
              child: Text('Notifications',
                  style: TextStyle(fontSize: 24, fontWeight: FontWeight.w700, letterSpacing: -0.5, color: pr.ink)),
            ),
            if (_unread > 0)
              Pressable(
                onTap: _markAll,
                child: Container(
                  height: 34,
                  padding: const EdgeInsets.symmetric(horizontal: 12),
                  alignment: Alignment.center,
                  decoration: BoxDecoration(color: pr.priSoft, borderRadius: BorderRadius.circular(99)),
                  child: Text('Mark all read', style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: pr.priText)),
                ),
              ),
          ]),
        ),
        Flexible(child: body),
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 4, 16, 14),
          child: Text(
            PushService.instance.available ? 'In-app + push notifications' : 'In-app notifications',
            style: TextStyle(fontSize: 12, color: pr.ink3),
          ),
        ),
      ]),
    );
  }

  Widget _groupHead(String h) => Padding(
        padding: const EdgeInsets.fromLTRB(8, 14, 8, 6),
        child: Text(h.toUpperCase(), style: PR.caps(color: context.pr.ink3)),
      );

  Widget _row(PrNotificationDto n) {
    final pr = context.pr;
    final hasBody = n.body != null && n.body!.isNotEmpty;
    return FadeUp(
      child: Material(
        color: n.read ? Colors.transparent : pr.priSoft.withValues(alpha: pr.isDark ? 0.35 : 0.45),
        borderRadius: BorderRadius.circular(16),
        child: InkWell(
          borderRadius: BorderRadius.circular(16),
          onTap: () => _tap(n),
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 12),
            child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
              IconBadge(_icon(n.type), tone: _tone(n.type), size: 40),
              const SizedBox(width: 12),
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(n.title,
                      style: TextStyle(fontSize: 15, height: 1.3, fontWeight: n.read ? FontWeight.w500 : FontWeight.w600, color: pr.ink)),
                  if (hasBody) ...[
                    const SizedBox(height: 3),
                    Text(n.body!, style: TextStyle(fontSize: 13.5, height: 1.35, color: pr.ink2)),
                  ],
                ]),
              ),
              const SizedBox(width: 8),
              Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
                Text(_relTime(n.createdAt), style: TextStyle(fontSize: 12.5, color: pr.ink3)),
                if (!n.read) ...[
                  const SizedBox(height: 8),
                  Container(width: 9, height: 9, decoration: BoxDecoration(color: pr.pri, shape: BoxShape.circle)),
                ],
              ]),
            ]),
          ),
        ),
      ),
    );
  }
}
