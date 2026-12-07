import 'package:flutter/cupertino.dart' show CupertinoPageTransitionsBuilder;
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

/// PlaceReady design tokens (from `PlaceReady Mobile Prototype.html`). One set per brightness,
/// exposed through `context.pr`. Screens read colours from here so light + dark both work.
@immutable
class PrTokens extends ThemeExtension<PrTokens> {
  final Brightness brightness;
  final Color bg, surface, surface2;
  final Color ink, ink2, ink3;
  final Color line, line2;
  final Color pri, priInk, priSoft, priText;
  final Color red, redSoft, redText;
  final Color amber, amberSoft, amberText;
  final Color blue, violet;
  final Color glass, skel, skel2, dim;
  final List<BoxShadow> shadow;

  const PrTokens({
    required this.brightness,
    required this.bg,
    required this.surface,
    required this.surface2,
    required this.ink,
    required this.ink2,
    required this.ink3,
    required this.line,
    required this.line2,
    required this.pri,
    required this.priInk,
    required this.priSoft,
    required this.priText,
    required this.red,
    required this.redSoft,
    required this.redText,
    required this.amber,
    required this.amberSoft,
    required this.amberText,
    required this.blue,
    required this.violet,
    required this.glass,
    required this.skel,
    required this.skel2,
    required this.dim,
    required this.shadow,
  });

  bool get isDark => brightness == Brightness.dark;

  /// Fixed hero green (same in both themes) and the white-on-green text it carries.
  static const heroGreen = Color(0xFF17723F);
  static const heroText = Color(0xFF17703D);

  static const light = PrTokens(
    brightness: Brightness.light,
    bg: Color(0xFFF4F7F5),
    surface: Color(0xFFFFFFFF),
    surface2: Color(0xFFEDF2EF),
    ink: Color(0xFF0F1A14),
    ink2: Color(0xFF53625A),
    ink3: Color(0xFF7F8C84),
    line: Color(0x140F1A14),
    line2: Color(0x240F1A14),
    pri: Color(0xFF1F8A4C),
    priInk: Color(0xFFFFFFFF),
    priSoft: Color(0xFFE2F2E8),
    priText: Color(0xFF17703D),
    red: Color(0xFF932222),
    redSoft: Color(0xFFF8E8E8),
    redText: Color(0xFF932222),
    amber: Color(0xFFB7791F),
    amberSoft: Color(0xFFFBF1DF),
    amberText: Color(0xFF7E5310),
    blue: Color(0xFF3A78C2),
    violet: Color(0xFF8B5CF6),
    glass: Color(0xCCFFFFFF),
    skel: Color(0xFFE4EBE6),
    skel2: Color(0xFFF4F8F5),
    dim: Color(0x610A140E),
    shadow: [
      BoxShadow(color: Color(0x0A0F1A14), blurRadius: 2, offset: Offset(0, 1)),
      BoxShadow(color: Color(0x0F0F1A14), blurRadius: 24, offset: Offset(0, 8)),
    ],
  );

  static const dark = PrTokens(
    brightness: Brightness.dark,
    bg: Color(0xFF080C0A),
    surface: Color(0xFF121915),
    surface2: Color(0xFF1A231E),
    ink: Color(0xFFEEF4F0),
    ink2: Color(0xFFA6B3AB),
    ink3: Color(0xFF76857C),
    line: Color(0x12FFFFFF),
    line2: Color(0x24FFFFFF),
    pri: Color(0xFF2FA862),
    priInk: Color(0xFF03130A),
    priSoft: Color(0x292FA862),
    priText: Color(0xFF66D598),
    red: Color(0xFFC9403A),
    redSoft: Color(0x2BC9403A),
    redText: Color(0xFFF29590),
    amber: Color(0xFFE0A23A),
    amberSoft: Color(0x26E0A23A),
    amberText: Color(0xFFF2C06C),
    blue: Color(0xFF6FA3E0),
    violet: Color(0xFFA78BFA),
    glass: Color(0xCC141C17),
    skel: Color(0xFF161E19),
    skel2: Color(0xFF212B25),
    dim: Color(0x99000000),
    shadow: [
      BoxShadow(color: Color(0x4D000000), blurRadius: 2, offset: Offset(0, 1)),
      BoxShadow(color: Color(0x47000000), blurRadius: 28, offset: Offset(0, 10)),
    ],
  );

