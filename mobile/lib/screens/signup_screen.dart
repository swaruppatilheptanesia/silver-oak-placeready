import 'dart:async';

import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../core/auth.dart';
import '../theme.dart';
import '../widgets/auth_widgets.dart';
import '../widgets/ui.dart';

/// Student self-signup: enrollment number → emailed OTP → set password.
/// On success the account is created and the app lands authenticated (handled by
/// [AuthController.completeSignup], which the [_AuthGate] in main.dart routes on).
class SignupScreen extends StatefulWidget {
  const SignupScreen({super.key});

  @override
  State<SignupScreen> createState() => _SignupScreenState();
}

enum _Step { enrollment, otp, password }

class _SignupScreenState extends State<SignupScreen> {
  final _enrollment = TextEditingController();
  final _otp = TextEditingController();
  final _password = TextEditingController();
  final _confirm = TextEditingController();

  _Step _step = _Step.enrollment;
  bool _submitting = false;
  String? _error;

  // Carried between steps.
  String? _signupToken;
  String? _verifiedToken;
  String _fullName = '';
  String _maskedEmail = '';
  String _maskedMobile = '';

  // Resend cooldown (30s).
  Timer? _resendTimer;
  int _resendSeconds = 0;

  @override
  void dispose() {
    _resendTimer?.cancel();
    _enrollment.dispose();
    _otp.dispose();
    _password.dispose();
    _confirm.dispose();
    super.dispose();
  }

  void _startResendCooldown() {
    _resendTimer?.cancel();
    setState(() => _resendSeconds = 30);
    _resendTimer = Timer.periodic(const Duration(seconds: 1), (t) {
      if (!mounted) {
        t.cancel();
        return;
      }
      setState(() {
        _resendSeconds -= 1;
        if (_resendSeconds <= 0) t.cancel();
      });
    });
  }

  // ---------------------------------------------------------------------------
  // Step handlers
  // ---------------------------------------------------------------------------

