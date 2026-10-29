import 'package:flutter/widgets.dart';

/// Mobile/desktop source of "left the app" / "came back" signals (SR 39): the app lifecycle.
/// `hidden`/`paused` = left (home, recents, another app, a call); `resumed` = back. `inactive` alone
/// is ignored — it also fires for the notification shade and system/permission sheets.
class PlatformSwitchSource {
  final VoidCallback onLeave;
  final VoidCallback onReturn;
  late final AppLifecycleListener _listener;

  PlatformSwitchSource({required this.onLeave, required this.onReturn}) {
    _listener = AppLifecycleListener(onStateChange: (state) {
      if (state == AppLifecycleState.hidden || state == AppLifecycleState.paused) {
        onLeave();
      } else if (state == AppLifecycleState.resumed) {
        onReturn();
      }
    });
  }

  void dispose() => _listener.dispose();
}

/// Browser-only (no-op here): warn before the tab is closed while a test runs.
void setLeavePrompt(bool on) {}
