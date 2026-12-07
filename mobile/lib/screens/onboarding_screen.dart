import 'dart:math' as math;

import 'package:flutter/material.dart';

import '../mock/fixtures.dart';
import '../theme.dart';
import '../widgets/ui.dart';

/// First-time onboarding: 3 value slides → privacy choices → baseline intro → 2-question diagnostic → done.
/// Reached from Profile → Replay onboarding.
class OnboardingScreen extends StatefulWidget {
  const OnboardingScreen({super.key});
  @override
  State<OnboardingScreen> createState() => _OnboardingScreenState();
}

enum _Step { slides, consent, diagIntro, diag, done }

class _OnboardingScreenState extends State<OnboardingScreen> with SingleTickerProviderStateMixin {
  _Step _step = _Step.slides;
  final _pages = PageController();
  int _slide = 0;
  int _diagIdx = 0;
  bool _minor = false;
  final _consent = <int, bool>{for (int i = 0; i < mockConsentItems.length; i++) i: mockConsentItems[i].defaultOn};
  final _diagAnswers = <int, int>{};
  late final AnimationController _loop = AnimationController(vsync: this, duration: const Duration(milliseconds: 3200));

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final reduced = MediaQuery.maybeDisableAnimationsOf(context) ?? false;
    if (reduced) {
      _loop.value = 0.5;
      _loop.stop();
    } else if (!_loop.isAnimating) {
      _loop.repeat();
    }
  }

  @override
  void dispose() {
    _pages.dispose();
    _loop.dispose();
    super.dispose();
  }

  void _go(_Step s) => setState(() => _step = s);

  void _nextSlide() {
    if (_slide < 2) {
      _pages.nextPage(duration: const Duration(milliseconds: 600), curve: const Cubic(0.65, 0, 0.2, 1));
    } else {
      _go(_Step.consent);
    }
  }

  @override
  Widget build(BuildContext context) {
    final pr = context.pr;
    return Scaffold(
      backgroundColor: pr.bg,
      body: SafeArea(
        child: AnimatedSwitcher(
          duration: const Duration(milliseconds: 300),
          child: KeyedSubtree(
            key: ValueKey(_step),
            child: switch (_step) {
              _Step.slides => _slides(),
              _Step.consent => _padded(_consentStep()),
              _Step.diagIntro => _padded(_diagIntro()),
              _Step.diag => _padded(_diagStep()),
              _Step.done => _padded(_done()),
            },
          ),
        ),
      ),
    );
  }

  Widget _padded(Widget child) => Padding(padding: const EdgeInsets.fromLTRB(20, 22, 20, 20), child: child);

  Widget _cta(String label, VoidCallback onTap, {bool expand = true}) =>
      PrimaryButton(label: label, trailingIcon: Icons.arrow_forward_rounded, height: 56, expand: expand, onPressed: onTap);

  // ---------------------------------------------------------------- value slides

  Widget _slides() {
    final pr = context.pr;
    final slides = [
      (_nextUpArt(), 'Always know what’s ', 'next', 'Today shows the one round that moves you forward — no hunting through lists.'),
      (_ringArt(), 'Your score, ', 'decoded', 'See what your readiness is made of, and exactly how far you are from each cut-off.'),
      (_orbArt(), 'Practice without ', 'pressure', 'Unlimited practice tests and mock interviews. Practice never touches your official readiness.'),
    ];
    return Column(children: [
      Padding(
        padding: const EdgeInsets.fromLTRB(20, 10, 20, 0),
        child: Align(
          alignment: Alignment.centerRight,
          child: TextButton(
            onPressed: () => _go(_Step.consent),
            style: TextButton.styleFrom(backgroundColor: pr.surface2, foregroundColor: pr.ink2, shape: const StadiumBorder(), padding: const EdgeInsets.symmetric(horizontal: 16)),
            child: const Text('Skip', style: TextStyle(fontSize: 14, fontWeight: FontWeight.w500)),
          ),
        ),
      ),
      Expanded(
        child: PageView(
          controller: _pages,
          onPageChanged: (i) => setState(() => _slide = i),
          children: [
            for (final s in slides)
              LayoutBuilder(
                builder: (context, c) => SingleChildScrollView(
                  padding: const EdgeInsets.symmetric(horizontal: 28),
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    SizedBox(height: math.min(380, math.max(260, c.maxHeight - 220)), child: Center(child: s.$1)),
                    const SizedBox(height: 8),
                    Text.rich(
                      TextSpan(children: [
                        TextSpan(text: s.$2),
                        TextSpan(text: s.$3, style: PR.serif(40, color: pr.priText, italic: true, height: 1.02)),
                        const TextSpan(text: '.'),
                      ]),
                      style: PR.serif(40, color: pr.ink, height: 1.02),
                    ),
                    const SizedBox(height: 12),
                    Text(s.$4, style: TextStyle(fontSize: 16, color: pr.ink2, height: 1.5)),
                  ]),
                ),
              ),
          ],
        ),
      ),
      Padding(
        padding: const EdgeInsets.fromLTRB(24, 12, 24, 20),
        child: Row(children: [
          Semantics(
            label: 'Slide ${_slide + 1} of 3',
            child: Row(children: [
              for (var i = 0; i < 3; i++)
                AnimatedContainer(
                  duration: const Duration(milliseconds: 450),
                  curve: Curves.easeOutBack,
                  margin: const EdgeInsets.only(right: 6),
                  height: 7,
                  width: i == _slide ? 24 : 7,
                  decoration: BoxDecoration(color: i == _slide ? pr.pri : pr.line2, borderRadius: BorderRadius.circular(4)),
                ),
            ]),
          ),
          const Spacer(),
          _cta(_slide < 2 ? 'Next' : 'Get started', _nextSlide, expand: false),
        ]),
      ),
    ]);
  }

  double get _wave => math.sin(_loop.value * 2 * math.pi);

  Widget _nextUpArt() {
    final pr = context.pr;
    return SizedBox(
      width: 300,
      height: 260,
      child: Stack(alignment: Alignment.center, clipBehavior: Clip.none, children: [
        Transform.translate(
          offset: const Offset(-14, -58),
          child: Transform.rotate(angle: -8 * math.pi / 180, child: _ghostCard(250, 140, pr.surface2, false)),
        ),
        Transform.translate(
          offset: const Offset(-4, -28),
          child: Transform.rotate(angle: -4 * math.pi / 180, child: _ghostCard(262, 146, pr.surface, true)),
        ),
        AnimatedBuilder(
          animation: _loop,
          builder: (_, child) => Transform.translate(offset: Offset(0, 40 + 6 * _wave), child: child),
          child: Container(
            width: 276,
            clipBehavior: Clip.antiAlias,
            padding: const EdgeInsets.all(20),
            decoration: BoxDecoration(
              color: const Color(0xFF17723F),
              borderRadius: BorderRadius.circular(26),
              boxShadow: const [BoxShadow(color: Color(0x9917723F), blurRadius: 50, offset: Offset(0, 26), spreadRadius: -16)],
            ),
            child: Stack(clipBehavior: Clip.none, children: [
              Positioned(
                right: -110,
                top: -130,
                child: Container(
                  width: 220,
                  height: 220,
                  decoration: const BoxDecoration(
                    shape: BoxShape.circle,
                    gradient: RadialGradient(colors: [Color(0xE64CC47E), Color(0x004CC47E)], stops: [0, 0.68]),
                  ),
                ),
              ),
              Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text('NEXT UP', style: PR.caps(color: const Color(0xD9FFFFFF), size: 11)),
                const SizedBox(height: 6),
                Text('Technical round', style: PR.serif(30, color: Colors.white, height: 1.05)),
                const SizedBox(height: 14),
                Row(children: [
                  for (final a in [1.0, 0.6, 0.22, 0.22]) ...[
                    Expanded(child: Container(height: 5, decoration: BoxDecoration(color: Colors.white.withValues(alpha: a), borderRadius: BorderRadius.circular(3)))),
                    const SizedBox(width: 4),
                  ],
                ]),
              ]),
            ]),
          ),
        ),
      ]),
    );
  }

  Widget _ghostCard(double w, double h, Color c, bool shadow) {
    final pr = context.pr;
    return Container(
      width: w,
      height: h,
      decoration: BoxDecoration(color: c, borderRadius: BorderRadius.circular(26), border: Border.all(color: pr.line), boxShadow: shadow ? pr.shadow : null),
    );
  }

  Widget _ringArt() {
    final pr = context.pr;
    Widget chip(String label, String v, Color color, double phase) => AnimatedBuilder(
          animation: _loop,
          builder: (_, child) => Transform.translate(offset: Offset(0, 6 * math.sin((_loop.value + phase) * 2 * math.pi)), child: child),
          child: Container(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
            decoration: BoxDecoration(color: pr.surface, borderRadius: BorderRadius.circular(14), border: Border.all(color: pr.line), boxShadow: pr.shadow),
            child: Text.rich(TextSpan(children: [
              TextSpan(text: '$label '),
              TextSpan(text: v, style: PR.mono(13, color: color)),
            ]), style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: pr.ink)),
          ),
        );
    return SizedBox(
      width: 320,
      height: 260,
      child: Stack(alignment: Alignment.center, children: [
        CustomPaint(
          size: const Size(240, 240),
          painter: _DonutPainter(track: pr.surface2, arcs: [(150, pr.pri, 0), (110, pr.blue, 160), (96, pr.violet, 280), (66, pr.amber, 386)]),
        ),
        Column(mainAxisSize: MainAxisSize.min, children: [
          Text('68', style: PR.mono(54, weight: FontWeight.w500, color: pr.ink)),
          Text('readiness', style: TextStyle(fontSize: 13, color: pr.ink3)),
        ]),
        Positioned(left: 4, top: 40, child: chip('Aptitude', '78', pr.priText, 0)),
        Positioned(right: 0, bottom: 44, child: chip('Technical', '61', pr.blue, 0.3)),
      ]),
    );
  }

  Widget _orbArt() {
    final pr = context.pr;
    return AnimatedBuilder(
      animation: _loop,
      builder: (_, _) {
        final t = _loop.value;
        Widget ring(double phase) {
          final p = (t + phase) % 1;
          return Opacity(
            opacity: (1 - p) * 0.7,
            child: Container(
              width: 200 * (1 + 0.4 * p),
              height: 200 * (1 + 0.4 * p),
              decoration: BoxDecoration(shape: BoxShape.circle, border: Border.all(color: pr.pri, width: 1.5)),
            ),
          );
        }

        final scale = 1 + 0.04 * _wave;
        const heights = [34.0, 52.0, 40.0, 58.0, 30.0];
        return SizedBox(
          width: 300,
          height: 300,
          child: Stack(alignment: Alignment.center, children: [
            ring(0),
            ring(0.5),
            Transform.scale(
              scale: scale,
              child: Container(
                width: 170,
                height: 170,
                decoration: const BoxDecoration(
                  shape: BoxShape.circle,
                  gradient: RadialGradient(center: Alignment(-0.3, -0.4), colors: [Color(0xFF7BE3A8), Color(0xFF1F8A4C), Color(0xFF0C4E2A)], stops: [0, 0.55, 1]),
                  boxShadow: [BoxShadow(color: Color(0xB31F8A4C), blurRadius: 60, offset: Offset(0, 30), spreadRadius: -18)],
                ),
                child: Row(mainAxisAlignment: MainAxisAlignment.center, children: [
                  for (var i = 0; i < heights.length; i++)
                    Container(
                      margin: const EdgeInsets.symmetric(horizontal: 2),
                      width: 5,
                      height: heights[i] * (0.55 + 0.45 * (0.5 + 0.5 * math.sin((t * (3 + i * 0.4) + i * 0.37) * 2 * math.pi))),
                      decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(3)),
                    ),
                ]),
              ),
            ),
          ]),
        );
      },
    );
  }

  // ---------------------------------------------------------------- consent

  Widget _consentStep() {
    final pr = context.pr;
    final amber = pr.tone(PrTone.amber);
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Text('Your privacy choices', style: PR.serif(36, color: pr.ink, height: 1.05)),
      const SizedBox(height: 8),
      Text('Core consent is required. The rest is yours to control — change it any time in Profile.', style: TextStyle(fontSize: 15, color: pr.ink2, height: 1.5)),
      const SizedBox(height: 16),
      Expanded(
        child: ListView(padding: EdgeInsets.zero, children: [
          Container(
            padding: const EdgeInsets.all(16),
            decoration: BoxDecoration(color: pr.priSoft, borderRadius: BorderRadius.circular(PR.radiusLg)),
            child: Row(children: [
              Icon(Icons.verified_user_outlined, size: 22, color: pr.priText),
              const SizedBox(width: 12),
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text('Core platform consent', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w600, color: pr.ink)),
                  const SizedBox(height: 2),
                  Text('Required to use PlaceReady', style: TextStyle(fontSize: 13, color: pr.ink2)),
                ]),
              ),
              const StatusChip('Required', tone: PrTone.pri, dense: true),
            ]),
          ),
          const SizedBox(height: 12),
          Container(
            clipBehavior: Clip.antiAlias,
            decoration: BoxDecoration(color: pr.surface, borderRadius: BorderRadius.circular(PR.radiusLg), border: Border.all(color: pr.line)),
            child: Column(children: [
              for (int i = 0; i < mockConsentItems.length; i++) ...[
                if (i > 0) Divider(height: 1, thickness: 1, color: pr.line),
                _consentRow(i),
              ],
            ]),
          ),
          const SizedBox(height: 14),
          Align(
            alignment: Alignment.centerLeft,
            child: Pressable(
              onTap: () => setState(() => _minor = !_minor),
              child: Container(
                padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
                decoration: BoxDecoration(color: pr.surface2, borderRadius: BorderRadius.circular(999)),
                child: Text('Demo: toggle "under-18" state', style: TextStyle(fontSize: 13, fontWeight: FontWeight.w500, color: pr.priText)),
              ),
            ),
          ),
          if (_minor) ...[
            const SizedBox(height: 12),
            Container(
              padding: const EdgeInsets.all(14),
              decoration: BoxDecoration(color: amber.soft, borderRadius: BorderRadius.circular(PR.radius)),
              child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Icon(Icons.lock_outline_rounded, size: 18, color: amber.text),
                const SizedBox(width: 10),
                Expanded(
                  child: Text.rich(
                    const TextSpan(children: [
                      TextSpan(text: 'Parental consent pending. ', style: TextStyle(fontWeight: FontWeight.w700)),
                      TextSpan(text: 'Voice & AI stages are locked. You can browse training and view drives until a guardian approves.'),
                    ]),
                    style: TextStyle(fontSize: 14, color: amber.text, height: 1.45),
                  ),
                ),
              ]),
            ),
          ],
        ]),
      ),
      const SizedBox(height: 12),
      _cta('Continue', () => _go(_Step.diagIntro)),
    ]);
  }

  Widget _consentRow(int i) {
    final pr = context.pr;
    final c = mockConsentItems[i];
    final on = _consent[i] ?? false;
    return InkWell(
      onTap: () => setState(() => _consent[i] = !on),
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
        child: Row(children: [
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(c.label, style: TextStyle(fontSize: 15, fontWeight: FontWeight.w600, color: pr.ink)),
              const SizedBox(height: 3),
              Text(c.desc, style: TextStyle(fontSize: 13, color: pr.ink2, height: 1.4)),
            ]),
          ),
          const SizedBox(width: 12),
          Switch(value: on, onChanged: (v) => setState(() => _consent[i] = v)),
        ]),
      ),
    );
  }

  // ---------------------------------------------------------------- baseline

  Widget _centered({required Widget art, required String title, required String body, required Widget cta}) {
    final pr = context.pr;
    return Column(children: [
      Expanded(
        child: Center(
          child: SingleChildScrollView(
            child: Column(mainAxisSize: MainAxisSize.min, children: [
              art,
              const SizedBox(height: 20),
              Text(title, textAlign: TextAlign.center, style: PR.serif(36, color: pr.ink, height: 1.05)),
              const SizedBox(height: 10),
              Text(body, textAlign: TextAlign.center, style: TextStyle(fontSize: 15, color: pr.ink2, height: 1.5)),
            ]),
          ),
        ),
      ),
      cta,
    ]);
  }

  Widget _diagIntro() => _centered(
        art: const IconBadge(Icons.auto_awesome_rounded, tone: PrTone.pri, size: 72),
        title: "Let's see where you're starting",
        body: 'A 2-question baseline so we can personalise your plan. No pressure — it just calibrates difficulty.',
        cta: _cta('Start baseline', () => setState(() {
              _step = _Step.diag;
              _diagIdx = 0;
            })),
      );

  Widget _diagStep() {
    final pr = context.pr;
    final q = mockDiagQuestions[_diagIdx];
    final last = _diagIdx == mockDiagQuestions.length - 1;
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Row(children: [
        for (var i = 0; i < mockDiagQuestions.length; i++) ...[
          if (i > 0) const SizedBox(width: 5),
          Expanded(child: Container(height: 5, decoration: BoxDecoration(color: i <= _diagIdx ? pr.pri : pr.surface2, borderRadius: BorderRadius.circular(3)))),
        ],
      ]),
      const SizedBox(height: 14),
      Text('Baseline · ${_diagIdx + 1} / ${mockDiagQuestions.length}'.toUpperCase(), style: PR.caps(color: pr.ink3, size: 12)),
      const SizedBox(height: 10),
      Text(q.question, style: TextStyle(fontSize: 22, fontWeight: FontWeight.w500, color: pr.ink, height: 1.35)),
      const SizedBox(height: 18),
      Expanded(
        child: ListView(padding: EdgeInsets.zero, children: [
          for (int i = 0; i < q.options.length; i++) ...[_diagOption(i, q.options[i]), const SizedBox(height: 10)],
        ]),
      ),
      const SizedBox(height: 10),
      _cta(last ? 'Finish' : 'Next question', () {
        if (last) {
          _go(_Step.done);
        } else {
          setState(() => _diagIdx++);
        }
      }),
    ]);
  }

  Widget _diagOption(int i, String label) {
    final pr = context.pr;
    final sel = _diagAnswers[_diagIdx] == i;
    return Pressable(
      onTap: () => setState(() => _diagAnswers[_diagIdx] = i),
      child: AnimatedContainer(
        duration: const Duration(milliseconds: 180),
        constraints: const BoxConstraints(minHeight: 60),
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
        decoration: BoxDecoration(
          color: sel ? pr.priSoft : pr.surface,
          border: Border.all(color: sel ? pr.pri : pr.line, width: sel ? 1.5 : 1),
          borderRadius: BorderRadius.circular(18),
        ),
        child: Row(children: [
          Container(
            width: 32,
            height: 32,
            alignment: Alignment.center,
            decoration: BoxDecoration(color: sel ? pr.pri : pr.surface2, borderRadius: BorderRadius.circular(10)),
            child: Text(String.fromCharCode(65 + i), style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600, color: sel ? pr.priInk : pr.ink2)),
          ),
          const SizedBox(width: 12),
          Expanded(child: Text(label, style: TextStyle(fontSize: 16, color: pr.ink))),
          if (sel) Icon(Icons.check_circle_rounded, size: 20, color: pr.pri),
        ]),
      ),
    );
  }

  Widget _done() => _centered(
        art: Container(
          width: 88,
          height: 88,
          decoration: BoxDecoration(shape: BoxShape.circle, color: context.pr.pri),
          child: Icon(Icons.check_rounded, size: 42, color: context.pr.priInk),
        ),
        title: "You're all set",
        body: "Profile created and consent recorded. Let's look at what to do today.",
        cta: _cta('Go to Today', () => Navigator.pop(context)),
      );
}

/// Segmented readiness donut for the second value slide (arcs given as dash length + offset on a 629 circumference).
class _DonutPainter extends CustomPainter {
  final Color track;
  final List<(double, Color, double)> arcs;
  _DonutPainter({required this.track, required this.arcs});

  @override
  void paint(Canvas canvas, Size size) {
    const r = 100.0, sw = 22.0, circ = 2 * math.pi * r;
    final c = size.center(Offset.zero);
    final rect = Rect.fromCircle(center: c, radius: r);
    canvas.drawCircle(c, r, Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = sw
      ..color = track);
    for (final (len, color, off) in arcs) {
      canvas.drawArc(rect, -math.pi / 2 + off / circ * 2 * math.pi, len / circ * 2 * math.pi, false, Paint()
        ..style = PaintingStyle.stroke
        ..strokeWidth = sw
        ..strokeCap = StrokeCap.round
        ..color = color);
    }
  }

  @override
  bool shouldRepaint(_DonutPainter old) => old.track != track || old.arcs != arcs;
}
