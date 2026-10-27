import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../core/auth.dart';
import '../core/pr_service.dart';
import '../core/push_service.dart';
import '../theme.dart';
import 'drive_detail_screen.dart';
import 'drive_report_screen.dart';
import 'mock_review_screen.dart';
import 'today_screen.dart';
import 'drives_screen.dart';
import 'progress_screen.dart';
import 'profile_screen.dart';

/// Student app shell — phone header + 4 bottom tabs (Today / Drives / Progress / Profile).
class HomeScreen extends StatefulWidget {
  const HomeScreen({super.key});
  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> {
  int _tab = 0;
  static const _titles = ['Today', 'Drives', 'My Readiness', 'Profile'];

  late final PrService _pr;
  int _unread = 0;
  AppLifecycleListener? _lifecycle;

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
      _openNotifications(context);
    }
    _refreshUnread();
  }

  void _go(int i) => setState(() => _tab = i);

  @override
  Widget build(BuildContext context) {
    final unread = _unread;
    final name = context.watch<AuthController>().user?.name ?? '';
    final initials = name.isEmpty
        ? '—'
        : name.split(' ').where((w) => w.isNotEmpty).map((w) => w[0]).take(2).join().toUpperCase();

    final pages = [
      TodayScreen(onGoDrives: () => _go(1), onGoProgress: () => _go(2)),
      const DrivesScreen(),
      const ProgressScreen(),
      const ProfileScreen(),
    ];

    return Scaffold(
      appBar: AppBar(
        backgroundColor: PRColors.card,
        surfaceTintColor: Colors.transparent,
        elevation: 0,
        titleSpacing: 16,
        title: Row(children: [
          Container(width: 30, height: 30, alignment: Alignment.center,
            decoration: BoxDecoration(color: PRColors.primary, borderRadius: BorderRadius.circular(9)),
            child: Text('P', style: PR.serif(15, color: Colors.white))),
          const SizedBox(width: 9),
          Text(_titles[_tab], style: PR.serif(18)),
        ]),
        actions: [
          Stack(alignment: Alignment.center, children: [
            IconButton(
              icon: const Icon(Icons.notifications_none_rounded, color: PRColors.foreground),
              onPressed: () => _openNotifications(context),
            ),
            if (unread > 0)
              Positioned(right: 4, top: 6, child: Container(
                constraints: const BoxConstraints(minWidth: 17),
                height: 17,
                padding: const EdgeInsets.symmetric(horizontal: 4),
                alignment: Alignment.center,
                decoration: BoxDecoration(color: PRColors.secondary, borderRadius: BorderRadius.circular(999)),
                child: Text(unread > 99 ? '99+' : '$unread', style: const TextStyle(fontSize: 10, fontWeight: FontWeight.w700, color: Colors.white)),
              )),
          ]),
          Padding(
            padding: const EdgeInsets.only(right: 12, left: 2),
            child: CircleAvatar(radius: 15, backgroundColor: PRColors.accent, child: Text(initials, style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: PRColors.accentFg))),
          ),
        ],
        bottom: const PreferredSize(preferredSize: Size.fromHeight(1), child: Divider(height: 1, color: PRColors.border)),
      ),
      body: IndexedStack(index: _tab, children: pages),
      bottomNavigationBar: NavigationBar(
        selectedIndex: _tab,
        onDestinationSelected: _go,
        backgroundColor: PRColors.card,
        indicatorColor: PRColors.accent,
        destinations: const [
          NavigationDestination(icon: Icon(Icons.today_outlined), selectedIcon: Icon(Icons.today), label: 'Today'),
          NavigationDestination(icon: Icon(Icons.work_outline), selectedIcon: Icon(Icons.work), label: 'Drives'),
          NavigationDestination(icon: Icon(Icons.insights_outlined), selectedIcon: Icon(Icons.insights), label: 'My Readiness'),
          NavigationDestination(icon: Icon(Icons.person_outline), selectedIcon: Icon(Icons.person), label: 'Profile'),
        ],
      ),
    );
  }

  void _openNotifications(BuildContext context) {
    showModalBottomSheet(
      context: context,
      backgroundColor: PRColors.card,
      showDragHandle: true,
      isScrollControlled: true,
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(18))),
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

