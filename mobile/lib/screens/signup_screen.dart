import 'dart:async';

import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../core/auth.dart';
import '../theme.dart';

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

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        backgroundColor: Colors.transparent,
        elevation: 0,
        foregroundColor: PRColors.foreground,
      ),
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 24),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 420),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  RichText(
                    textAlign: TextAlign.center,
                    text: const TextSpan(
                      style: TextStyle(
                        fontSize: 30,
                        fontWeight: FontWeight.w600,
                        color: PRColors.foreground,
                      ),
                      children: [
                        TextSpan(text: 'Create your '),
                        TextSpan(text: 'PlaceReady', style: TextStyle(color: PRColors.primary)),
                      ],
                    ),
                  ),
                  const SizedBox(height: 8),
                  Text(
                    _subtitle(),
                    textAlign: TextAlign.center,
                    style: const TextStyle(color: PRColors.muted),
                  ),
                  const SizedBox(height: 28),
                  ..._stepBody(),
                  if (_error != null) ...[
                    const SizedBox(height: 14),
                    _ErrorBox(_error!),
                  ],
                ],
              ),
            ),
          ),
        ),
      ),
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
        TextField(
          controller: _enrollment,
          keyboardType: TextInputType.text,
          autocorrect: false,
          textCapitalization: TextCapitalization.characters,
          decoration: const InputDecoration(labelText: 'Enrollment number'),
          onSubmitted: (_) => _submitting ? null : _requestOtp(),
        ),
        const SizedBox(height: 22),
        FilledButton(
          onPressed: _submitting ? null : _requestOtp,
          child: Text(_submitting ? 'Sending OTP…' : 'Send OTP'),
        ),
      ];

  List<Widget> _otpStep() => [
        if (_fullName.isNotEmpty) ...[
          Text(
            _fullName,
            textAlign: TextAlign.center,
            style: PR.serif(18),
          ),
          const SizedBox(height: 6),
        ],
        Text(
          _destinationLine(),
          textAlign: TextAlign.center,
          style: const TextStyle(fontSize: 12.5, color: PRColors.muted),
        ),
        const SizedBox(height: 18),
        TextField(
          controller: _otp,
          keyboardType: TextInputType.number,
          maxLength: 6,
          textAlign: TextAlign.center,
          style: PR.mono(20, weight: FontWeight.w700),
          decoration: const InputDecoration(labelText: '6-digit OTP', counterText: ''),
          onSubmitted: (_) => _submitting ? null : _verifyOtp(),
        ),
        const SizedBox(height: 10),
        Align(
          alignment: Alignment.center,
          child: TextButton(
            onPressed: _resendSeconds > 0 ? null : _resendOtp,
            child: Text(
              _resendSeconds > 0 ? 'Resend OTP in ${_resendSeconds}s' : 'Resend OTP',
              style: const TextStyle(fontWeight: FontWeight.w600),
            ),
          ),
        ),
        const SizedBox(height: 12),
        FilledButton(
          onPressed: _submitting ? null : _verifyOtp,
          child: Text(_submitting ? 'Verifying…' : 'Verify'),
        ),
      ];

  List<Widget> _passwordStep() => [
        TextField(
          controller: _password,
          obscureText: true,
          decoration: const InputDecoration(labelText: 'Password'),
        ),
        const SizedBox(height: 8),
        const Text(
          'At least 8 characters, 1 uppercase letter, and 1 special character.',
          style: TextStyle(fontSize: 12, color: PRColors.muted),
        ),
        const SizedBox(height: 16),
        TextField(
          controller: _confirm,
          obscureText: true,
          decoration: const InputDecoration(labelText: 'Confirm password'),
          onSubmitted: (_) => _submitting ? null : _completeSignup(),
        ),
        const SizedBox(height: 22),
        FilledButton(
          onPressed: _submitting ? null : _completeSignup,
          child: Text(_submitting ? 'Creating account…' : 'Create account'),
        ),
      ];

  String _destinationLine() {
    final parts = <String>[];
    if (_maskedEmail.isNotEmpty) parts.add(_maskedEmail);
    if (_maskedMobile.isNotEmpty) parts.add(_maskedMobile);
    if (parts.isEmpty) return 'Sent to your registered email.';
    return 'Sent to ${parts.join(' · ')}';
  }
}

/// Inline error banner, matching the destructive tone.
class _ErrorBox extends StatelessWidget {
  final String message;
  const _ErrorBox(this.message);

  @override
  Widget build(BuildContext context) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 11),
        decoration: BoxDecoration(
          color: PRColors.destructive.withValues(alpha: 0.08),
          border: Border.all(color: PRColors.destructive.withValues(alpha: 0.35)),
          borderRadius: BorderRadius.circular(PR.radius),
        ),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Icon(Icons.error_outline, size: 18, color: PRColors.destructive),
            const SizedBox(width: 10),
            Expanded(
              child: Text(
                message,
                style: const TextStyle(fontSize: 13, color: PRColors.destructive, fontWeight: FontWeight.w500),
              ),
            ),
          ],
        ),
      );
}
