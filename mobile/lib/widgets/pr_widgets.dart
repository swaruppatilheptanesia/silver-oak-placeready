import 'package:flutter/material.dart';

import '../theme.dart';
import 'ui.dart';

export 'ui.dart';

// Original widget names, kept as thin wrappers over the revamp kit in `ui.dart`.

/// Readiness ring (band-coloured arc, count-up number).
class ReadinessRing extends StatelessWidget {
  final int value;
  final double size;
  final Color? color;
  final String? sub;
  const ReadinessRing({super.key, required this.value, this.size = 64, this.color, this.sub});

  @override
  Widget build(BuildContext context) => RingGauge(value: value, size: size, color: color, sub: sub);
}

/// Uppercase section label used across student screens.
class SectionLabel extends StatelessWidget {
  final String text;
  final Widget? trailing;
  const SectionLabel(this.text, {super.key, this.trailing});
  @override
  Widget build(BuildContext context) => Row(
        crossAxisAlignment: CrossAxisAlignment.center,
        children: [
          Expanded(child: Text(text.toUpperCase(), style: PR.caps(color: context.pr.ink3))),
          ?trailing,
        ],
      );
}

/// Small status/type pill.
class Pill extends StatelessWidget {
  final String text;
  final Color color;
  final Color bg;
  const Pill(this.text, {super.key, required this.color, required this.bg});
  @override
  Widget build(BuildContext context) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 3),
        decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(999)),
        child: Text(text, style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: color)),
      );

  static Pill tone(String text, Color base) => Pill(text, color: base, bg: base.withValues(alpha: 0.12));
}

/// Standard bordered card (now the revamp [PrCard]).
class PRCard extends StatelessWidget {
  final Widget child;
  final EdgeInsetsGeometry padding;
  final Color? background;
  final Color? borderColor;
  final VoidCallback? onTap;
  final double radius;
  const PRCard({
    super.key,
    required this.child,
    this.padding = const EdgeInsets.all(16),
    this.background,
    this.borderColor,
    this.onTap,
    this.radius = PR.radiusLg,
  });
  @override
  Widget build(BuildContext context) => PrCard(
        padding: padding,
        color: background,
        borderColor: borderColor,
        onTap: onTap,
        radius: radius,
        shadow: false,
        child: child,
      );
}
