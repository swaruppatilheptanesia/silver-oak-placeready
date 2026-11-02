import 'dart:async';
import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';

import 'app_switch_io.dart' if (dart.library.js_interop) 'app_switch_web.dart';

/// Test proctoring helpers (SR 39), used by the assessment player for every test module — on the phone
/// and in the web app (SR 17).
///
///  * Paste blocking — answer fields show no cut/copy/paste toolbar ([noPasteContextMenu]) and reject a
///    single edit that inserts a large chunk at once ([PasteGuardFormatter]), which is how keyboard
///    clipboard chips and hardware Ctrl+V paste. The code editor applies the same rule on its own
///    controller.
///  * App-switch detection — [AppSwitchWatcher] reports each time the student leaves the app and comes
///    back, with how long they were away. On the phone that is the app lifecycle; in the browser it is
///    the tab going hidden or the window losing focus (`app_switch_web.dart`).
///  * Browser guards — [setBrowserTestGuards] disables the browser's own context menu (right-click
///    paste) and asks for confirmation before the tab is closed while a test runs. No-op on the phone.

/// A context-menu builder that shows nothing: no cut / copy / paste / select-all toolbar.
Widget noPasteContextMenu(BuildContext context, EditableTextState state) => const SizedBox.shrink();

/// Rejects an edit that inserts more than [maxBurst] characters in one go (typing, swipe words and
/// autocorrect stay well under it) and calls [onBlocked]. Initial values (e.g. starter code) aren't edits,
/// so they're unaffected.
class PasteGuardFormatter extends TextInputFormatter {
  final VoidCallback? onBlocked;
  final int maxBurst;
  PasteGuardFormatter({this.onBlocked, this.maxBurst = 20});

  @override
  TextEditingValue formatEditUpdate(TextEditingValue oldValue, TextEditingValue newValue) {
    final inserted = newValue.text.length - oldValue.text.length;
    if (inserted > maxBurst) {
      // Defer: the callback may setState / show a snackbar, which isn't allowed mid-format.
      if (onBlocked != null) scheduleMicrotask(onBlocked!);
      return oldValue;
    }
    return newValue;
  }
}

/// Watches for the student leaving the test while it runs. Leaving is recorded once (a tab switch in
/// the browser fires both `blur` and `visibilitychange`); on return [onReturn] fires with the seconds
/// spent away. In the browser a blip under a second (clicking the address bar, a native dropdown) is
/// ignored. Nothing fires unless [active].
class AppSwitchWatcher {
  final void Function(int awaySec) onReturn;
  late final PlatformSwitchSource _source;
  DateTime? _leftAt;
  bool active = false;

  AppSwitchWatcher({required this.onReturn}) {
    _source = PlatformSwitchSource(onLeave: _leave, onReturn: _back);
  }

  void _leave() {
    if (!active) return;
    _leftAt ??= DateTime.now();
  }

  void _back() {
    if (!active || _leftAt == null) return;
    final away = DateTime.now().difference(_leftAt!);
    _leftAt = null;
    if (kIsWeb && away.inMilliseconds < 1000) return;
    onReturn(away.inSeconds);
  }

  void dispose() => _source.dispose();
}

/// Browser-only guards for the duration of a test: no native context menu (blocks right-click paste in
/// the code editor) and a "leave page?" prompt. Safe to call on the phone (does nothing).
Future<void> setBrowserTestGuards(bool on) async {
  if (!kIsWeb) return;
  try {
    if (on) {
      await BrowserContextMenu.disableContextMenu();
    } else {
      await BrowserContextMenu.enableContextMenu();
    }
  } catch (_) {
    // Older engines without the API — the editor still blocks paste itself.
  }
  setLeavePrompt(on);
}
