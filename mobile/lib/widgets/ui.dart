import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../theme.dart';

// Shared building blocks of the revamped UI (prototype components). All colours come from
// `context.pr`, so every widget here works in light and dark mode.

/// Surface card: radius 22, hairline border, soft shadow. Tappable cards scale to .98 on press
/// with a light haptic.
class PrCard extends StatelessWidget {
  final Widget child;
  final EdgeInsetsGeometry padding;
  final VoidCallback? onTap;
  final Color? color;
  final Color? borderColor;
  final double radius;
  final bool shadow;
  final Clip clip;
  const PrCard({
    super.key,
    required this.child,
    this.padding = const EdgeInsets.all(16),
    this.onTap,
    this.color,
    this.borderColor,
    this.radius = PR.radiusLg,
    this.shadow = true,
    this.clip = Clip.antiAlias,
  });

  @override
  Widget build(BuildContext context) {
    final pr = context.pr;
    final box = Container(
      clipBehavior: clip,
      decoration: BoxDecoration(
        color: color ?? pr.surface,
        borderRadius: BorderRadius.circular(radius),
        border: Border.all(color: borderColor ?? pr.line),
        boxShadow: shadow ? pr.shadow : null,
      ),
      child: Padding(padding: padding, child: child),
    );
    if (onTap == null) return box;
    return Pressable(onTap: onTap!, child: box);
  }
}

/// Wraps any child with a press-scale + light haptic tap.
class Pressable extends StatefulWidget {
  final Widget child;
  final VoidCallback onTap;
  final double scale;
  final bool haptic;
  const Pressable({super.key, required this.child, required this.onTap, this.scale = 0.98, this.haptic = true});
  @override
  State<Pressable> createState() => _PressableState();
}

class _PressableState extends State<Pressable> {
  bool _down = false;
  void _set(bool v) {
    if (_down != v) setState(() => _down = v);
  }

  @override
  Widget build(BuildContext context) => GestureDetector(
        behavior: HitTestBehavior.opaque,
        onTapDown: (_) => _set(true),
        onTapCancel: () => _set(false),
        onTapUp: (_) => _set(false),
        onTap: () {
          if (widget.haptic) HapticFeedback.selectionClick();
          widget.onTap();
        },
        child: AnimatedScale(
          scale: _down ? widget.scale : 1,
          duration: const Duration(milliseconds: 180),
          curve: const Cubic(.3, .7, .4, 1),
          child: widget.child,
        ),
      );
}

/// Circular gauge with a count-up number. [value] 0–100; null shows an em dash and an empty track.
class RingGauge extends StatelessWidget {
  final int? value;
  final double size;
  final double? stroke;
  final Color? color;
  final Color? track;
  final String? sub;
  final TextStyle? numberStyle;
  final bool animate;
  /// Optional marker (0–100) drawn across the ring, e.g. a drive cut-off.
  final int? tick;
  final Color? tickColor;
  const RingGauge({
    super.key,
    required this.value,
    this.size = 56,
    this.stroke,
    this.color,
    this.track,
    this.sub,
    this.numberStyle,
    this.animate = true,
    this.tick,
    this.tickColor,
  });

  @override
  Widget build(BuildContext context) {
    final pr = context.pr;
    final v = (value ?? 0).clamp(0, 100);
    final arc = color ?? pr.band(v).solid;
    final sw = stroke ?? math.max(5.0, size * 0.1);
    final run = animate && !context.reduceMotion;
    return TweenAnimationBuilder<double>(
      tween: Tween(begin: run ? 0 : v.toDouble(), end: v.toDouble()),
      duration: run ? const Duration(milliseconds: 1200) : Duration.zero,
      curve: Curves.easeOutCubic,
      builder: (context, t, _) => SizedBox(
        width: size,
        height: size,
        child: CustomPaint(
          painter: _RingPainter(t / 100, arc, track ?? pr.surface2, sw, tick: tick, tickColor: tickColor ?? pr.ink),
          child: Center(
            child: Column(mainAxisSize: MainAxisSize.min, children: [
              Text(value == null ? '—' : '${t.round()}',
                  style: numberStyle ?? PR.mono(size * 0.3, color: pr.ink, weight: FontWeight.w600)),
              if (sub != null) ...[
                SizedBox(height: size * 0.03),
                Text(sub!, style: TextStyle(fontSize: math.max(10, size * 0.085), color: pr.ink3)),
              ],
            ]),
          ),
        ),
      ),
    );
  }
}

