import 'dart:async';
import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';

/// Test proctoring helpers (SR 39), used by the assessment player for every test module.
///
///  * Paste blocking — answer fields show no cut/copy/paste toolbar ([noPasteContextMenu]) and reject a
///    single edit that inserts a large chunk at once ([PasteGuardFormatter]), which is how keyboard
///    clipboard chips and hardware Ctrl+V paste.
///  * App-switch detection — [AppSwitchWatcher] reports each time the student leaves the app and comes
///    back, with how long they were away.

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

/// Watches the app lifecycle while a test runs. Leaving the app (home, recents, another app, a call) is
/// recorded on `hidden`/`paused`; on `resumed` [onReturn] fires with the seconds spent away. `inactive`
/// alone is ignored — it also fires for the notification shade and system/permission sheets.
class AppSwitchWatcher {
  final void Function(int awaySec) onReturn;
  AppLifecycleListener? _listener;
  DateTime? _leftAt;
  bool active = false;

  AppSwitchWatcher({required this.onReturn}) {
    if (kIsWeb) return;
    _listener = AppLifecycleListener(onStateChange: (state) {
      if (!active) return;
      if (state == AppLifecycleState.hidden || state == AppLifecycleState.paused) {
        _leftAt ??= DateTime.now();
      } else if (state == AppLifecycleState.resumed && _leftAt != null) {
        final away = DateTime.now().difference(_leftAt!).inSeconds;
        _leftAt = null;
        onReturn(away);
      }
    });
  }

  void dispose() => _listener?.dispose();
}