  /// Readiness band (>=75 on track, >=58 needs work, else at risk) as tone colours.
  BandTone band(int r) => r >= 75
      ? BandTone('On track', pri, priSoft, priText)
      : (r >= 58 ? BandTone('Needs work', amber, amberSoft, amberText) : BandTone('At risk', red, redSoft, redText));

  /// Tone triple (solid, soft background, text) by name.
  BandTone tone(PrTone t) => switch (t) {
        PrTone.pri => BandTone('', pri, priSoft, priText),
        PrTone.amber => BandTone('', amber, amberSoft, amberText),
        PrTone.red => BandTone('', red, redSoft, redText),
        PrTone.neutral => BandTone('', ink3, surface2, ink2),
        PrTone.blue => BandTone('', blue, blue.withValues(alpha: isDark ? 0.18 : 0.12), blue),
      };

  @override
  PrTokens copyWith() => this;

  @override
  PrTokens lerp(ThemeExtension<PrTokens>? other, double t) {
    if (other is! PrTokens) return this;
    Color c(Color a, Color b) => Color.lerp(a, b, t)!;
    return PrTokens(
      brightness: t < 0.5 ? brightness : other.brightness,
      bg: c(bg, other.bg),
      surface: c(surface, other.surface),
      surface2: c(surface2, other.surface2),
      ink: c(ink, other.ink),
      ink2: c(ink2, other.ink2),
      ink3: c(ink3, other.ink3),
      line: c(line, other.line),
      line2: c(line2, other.line2),
      pri: c(pri, other.pri),
      priInk: c(priInk, other.priInk),
      priSoft: c(priSoft, other.priSoft),
      priText: c(priText, other.priText),
      red: c(red, other.red),
      redSoft: c(redSoft, other.redSoft),
      redText: c(redText, other.redText),
      amber: c(amber, other.amber),
      amberSoft: c(amberSoft, other.amberSoft),
      amberText: c(amberText, other.amberText),
      blue: c(blue, other.blue),
      violet: c(violet, other.violet),
      glass: c(glass, other.glass),
      skel: c(skel, other.skel),
      skel2: c(skel2, other.skel2),
      dim: c(dim, other.dim),
      shadow: BoxShadow.lerpList(shadow, other.shadow, t) ?? shadow,
    );
  }
}

enum PrTone { pri, amber, red, neutral, blue }

/// A label plus its solid / soft / text colours.
class BandTone {
  final String label;
  final Color solid, soft, text;
  const BandTone(this.label, this.solid, this.soft, this.text);
}

extension PrContext on BuildContext {
  PrTokens get pr => Theme.of(this).extension<PrTokens>() ?? PrTokens.light;

  /// True when the platform asks for reduced motion.
  bool get reduceMotion => MediaQuery.maybeDisableAnimationsOf(this) ?? false;
}

/// Legacy palette — light-theme constants kept so screens not yet migrated still compile.
/// New code reads `context.pr` instead (dark-mode aware).
class PRColors {
  static const primary = Color(0xFF1F8A4C);
  static const primaryFg = Colors.white;
  static const secondary = Color(0xFF932222);
  static const secondaryFg = Colors.white;
  static const background = Color(0xFFF4F7F5);
  static const foreground = Color(0xFF0F1A14);
  static const muted = Color(0xFF53625A);
  static const accent = Color(0xFFE2F2E8);
  static const accentFg = Color(0xFF17703D);
  static const card = Colors.white;
  static const border = Color(0x240F1A14);
  static const destructive = Color(0xFF932222);

  static const chart1 = Color(0xFF1F8A4C);
  static const chart2 = Color(0xFF932222);
  static const chart3 = Color(0xFFB7791F);
  static const chart4 = Color(0xFF3A78C2);
  static const chart5 = Color(0xFF8B5CF6);

  /// Readiness band colour: >=75 primary, >=58 amber, else red.
  static Color band(int r) => r >= 75 ? chart1 : (r >= 58 ? chart3 : chart2);
  static String bandLabel(int r) => r >= 75 ? 'On track' : (r >= 58 ? 'Needs work' : 'At risk');
}

/// Font families bundled in `assets/fonts/`.
class PrFonts {
  static const sans = 'Geist';
  static const mono = 'GeistMono';
  static const serif = 'InstrumentSerif';
}

/// Shared radii, shadows and text helpers.
class PR {
  static const radius = 16.0;
  static const radiusLg = 22.0;
  static const radiusXl = 24.0;
  static const radiusHero = 30.0;
  static List<BoxShadow> get shadowSm => PrTokens.light.shadow;
  static List<BoxShadow> get shadowMd => PrTokens.light.shadow;