class _RingPainter extends CustomPainter {
  final double pct;
  final Color color, track;
  final double stroke;
  final int? tick;
  final Color? tickColor;
  _RingPainter(this.pct, this.color, this.track, this.stroke, {this.tick, this.tickColor});

  @override
  void paint(Canvas canvas, Size size) {
    final c = size.center(Offset.zero);
    final r = (math.min(size.width, size.height) - stroke) / 2;
    final base = Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = stroke
      ..color = track;
    canvas.drawCircle(c, r, base);
    if (pct > 0) {
      final arc = Paint()
        ..style = PaintingStyle.stroke
        ..strokeWidth = stroke
        ..strokeCap = StrokeCap.round
        ..color = color;
      canvas.drawArc(Rect.fromCircle(center: c, radius: r), -math.pi / 2, 2 * math.pi * pct.clamp(0, 1), false, arc);
    }
    if (tick != null) {
      final a = -math.pi / 2 + 2 * math.pi * (tick!.clamp(0, 100) / 100);
      final dir = Offset(math.cos(a), math.sin(a));
      canvas.drawLine(
        c + dir * (r - stroke * 0.95),
        c + dir * (r + stroke * 0.95),
        Paint()
          ..strokeWidth = 2.5
          ..strokeCap = StrokeCap.round
          ..color = tickColor ?? const Color(0xFF0F1A14),
      );
    }
  }

  @override
  bool shouldRepaint(_RingPainter o) => o.pct != pct || o.color != color || o.track != track || o.stroke != stroke || o.tick != tick;
}

/// One item of a [SegmentedTabs] control.
class SegItem {
  final String label;
  final int? count;
  final IconData? icon;
  const SegItem(this.label, {this.count, this.icon});
}

/// iOS-style segmented control with a springing thumb and optional mono counts.
class SegmentedTabs extends StatelessWidget {
  final List<SegItem> items;
  final int index;
  final ValueChanged<int> onChanged;
  final double height;
  const SegmentedTabs({super.key, required this.items, required this.index, required this.onChanged, this.height = 44});

  @override
  Widget build(BuildContext context) {
    final pr = context.pr;
    final n = items.length;
    return Container(
      height: height,
      padding: const EdgeInsets.all(4),
      decoration: BoxDecoration(color: pr.surface2, borderRadius: BorderRadius.circular(14)),
      child: LayoutBuilder(builder: (context, c) {
        final w = c.maxWidth / n;
        return Stack(children: [
          AnimatedPositioned(
            duration: context.reduceMotion ? Duration.zero : const Duration(milliseconds: 450),
            curve: const Cubic(.3, 1.3, .5, 1),
            left: w * index,
            top: 0,
            bottom: 0,
            width: w,
            child: Container(
              decoration: BoxDecoration(
                color: pr.isDark ? pr.surface : pr.surface,
                borderRadius: BorderRadius.circular(11),
                boxShadow: const [BoxShadow(color: Color(0x14000000), blurRadius: 8, offset: Offset(0, 2))],
              ),
            ),
          ),
          Positioned.fill(
            child: Row(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              for (var i = 0; i < n; i++)
                Expanded(
                child: Semantics(
                  selected: i == index,
                  button: true,
                  child: GestureDetector(
                    behavior: HitTestBehavior.opaque,
                    onTap: () {
                      if (i != index) HapticFeedback.selectionClick();
                      onChanged(i);
                    },
                    child: AnimatedDefaultTextStyle(
                      duration: const Duration(milliseconds: 250),
                      style: TextStyle(
                        fontFamily: PrFonts.sans,
                        fontSize: 14,
                        height: 1.2,
                        leadingDistribution: TextLeadingDistribution.even,
                        fontWeight: FontWeight.w600,
                        color: i == index ? pr.ink : pr.ink2,
                      ),
                      // Center + min width: a baseline-aligned Row pins itself to the top of a stretched parent.
                      child: Center(
                        child: Row(
                          mainAxisSize: MainAxisSize.min,
                          mainAxisAlignment: MainAxisAlignment.center,
                          crossAxisAlignment: items[i].icon == null ? CrossAxisAlignment.baseline : CrossAxisAlignment.center,
                          textBaseline: TextBaseline.alphabetic,
                          children: [
                        if (items[i].icon != null) ...[
                          Icon(items[i].icon, size: 16, color: i == index ? pr.ink : pr.ink2),
                          const SizedBox(width: 6),
                        ],
                        Flexible(child: Text(items[i].label, maxLines: 1, overflow: TextOverflow.ellipsis)),
                        if (items[i].count != null) ...[
                          const SizedBox(width: 6),
                          Opacity(
                            opacity: 0.7,
                            child: Text('${items[i].count}', style: PR.mono(12, weight: FontWeight.w500)),
                          ),
                        ],
                      ]),
                      ),
                    ),
                  ),
                ),
              ),
            ]),
          ),
        ]);
      }),
    );
  }
}