/// The notification inbox (Batch J): every notification type, unread highlighted, tap to open what it's
/// about, pull to refresh, mark all read.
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
        'drive' || 'sou_event' => Icons.work_outline,
        'stage' => Icons.lock_open_rounded,
        'result' => Icons.fact_check_outlined,
        'interview' => Icons.record_voice_over_outlined,
        'mock' => Icons.videocam_outlined,
        'eligibility' => Icons.verified_outlined,
        'nudge' => Icons.campaign_outlined,
        _ => Icons.notifications_none_rounded,
      };

  static String _relTime(String? iso) {
    if (iso == null) return '';
    final t = DateTime.tryParse(iso);
    if (t == null) return '';
    final m = DateTime.now().difference(t).inMinutes;
    if (m < 1) return 'just now';
    if (m < 60) return '${m}m ago';
    final h = (m / 60).round();
    if (h < 24) return '${h}h ago';
    return '${(h / 24).round()}d ago';
  }

  @override
  Widget build(BuildContext context) {
    return SafeArea(
      child: ConstrainedBox(
        constraints: BoxConstraints(maxHeight: MediaQuery.of(context).size.height * 0.8),
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(20, 0, 12, 8),
            child: Row(children: [
              Expanded(child: Text('Notifications', style: PR.serif(19))),
              if (_unread > 0)
                TextButton.icon(
                  onPressed: _markAll,
                  icon: const Icon(Icons.done_all, size: 16),
                  label: const Text('Mark all read'),
                  style: TextButton.styleFrom(foregroundColor: PRColors.primary),
                ),
            ]),
          ),
          const Divider(height: 1, color: PRColors.border),
          if (_loading)
            const Padding(padding: EdgeInsets.all(28), child: CircularProgressIndicator())
          else if (_error != null)
            Padding(
              padding: const EdgeInsets.all(28),
              child: Column(children: [
                Text(_error!, style: const TextStyle(fontSize: 13, color: PRColors.muted)),
                TextButton(onPressed: _load, child: const Text('Retry')),
              ]),
            )
          else if (_items.isEmpty)
            const Padding(padding: EdgeInsets.all(28), child: Text('No notifications yet.', style: TextStyle(fontSize: 13, color: PRColors.muted)))
          else
            Flexible(
              child: RefreshIndicator(
                onRefresh: _load,
                child: ListView.separated(
                  shrinkWrap: true,
                  padding: EdgeInsets.zero,
                  itemCount: _items.length,
                  separatorBuilder: (_, _) => const Divider(height: 1, color: PRColors.border),
                  itemBuilder: (_, i) {
                    final n = _items[i];
                    return ListTile(
                      onTap: () => _tap(n),
                      tileColor: n.read ? null : PRColors.primary.withValues(alpha: 0.05),
                      leading: Icon(_icon(n.type), color: n.read ? PRColors.muted : PRColors.primary, size: 20),
                      title: Text(n.title, style: TextStyle(fontSize: 12.5, fontWeight: n.read ? FontWeight.w500 : FontWeight.w700, color: PRColors.foreground)),
                      subtitle: Text(
                        [if (n.body != null && n.body!.isNotEmpty) n.body!, _relTime(n.createdAt)].join('\n'),
                        style: const TextStyle(fontSize: 11.5, color: PRColors.muted, height: 1.4),
                      ),
                      isThreeLine: n.body != null && n.body!.isNotEmpty,
                    );
                  },
                ),
              ),
            ),
          Padding(
            padding: const EdgeInsets.all(14),
            child: Text(
              PushService.instance.available ? 'In-app + push notifications' : 'In-app notifications',
              style: const TextStyle(fontSize: 11, color: PRColors.muted),
            ),
          ),
        ]),
      ),
    );
  }
}
