import 'package:flutter/foundation.dart' show defaultTargetPlatform, kIsWeb, TargetPlatform;

/// Where this build runs, as the PlaceReady backend expects it (`platform` on attempt start — SR 17:
/// coding tests may only be started from the web app). No `dart:io`, so it compiles for web too.
String get clientPlatform {
  if (kIsWeb) return 'web';
  return defaultTargetPlatform == TargetPlatform.iOS ? 'ios' : 'android';
}