/// Prev · page / total · Next row under a paged list.
class PagerBar extends StatelessWidget {
  final int page;
  final int totalPages;
  final VoidCallback? onPrev;
  final VoidCallback? onNext;
  const PagerBar({super.key, required this.page, required this.totalPages, this.onPrev, this.onNext});

  @override
  Widget build(BuildContext context) {
    return Row(children: [
      Expanded(
        child: PrimaryButton(label: 'Prev', icon: Icons.chevron_left_rounded, variant: ButtonVariant.secondary, height: 44, onPressed: onPrev),
      ),
      Padding(
        padding: const EdgeInsets.symmetric(horizontal: 14),
        child: Text('$page / $totalPages', style: PR.mono(14, color: context.pr.ink2)),
      ),
      Expanded(
        child: PrimaryButton(label: 'Next', trailingIcon: Icons.chevron_right_rounded, variant: ButtonVariant.secondary, height: 44, onPressed: onNext),
      ),
    ]);
  }
}

/// State of one bar in [StageSegments].
enum SegState { done, current, failed, pending, locked }

/// Row of thin progress bars, one per stage. The current one gently pulses.
class StageSegments extends StatelessWidget {
  final List<SegState> states;
  final double height;
  final double gap;
  /// Use on the green hero (white bars).
  final bool onHero;
  const StageSegments({super.key, required this.states, this.height = 6, this.gap = 4, this.onHero = false});

  @override
  Widget build(BuildContext context) {
    final pr = context.pr;
    Color colorOf(SegState s) {
      if (onHero) {
        return switch (s) {
          SegState.done => Colors.white,
          SegState.current => Colors.white.withValues(alpha: 0.6),
          SegState.failed => const Color(0xFFF29590),
          _ => Colors.white.withValues(alpha: 0.22),
        };
      }
      return switch (s) {
        SegState.done => pr.pri,
        SegState.current => pr.pri.withValues(alpha: 0.45),
        SegState.failed => pr.red,
        SegState.pending => pr.amber,
        SegState.locked => pr.line2,
      };
    }

    return Row(children: [
      for (var i = 0; i < states.length; i++) ...[
        if (i > 0) SizedBox(width: gap),
        Expanded(
          child: states[i] == SegState.current && !context.reduceMotion
              ? _Blink(child: _bar(colorOf(states[i])))
              : _bar(colorOf(states[i])),
        ),
      ],
    ]);
  }

  Widget _bar(Color c) => Container(height: height, decoration: BoxDecoration(color: c, borderRadius: BorderRadius.circular(height / 2)));
}

