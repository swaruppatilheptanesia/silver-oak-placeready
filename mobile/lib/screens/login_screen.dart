import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../core/auth.dart';
import '../theme.dart';
import '../widgets/auth_widgets.dart';
import '../widgets/ui.dart';
import 'signup_screen.dart';

class LoginScreen extends StatefulWidget {
  const LoginScreen({super.key});

  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> {
  final _email = TextEditingController();
  final _password = TextEditingController();
  bool _submitting = false;
  bool _showPassword = false;

  @override
  void dispose() {
    _email.dispose();
    _password.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (_submitting) return;
    setState(() => _submitting = true);
    final ok = await context.read<AuthController>().login(_email.text, _password.text);
    if (!mounted) return;
    setState(() => _submitting = false);
    if (!ok) {
      final err = context.read<AuthController>().lastError ?? 'Login failed';
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(err)));
    }
  }

  @override
  Widget build(BuildContext context) {
    final pr = context.pr;
    return Scaffold(
      backgroundColor: pr.bg,
      body: AutofillGroup(
        child: ListView(padding: EdgeInsets.zero, children: [
          AuthHero(
            headline: TextSpan(children: [
              const TextSpan(text: 'Get '),
              TextSpan(text: 'placement', style: PR.serif(48, color: Colors.white, italic: true, height: 0.98)),
              const TextSpan(text: '‑ready.'),
            ]),
            subtitle: 'Drives, tests and interview practice for SilverOak students.',
          ),
          AuthSheet(children: [
            AuthField(
              label: 'Email or roll number',
              controller: _email,
              icon: Icons.mail_outline_rounded,
              keyboardType: TextInputType.emailAddress,
              action: TextInputAction.next,
              autofill: const [AutofillHints.username, AutofillHints.email],
            ),
            const SizedBox(height: 16),
            AuthField(
              label: 'Password',
              controller: _password,
              icon: Icons.lock_outline_rounded,
              obscure: !_showPassword,
              action: TextInputAction.done,
              autofill: const [AutofillHints.password],
              onSubmitted: (_) => _submit(),
              suffix: IconButton(
                tooltip: _showPassword ? 'Hide password' : 'Show password',
                onPressed: () => setState(() => _showPassword = !_showPassword),
                icon: Icon(_showPassword ? Icons.visibility_off_outlined : Icons.visibility_outlined, size: 20, color: pr.ink3),
              ),
            ),
            const SizedBox(height: 24),
            DecoratedBox(
              decoration: BoxDecoration(
                borderRadius: BorderRadius.circular(PR.radius),
                boxShadow: _submitting ? null : [BoxShadow(color: pr.pri.withValues(alpha: 0.5), blurRadius: 24, offset: const Offset(0, 12), spreadRadius: -10)],
              ),
              child: PrimaryButton(label: 'Sign in', trailingIcon: Icons.arrow_forward_rounded, height: 56, loading: _submitting, onPressed: _submit),
            ),
            const SizedBox(height: 14),
            Row(mainAxisAlignment: MainAxisAlignment.center, children: [
              Text('New student?', style: TextStyle(fontSize: 14, color: pr.ink2)),
              TextButton(
                onPressed: _submitting ? null : () => Navigator.push(context, MaterialPageRoute(builder: (_) => const SignupScreen())),
                style: TextButton.styleFrom(foregroundColor: pr.priText, padding: const EdgeInsets.symmetric(horizontal: 6)),
                child: const Text('Register', style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600)),
              ),
            ]),
            const SizedBox(height: 10),
            Text('Silver Oak University · PlaceReady', textAlign: TextAlign.center, style: TextStyle(fontSize: 12.5, color: pr.ink3)),
            const SizedBox(height: 12),
          ]),
        ]),
      ),
    );
  }
}