  /// Instrument Serif display text (regular weight only — the face has no bold).
  /// [color] null inherits the ambient text colour (theme aware).
  static TextStyle serif(double size, {FontWeight? weight, Color? color, bool italic = false, double height = 1.04}) =>
      TextStyle(
        fontFamily: PrFonts.serif,
        fontSize: size,
        fontWeight: FontWeight.w400,
        fontStyle: italic ? FontStyle.italic : FontStyle.normal,
        color: color,
        height: height,
        letterSpacing: -0.01 * size,
      );

  /// Geist Mono numerals. [color] null inherits the ambient text colour.
  static TextStyle mono(double size, {FontWeight weight = FontWeight.w600, Color? color}) => TextStyle(
        fontFamily: PrFonts.mono,
        fontSize: size,
        fontWeight: weight,
        color: color,
        height: 1.0,
        letterSpacing: size >= 28 ? -0.04 * size : 0,
        fontFeatures: const [FontFeature.tabularFigures()],
      );

  /// Small uppercase section label (13 / 600 / .06em).
  static TextStyle caps({Color? color, double size = 13}) =>
      TextStyle(fontSize: size, fontWeight: FontWeight.w600, letterSpacing: 0.06 * size, color: color);

  static const labelCaps = TextStyle(fontSize: 12, fontWeight: FontWeight.w600, letterSpacing: 0.7, color: PRColors.muted);
}

