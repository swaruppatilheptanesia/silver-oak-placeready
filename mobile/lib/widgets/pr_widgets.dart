import 'dart:math' as math;
import 'package:flutter/material.dart';
import '../theme.dart';

/// Conic-style readiness ring (band-coloured arc over a muted track) with a centered value.
class ReadinessRing extends StatelessWidget {
  final int value;
  final double size;
  final Color? color;
  final String? sub;
  const ReadinessRing({super.key, required this.value, this.size = 64, this.color, this.sub});

  @override
  Widget build(BuildContext context) {
    final ringColor = color ?? PRColors.band(value);
    return SizedBox(
      width: size,
      height: size,
      child: CustomPaint(
        painter: _RingPainter(value / 100, ringColor, size * 0.12),
        child: Center(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Text('$value', style: PR.mono(size * 0.28)),
              if (sub case final s?) Text(s, style: TextStyle(fontSize: size * 0.13, color: PRColors.muted)),
            ],
          ),
        ),
      ),
    );
  }
}

class _RingPainter extends CustomPainter {
  final double pct;
  final Color color;
  final double stroke;
  _RingPainter(this.pct, this.color, this.stroke);

  @override
  void paint(Canvas canvas, Size size) {
    final rect = Offset.zero & size;
    final center = rect.center;
    final radius = (size.width - stroke) / 2;
    final track = Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = stroke
      ..color = PRColors.muted.withValues(alpha: 0.25);
    final arc = Paint()
      ..style = PaintingStyle.stroke
      ..strokeCap = StrokeCap.round
      ..strokeWidth = stroke
      ..color = color;
    canvas.drawCircle(center, radius, track);
    canvas.drawArc(Rect.fromCircle(center: center, radius: radius), -math.pi / 2, 2 * math.pi * pct, false, arc);
  }

  @override
  bool shouldRepaint(_RingPainter old) => old.pct != pct || old.color != color;
}

/// Uppercase section label used across student screens.
class SectionLabel extends StatelessWidget {
  final String text;
  final Widget? trailing;
  const SectionLabel(this.text, {super.key, this.trailing});
  @override
  Widget build(BuildContext context) => Row(
        crossAxisAlignment: CrossAxisAlignment.baseline,
        textBaseline: TextBaseline.alphabetic,
        children: [
          Expanded(child: Text(text.toUpperCase(), style: PR.labelCaps)),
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
        child: Text(text, style: TextStyle(fontSize: 10.5, fontWeight: FontWeight.w700, color: color)),
      );

  static Pill tone(String text, Color base) => Pill(text, color: base, bg: base.withValues(alpha: 0.12));
}

/// Standard bordered white card.
class PRCard extends StatelessWidget {
  final Widget child;
  final EdgeInsetsGeometry padding;
  final Color? background;
  final Color? borderColor;
  final VoidCallback? onTap;
  final double radius;
  const PRCard({super.key, required this.child, this.padding = const EdgeInsets.all(16), this.background, this.borderColor, this.onTap, this.radius = PR.radiusLg});
  @override
  Widget build(BuildContext context) {
    final card = Container(
      padding: padding,
      decoration: BoxDecoration(
        color: background ?? PRColors.card,
        border: Border.all(color: borderColor ?? PRColors.border),
        borderRadius: BorderRadius.circular(radius),
      ),
      child: child,
    );
    if (onTap == null) return card;
    return InkWell(borderRadius: BorderRadius.circular(radius), onTap: onTap, child: card);
  }
}