class _Blink extends StatefulWidget {
  final Widget child;
  const _Blink({required this.child});
  @override
  State<_Blink> createState() => _BlinkState();
}

class _BlinkState extends State<_Blink> with SingleTickerProviderStateMixin {
  late final AnimationController _c = AnimationController(vsync: this, duration: const Duration(milliseconds: 1600))..repeat(reverse: true);
  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) =>
      FadeTransition(opacity: Tween(begin: 1.0, end: 0.45).animate(CurvedAnimation(parent: _c, curve: Curves.easeInOut)), child: widget.child);
}

/// Pulsing dot (live indicator). Red by default.
class PulseDot extends StatefulWidget {
  final Color? color;
  final double size;
  const PulseDot({super.key, this.color, this.size = 7});
  @override
  State<PulseDot> createState() => _PulseDotState();
}

class _PulseDotState extends State<PulseDot> with SingleTickerProviderStateMixin {
  late final AnimationController _c = AnimationController(vsync: this, duration: const Duration(milliseconds: 1800));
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
    final c = widget.color ?? context.pr.red;
    return AnimatedBuilder(
      animation: _c,
      builder: (context, _) {
        final t = _c.value;
        final spread = t < 0.7 ? (t / 0.7) * widget.size * 1.2 : 0.0;
        final a = t < 0.7 ? 0.5 * (1 - t / 0.7) : 0.0;
        return Container(
          width: widget.size,
          height: widget.size,
          decoration: BoxDecoration(
            color: c,
            shape: BoxShape.circle,
            boxShadow: [BoxShadow(color: c.withValues(alpha: a), spreadRadius: spread)],
          ),
        );
      },
    );
  }
}

/// Rounded status pill. [live] adds a pulsing red dot.
class StatusChip extends StatelessWidget {
  final String text;
  final PrTone tone;
  final bool live;
  final IconData? icon;
  final bool dense;
  const StatusChip(this.text, {super.key, this.tone = PrTone.neutral, this.live = false, this.icon, this.dense = false});

  @override
  Widget build(BuildContext context) {
    final t = context.pr.tone(tone);
    return Container(
      padding: EdgeInsets.symmetric(horizontal: dense ? 8 : 10, vertical: dense ? 2 : 4),
      decoration: BoxDecoration(color: t.soft, borderRadius: BorderRadius.circular(99)),
      child: Row(mainAxisSize: MainAxisSize.min, children: [
        if (live) ...[const PulseDot(size: 6), const SizedBox(width: 5)],
        if (icon != null) ...[Icon(icon, size: 13, color: t.text), const SizedBox(width: 4)],
        Text(text, style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: t.text, height: 1.2)),
      ]),
    );
  }
}

/// Small uppercase section header with optional trailing text/action.
class SectionHeader extends StatelessWidget {
  final String title;
  final String? trailing;
  final Widget? action;
  final EdgeInsetsGeometry padding;
  const SectionHeader(this.title, {super.key, this.trailing, this.action, this.padding = const EdgeInsets.fromLTRB(20, 26, 20, 10)});

  @override
  Widget build(BuildContext context) {
    final pr = context.pr;
    return Padding(
      padding: padding,
      child: Row(crossAxisAlignment: CrossAxisAlignment.center, children: [
        Expanded(child: Text(title.toUpperCase(), style: PR.caps(color: pr.ink3))),
        if (trailing != null) Text(trailing!, style: TextStyle(fontSize: 13, color: pr.ink3)),
        ?action,
      ]),
    );
  }
}

/// Rounded square icon holder (soft tinted background).
class IconBadge extends StatelessWidget {
  final IconData icon;
  final PrTone tone;
  final double size;
  final Color? background;
  final Color? foreground;
  const IconBadge(this.icon, {super.key, this.tone = PrTone.neutral, this.size = 40, this.background, this.foreground});

