import 'package:flutter/material.dart';

/// PlaceReady palette (from the Claude Design prototype): green primary on a soft mint background,
/// deep-red secondary. HSL tokens translated to Flutter Colors.
class PRColors {
  static const primary = Color(0xFF1F8A4C); // ~hsl(145 63% 32%)
  static const primaryFg = Colors.white;
  static const secondary = Color(0xFF932222); // ~hsl(0 65% 35%)
  static const secondaryFg = Colors.white;
  static const background = Color(0xFFF4F8F5); // ~hsl(140 20% 97%)
  static const foreground = Color(0xFF16211A); // ~hsl(150 30% 10%)
  static const muted = Color(0xFF5A6B60);
  static const accent = Color(0xFFE4F1E9);
  static const accentFg = Color(0xFF1F5C3A);
  static const card = Colors.white;
  static const border = Color(0xFFD4DED8);
  static const destructive = Color(0xFFB4232A);

  // chart / band tokens
  static const chart1 = Color(0xFF1F8A4C); // on-track green
  static const chart2 = Color(0xFFB4232A); // at-risk red
  static const chart3 = Color(0xFFCA8A04); // needs-work amber
  static const chart4 = Color(0xFF2563A8);
  static const chart5 = Color(0xFF7C3AED);

  /// Readiness band colour: >=75 primary, >=58 amber, else red.
  static Color band(int r) => r >= 75 ? chart1 : (r >= 58 ? chart3 : chart2);
  static String bandLabel(int r) => r >= 75 ? 'On track' : (r >= 58 ? 'Needs work' : 'At risk');
}

/// Shared radii / shadows.
class PR {
  static const radius = 12.0;
  static const radiusLg = 16.0;
  static const radiusXl = 18.0;
  static List<BoxShadow> get shadowSm => [BoxShadow(color: Colors.black.withValues(alpha: 0.05), blurRadius: 8, offset: const Offset(0, 2))];
  static List<BoxShadow> get shadowMd => [BoxShadow(color: Colors.black.withValues(alpha: 0.08), blurRadius: 18, offset: const Offset(0, 6))];

  /// Serif display style (prototype uses Lora); falls back to platform serif.
  static TextStyle serif(double size, {FontWeight weight = FontWeight.w600, Color? color}) =>
      TextStyle(fontFamilyFallback: const ['Georgia', 'Times New Roman', 'serif'], fontSize: size, fontWeight: weight, color: color ?? PRColors.foreground, height: 1.2);

  /// Monospace numerals (prototype uses Space Mono).
  static TextStyle mono(double size, {FontWeight weight = FontWeight.w700, Color? color}) =>
      TextStyle(fontFamilyFallback: const ['Menlo', 'Courier New', 'monospace'], fontSize: size, fontWeight: weight, color: color ?? PRColors.foreground, height: 1.0);

  static const labelCaps = TextStyle(fontSize: 11, fontWeight: FontWeight.w700, letterSpacing: 0.6, color: PRColors.muted);
}

ThemeData buildPlaceReadyTheme() {
  final scheme = ColorScheme.fromSeed(
    seedColor: PRColors.primary,
    primary: PRColors.primary,
    secondary: PRColors.secondary,
    surface: Colors.white,
  );
  return ThemeData(
    useMaterial3: true,
    colorScheme: scheme,
    scaffoldBackgroundColor: PRColors.background,
    fontFamily: 'Roboto',
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: Colors.white,
      border: OutlineInputBorder(
        borderRadius: BorderRadius.circular(PR.radius),
        borderSide: const BorderSide(color: PRColors.border),
      ),
    ),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        minimumSize: const Size.fromHeight(48),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(PR.radius)),
      ),
    ),
  );
}
