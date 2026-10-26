import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../core/auth.dart';
import '../core/pr_service.dart';
import '../theme.dart';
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
  List<StudentNudgeDto> _nudges = const [];
  bool _loadingNudges = true;

  @override
  void initState() {
    super.initState();
    _pr = PrService(context.read<AuthController>().prApi.dio);
    _loadNudges();
  }

  Future<void> _loadNudges() async {
    try {
      final list = await _pr.myNudges();
      if (!mounted) return;
      setState(() {
        _nudges = list;
        _loadingNudges = false;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() => _loadingNudges = false);
    }
  }

  void _go(int i) => setState(() => _tab = i);

  @override
  Widget build(BuildContext context) {
    final unread = _nudges.where((n) => !n.read).length;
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
              Positioned(right: 8, top: 8, child: Container(
                width: 8, height: 8, decoration: const BoxDecoration(color: PRColors.secondary, shape: BoxShape.circle))),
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

  void _openNotifications(BuildContext context) {
    // Opening the inbox marks unread nudges read (optimistic + fire-and-forget to the server).
    final unreadIds = _nudges.where((n) => !n.read).map((n) => n.id).toList();
    if (unreadIds.isNotEmpty) {
      setState(() => _nudges = _nudges
          .map((n) => n.read ? n : StudentNudgeDto(id: n.id, title: n.title, message: n.message, read: true, createdAt: n.createdAt))
          .toList());
      for (final id in unreadIds) {
        _pr.markNudgeRead(id).catchError((_) {});
      }
    }

    showModalBottomSheet(
      context: context,
      backgroundColor: PRColors.card,
      showDragHandle: true,
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(18))),
      builder: (_) => SafeArea(
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          Padding(padding: const EdgeInsets.fromLTRB(20, 0, 20, 8), child: Align(alignment: Alignment.centerLeft, child: Text('Notifications', style: PR.serif(19)))),
          const Divider(height: 1, color: PRColors.border),
          if (_loadingNudges)
            const Padding(padding: EdgeInsets.all(28), child: CircularProgressIndicator())
          else if (_nudges.isEmpty)
            const Padding(padding: EdgeInsets.all(28), child: Text('No notifications yet.', style: TextStyle(fontSize: 13, color: PRColors.muted)))
          else
            Flexible(child: ListView.separated(
              shrinkWrap: true,
              padding: EdgeInsets.zero,
              itemCount: _nudges.length,
              separatorBuilder: (_, _) => const Divider(height: 1, color: PRColors.border),
              itemBuilder: (_, i) {
                final n = _nudges[i];
                final title = (n.title != null && n.title!.isNotEmpty) ? n.title! : 'Nudge from your coordinator';
                return ListTile(
                  leading: const Icon(Icons.campaign_outlined, color: PRColors.primary, size: 20),
                  title: Text(title, style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600, color: PRColors.foreground)),
                  subtitle: Text('${n.message}\n${_relTime(n.createdAt)}', style: const TextStyle(fontSize: 11.5, color: PRColors.muted, height: 1.4)),
                  isThreeLine: true,
                );
              },
            )),
          const Padding(padding: EdgeInsets.all(14), child: Text('In-app only · no email or SMS', style: TextStyle(fontSize: 11, color: PRColors.muted))),
        ]),
      ),
    );
  }
}
