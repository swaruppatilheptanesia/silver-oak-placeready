import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../theme.dart';
import 'ui.dart';

/// Full-screen "stage unlocked" celebration: falling confetti behind a popping card.
/// Dismisses on tap or after ~4 seconds.
Future<void> showUnlockCelebration(
  BuildContext context, {
  required String eyebrow,
  required String title,
  required String body,
  String? scoreLine,
}) {
  HapticFeedback.mediumImpact();
  return showGeneralDialog(
    context: context,
    barrierDismissible: true,
    barrierLabel: 'Dismiss',
    barrierColor: const Color(0x8C06140C),
    transitionDuration: const Duration(milliseconds: 350),
    pageBuilder: (ctx, _, _) => _Celebration(eyebrow: eyebrow, title: title, body: body, scoreLine: scoreLine),
    transitionBuilder: (ctx, a, _, child) => FadeTransition(opacity: a, child: child),
  );
}

class _Celebration extends StatefulWidget {
  final String eyebrow, title, body;
  final String? scoreLine;
  const _Celebration({required this.eyebrow, required this.title, required this.body, this.scoreLine});
  @override
  State<_Celebration> createState() => _CelebrationState();
}

class _CelebrationState extends State<_Celebration> with TickerProviderStateMixin {
  late final AnimationController _fall = AnimationController(vsync: this, duration: const Duration(milliseconds: 3600));
  late final AnimationController _pop = AnimationController(vsync: this, duration: const Duration(milliseconds: 600));
  late final List<_Piece> _pieces;
  bool _closed = false;

  @override
  void initState() {
    super.initState();
    final rnd = math.Random();
    const colors = [Color(0xFF2FA862), Color(0xFF66D598), Color(0xFFE0A23A), Color(0xFFC9403A), Color(0xFF3A78C2), Color(0xFFFFFFFF)];
    _pieces = List.generate(70, (_) {
      return _Piece(
        x: rnd.nextDouble(),
        w: 6 + rnd.nextDouble() * 6,
        h: 10 + rnd.nextDouble() * 8,
        color: colors[rnd.nextInt(colors.length)],
        rot0: rnd.nextDouble() * math.pi,
        spin: (rnd.nextBool() ? 1 : -1) * (4 + rnd.nextDouble() * 10),
        delay: rnd.nextDouble() * 0.35,
        speed: 0.75 + rnd.nextDouble() * 0.5,
      );
    });
    _fall.forward();
    Future.delayed(const Duration(milliseconds: 150), () {
      if (mounted) _pop.forward();
    });
    Future.delayed(const Duration(seconds: 4), _close);
  }

  void _close() {
    if (_closed || !mounted) return;
    _closed = true;
    Navigator.of(context).maybePop();
  }

  @override
  void dispose() {
    _fall.dispose();
    _pop.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final pr = context.pr;
    final reduce = context.reduceMotion;
    return GestureDetector(
      behavior: HitTestBehavior.opaque,
      onTap: _close,
      child: Material(
        type: MaterialType.transparency,
        child: Stack(children: [
          if (!reduce)
            Positioned.fill(
              child: IgnorePointer(
                child: AnimatedBuilder(
                  animation: _fall,
                  builder: (_, _) => CustomPaint(painter: _ConfettiPainter(_pieces, _fall.value)),
                ),
              ),
            ),
          Center(
            child: ScaleTransition(
              scale: reduce
                  ? const AlwaysStoppedAnimation(1.0)
                  : TweenSequence([
                      TweenSequenceItem(tween: Tween(begin: 0.3, end: 1.14), weight: 60),
                      TweenSequenceItem(tween: Tween(begin: 1.14, end: 1.0), weight: 40),
                    ]).animate(CurvedAnimation(parent: _pop, curve: const Cubic(.2, .9, .25, 1))),
              child: FadeTransition(
                opacity: reduce ? const AlwaysStoppedAnimation(1.0) : _pop,
                child: Container(
                  width: 300,
                  padding: const EdgeInsets.fromLTRB(24, 30, 24, 24),
                  decoration: BoxDecoration(
                    color: pr.surface,
                    borderRadius: BorderRadius.circular(32),
                    boxShadow: const [BoxShadow(color: Color(0x59000000), blurRadius: 60, offset: Offset(0, 30))],
                  ),
                  child: Column(mainAxisSize: MainAxisSize.min, children: [
                    Container(
                      width: 84,
                      height: 84,
                      decoration: BoxDecoration(color: pr.pri, shape: BoxShape.circle),
                      child: Icon(Icons.lock_open_rounded, size: 38, color: pr.priInk),
                    ),
                    const SizedBox(height: 18),
                    Text(widget.eyebrow.toUpperCase(),
                        textAlign: TextAlign.center,
                        style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600, letterSpacing: 1.7, color: pr.priText)),
                    const SizedBox(height: 6),
                    Text(widget.title, textAlign: TextAlign.center, style: PR.serif(36, color: pr.ink)),
                    const SizedBox(height: 10),
                    Text(widget.body, textAlign: TextAlign.center, style: TextStyle(fontSize: 15, height: 1.45, color: pr.ink2)),
                    if (widget.scoreLine != null) ...[
                      const SizedBox(height: 4),
                      Text(widget.scoreLine!, style: PR.mono(15, color: pr.ink)),
                    ],
                    const SizedBox(height: 20),
                    PrimaryButton(label: 'See what’s next', onPressed: _close, height: 50),
                  ]),
                ),
              ),
            ),
          ),
        ]),
      ),
    );
  }
}

class _Piece {
  final double x, w, h, rot0, spin, delay, speed;
  final Color color;
  _Piece({
    required this.x,
    required this.w,
    required this.h,
    required this.color,
    required this.rot0,
    required this.spin,
    required this.delay,
    required this.speed,
  });
}

class _ConfettiPainter extends CustomPainter {
  final List<_Piece> pieces;
  final double t;
  _ConfettiPainter(this.pieces, this.t);

  @override
  void paint(Canvas canvas, Size size) {
    for (final p in pieces) {
      final local = ((t - p.delay) / (1 - p.delay) * p.speed).clamp(0.0, 1.0);
      if (local <= 0) continue;
      final y = -40 + (size.height + 80) * Curves.easeIn.transform(local);
      final x = p.x * size.width + math.sin(local * 6 + p.rot0) * 18;
      final paint = Paint()..color = p.color.withValues(alpha: 1 - 0.2 * local);
      canvas.save();
      canvas.translate(x, y);
      canvas.rotate(p.rot0 + p.spin * local);
      canvas.drawRRect(RRect.fromRectAndRadius(Rect.fromCenter(center: Offset.zero, width: p.w, height: p.h), const Radius.circular(2)), paint);
      canvas.restore();
    }
  }

  @override
  bool shouldRepaint(_ConfettiPainter old) => old.t != t;
}
