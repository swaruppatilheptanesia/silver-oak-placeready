# PlaceReady Mobile (Flutter)

Student app for the **PlaceReady** AI placement-readiness module. Talks to the **shared placement
backend** (`../backend`) over bearer-JWT — same auth/users/tenant as the portal. Staff use the
`../placeready-web` console, not this app.

## Run
Start the backend first (`cd ../backend && npm run dev`), then:

```bash
flutter pub get

# iOS simulator (backend on localhost):
flutter run

# Android emulator (host is 10.0.2.2, not localhost):
flutter run --dart-define=API_BASE_URL=http://10.0.2.2:3000/api

# Physical device (use your machine's LAN IP):
flutter run --dart-define=API_BASE_URL=http://192.168.x.x:3000/api
```

Sign in with a **student** account. `TENANT_SLUG` can also be passed via `--dart-define` (defaults
to `silver-oak-university`).

## Structure
- `lib/config.dart` — `API_BASE_URL` / `TENANT_SLUG` (compile-time `--dart-define`).
- `lib/core/token_store.dart` — JWT stored in the platform keychain/keystore (`flutter_secure_storage`).
- `lib/core/api_client.dart` — Dio client: bearer header + single-flight 401 refresh + retry (mirrors the web client).
- `lib/core/auth.dart` — `AuthController` (Provider/ChangeNotifier): bootstrap from stored token, login, logout.
- `lib/screens/` — `login_screen.dart`, `home_screen.dart` (Today/Drives/Progress/Profile tabs, placeholder).
- `lib/theme.dart` — PlaceReady green theme.

The real student journey (onboarding, Today, assessments, practice videos, mock interviews, readiness)
is built in **Phase 4**; the Dart API models will be generated from the backend OpenAPI (`/api-docs.json`).

## Notes
- `android:usesCleartextTraffic="true"` is set for **dev** (plain-http backend). Remove it or scope it to
  debug and use HTTPS before shipping a release build.