ThemeData buildTheme(Brightness brightness) {
  final t = brightness == Brightness.dark ? PrTokens.dark : PrTokens.light;
  final scheme = ColorScheme.fromSeed(seedColor: t.pri, brightness: brightness).copyWith(
    primary: t.pri,
    onPrimary: t.priInk,
    primaryContainer: t.priSoft,
    onPrimaryContainer: t.priText,
    secondary: t.red,
    onSecondary: Colors.white,
    error: t.red,
    errorContainer: t.redSoft,
    onErrorContainer: t.redText,
    surface: t.surface,
    onSurface: t.ink,
    onSurfaceVariant: t.ink2,
    surfaceContainerLowest: t.surface,
    surfaceContainerLow: t.surface,
    surfaceContainer: t.surface,
    surfaceContainerHigh: t.surface2,
    surfaceContainerHighest: t.surface2,
    outline: t.line2,
    outlineVariant: t.line,
  );
  final base = ThemeData(useMaterial3: true, brightness: brightness, colorScheme: scheme, fontFamily: PrFonts.sans);
  final text = base.textTheme.apply(bodyColor: t.ink, displayColor: t.ink, fontFamily: PrFonts.sans);
  final pill = RoundedRectangleBorder(borderRadius: BorderRadius.circular(PR.radius));
  OutlineInputBorder border(Color c, [double w = 1]) =>
      OutlineInputBorder(borderRadius: BorderRadius.circular(PR.radius), borderSide: BorderSide(color: c, width: w));

  return base.copyWith(
    extensions: [t],
    scaffoldBackgroundColor: t.bg,
    canvasColor: t.bg,
    dividerColor: t.line,
    dividerTheme: DividerThemeData(color: t.line, thickness: 1, space: 1),
    splashFactory: InkSparkle.splashFactory,
    textTheme: text.copyWith(
      titleLarge: text.titleLarge?.copyWith(fontWeight: FontWeight.w600, letterSpacing: -0.3),
      titleMedium: text.titleMedium?.copyWith(fontWeight: FontWeight.w600),
      bodyMedium: text.bodyMedium?.copyWith(fontSize: 15, height: 1.45),
      bodySmall: text.bodySmall?.copyWith(color: t.ink2),
    ),
    appBarTheme: AppBarTheme(
      backgroundColor: t.bg,
      foregroundColor: t.ink,
      surfaceTintColor: Colors.transparent,
      elevation: 0,
      scrolledUnderElevation: 0,
      centerTitle: false,
      titleTextStyle: TextStyle(fontFamily: PrFonts.sans, fontSize: 18, fontWeight: FontWeight.w600, color: t.ink, letterSpacing: -0.2),
      systemOverlayStyle: t.isDark ? SystemUiOverlayStyle.light : SystemUiOverlayStyle.dark,
    ),
    cardTheme: CardThemeData(
      color: t.surface,
      surfaceTintColor: Colors.transparent,
      elevation: 0,
      margin: EdgeInsets.zero,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(PR.radiusLg), side: BorderSide(color: t.line)),
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: t.surface,
      contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 16),
      hintStyle: TextStyle(color: t.ink3),
      labelStyle: TextStyle(color: t.ink2),
      prefixIconColor: t.ink3,
      suffixIconColor: t.ink3,
      border: border(t.line2),
      enabledBorder: border(t.line2),
      focusedBorder: border(t.pri, 1.6),
      errorBorder: border(t.red),
      focusedErrorBorder: border(t.red, 1.6),
    ),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        minimumSize: const Size.fromHeight(52),
        backgroundColor: t.pri,
        foregroundColor: t.priInk,
        disabledBackgroundColor: t.surface2,
        disabledForegroundColor: t.ink3,
        textStyle: const TextStyle(fontFamily: PrFonts.sans, fontSize: 16, fontWeight: FontWeight.w600),
        shape: pill,
      ),
    ),
    elevatedButtonTheme: ElevatedButtonThemeData(
      style: ElevatedButton.styleFrom(
        minimumSize: const Size.fromHeight(52),
        elevation: 0,
        backgroundColor: t.surface,
        foregroundColor: t.ink,
        textStyle: const TextStyle(fontFamily: PrFonts.sans, fontSize: 16, fontWeight: FontWeight.w600),
        shape: pill,
      ),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(
        minimumSize: const Size(0, 48),
        foregroundColor: t.ink,
        side: BorderSide(color: t.line2),
        textStyle: const TextStyle(fontFamily: PrFonts.sans, fontSize: 15, fontWeight: FontWeight.w600),
        shape: pill,
      ),
    ),
    textButtonTheme: TextButtonThemeData(
      style: TextButton.styleFrom(
        foregroundColor: t.priText,
        textStyle: const TextStyle(fontFamily: PrFonts.sans, fontSize: 15, fontWeight: FontWeight.w600),
      ),
    ),
    chipTheme: base.chipTheme.copyWith(
      backgroundColor: t.surface2,
      selectedColor: t.priSoft,
      side: BorderSide.none,
      shape: const StadiumBorder(),
      labelStyle: TextStyle(fontFamily: PrFonts.sans, fontSize: 14, fontWeight: FontWeight.w600, color: t.ink2),
      secondaryLabelStyle: TextStyle(fontFamily: PrFonts.sans, fontSize: 14, fontWeight: FontWeight.w600, color: t.priText),
      checkmarkColor: t.priText,
    ),
    switchTheme: SwitchThemeData(
      thumbColor: WidgetStateProperty.resolveWith((s) => s.contains(WidgetState.selected) ? Colors.white : t.ink3),
      trackColor: WidgetStateProperty.resolveWith((s) => s.contains(WidgetState.selected) ? t.pri : t.surface2),
      trackOutlineColor: WidgetStateProperty.resolveWith((s) => s.contains(WidgetState.selected) ? t.pri : t.line2),
    ),
    progressIndicatorTheme: ProgressIndicatorThemeData(color: t.pri, linearTrackColor: t.surface2, circularTrackColor: Colors.transparent),
    snackBarTheme: SnackBarThemeData(
      behavior: SnackBarBehavior.floating,
      backgroundColor: t.isDark ? t.surface2 : t.ink,
      contentTextStyle: TextStyle(fontFamily: PrFonts.sans, fontSize: 14, color: t.isDark ? t.ink : Colors.white),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
    ),
    dialogTheme: DialogThemeData(
      backgroundColor: t.surface,
      surfaceTintColor: Colors.transparent,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(26)),
      titleTextStyle: TextStyle(fontFamily: PrFonts.sans, fontSize: 19, fontWeight: FontWeight.w600, color: t.ink),
      contentTextStyle: TextStyle(fontFamily: PrFonts.sans, fontSize: 15, height: 1.45, color: t.ink2),
    ),
    bottomSheetTheme: BottomSheetThemeData(
      backgroundColor: t.surface,
      surfaceTintColor: Colors.transparent,
      modalBarrierColor: t.dim,
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(32))),
    ),
    listTileTheme: ListTileThemeData(iconColor: t.ink2, textColor: t.ink),
    iconTheme: IconThemeData(color: t.ink2),
    pageTransitionsTheme: const PageTransitionsTheme(builders: {
      TargetPlatform.android: CupertinoPageTransitionsBuilder(),
      TargetPlatform.iOS: CupertinoPageTransitionsBuilder(),
    }),
  );
}

/// Kept for callers of the old name.
ThemeData buildPlaceReadyTheme() => buildTheme(Brightness.light);
