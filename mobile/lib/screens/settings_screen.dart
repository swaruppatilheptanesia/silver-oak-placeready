import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../core/auth.dart';
import '../core/media_saver.dart';
import '../theme.dart';
import '../widgets/pr_widgets.dart';
import 'onboarding_screen.dart';
import 'privacy_screens.dart';

/// Settings & privacy — appearance toggle, privacy links, account email, TPO note,
/// and the governed account-deletion entry point. Pushed from the Profile screen.
class SettingsScreen extends StatefulWidget {
  const SettingsScreen({super.key});
  @override
  State<SettingsScreen> createState() => _SettingsScreenState();
}

class _SettingsScreenState extends State<SettingsScreen> {
  // Cosmetic-only appearance toggle: reproduces the prototype's Light/Dark switch.
  // A full theme-mode wiring is out of scope, so this is a local visual selection.
  String _theme = 'light';
  bool? _saveToGallery; // SR 35 — null until loaded

  @override
  void initState() {
    super.initState();
    if (MediaSaver.supported) {
      MediaSaver.isEnabled().then((v) {
        if (mounted) setState(() => _saveToGallery = v);
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final email = context.read<AuthController>().user?.email ?? '—';
    return Scaffold(
      appBar: AppBar(
        backgroundColor: PRColors.card,
        surfaceTintColor: Colors.transparent,
        elevation: 0,
        title: Text('Settings & privacy', style: PR.serif(18)),
        bottom: const PreferredSize(preferredSize: Size.fromHeight(1), child: Divider(height: 1, color: PRColors.border)),
      ),
      body: ListView(
        padding: const EdgeInsets.all(18),
        children: [
          const SectionLabel('Appearance'),
          const SizedBox(height: 10),
          Container(
            padding: const EdgeInsets.all(4),
            decoration: BoxDecoration(color: PRColors.muted.withValues(alpha: 0.12), borderRadius: BorderRadius.circular(10)),
            child: Row(children: [
              Expanded(child: _themeOpt('Light', 'light')),
              Expanded(child: _themeOpt('Dark', 'dark')),
            ]),
          ),
          if (MediaSaver.supported) ...[
            const SizedBox(height: 22),
            const SectionLabel('Recordings'),
            const SizedBox(height: 10),
            Container(
              decoration: BoxDecoration(color: PRColors.card, border: Border.all(color: PRColors.border), borderRadius: BorderRadius.circular(12)),
              child: SwitchListTile(
                value: _saveToGallery ?? true,
                onChanged: _saveToGallery == null
                    ? null
                    : (v) async {
                        setState(() => _saveToGallery = v);
                        await MediaSaver.setEnabled(v);
                      },
                title: const Text('Save my mock interview answers to the gallery', style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w600)),
                subtitle: const Text('A copy of each recorded answer goes to the "PlaceReady" album so you can re-watch it offline.', style: TextStyle(fontSize: 12, color: PRColors.muted)),
              ),
            ),
          ],
          const SizedBox(height: 22),
          const SectionLabel('Privacy'),
          const SizedBox(height: 10),
          _linkRow('Consent & data processing', page: const ConsentScreen()),
          const SizedBox(height: 8),
          _linkRow('Replay first-time onboarding', page: const OnboardingScreen()),
          const SizedBox(height: 22),
          const SectionLabel('Account'),
          const SizedBox(height: 10),
          Container(
            padding: const EdgeInsets.all(14),
            decoration: BoxDecoration(color: PRColors.card, border: Border.all(color: PRColors.border), borderRadius: BorderRadius.circular(12)),
            child: Text(email, style: PR.mono(13, weight: FontWeight.w400)),
          ),
          const SizedBox(height: 14),
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 13),
            decoration: BoxDecoration(color: PRColors.accent, borderRadius: BorderRadius.circular(12)),
            child: const Text(
              'Data-access requests are handled by your TPO — there is no self-service data export here, by design.',
              style: TextStyle(fontSize: 11.5, color: PRColors.muted, height: 1.5),
            ),
          ),
          const SizedBox(height: 22),
          OutlinedButton(
            onPressed: () => Navigator.push(context, MaterialPageRoute(builder: (_) => const DeletionScreen())),
            style: OutlinedButton.styleFrom(
              minimumSize: const Size.fromHeight(46),
              foregroundColor: PRColors.destructive,
              side: const BorderSide(color: PRColors.destructive),
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(PR.radius)),
            ),
            child: const Text('Request account deletion', style: TextStyle(fontWeight: FontWeight.w600)),
          ),
        ],
      ),
    );
  }

  Widget _themeOpt(String label, String val) {
    final on = _theme == val;
    return GestureDetector(
      onTap: () => setState(() => _theme = val),
      child: Container(
        height: 36,
        alignment: Alignment.center,
        decoration: BoxDecoration(
          color: on ? PRColors.card : Colors.transparent,
          borderRadius: BorderRadius.circular(8),
          boxShadow: on ? PR.shadowSm : null,
        ),
        child: Text(label, style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600, color: on ? PRColors.foreground : PRColors.muted)),
      ),
    );
  }

  Widget _linkRow(String label, {required Widget page}) => PRCard(
        radius: 12,
        onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => page)),
        child: Row(children: [
          Expanded(child: Text(label, style: const TextStyle(fontSize: 14, color: PRColors.foreground))),
          const Icon(Icons.chevron_right, color: PRColors.muted),
        ]),
      );
}
