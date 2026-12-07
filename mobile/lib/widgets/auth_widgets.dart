import 'package:flutter/material.dart';

import '../theme.dart';

/// Deep-green branded header used by Login and Signup: drifting mesh glows, concentric rings,
/// the "P" tile, a serif headline and a short line. The form sheet overlaps its bottom edge.
class AuthHero extends StatefulWidget {
  final InlineSpan headline;
  final String subtitle;
  final double height;
  final Widget? leading;
  const AuthHero({super.key, required this.headline, required this.subtitle, this.height = 380, this.leading});

  @override
  State<AuthHero> createState() => _AuthHeroState();
}

class _AuthHeroState extends State<AuthHero> with SingleTickerProviderStateMixin {
  late final AnimationController _c = AnimationController(vsync: this, duration: const Duration(seconds: 8));

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final reduced = MediaQuery.maybeDisableAnimationsOf(context) ?? false;
    if (reduced) {
      _c.stop();
    } else if (!_c.isAnimating) {
      _c.repeat(reverse: true);
    }
  }

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final top = MediaQuery.paddingOf(context).top;
    return ClipRect(
      child: Stack(children: [
        const Positioned.fill(child: ColoredBox(color: Color(0xFF0E5A31))),
        Positioned.fill(
          child: AnimatedBuilder(
            animation: _c,
            builder: (_, _) {
              final t = Curves.easeInOut.transform(_c.value);
              return Stack(clipBehavior: Clip.none, children: [
                Positioned(right: -140 + 24 * t, top: -120 + 18 * t, child: const _Glow(size: 380, color: Color(0xFF3CC57A), alpha: 1)),
                Positioned(left: -150 + 20 * (1 - t), bottom: -160 + 16 * t, child: const _Glow(size: 340, color: Color(0xFF932222), alpha: 0.65)),
              ]);
            },
          ),
        ),
        Positioned(
          right: -70,
          top: top + 120,
          child: IgnorePointer(child: CustomPaint(size: const Size(260, 260), painter: _RingsPainter())),
        ),
        // Sizes the hero: at least [height], taller if the text needs it; content sits at the bottom.
        Container(
          constraints: BoxConstraints(minHeight: widget.height + top),
          alignment: Alignment.bottomLeft,
          padding: EdgeInsets.fromLTRB(28, top + 72, 28, 46),
          child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
            Container(
              width: 52,
              height: 52,
              alignment: Alignment.center,
              decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(16)),
              child: Padding(padding: const EdgeInsets.only(top: 4), child: Text('P', style: PR.serif(36, color: const Color(0xFF1F8A4C), height: 1))),
            ),
            const SizedBox(height: 22),
            Text.rich(widget.headline, style: PR.serif(48, color: Colors.white, height: 0.98)),
            const SizedBox(height: 12),
            ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 300),
              child: Text(widget.subtitle, style: const TextStyle(fontSize: 16, height: 1.45, color: Color(0xD1FFFFFF))),
            ),
          ]),
        ),
        if (widget.leading != null) Positioned(left: 28, right: 28, top: top + 18, height: 42, child: widget.leading!),
      ]),
    );
  }
}

class _Glow extends StatelessWidget {
  final double size;
  final Color color;
  final double alpha;
  const _Glow({required this.size, required this.color, required this.alpha});
  @override
  Widget build(BuildContext context) => Container(
        width: size,
        height: size,
        decoration: BoxDecoration(
          shape: BoxShape.circle,
          gradient: RadialGradient(colors: [color.withValues(alpha: alpha), color.withValues(alpha: 0)], stops: const [0, 0.66]),
        ),
      );
}

class _RingsPainter extends CustomPainter {
  @override
  void paint(Canvas canvas, Size size) {
    final p = Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = 1.2
      ..color = Colors.white.withValues(alpha: 0.18);
    final c = size.center(Offset.zero);
    for (final r in [120.0, 90.0, 60.0]) {
      canvas.drawCircle(c, r, p);
    }
  }

  @override
  bool shouldRepaint(covariant CustomPainter oldDelegate) => false;
}

/// The rounded sheet that overlaps the hero and holds the form.
class AuthSheet extends StatelessWidget {
  final List<Widget> children;
  const AuthSheet({super.key, required this.children});

  @override
  Widget build(BuildContext context) {
    final pr = context.pr;
    return Transform.translate(
      offset: const Offset(0, -34),
      child: Container(
        decoration: BoxDecoration(color: pr.bg, borderRadius: const BorderRadius.vertical(top: Radius.circular(34))),
        padding: EdgeInsets.fromLTRB(24, 30, 24, 8 + MediaQuery.paddingOf(context).bottom),
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 440),
            child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: children),
          ),
        ),
      ),
    );
  }
}

/// Label above a 54px field with a leading icon.
class AuthField extends StatelessWidget {
  final String label;
  final Widget? labelTrailing;
  final TextEditingController controller;
  final IconData icon;
  final bool obscure;
  final Widget? suffix;
  final TextInputType? keyboardType;
  final TextCapitalization capitalization;
  final ValueChanged<String>? onSubmitted;
  final String? hint;
  final TextInputAction? action;
  final Iterable<String>? autofill;
  const AuthField({
    super.key,
    required this.label,
    required this.controller,
    required this.icon,
    this.labelTrailing,
    this.obscure = false,
    this.suffix,
    this.keyboardType,
    this.capitalization = TextCapitalization.none,
    this.onSubmitted,
    this.hint,
    this.action,
    this.autofill,
  });

  @override
  Widget build(BuildContext context) {
    final pr = context.pr;
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Row(children: [
        Expanded(child: Text(label, style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: pr.ink2))),
        ?labelTrailing,
      ]),
      const SizedBox(height: 8),
      TextField(
        controller: controller,
        obscureText: obscure,
        autocorrect: false,
        enableSuggestions: !obscure,
        keyboardType: keyboardType,
        textCapitalization: capitalization,
        textInputAction: action,
        autofillHints: autofill,
        onSubmitted: onSubmitted,
        style: TextStyle(fontSize: 16, color: pr.ink),
        decoration: InputDecoration(
          hintText: hint,
          prefixIcon: Icon(icon, size: 20, color: pr.ink3),
          suffixIcon: suffix,
        ),
      ),
    ]);
  }
}

/// Inline error banner in the red tone.
class AuthErrorBox extends StatelessWidget {
  final String message;
  const AuthErrorBox(this.message, {super.key});

  @override
  Widget build(BuildContext context) {
    final pr = context.pr;
    return Semantics(
      liveRegion: true,
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
        decoration: BoxDecoration(color: pr.redSoft, borderRadius: BorderRadius.circular(PR.radius)),
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Icon(Icons.error_outline_rounded, size: 18, color: pr.redText),
          const SizedBox(width: 10),
          Expanded(child: Text(message, style: TextStyle(fontSize: 14, color: pr.redText, fontWeight: FontWeight.w500, height: 1.4))),
        ]),
      ),
    );
  }
}