  @override
  Widget build(BuildContext context) {
    final t = context.pr.tone(tone);
    return Container(
      width: size,
      height: size,
      decoration: BoxDecoration(color: background ?? t.soft, borderRadius: BorderRadius.circular(size * 0.3)),
      child: Icon(icon, size: size * 0.48, color: foreground ?? (tone == PrTone.neutral ? context.pr.ink2 : t.text)),
    );
  }
}

/// Grouped list (one card, hairline separators between rows).
class ListGroup extends StatelessWidget {
  final List<Widget> children;
  final EdgeInsetsGeometry margin;
  const ListGroup({super.key, required this.children, this.margin = const EdgeInsets.symmetric(horizontal: 16)});

  @override
  Widget build(BuildContext context) {
    final pr = context.pr;
    return Container(
      margin: margin,
      clipBehavior: Clip.antiAlias,
      decoration: BoxDecoration(color: pr.surface, borderRadius: BorderRadius.circular(PR.radiusLg), border: Border.all(color: pr.line)),
      child: Column(children: [
        for (var i = 0; i < children.length; i++) ...[
          if (i > 0) Divider(height: 1, thickness: 1, color: pr.line),
          children[i],
        ],
      ]),
    );
  }
}

/// A row for [ListGroup]: icon badge, title/subtitle, trailing widget or chevron.
class ListRow extends StatelessWidget {
  final IconData? icon;
  final Widget? leading;
  final String title;
  final String? subtitle;
  final Widget? trailing;
  final VoidCallback? onTap;
  final bool chevron;
  final Color? titleColor;
  const ListRow({
    super.key,
    this.icon,
    this.leading,
    required this.title,
    this.subtitle,
    this.trailing,
    this.onTap,
    this.chevron = true,
    this.titleColor,
  });

  @override
  Widget build(BuildContext context) {
    final pr = context.pr;
    return Material(
      color: Colors.transparent,
      child: InkWell(
        onTap: onTap == null
            ? null
            : () {
                HapticFeedback.selectionClick();
                onTap!();
              },
        highlightColor: pr.surface2,
        splashColor: Colors.transparent,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
          child: Row(children: [
            if (leading != null) ...[leading!, const SizedBox(width: 14)] else if (icon != null) ...[
              IconBadge(icon!, size: 40),
              const SizedBox(width: 14),
            ],
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(title, style: TextStyle(fontSize: 15, fontWeight: FontWeight.w600, color: titleColor ?? pr.ink)),
                if (subtitle != null && subtitle!.isNotEmpty) ...[
                  const SizedBox(height: 2),
                  Text(subtitle!, style: TextStyle(fontSize: 13, color: pr.ink2, height: 1.35)),
                ],
              ]),
            ),
            if (trailing != null) ...[const SizedBox(width: 10), trailing!],
            if (trailing == null && chevron && onTap != null) Icon(Icons.chevron_right_rounded, size: 20, color: pr.ink3),
          ]),
        ),
      ),
    );
  }
}

/// Shimmering placeholder block.
class Skeleton extends StatefulWidget {
  final double? width;
  final double height;
  final double radius;
  const Skeleton({super.key, this.width, this.height = 16, this.radius = 12});
  @override
  State<Skeleton> createState() => _SkeletonState();
}

class _SkeletonState extends State<Skeleton> with SingleTickerProviderStateMixin {
  late final AnimationController _c = AnimationController(vsync: this, duration: const Duration(milliseconds: 1200))..repeat();
  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final pr = context.pr;
    return AnimatedBuilder(
      animation: _c,
      builder: (context, _) {
        final x = context.reduceMotion ? 0.0 : _c.value * 2 - 1;
        return Container(
          width: widget.width,
          height: widget.height,
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(widget.radius),
            gradient: LinearGradient(
              begin: Alignment(-1.5 + x, 0),
              end: Alignment(1.5 + x, 0),
              colors: [pr.skel, pr.skel2, pr.skel],
            ),
          ),
        );
      },
    );
  }
}

