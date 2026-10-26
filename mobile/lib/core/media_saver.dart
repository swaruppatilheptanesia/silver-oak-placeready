import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:gal/gal.dart';

/// Saves the student's own mock-interview recordings to the phone gallery (SR 35), in a "PlaceReady"
/// album, so they can re-watch answers offline. On by default; the student can switch it off in
/// Settings. Not available on web (no gallery) — callers just skip it there.
class MediaSaver {
  static const album = 'PlaceReady';
  static const _prefKey = 'pr_save_mock_to_gallery';
  static const _storage = FlutterSecureStorage();

  /// Gallery saving is possible on this platform (Android / iOS).
  static bool get supported => !kIsWeb;

  static Future<bool> isEnabled() async {
    if (!supported) return false;
    try {
      return (await _storage.read(key: _prefKey)) != 'off';
    } catch (_) {
      return true;
    }
  }

  static Future<void> setEnabled(bool on) => _storage.write(key: _prefKey, value: on ? 'on' : 'off');

  /// Save one recorded video file. Asks for gallery access on first use. Returns null on success,
  /// else a short reason. Never throws — a failed save must never block the upload.
  static Future<String?> saveVideo(String path) async {
    if (!supported || path.isEmpty) return 'unsupported';
    try {
      if (!await Gal.hasAccess(toAlbum: true)) {
        final granted = await Gal.requestAccess(toAlbum: true);
        if (!granted) return 'Gallery access was not allowed';
      }
      await Gal.putVideo(path, album: album);
      return null;
    } on GalException catch (e) {
      return e.type.message;
    } catch (_) {
      return 'Could not save to the gallery';
    }
  }
}
