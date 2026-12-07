import 'package:flutter/material.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

/// Light / dark appearance chosen in Profile → Appearance. Persisted on the device.
class ThemeController extends ChangeNotifier {
  static const _prefKey = 'pr_theme_mode';
  static const _storage = FlutterSecureStorage();

  ThemeMode _mode = ThemeMode.light;
  ThemeMode get mode => _mode;
  bool get isDark => _mode == ThemeMode.dark;

  Future<void> load() async {
    try {
      final v = await _storage.read(key: _prefKey);
      final next = v == 'dark' ? ThemeMode.dark : ThemeMode.light;
      if (next != _mode) {
        _mode = next;
        notifyListeners();
      }
    } catch (_) {
      // Storage unavailable — stay on light.
    }
  }

  Future<void> setDark(bool dark) async {
    final next = dark ? ThemeMode.dark : ThemeMode.light;
    if (next == _mode) return;
    _mode = next;
    notifyListeners();
    try {
      await _storage.write(key: _prefKey, value: dark ? 'dark' : 'light');
    } catch (_) {}
  }
}
