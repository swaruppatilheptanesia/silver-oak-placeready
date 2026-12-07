import 'dart:math' as math;

import 'package:flutter/material.dart';

import '../theme.dart';

/// One soft radial blob of a [MeshBackground].
class MeshBlob {
  final double size;
  final double? left, top, right, bottom;
  final Color color;
  /// Drift (px) at the middle of the loop, like the prototype's prMesh / prMesh2.
  final Offset drift;
  final double grow;
  final Duration period;
  const MeshBlob({
    required this.size,
    required this.color,
    this.left,
    this.top,
    this.right,
    this.bottom,
    this.drift = const Offset(30, -24),
    this.grow = 0.18,
    this.period = const Duration(seconds: 9),
  });
}

/// Solid background with slowly drifting radial-gradient blobs (the green "mesh" hero look).
class MeshBackground extends StatefulWidget {
  final Color color;
  final List<MeshBlob> blobs;
  final Widget? child;
  final BorderRadius? borderRadius;
  const MeshBackground({super.key, required this.color, required this.blobs, this.child, this.borderRadius});

  /// Hero card mesh (Today "Next up", onboarding cards).
  static const heroBlobs = [
    MeshBlob(size: 340, right: -120, top: -160, color: Color(0xF24CC47E)),
    MeshBlob(size: 280, left: -110, bottom: -170, color: Color(0x99932222), drift: Offset(-36, 26), grow: 0.22, period: Duration(seconds: 11)),
  ];

  /// Full-screen splash / login mesh.
  static const splashBlobs = [
    MeshBlob(size: 460, left: -160, top: -120, color: Color(0xFF2FB86A), period: Duration(seconds: 7)),
    MeshBlob(size: 420, right: -180, bottom: -120, color: Color(0xB3932222), drift: Offset(-36, 26), grow: 0.22),
  ];

  @override
  State<MeshBackground> createState() => _MeshBackgroundState();
}

class _MeshBackgroundState extends State<MeshBackground> with SingleTickerProviderStateMixin {
  // One long clock; each blob derives its own phase from its period.
  late final AnimationController _c = AnimationController(vsync: this, duration: const Duration(seconds: 60));

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (context.reduceMotion) {
      _c.stop();
    } else if (!_c.isAnimating) {
      _c.repeat();
    }
  }

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return ClipRRect(
      borderRadius: widget.borderRadius ?? BorderRadius.zero,
      child: ColoredBox(
        color: widget.color,
        child: Stack(children: [
          for (final b in widget.blobs)
            Positioned(
              left: b.left,
              top: b.top,
              right: b.right,
              bottom: b.bottom,
              width: b.size,
              height: b.size,
              child: AnimatedBuilder(
                animation: _c,
                builder: (context, child) {
                  final secs = _c.value * 60;
                  final p = (secs % (b.period.inMilliseconds / 1000)) / (b.period.inMilliseconds / 1000);
                  final k = (1 - math.cos(p * 2 * math.pi)) / 2; // 0 → 1 → 0, eased
                  return Transform.translate(
                    offset: b.drift * k,
                    child: Transform.scale(scale: 1 + b.grow * k, child: child),
                  );
                },
                child: DecoratedBox(
                  decoration: BoxDecoration(
                    shape: BoxShape.circle,
                    gradient: RadialGradient(colors: [b.color, b.color.withValues(alpha: 0)], stops: const [0, 0.68]),
                  ),
                ),
              ),
            ),
          // Non-positioned: the content decides the size (expands when there is none).
          widget.child ?? const SizedBox.expand(),
        ]),
      ),
    );
  }
}

/// Expanding outline rings (splash, empty states, voice orb).
class RippleRings extends StatefulWidget {
  final double size;
  final Color color;
  final int count;
  final Duration period;
  final double maxScale;
  const RippleRings({
    super.key,
    required this.size,
    required this.color,
    this.count = 3,
    this.period = const Duration(milliseconds: 2600),
    this.maxScale = 2.1,
  });
  @override
  State<RippleRings> createState() => _RippleRingsState();
}

class _RippleRingsState extends State<RippleRings> with SingleTickerProviderStateMixin {
  late final AnimationController _c = AnimationController(vsync: this, duration: widget.period);
  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (context.reduceMotion) {
      _c.stop();
    } else if (!_c.isAnimating) {
      _c.repeat();
    }
  }

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    if (context.reduceMotion) return SizedBox(width: widget.size, height: widget.size);
    return AnimatedBuilder(
      animation: _c,
      builder: (context, _) => Stack(alignment: Alignment.center, clipBehavior: Clip.none, children: [
        for (var i = 0; i < widget.count; i++)
          Builder(builder: (_) {
            final v = (_c.value + i / widget.count) % 1.0;
            final op = v < 0.12 ? v / 0.12 * 0.7 : 0.7 * (1 - (v - 0.12) / 0.88);
            return Opacity(
              opacity: op.clamp(0.0, 1.0),
              child: Transform.scale(
                scale: 0.6 + (widget.maxScale - 0.6) * v,
                child: Container(
                  width: widget.size,
                  height: widget.size,
                  decoration: BoxDecoration(shape: BoxShape.circle, border: Border.all(color: widget.color, width: 1.5)),
                ),
              ),
            );
          }),
      ]),
    );
  }
}

/// White rounded tile with the serif "P" mark.
class BrandMark extends StatelessWidget {
  final double size;
  const BrandMark({super.key, this.size = 52});
  @override
  Widget build(BuildContext context) => Container(
        width: size,
        height: size,
        alignment: Alignment.center,
        decoration: BoxDecoration(
          color: Colors.white,
          borderRadius: BorderRadius.circular(size * 0.31),
          boxShadow: size > 80 ? const [BoxShadow(color: Color(0x59000000), blurRadius: 60, offset: Offset(0, 30), spreadRadius: -10)] : null,
        ),
        child: Padding(
          padding: EdgeInsets.only(top: size * 0.08),
          child: Text('P', style: TextStyle(fontFamily: PrFonts.serif, fontSize: size * 0.69, height: 1, color: const Color(0xFF1F8A4C))),
        ),
      );
}
