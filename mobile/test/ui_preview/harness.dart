// Screen-preview harness for the UI revamp: renders real screens against fixture JSON (a fake Dio
// adapter — no backend) and writes PNGs to build/ui_preview/. Run:
//   flutter test test/ui_preview
import 'dart:convert';
import 'dart:io';
import 'dart:ui' as ui;

import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:placeready_mobile/core/auth.dart';
import 'package:placeready_mobile/core/theme_controller.dart';
import 'package:placeready_mobile/models/auth_user.dart';
import 'package:placeready_mobile/theme.dart';
import 'package:provider/provider.dart';

/// Routes a GET/POST path (without query) to a JSON body.
typedef Fixtures = Map<String, Object?>;

class FakeAdapter implements HttpClientAdapter {
  final Fixtures routes;
  FakeAdapter(this.routes);

  @override
  Future<ResponseBody> fetch(RequestOptions options, Stream<Uint8List>? requestStream, Future<void>? cancelFuture) async {
    final path = options.uri.path.replaceFirst(RegExp(r'^/api'), '');
    final key = '${options.method} $path';
    final body = routes.containsKey(key) ? routes[key] : routes[path];
    if (body == null && !routes.containsKey(key) && !routes.containsKey(path)) {
      return ResponseBody.fromString(jsonEncode({'error': {'message': 'No fixture for $key'}}), 404,
          headers: {Headers.contentTypeHeader: [Headers.jsonContentType]});
    }
    return ResponseBody.fromString(jsonEncode(body), 200, headers: {Headers.contentTypeHeader: [Headers.jsonContentType]});
  }

  @override
  void close({bool force = false}) {}
}

bool _fontsLoaded = false;

Future<void> loadPreviewFonts() async {
  if (_fontsLoaded) return;
  _fontsLoaded = true;
  Future<void> fam(String family, List<String> assets) async {
    final l = FontLoader(family);
    for (final a in assets) {
      l.addFont(rootBundle.load(a));
    }
    await l.load();
  }

  await fam('Geist', ['assets/fonts/Geist-Regular.ttf', 'assets/fonts/Geist-Medium.ttf', 'assets/fonts/Geist-SemiBold.ttf', 'assets/fonts/Geist-Bold.ttf']);
  await fam('GeistMono', ['assets/fonts/GeistMono-Regular.ttf', 'assets/fonts/GeistMono-Medium.ttf', 'assets/fonts/GeistMono-SemiBold.ttf']);
  await fam('InstrumentSerif', ['assets/fonts/InstrumentSerif-Regular.ttf', 'assets/fonts/InstrumentSerif-Italic.ttf']);
  final icons = File('/opt/homebrew/share/flutter/bin/cache/artifacts/material_fonts/MaterialIcons-Regular.otf');
  if (icons.existsSync()) {
    final l = FontLoader('MaterialIcons')..addFont(Future.value(ByteData.sublistView(icons.readAsBytesSync())));
    await l.load();
  }
}

final _shotKey = GlobalKey();

/// Pump [screen] inside the app providers/theme with [fixtures], let it load, then save a PNG.
Future<void> shoot(
  WidgetTester tester,
  String name,
  Widget Function() screen, {
  required Fixtures fixtures,
  bool dark = false,
  double height = 844,
  Future<void> Function(WidgetTester t)? act,
}) async {
  FlutterSecureStorage.setMockInitialValues({'pr_access_token': 'test'});
  await loadPreviewFonts();
  debugDisableShadows = false; // real blurred shadows (tests default to solid ones)
  tester.view.physicalSize = Size(390 * 2, height * 2);
  tester.view.devicePixelRatio = 2;
  addTearDown(tester.view.reset);

  final auth = AuthController();
  auth.user = AuthUser(id: 'u1', name: 'Aarav Mehta', email: 'aarav@socet.edu.in', role: 'student', tenantId: 't', permissions: const []);
  auth.status = AuthStatus.authenticated;
  auth.prApi.dio.httpClientAdapter = FakeAdapter(fixtures);
  auth.api.dio.httpClientAdapter = FakeAdapter(fixtures);
  final themeCtl = ThemeController();
  if (dark) await themeCtl.setDark(true);

  await tester.pumpWidget(MultiProvider(
    providers: [
      ChangeNotifierProvider.value(value: auth),
      ChangeNotifierProvider.value(value: themeCtl),
    ],
    child: RepaintBoundary(
      key: _shotKey,
      child: MaterialApp(
        debugShowCheckedModeBanner: false,
        theme: buildTheme(Brightness.light),
        darkTheme: buildTheme(Brightness.dark),
        themeMode: dark ? ThemeMode.dark : ThemeMode.light,
        home: screen(),
      ),
    ),
  ));
  // Let requests resolve and entrance animations finish (looping animations never settle).
  for (var i = 0; i < 8; i++) {
    await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 20)));
    await tester.pump(const Duration(milliseconds: 300));
  }
  if (act != null) {
    await act(tester);
    for (var i = 0; i < 8; i++) {
      await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 20)));
      await tester.pump(const Duration(milliseconds: 300));
    }
  }
  await tester.pump(const Duration(seconds: 2));

  final boundary = tester.renderObject<RenderRepaintBoundary>(find.byKey(_shotKey));
  await tester.runAsync(() async {
    final img = await boundary.toImage(pixelRatio: 1);
    final bytes = await img.toByteData(format: ui.ImageByteFormat.png);
    final out = File('build/ui_preview/${dark ? '${name}_dark' : name}.png')..createSync(recursive: true);
    out.writeAsBytesSync(bytes!.buffer.asUint8List());
  });
  debugDisableShadows = true; // restore before the binding checks its invariants
}