/// A column of card-shaped skeletons for list loading states.
class SkeletonList extends StatelessWidget {
  final int count;
  final double height;
  final EdgeInsetsGeometry padding;
  const SkeletonList({super.key, this.count = 3, this.height = 150, this.padding = const EdgeInsets.all(16)});
  @override
  Widget build(BuildContext context) => Padding(
        padding: padding,
        child: Column(children: [
          for (var i = 0; i < count; i++) ...[
            if (i > 0) const SizedBox(height: 12),
            Skeleton(height: height, radius: PR.radiusXl),
          ],
        ]),
      );
}

/// Friendly empty / error state: floating icon with ripple rings, title, body and an action.
class EmptyState extends StatefulWidget {
  final IconData icon;
  final String title;
  final String? body;
  final String? actionLabel;
  final VoidCallback? onAction;
  final PrTone tone;
  const EmptyState({
    super.key,
    required this.icon,
    required this.title,
    this.body,
    this.actionLabel,
    this.onAction,
    this.tone = PrTone.pri,
  });
  @override
  State<EmptyState> createState() => _EmptyStateState();
}

class _EmptyStateState extends State<EmptyState> with SingleTickerProviderStateMixin {
  late final AnimationController _c = AnimationController(vsync: this, duration: const Duration(milliseconds: 3000));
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
    final pr = context.pr;
    final t = pr.tone(widget.tone);
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 28, vertical: 24),
      child: Column(mainAxisSize: MainAxisSize.min, children: [
        SizedBox(
          width: 150,
          height: 150,
          child: AnimatedBuilder(
            animation: _c,
            builder: (context, _) {
              Widget ring(double phase) {
                final v = (_c.value + phase) % 1.0;
                return Opacity(
                  opacity: (v < 0.12 ? v / 0.12 * 0.7 : 0.7 * (1 - (v - 0.12) / 0.88)).clamp(0, 1),
                  child: Transform.scale(
                    scale: 0.6 + 1.0 * v,
                    child: Container(
                      width: 80,
                      height: 80,
                      decoration: BoxDecoration(shape: BoxShape.circle, border: Border.all(color: t.solid, width: 1.5)),
                    ),
                  ),
                );
              }

              final float = math.sin(_c.value * 2 * math.pi) * 6;
              return Stack(alignment: Alignment.center, children: [
                if (!context.reduceMotion) ...[ring(0), ring(0.5)],
                Transform.translate(
                  offset: Offset(0, float),
                  child: Container(
                    width: 76,
                    height: 76,
                    decoration: BoxDecoration(color: t.soft, borderRadius: BorderRadius.circular(26)),
                    child: Icon(widget.icon, size: 34, color: t.text),
                  ),
                ),
              ]);
            },
          ),
        ),
        const SizedBox(height: 8),
        Text(widget.title, textAlign: TextAlign.center, style: PR.serif(28, color: pr.ink)),
        if (widget.body != null) ...[
          const SizedBox(height: 8),
          Text(widget.body!, textAlign: TextAlign.center, style: TextStyle(fontSize: 15, height: 1.45, color: pr.ink2)),
        ],
        if (widget.actionLabel != null && widget.onAction != null) ...[
          const SizedBox(height: 18),
          PrimaryButton(label: widget.actionLabel!, onPressed: widget.onAction, expand: false, variant: ButtonVariant.secondary),
        ],
      ]),
    );
  }
}

enum ButtonVariant { primary, secondary, ghost, danger, white }

/// 52px button, radius 16. [loading] swaps the label for a spinner.
class PrimaryButton extends StatelessWidget {
  final String label;
  final VoidCallback? onPressed;
  final IconData? icon;
  final IconData? trailingIcon;
  final bool loading;
  final bool expand;
  final ButtonVariant variant;
  final double height;
  const PrimaryButton({
    super.key,
    required this.label,
    required this.onPressed,
    this.icon,
    this.trailingIcon,
    this.loading = false,
    this.expand = true,
    this.variant = ButtonVariant.primary,
    this.height = 52,
  });

