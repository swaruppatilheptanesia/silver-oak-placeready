/// App configuration.
///
/// The API base URL is compile-time configurable:
///   flutter run --dart-define=API_BASE_URL=http://192.168.1.20:4100/api
///
/// Defaults suit the iOS simulator (localhost). For the Android emulator, the host
/// machine is reachable at 10.0.2.2, so pass --dart-define=API_BASE_URL=http://10.0.2.2:4100/api.
/// On a physical device, use the machine's LAN IP.
///
/// Auth (login/refresh/me/logout + student self-signup) now runs against the PlaceReady backend,
/// so this defaults to the PlaceReady origin (:4100) — the same origin as [prBaseUrl].
class AppConfig {
  static const String apiBaseUrl = String.fromEnvironment(
    'API_BASE_URL',
    defaultValue: 'http://localhost:4100/api',
  );

  /// PlaceReady service base URL (the standalone /pr/* backend). Auth also runs here now, so this
  /// shares the origin with [apiBaseUrl]; PlaceReady drives/assessments/videos live under /pr/*.
  ///   flutter run --dart-define=PR_BASE_URL=http://10.0.2.2:4100/api
  static const String prBaseUrl = String.fromEnvironment(
    'PR_BASE_URL',
    defaultValue: 'http://localhost:4100/api',
  );

  /// Optional tenant slug sent on login (backend defaults to silver-oak-university).
  static const String tenantSlug = String.fromEnvironment(
    'TENANT_SLUG',
    defaultValue: 'silver-oak-university',
  );
}
