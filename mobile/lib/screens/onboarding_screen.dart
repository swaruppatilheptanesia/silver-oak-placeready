import 'package:flutter/material.dart';
import '../mock/fixtures.dart';
import '../theme.dart';

/// First-time onboarding: welcome → privacy choices → baseline intro → 2-question diagnostic → done.
class OnboardingScreen extends StatefulWidget {
  const OnboardingScreen({super.key});
  @override
  State<OnboardingScreen> createState() => _OnboardingScreenState();
}

enum _Step { welcome, consent, diagIntro, diag, done }

class _OnboardingScreenState extends State<OnboardingScreen> {
  _Step _step = _Step.welcome;
  int _diagIdx = 0;
  bool _minor = false;
  final _consent = <int, bool>{for (int i = 0; i < mockConsentItems.length; i++) i: mockConsentItems[i].defaultOn};
  final _diagAnswers = <int, int>{};

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: PRColors.background,
      body: SafeArea(child: Padding(
        padding: const EdgeInsets.fromLTRB(20, 22, 20, 24),
        child: switch (_step) {
          _Step.welcome => _welcome(),
          _Step.consent => _consentStep(),
          _Step.diagIntro => _diagIntro(),
          _Step.diag => _diagStep(),
          _Step.done => _done(),
        },
      )),
    );
  }

  Widget _cta(String label, VoidCallback onTap) => SizedBox(
        height: 50,
        child: FilledButton(onPressed: onTap, style: FilledButton.styleFrom(backgroundColor: PRColors.primary, foregroundColor: Colors.white, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14))), child: Text(label, style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w600))),
      );

  Widget _welcome() => Column(children: [
        Expanded(child: Column(mainAxisAlignment: MainAxisAlignment.center, crossAxisAlignment: CrossAxisAlignment.center, children: [
          Container(width: 64, height: 64, alignment: Alignment.center, decoration: BoxDecoration(color: PRColors.primary, borderRadius: BorderRadius.circular(18)), child: Text('P', style: PR.serif(26, color: Colors.white))),
          const SizedBox(height: 16),
          Text('Welcome to PlaceReady', textAlign: TextAlign.center, style: PR.serif(26)),
          const SizedBox(height: 12),
          const Text("Your personal placement coach at Silver Oak University. We'll set up your profile, then point you at the one thing to do next — every day.", textAlign: TextAlign.center, style: TextStyle(fontSize: 14, color: PRColors.muted, height: 1.55)),
        ])),
        _cta('Get started', () => setState(() => _step = _Step.consent)),
      ]);

  Widget _consentStep() => Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text('Your privacy choices', style: PR.serif(23)),
        const SizedBox(height: 8),
        const Text('Core consent is required. The rest is yours to control — change it anytime in Settings.', style: TextStyle(fontSize: 13.5, color: PRColors.muted, height: 1.5)),
        const SizedBox(height: 16),
        Container(
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(color: PRColors.accent, border: Border.all(color: PRColors.border), borderRadius: BorderRadius.circular(12)),
          child: Row(children: const [
            Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text('Core platform consent', style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w600, color: PRColors.foreground)),
              Text('Required to use PlaceReady', style: TextStyle(fontSize: 12, color: PRColors.muted)),
            ])),
            Text('REQUIRED', style: TextStyle(fontSize: 11, fontWeight: FontWeight.w700, color: PRColors.primary)),
          ]),
        ),
        const SizedBox(height: 10),
        Expanded(child: ListView(padding: EdgeInsets.zero, children: [
          for (int i = 0; i < mockConsentItems.length; i++) ...[_consentRow(i), const SizedBox(height: 10)],
          Align(alignment: Alignment.centerLeft, child: GestureDetector(
            onTap: () => setState(() => _minor = !_minor),
            child: Container(margin: const EdgeInsets.only(top: 4), padding: const EdgeInsets.symmetric(horizontal: 13, vertical: 7), decoration: BoxDecoration(color: PRColors.accent, border: Border.all(color: PRColors.border), borderRadius: BorderRadius.circular(999)), child: const Text('Demo: toggle "under-18" state', style: TextStyle(fontSize: 12, color: PRColors.primary))),
          )),
          if (_minor) ...[
            const SizedBox(height: 12),
            Container(padding: const EdgeInsets.all(13), decoration: BoxDecoration(color: PRColors.secondary.withValues(alpha: 0.1), border: Border.all(color: PRColors.secondary.withValues(alpha: 0.35)), borderRadius: BorderRadius.circular(12)), child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: const [
              Icon(Icons.lock_outline, size: 18, color: PRColors.secondary), SizedBox(width: 10),
              Expanded(child: Text.rich(TextSpan(children: [TextSpan(text: 'Parental consent pending. ', style: TextStyle(fontWeight: FontWeight.w700)), TextSpan(text: 'Voice & AI stages are locked. You can browse training and view drives until a guardian approves.')]), style: TextStyle(fontSize: 12.5, color: PRColors.foreground, height: 1.45))),
            ])),
          ],
        ])),
        const SizedBox(height: 10),
        _cta('Continue', () => setState(() => _step = _Step.diagIntro)),
      ]);

  Widget _consentRow(int i) {
    final c = mockConsentItems[i];
    final on = _consent[i] ?? false;
    return Container(
      padding: const EdgeInsets.all(13),
      decoration: BoxDecoration(color: PRColors.card, border: Border.all(color: PRColors.border), borderRadius: BorderRadius.circular(12)),
      child: Row(children: [
        Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(c.label, style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: PRColors.foreground)),
          const SizedBox(height: 2),
          Text(c.desc, style: const TextStyle(fontSize: 11.5, color: PRColors.muted, height: 1.4)),
        ])),
        const SizedBox(width: 12),
        _switch(on, () => setState(() => _consent[i] = !on)),
      ]),
    );
  }

  Widget _diagIntro() => Column(children: [
        Expanded(child: Column(mainAxisAlignment: MainAxisAlignment.center, crossAxisAlignment: CrossAxisAlignment.center, children: [
          const Icon(Icons.auto_awesome, color: PRColors.primary, size: 30),
          const SizedBox(height: 14),
          Text("Let's see where you're starting", textAlign: TextAlign.center, style: PR.serif(23)),
          const SizedBox(height: 10),
          const Text('A 2-question baseline so we can personalise your plan. No pressure — it just calibrates difficulty.', textAlign: TextAlign.center, style: TextStyle(fontSize: 13.5, color: PRColors.muted, height: 1.5)),
        ])),
        _cta('Start baseline', () => setState(() { _step = _Step.diag; _diagIdx = 0; })),
      ]);

  Widget _diagStep() {
    final q = mockDiagQuestions[_diagIdx];
    final last = _diagIdx == mockDiagQuestions.length - 1;
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Text('BASELINE · ${_diagIdx + 1} / ${mockDiagQuestions.length}', style: PR.labelCaps),
      const SizedBox(height: 10),
      Text(q.question, style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w600, color: PRColors.foreground, height: 1.4)),
      const SizedBox(height: 16),
      Expanded(child: ListView(padding: EdgeInsets.zero, children: [
        for (int i = 0; i < q.options.length; i++) ...[_diagOption(i, q.options[i]), const SizedBox(height: 10)],
      ])),
      const SizedBox(height: 10),
      _cta(last ? 'Finish' : 'Next question', () {
        if (last) {
          setState(() => _step = _Step.done);
        } else {
          setState(() => _diagIdx++);
        }
      }),
    ]);
  }

  Widget _diagOption(int i, String label) {
    final sel = _diagAnswers[_diagIdx] == i;
    return InkWell(
      borderRadius: BorderRadius.circular(12),
      onTap: () => setState(() => _diagAnswers[_diagIdx] = i),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 14),
        decoration: BoxDecoration(color: sel ? PRColors.primary.withValues(alpha: 0.06) : PRColors.card, border: Border.all(color: sel ? PRColors.primary : PRColors.border, width: sel ? 1.5 : 1), borderRadius: BorderRadius.circular(12)),
        child: Row(children: [
          Container(width: 20, height: 20, decoration: BoxDecoration(shape: BoxShape.circle, border: Border.all(color: sel ? PRColors.primary : PRColors.border, width: 2)), child: sel ? const Center(child: CircleAvatar(radius: 5, backgroundColor: PRColors.primary)) : null),
          const SizedBox(width: 12),
          Expanded(child: Text(label, style: const TextStyle(fontSize: 14, color: PRColors.foreground))),
        ]),
      ),
    );
  }

  Widget _done() => Column(children: [
        Expanded(child: Column(mainAxisAlignment: MainAxisAlignment.center, crossAxisAlignment: CrossAxisAlignment.center, children: [
          Container(width: 64, height: 64, alignment: Alignment.center, decoration: BoxDecoration(color: PRColors.primary.withValues(alpha: 0.14), shape: BoxShape.circle), child: const Icon(Icons.check_rounded, color: PRColors.primary, size: 30)),
          const SizedBox(height: 16),
          Text("You're all set", textAlign: TextAlign.center, style: PR.serif(24)),
          const SizedBox(height: 10),
          const Text("Profile created and consent recorded. Let's look at what to do today.", textAlign: TextAlign.center, style: TextStyle(fontSize: 14, color: PRColors.muted, height: 1.5)),
        ])),
        _cta('Go to Today', () => Navigator.pop(context)),
      ]);

  Widget _switch(bool on, VoidCallback onTap) => GestureDetector(
        onTap: onTap,
        child: AnimatedContainer(
          duration: const Duration(milliseconds: 150),
          width: 44, height: 24,
          decoration: BoxDecoration(color: on ? PRColors.primary : PRColors.muted.withValues(alpha: 0.4), borderRadius: BorderRadius.circular(999)),
          child: AnimatedAlign(duration: const Duration(milliseconds: 150), alignment: on ? Alignment.centerRight : Alignment.centerLeft, child: Container(width: 20, height: 20, margin: const EdgeInsets.all(2), decoration: const BoxDecoration(color: Colors.white, shape: BoxShape.circle))),
        ),
      );
}