  @override
  Widget build(BuildContext context) {
    final pr = context.pr;
    final (bg, fg, border) = switch (variant) {
      ButtonVariant.primary => (pr.pri, pr.priInk, null),
      ButtonVariant.secondary => (pr.surface2, pr.ink, null),
      ButtonVariant.ghost => (Colors.transparent, pr.ink, pr.line2),
      ButtonVariant.danger => (pr.redSoft, pr.redText, null),
      ButtonVariant.white => (Colors.white, PrTokens.heroText, null),
    };
    final disabled = onPressed == null || loading;
    final content = loading
        ? SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2.5, color: fg))
        : Row(mainAxisSize: MainAxisSize.min, children: [
            if (icon != null) ...[Icon(icon, size: 20, color: fg), const SizedBox(width: 8)],
            Flexible(
              child: Text(label,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(fontFamily: PrFonts.sans, fontSize: 16, fontWeight: FontWeight.w600, color: fg)),
            ),
            if (trailingIcon != null) ...[const SizedBox(width: 8), Icon(trailingIcon, size: 20, color: fg)],
          ]);
    final btn = AnimatedOpacity(
      duration: const Duration(milliseconds: 150),
      opacity: disabled && !loading ? 0.5 : 1,
      child: Container(
        height: height,
        width: expand ? double.infinity : null,
        padding: const EdgeInsets.symmetric(horizontal: 22),
        alignment: Alignment.center,
        decoration: BoxDecoration(
          color: bg,
          borderRadius: BorderRadius.circular(PR.radius),
          border: border == null ? null : Border.all(color: border),
          boxShadow: variant == ButtonVariant.primary && !disabled
              ? [BoxShadow(color: pr.pri.withValues(alpha: 0.45), blurRadius: 24, spreadRadius: -10, offset: const Offset(0, 12))]
              : null,
        ),
        child: content,
      ),
    );
    return Semantics(
      button: true,
      enabled: !disabled,
      label: label,
      excludeSemantics: true,
      child: disabled ? btn : Pressable(onTap: onPressed!, scale: 0.97, child: btn),
    );
  }
}

/// Round 42px header button (bell / back / close).
class CircleIconButton extends StatelessWidget {
  final IconData icon;
  final VoidCallback onTap;
  final bool badge;
  final String? tooltip;
  final double size;
  const CircleIconButton({super.key, required this.icon, required this.onTap, this.badge = false, this.tooltip, this.size = 42});

  @override
  Widget build(BuildContext context) {
    final pr = context.pr;
    final b = Container(
      width: size,
      height: size,
      decoration: BoxDecoration(shape: BoxShape.circle, color: pr.surface, border: Border.all(color: pr.line)),
      child: Stack(alignment: Alignment.center, children: [
        Icon(icon, size: 20, color: pr.ink),
        if (badge)
          Positioned(
            top: 9,
            right: 10,
            child: Container(
              width: 9,
              height: 9,
              decoration: BoxDecoration(color: pr.red, shape: BoxShape.circle, border: Border.all(color: pr.surface, width: 2)),
            ),
          ),
      ]),
    );
    return Tooltip(message: tooltip ?? '', child: Pressable(onTap: onTap, scale: 0.9, child: b));
  }
}

/// Gradient initials avatar.
class InitialsAvatar extends StatelessWidget {
  final String name;
  final double size;
  final VoidCallback? onTap;
  const InitialsAvatar({super.key, required this.name, this.size = 42, this.onTap});

  static String initialsOf(String name) {
    final parts = name.trim().split(RegExp(r'\s+')).where((p) => p.isNotEmpty).toList();
    if (parts.isEmpty) return '?';
    if (parts.length == 1) return parts.first.substring(0, 1).toUpperCase();
    return (parts.first[0] + parts.last[0]).toUpperCase();
  }

