import 'dart:ui' show ImageFilter;

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../theme.dart';
import 'ui.dart';

/// Space a tab page leaves at the bottom so content clears the floating tab bar.
const double kTabClearance = 116;

/// Shell services handed down to every tab: unread badge, open notifications / profile, switch tabs.
class ShellScope extends InheritedWidget {
  final int unread;
  final String userName;
  final VoidCallback openNotifications;
  final VoidCallback openProfile;
  final void Function(int tab) goTab;
  /// Practice tab segment (0 tests · 1 interviews · 2 videos); set before `goTab(3)` to land on one.
  final ValueNotifier<int> practiceSegment;

  const ShellScope({
    super.key,
    required this.unread,
    required this.userName,
    required this.openNotifications,
    required this.openProfile,
    required this.goTab,
    required this.practiceSegment,
    required super.child,
  });

  static ShellScope? maybeOf(BuildContext context) => context.dependOnInheritedWidgetOfExactType<ShellScope>();

  /// Jump to the Practice tab on a given segment.
  void goPractice(int segment) {
    practiceSegment.value = segment;
    goTab(3);
  }

  @override
  bool updateShouldNotify(ShellScope old) => old.unread != unread || old.userName != userName;
}

/// Bell (with unread dot) + initials avatar → profile. Renders nothing outside the shell.
class ShellActions extends StatelessWidget {
  const ShellActions({super.key});
  @override
  Widget build(BuildContext context) {
    final shell = ShellScope.maybeOf(context);
    if (shell == null) return const SizedBox.shrink();
    return Row(mainAxisSize: MainAxisSize.min, children: [
      Semantics(
        label: shell.unread > 0 ? 'Notifications, ${shell.unread} unread' : 'Notifications',
        button: true,
        child: CircleIconButton(icon: Icons.notifications_none_rounded, badge: shell.unread > 0, onTap: shell.openNotifications),
      ),
      const SizedBox(width: 10),
      Semantics(
        label: 'Profile',
        button: true,
        child: InitialsAvatar(name: shell.userName, onTap: shell.openProfile),
      ),
    ]);
  }
}

/// Large tab title ("Drives", "Practice"…) with the shell actions on the right.
class TabHeader extends StatelessWidget {
  final String title;
  final String? subtitle;
  const TabHeader(this.title, {super.key, this.subtitle});
  @override
  Widget build(BuildContext context) {
    final pr = context.pr;
    return Padding(
      padding: const EdgeInsets.fromLTRB(20, 12, 20, 0),
      child: Row(crossAxisAlignment: CrossAxisAlignment.end, children: [
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(title, style: TextStyle(fontSize: 34, fontWeight: FontWeight.w700, letterSpacing: -1, color: pr.ink, height: 1.1)),
            if (subtitle != null) ...[
              const SizedBox(height: 4),
              Text(subtitle!, style: TextStyle(fontSize: 14, color: pr.ink2)),
            ],
          ]),
        ),
        const ShellActions(),
      ]),
    );
  }
}

/// One destination of the [GlassTabBar].
class GlassTab {
  final String label;
  final IconData icon;
  final IconData activeIcon;
  const GlassTab(this.label, this.icon, this.activeIcon);
}

/// Floating frosted tab bar with a springing highlight thumb.
class GlassTabBar extends StatelessWidget {
  final List<GlassTab> tabs;
  final int index;
  final ValueChanged<int> onTap;
  const GlassTabBar({super.key, required this.tabs, required this.index, required this.onTap});

  @override
  Widget build(BuildContext context) {
    final pr = context.pr;
    final bottom = MediaQuery.paddingOf(context).bottom;
    return Padding(
      padding: EdgeInsets.fromLTRB(14, 0, 14, bottom > 0 ? bottom + 6 : 24),
      child: Container(
        height: 66,
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(26),
          boxShadow: const [BoxShadow(color: Color(0x2E000000), blurRadius: 32, spreadRadius: -8, offset: Offset(0, 12))],
        ),
        child: ClipRRect(
          borderRadius: BorderRadius.circular(26),
          child: BackdropFilter(
            filter: ImageFilter.blur(sigmaX: 22, sigmaY: 22),
            child: Container(
              decoration: BoxDecoration(
                color: pr.glass,
                borderRadius: BorderRadius.circular(26),
                border: Border.all(color: pr.line),
              ),
              padding: const EdgeInsets.all(6),
              child: LayoutBuilder(builder: (context, c) {
                final w = c.maxWidth / tabs.length;
                return Stack(children: [
                  AnimatedPositioned(
                    duration: context.reduceMotion ? Duration.zero : const Duration(milliseconds: 500),
                    curve: const Cubic(.3, 1.35, .5, 1),
                    left: w * index,
                    top: 0,
                    bottom: 0,
                    width: w,
                    child: Container(decoration: BoxDecoration(color: pr.priSoft, borderRadius: BorderRadius.circular(20))),
                  ),
                  Row(children: [
                    for (var i = 0; i < tabs.length; i++)
                      Expanded(
                        child: Semantics(
                          selected: i == index,
                          button: true,
                          label: tabs[i].label,
                          excludeSemantics: true,
                          child: Pressable(
                            scale: 0.9,
                            haptic: false,
                            onTap: () {
                              if (i != index) HapticFeedback.selectionClick();
                              onTap(i);
                            },
                            child: _TabItem(tab: tabs[i], active: i == index),
                          ),
                        ),
                      ),
                  ]),
                ]);
              }),
            ),
          ),
        ),
      ),
    );
  }
}

class _TabItem extends StatelessWidget {
  final GlassTab tab;
  final bool active;
  const _TabItem({required this.tab, required this.active});
  @override
  Widget build(BuildContext context) {
    final pr = context.pr;
    final c = active ? pr.priText : pr.ink3;
    return TweenAnimationBuilder<Color?>(
      tween: ColorTween(end: c),
      duration: const Duration(milliseconds: 250),
      builder: (context, color, _) => Column(mainAxisAlignment: MainAxisAlignment.center, children: [
        Icon(active ? tab.activeIcon : tab.icon, size: 22, color: color),
        const SizedBox(height: 3),
        Text(tab.label,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: TextStyle(fontFamily: PrFonts.sans, fontSize: 11.5, fontWeight: FontWeight.w600, letterSpacing: 0.1, color: color)),
      ]),
    );
  }
}
