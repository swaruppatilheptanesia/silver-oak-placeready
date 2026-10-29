import 'dart:js_interop';

import 'package:flutter/widgets.dart' show VoidCallback;
import 'package:web/web.dart' as web;

/// Web source of "left the test" / "came back" signals (SR 39 parity for the web player, SR 17):
/// the tab going hidden (`visibilitychange`) or the window losing focus (`blur` — alt-tab, another
/// window on top) counts as leaving; `visible` / `focus` is coming back. The watcher that consumes
/// these keeps a single "left at" timestamp, so a tab switch (which fires both) counts once.
class PlatformSwitchSource {
  final VoidCallback onLeave;
  final VoidCallback onReturn;
  late final JSFunction _onVisibility;
  late final JSFunction _onBlur;
  late final JSFunction _onFocus;

  PlatformSwitchSource({required this.onLeave, required this.onReturn}) {
    _onVisibility = ((web.Event _) {
      if (web.document.visibilityState == 'hidden') {
        onLeave();
      } else {
        onReturn();
      }
    }).toJS;
    _onBlur = ((web.Event _) => onLeave()).toJS;
    _onFocus = ((web.Event _) => onReturn()).toJS;
    web.document.addEventListener('visibilitychange', _onVisibility);
    web.window.addEventListener('blur', _onBlur);
    web.window.addEventListener('focus', _onFocus);
  }

  void dispose() {
    web.document.removeEventListener('visibilitychange', _onVisibility);
    web.window.removeEventListener('blur', _onBlur);
    web.window.removeEventListener('focus', _onFocus);
  }
}

JSFunction? _beforeUnload;

/// Ask the browser to confirm before the tab is closed / reloaded while a test runs (an accidental
/// close would burn the attempt). The browser shows its own generic dialog.
void setLeavePrompt(bool on) {
  if (on && _beforeUnload == null) {
    _beforeUnload = ((web.BeforeUnloadEvent e) {
      e.preventDefault();
      e.returnValue = '';
    }).toJS;
    web.window.addEventListener('beforeunload', _beforeUnload);
  } else if (!on && _beforeUnload != null) {
    web.window.removeEventListener('beforeunload', _beforeUnload);
    _beforeUnload = null;
  }
}