  @override
  Widget build(BuildContext context) {
    final a = Container(
      width: size,
      height: size,
      alignment: Alignment.center,
      decoration: const BoxDecoration(
        shape: BoxShape.circle,
        gradient: LinearGradient(begin: Alignment.topLeft, end: Alignment.bottomRight, colors: [Color(0xFF2FA862), Color(0xFF0E5A31)]),
      ),
      child: Text(initialsOf(name), style: TextStyle(color: Colors.white, fontSize: size * 0.33, fontWeight: FontWeight.w600)),
    );
    return onTap == null ? a : Pressable(onTap: onTap!, scale: 0.9, child: a);
  }
}

/// Opens a prototype-style bottom sheet: radius 32 top, grab handle, dimmed backdrop.
Future<T?> showPrSheet<T>(
  BuildContext context, {
  required WidgetBuilder builder,
  bool scrollControlled = true,
  double maxHeightFactor = 0.9,
}) {
  final pr = context.pr;
  return showModalBottomSheet<T>(
    context: context,
    isScrollControlled: scrollControlled,
    useSafeArea: true,
    backgroundColor: pr.surface,
    barrierColor: pr.dim,
    constraints: BoxConstraints(maxHeight: MediaQuery.sizeOf(context).height * maxHeightFactor),
    shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(32))),
    builder: (ctx) => Column(mainAxisSize: MainAxisSize.min, children: [
      const SizedBox(height: 10),
      Container(width: 38, height: 5, decoration: BoxDecoration(color: ctx.pr.line2, borderRadius: BorderRadius.circular(3))),
      Flexible(child: builder(ctx)),
    ]),
  );
}

/// Horizontal score bar (label, mono value, filled track).
class ScoreBar extends StatelessWidget {
  final String label;
  final int? value;
  final int max;
  final Color? color;
  final String? valueText;
  const ScoreBar({super.key, required this.label, required this.value, this.max = 100, this.color, this.valueText});

  @override
  Widget build(BuildContext context) {
    final pr = context.pr;
    final pct = value == null || max == 0 ? 0.0 : (value! / max).clamp(0.0, 1.0);
    final c = color ?? pr.band(value == null ? 0 : (pct * 100).round()).solid;
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Row(children: [
        Expanded(child: Text(label, style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600, color: pr.ink))),
        Text(valueText ?? (value == null ? '—' : '$value'), style: PR.mono(14, color: pr.ink, weight: FontWeight.w500)),
      ]),
      const SizedBox(height: 8),
      ClipRRect(
        borderRadius: BorderRadius.circular(4),
        child: Stack(children: [
          Container(height: 8, color: pr.surface2),
          TweenAnimationBuilder<double>(
            tween: Tween(begin: context.reduceMotion ? pct : 0, end: pct),
            duration: const Duration(milliseconds: 900),
            curve: Curves.easeOutCubic,
            builder: (_, v, _) => FractionallySizedBox(widthFactor: v, child: Container(height: 8, color: c)),
          ),
        ]),
      ),
    ]);
  }
}

/// Fades + slides a child up on first build (prototype `prUp`). [delay] staggers lists.
class FadeUp extends StatelessWidget {
  final Widget child;
  final Duration delay;
  const FadeUp({super.key, required this.child, this.delay = Duration.zero});

  @override
  Widget build(BuildContext context) {
    if (context.reduceMotion) return child;
    final total = delay + const Duration(milliseconds: 500);
    final start = delay.inMilliseconds / total.inMilliseconds;
    return TweenAnimationBuilder<double>(
      tween: Tween(begin: 0, end: 1),
      duration: total,
      builder: (context, t, c) {
        final v = Curves.easeOutCubic.transform(((t - start) / (1 - start)).clamp(0, 1));
        return Opacity(opacity: v, child: Transform.translate(offset: Offset(0, 12 * (1 - v)), child: c));
      },
      child: child,
    );
  }
}

/// Uppercase small label for inline use.
class CapsLabel extends StatelessWidget {
  final String text;
  final Color? color;
  final double size;
  const CapsLabel(this.text, {super.key, this.color, this.size = 12});
  @override
  Widget build(BuildContext context) =>
      Text(text.toUpperCase(), style: PR.caps(color: color ?? context.pr.ink3, size: size));
}
