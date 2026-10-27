import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import 'core/auth.dart';
import 'core/push_service.dart';
import 'screens/home_screen.dart';
import 'screens/login_screen.dart';
import 'theme.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  // Push (Batch J) — a no-op until the Firebase config files are added to the build.
  await PushService.instance.init();
  runApp(const PlaceReadyApp());
}

class PlaceReadyApp extends StatelessWidget {
  const PlaceReadyApp({super.key});

  @override
  Widget build(BuildContext context) {
    return ChangeNotifierProvider(
      create: (_) => AuthController()..bootstrap(),
      child: MaterialApp(
        title: 'PlaceReady',
        debugShowCheckedModeBanner: false,
        theme: buildPlaceReadyTheme(),
        home: const _AuthGate(),
      ),
    );
  }
}

/// Routes on auth state: splash while unknown, login when signed out, home when signed in.
class _AuthGate extends StatelessWidget {
  const _AuthGate();

  @override
  Widget build(BuildContext context) {
    final status = context.watch<AuthController>().status;
    switch (status) {
      case AuthStatus.unknown:
        return const Scaffold(body: Center(child: CircularProgressIndicator()));
      case AuthStatus.authenticated:
        return const HomeScreen();
      case AuthStatus.unauthenticated:
        return const LoginScreen();
    }
  }
}