  Future<void> _requestOtp() async {
    final enrollment = _enrollment.text.trim();
    if (enrollment.isEmpty) {
      setState(() => _error = 'Enter your enrollment number.');
      return;
    }
    final auth = context.read<AuthController>();
    setState(() {
      _submitting = true;
      _error = null;
    });
    try {
      final info = await auth.requestSignupOtp(enrollment);
      if (!mounted) return;
      setState(() {
        _signupToken = info.signupToken;
        _fullName = info.fullName;
        _maskedEmail = info.maskedEmail;
        _maskedMobile = info.maskedMobile;
        _step = _Step.otp;
        _submitting = false;
      });
      _startResendCooldown();
    } on SignupException catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e.message;
        _submitting = false;
      });
    }
  }

  Future<void> _resendOtp() async {
    if (_resendSeconds > 0) return;
    final enrollment = _enrollment.text.trim();
    final auth = context.read<AuthController>();
    final messenger = ScaffoldMessenger.of(context);
    setState(() => _error = null);
    try {
      final info = await auth.requestSignupOtp(enrollment);
      if (!mounted) return;
      setState(() {
        _signupToken = info.signupToken;
        _maskedEmail = info.maskedEmail;
        _maskedMobile = info.maskedMobile;
      });
      messenger.showSnackBar(const SnackBar(content: Text('A new OTP has been sent.')));
      _startResendCooldown();
    } on SignupException catch (e) {
      if (!mounted) return;
      setState(() => _error = e.message);
    }
  }

  Future<void> _verifyOtp() async {
    final otp = _otp.text.trim();
    if (otp.length != 6) {
      setState(() => _error = 'Enter the 6-digit OTP.');
      return;
    }
    final auth = context.read<AuthController>();
    setState(() {
      _submitting = true;
      _error = null;
    });
    try {
      final verified = await auth.verifySignupOtp(_signupToken ?? '', otp);
      if (!mounted) return;
      setState(() {
        _verifiedToken = verified;
        _step = _Step.password;
        _submitting = false;
      });
    } on SignupException catch (e) {
      if (!mounted) return;
      // An exhausted session must restart from the OTP request.
      final restart = e.code == 'OTP_ATTEMPTS_EXCEEDED';
      setState(() {
        _error = e.message;
        _submitting = false;
        if (restart) {
          _step = _Step.enrollment;
          _otp.clear();
          _signupToken = null;
        }
      });
    }
  }

  Future<void> _completeSignup() async {
    final password = _password.text;
    final confirm = _confirm.text;
    if (password.isEmpty || confirm.isEmpty) {
      setState(() => _error = 'Enter and confirm your password.');
      return;
    }
    if (password != confirm) {
      setState(() => _error = 'Passwords do not match.');
      return;
    }
    final auth = context.read<AuthController>();
    final navigator = Navigator.of(context);
    setState(() {
      _submitting = true;
      _error = null;
    });
    try {
      await auth.completeSignup(_verifiedToken ?? '', password, confirm);
      if (!mounted) return;
      // Auth is now authenticated; pop back to the gate, which renders Home.
      navigator.pop();
    } on SignupException catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e.message;
        _submitting = false;
      });
    }
  }

  // ---------------------------------------------------------------------------
  // UI
  // ---------------------------------------------------------------------------

  static const _stepNames = ['Enrollment', 'Verify', 'Password'];

  @override
  Widget build(BuildContext context) {
    final pr = context.pr;
    final idx = _step.index;
    return Scaffold(
      backgroundColor: pr.bg,
      body: ListView(padding: EdgeInsets.zero, children: [
        AuthHero(
          height: 330,
          leading: _GlassBack(onTap: () => Navigator.pop(context)),
          headline: TextSpan(children: [
            const TextSpan(text: 'Create your '),
            TextSpan(text: 'account', style: PR.serif(48, color: Colors.white, italic: true, height: 0.98)),
            const TextSpan(text: '.'),
          ]),
          subtitle: _subtitle(),
        ),
        AuthSheet(children: [
          Row(children: [
            for (var i = 0; i < 3; i++) ...[
              if (i > 0) const SizedBox(width: 5),
              Expanded(
                child: AnimatedContainer(
                  duration: const Duration(milliseconds: 400),
                  height: 5,
                  decoration: BoxDecoration(color: i <= idx ? pr.pri : pr.surface2, borderRadius: BorderRadius.circular(3)),
                ),
              ),
            ],
          ]),
          const SizedBox(height: 10),
          Text('Step ${idx + 1} of 3 · ${_stepNames[idx]}'.toUpperCase(), style: PR.caps(color: pr.ink3, size: 12)),
          const SizedBox(height: 20),
          AnimatedSwitcher(
            duration: const Duration(milliseconds: 250),
            child: Column(key: ValueKey(_step), crossAxisAlignment: CrossAxisAlignment.stretch, children: _stepBody()),
          ),
          if (_error != null) ...[
            const SizedBox(height: 14),
            AuthErrorBox(_error!),
          ],
          const SizedBox(height: 16),
        ]),
      ]),
    );
  }

  String _subtitle() {
    switch (_step) {
      case _Step.enrollment:
        return 'Register with your university enrollment number.';
      case _Step.otp:
        return 'Enter the code we sent to your registered email.';
      case _Step.password:
        return 'Set a password to finish creating your account.';
    }
  }

  List<Widget> _stepBody() {
    switch (_step) {
      case _Step.enrollment:
        return _enrollmentStep();
      case _Step.otp:
        return _otpStep();
      case _Step.password:
        return _passwordStep();
    }
  }

  List<Widget> _enrollmentStep() => [
        AuthField(
          label: 'Enrollment number',
          controller: _enrollment,
          icon: Icons.badge_outlined,
          capitalization: TextCapitalization.characters,
          action: TextInputAction.go,
          onSubmitted: (_) => _submitting ? null : _requestOtp(),
        ),
        const SizedBox(height: 22),
        PrimaryButton(label: 'Send OTP', trailingIcon: Icons.arrow_forward_rounded, height: 56, loading: _submitting, onPressed: _requestOtp),
      ];

  List<Widget> _otpStep() {
    final pr = context.pr;
    return [
      if (_fullName.isNotEmpty) ...[
        Text(_fullName, style: PR.serif(28, color: pr.ink, height: 1.1)),
        const SizedBox(height: 4),
      ],
      Text(_destinationLine(), style: TextStyle(fontSize: 14, color: pr.ink2, height: 1.4)),
      const SizedBox(height: 18),
      TextField(
        controller: _otp,
        keyboardType: TextInputType.number,
        maxLength: 6,
        textAlign: TextAlign.center,
        autofillHints: const [AutofillHints.oneTimeCode],
        style: PR.mono(26, weight: FontWeight.w600, color: pr.ink),
        decoration: const InputDecoration(hintText: '••••••', counterText: ''),
        onSubmitted: (_) => _submitting ? null : _verifyOtp(),
      ),
      const SizedBox(height: 6),
      Center(
        child: TextButton(
          onPressed: _resendSeconds > 0 ? null : _resendOtp,
          style: TextButton.styleFrom(foregroundColor: pr.priText, disabledForegroundColor: pr.ink3),
          child: Text(_resendSeconds > 0 ? 'Resend OTP in ${_resendSeconds}s' : 'Resend OTP', style: const TextStyle(fontWeight: FontWeight.w600)),
        ),
      ),
      const SizedBox(height: 8),
      PrimaryButton(label: 'Verify', trailingIcon: Icons.arrow_forward_rounded, height: 56, loading: _submitting, onPressed: _verifyOtp),
    ];
  }

  List<Widget> _passwordStep() {
    final pr = context.pr;
    return [
      AuthField(label: 'Password', controller: _password, icon: Icons.lock_outline_rounded, obscure: true, action: TextInputAction.next, autofill: const [AutofillHints.newPassword]),
      const SizedBox(height: 8),
      Text('At least 8 characters, 1 uppercase letter, and 1 special character.', style: TextStyle(fontSize: 13, color: pr.ink3, height: 1.4)),
      const SizedBox(height: 16),
      AuthField(
        label: 'Confirm password',
        controller: _confirm,
        icon: Icons.lock_outline_rounded,
        obscure: true,
        action: TextInputAction.done,
        onSubmitted: (_) => _submitting ? null : _completeSignup(),
      ),
      const SizedBox(height: 22),
      PrimaryButton(label: 'Create account', trailingIcon: Icons.arrow_forward_rounded, height: 56, loading: _submitting, onPressed: _completeSignup),
    ];
  }

  String _destinationLine() {
    final parts = <String>[];
    if (_maskedEmail.isNotEmpty) parts.add(_maskedEmail);
    if (_maskedMobile.isNotEmpty) parts.add(_maskedMobile);
    if (parts.isEmpty) return 'Sent to your registered email.';
    return 'Sent to ${parts.join(' · ')}';
  }
}

/// Translucent back button on the green hero.
class _GlassBack extends StatelessWidget {
  final VoidCallback onTap;
  const _GlassBack({required this.onTap});
  @override
  Widget build(BuildContext context) => Align(
        alignment: Alignment.centerLeft,
        child: Tooltip(
          message: 'Back',
          child: Material(
            color: Colors.white.withValues(alpha: 0.14),
            shape: const CircleBorder(),
            child: InkWell(
              customBorder: const CircleBorder(),
              onTap: onTap,
              child: const SizedBox(width: 42, height: 42, child: Icon(Icons.arrow_back_rounded, size: 20, color: Colors.white)),
            ),
          ),
        ),
      );
}
