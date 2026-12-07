import 'package:flutter/material.dart';

import '../theme.dart';
import '../widgets/mesh.dart';

/// Branded splash shown while the saved session is restored.
class SplashScreen extends StatelessWidget {
  const SplashScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final reduce = context.reduceMotion;
    return Scaffold(
      backgroundColor: const Color(0xFF0C4E2A),
      body: MeshBackground(
        color: const Color(0xFF0C4E2A),
        blobs: MeshBackground.splashBlobs,
        child: Stack(alignment: Alignment.center, children: [
          const Align(alignment: Alignment(0, -0.12), child: RippleRings(size: 180, color: Color(0x59FFFFFF))),
          Align(
            alignment: const Alignment(0, -0.1),
            child: Column(mainAxisSize: MainAxisSize.min, children: [
              _Appear(
                reduce: reduce,
                duration: const Duration(milliseconds: 1000),
                curve: const Cubic(.2, .9, .2, 1),
                scaleFrom: 0.55,
                child: const BrandMark(size: 104),
              ),
              const SizedBox(height: 26),
              _Appear(
                reduce: reduce,
                delay: const Duration(milliseconds: 550),
                duration: const Duration(milliseconds: 700),
                slide: 12,
                child: const Text('PlaceReady',
                    style: TextStyle(fontSize: 30, fontWeight: FontWeight.w600, letterSpacing: -0.75, color: Colors.white)),
              ),
              const SizedBox(height: 6),
              _Appear(
                reduce: reduce,
                delay: const Duration(milliseconds: 750),
                duration: const Duration(milliseconds: 700),
                slide: 12,
                child: const Text('SilverOak University', style: TextStyle(fontSize: 15, color: Color(0xC7FFFFFF))),
              ),
            ]),
          ),
          Positioned(
            bottom: 72,
            child: ClipRRect(
              borderRadius: BorderRadius.circular(2),
              child: SizedBox(
                width: 120,
                height: 3,
                child: TweenAnimationBuilder<double>(
                  tween: Tween(begin: reduce ? 1 : 0, end: 1),
                  duration: const Duration(milliseconds: 2500),
                  curve: const Cubic(.4, 0, .2, 1),
                  builder: (_, v, _) => LinearProgressIndicator(value: v, backgroundColor: const Color(0x2EFFFFFF), color: Colors.white),
                ),
              ),
            ),
          ),
        ]),
      ),
    );
  }
}

/// Delayed fade + scale/slide entrance.
class _Appear extends StatelessWidget {
  final Widget child;
  final Duration delay;
  final Duration duration;
  final Curve curve;
  final double scaleFrom;
  final double slide;
  final bool reduce;
  const _Appear({
    required this.child,
    required this.reduce,
    this.delay = Duration.zero,
    this.duration = const Duration(milliseconds: 600),
    this.curve = Curves.easeOutCubic,
    this.scaleFrom = 1,
    this.slide = 0,
  });

  @override
  Widget build(BuildContext context) {
    if (reduce) return child;
    final total = delay + duration;
    final start = delay.inMilliseconds / total.inMilliseconds;
    return TweenAnimationBuilder<double>(
      tween: Tween(begin: 0, end: 1),
      duration: total,
      builder: (context, t, c) {
        final raw = ((t - start) / (1 - start)).clamp(0.0, 1.0);
        final v = curve.transform(raw);
        return Opacity(
          opacity: raw.clamp(0.0, 1.0),
          child: Transform.translate(
            offset: Offset(0, slide * (1 - v)),
            child: Transform.scale(scale: scaleFrom + (1 - scaleFrom) * v, child: c),
          ),
        );
      },
      child: child,
    );
  }
}
