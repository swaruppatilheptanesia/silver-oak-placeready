import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../core/auth.dart';
import '../core/media_saver.dart';
import '../core/theme_controller.dart';
import '../theme.dart';
import '../widgets/ui.dart';
import 'onboarding_screen.dart';
import 'privacy_screens.dart';

/// Student Profile (pushed from the header avatar) — identity, university-portal (CRM-seeded) student
/// details from `GET /pr/students/me`, and settings & privacy merged in: appearance, gallery save,
/// consent, onboarding replay, account note, deletion request and sign out.
class ProfileScreen extends StatefulWidget {
  const ProfileScreen({super.key});
  @override
  State<ProfileScreen> createState() => _ProfileScreenState();
}

class _ProfileScreenState extends State<ProfileScreen> {
  bool _loading = true;
  String? _name, _roll, _batch, _institute, _course, _branch;
  double? _cgpa;
  List<String> _skills = const [];
  bool? _saveToGallery; // SR 35 — null until loaded

  @override
  void initState() {
    super.initState();
    _load();
    if (MediaSaver.supported) {
      MediaSaver.isEnabled().then((v) {
        if (mounted) setState(() => _saveToGallery = v);
      });
    }
  }

  Future<void> _load() async {
    try {
      // CRM-seeded student record is served by the PlaceReady backend, shaped like SOU's /students/me.
      final res = await context.read<AuthController>().prApi.dio.get('/pr/students/me');
      final data = Map<String, dynamic>.from(res.data as Map);
      final student = Map<String, dynamic>.from((data['student'] as Map?) ?? const {});
      final academic = Map<String, dynamic>.from((data['academic'] as Map?) ?? const {});
      String? str(dynamic v) => (v == null || '$v'.isEmpty) ? null : '$v';
      if (!mounted) return;
      setState(() {
        _name = str(student['full_name'] ?? student['name']);
        _roll = str(student['enrollment_number'] ?? student['roll_number']);
        _batch = str(student['batch'] ?? student['batch_year']);
        _institute = str(student['institute'] ?? student['institute_name']);
        _course = str(student['course'] ?? student['course_name']);
        _branch = str(student['branch'] ?? student['department']);
        final cg = academic['cgpa'];
        _cgpa = cg is num ? cg.toDouble() : double.tryParse('$cg');
        _skills = _parseSkills(data['skills']);
        _loading = false;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() => _loading = false); // fall back to mock values per-field
    }
  }

  /// Skills from `/students/me` — tolerant of a list of strings or of `{name|skill|label}` objects.
  List<String> _parseSkills(dynamic raw) {
    if (raw is! List) return const [];
    final out = <String>[];
    for (final e in raw) {
      String? v;
      if (e is String) {
        v = e;
      } else if (e is Map) {
        final n = e['name'] ?? e['skill'] ?? e['label'];
        v = n == null ? null : '$n';
      }
      if (v != null && v.trim().isNotEmpty) out.add(v.trim());
    }
    return out;
  }

  void _push(Widget page) => Navigator.push(context, MaterialPageRoute(builder: (_) => page));

  @override
  Widget build(BuildContext context) {
    final pr = context.pr;
    final auth = context.read<AuthController>();
    final name = _name ?? auth.user?.name ?? '—';
    final email = auth.user?.email;
    final cgpa = _cgpa != null ? _cgpa!.toStringAsFixed(1) : '—';
    final sub = [_course, if (_batch != null) '$_batch batch', _institute].where((x) => x != null && x.isNotEmpty).join(' · ');
    final initials = name == '—' ? '—' : name.split(' ').where((w) => w.isNotEmpty).map((w) => w[0]).take(2).join().toUpperCase();

    return Scaffold(
      backgroundColor: pr.bg,
      body: SafeArea(
        bottom: false,
        child: Column(children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 6, 16, 0),
            child: Row(children: [
              CircleIconButton(icon: Icons.arrow_back_rounded, tooltip: 'Back', onTap: () => Navigator.pop(context)),
              Expanded(child: Text('Profile', textAlign: TextAlign.center, style: TextStyle(fontSize: 15, fontWeight: FontWeight.w600, color: pr.ink2))),
              const SizedBox(width: 42),
            ]),
          ),
          Expanded(
            child: ListView(
              padding: EdgeInsets.only(bottom: 24 + MediaQuery.paddingOf(context).bottom),
              children: [
                const SizedBox(height: 20),
                FadeUp(
                  child: Column(children: [
                    Container(
                      width: 88,
                      height: 88,
                      alignment: Alignment.center,
                      decoration: const BoxDecoration(
                        shape: BoxShape.circle,
                        gradient: LinearGradient(begin: Alignment.topLeft, end: Alignment.bottomRight, colors: [Color(0xFF2FA862), Color(0xFF0E5A31)]),
                        boxShadow: [BoxShadow(color: Color(0x991F8A4C), blurRadius: 32, offset: Offset(0, 16), spreadRadius: -12)],
                      ),
                      child: Text(initials, style: const TextStyle(fontSize: 30, fontWeight: FontWeight.w600, color: Colors.white)),
                    ),
                    const SizedBox(height: 14),
                    Padding(
                      padding: const EdgeInsets.symmetric(horizontal: 20),
                      child: Text(name, textAlign: TextAlign.center, style: PR.serif(32, color: pr.ink, height: 1.05)),
                    ),
                    const SizedBox(height: 4),
                    Padding(
                      padding: const EdgeInsets.symmetric(horizontal: 20),
                      child: Text(sub.isNotEmpty ? sub : 'University portal', textAlign: TextAlign.center, style: TextStyle(fontSize: 14, color: pr.ink2, height: 1.4)),
                    ),
                  ]),
                ),
                SectionHeader('Student details', trailing: _loading ? 'Loading…' : 'From university portal'),
                ListGroup(children: [
                  _kv('Enrollment', _roll ?? '—', mono: true),
                  if (email != null && email.isNotEmpty) _kv('Email', email),
                  _kv('Batch', _batch ?? '—'),
                  if (_institute != null) _kv('Institute', _institute!),
                  if (_course != null) _kv('Course', _course!),
                  _kv('Branch', _branch ?? '—'),
                  _kv('CGPA', cgpa, mono: true),
                  if (_skills.isNotEmpty)
                    Container(
                      width: double.infinity,
                      padding: const EdgeInsets.fromLTRB(16, 14, 16, 16),
                      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Text('Skills', style: TextStyle(fontSize: 15, color: pr.ink2)),
                        const SizedBox(height: 10),
                        Wrap(spacing: 6, runSpacing: 6, children: [for (final sk in _skills) _skillChip(sk)]),
                      ]),
                    ),
                ]),
                const SectionHeader('Settings'),
                ListGroup(children: [
                  _appearanceRow(),
                  if (MediaSaver.supported)
                    ListRow(
                      leading: _iconTile(Icons.photo_library_outlined),
                      title: 'Save mock answers to gallery',
                      subtitle: 'A copy of each recorded answer goes to the "PlaceReady" album so you can re-watch it offline.',
                      trailing: Switch(
                        value: _saveToGallery ?? true,
                        onChanged: _saveToGallery == null
                            ? null
                            : (v) async {
                                setState(() => _saveToGallery = v);
                                await MediaSaver.setEnabled(v);
                              },
                      ),
                    ),
                  ListRow(leading: _iconTile(Icons.shield_outlined), title: 'Consent & data', onTap: () => _push(const ConsentScreen())),
                  ListRow(leading: _iconTile(Icons.replay_rounded), title: 'Replay onboarding', onTap: () => _push(const OnboardingScreen())),
                ]),
                const SectionHeader('Account'),
                ListGroup(children: [
                  Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
                    child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Icon(Icons.info_outline_rounded, size: 18, color: pr.ink3),
                      const SizedBox(width: 10),
                      Expanded(
                        child: Text('Data-access requests are handled by your TPO — there is no self-service data export here, by design.',
                            style: TextStyle(fontSize: 13.5, color: pr.ink2, height: 1.45)),
                      ),
                    ]),
                  ),
                  ListRow(
                    leading: _iconTile(Icons.delete_outline_rounded, danger: true),
                    title: 'Request account deletion',
                    titleColor: pr.redText,
                    onTap: () => _push(const DeletionScreen()),
                  ),
                ]),
                Padding(
                  padding: const EdgeInsets.fromLTRB(16, 20, 16, 0),
                  child: Pressable(
                    onTap: () => context.read<AuthController>().logout(),
                    child: Container(
                      height: 52,
                      decoration: BoxDecoration(color: pr.surface, border: Border.all(color: pr.line), borderRadius: BorderRadius.circular(18)),
                      child: Row(mainAxisAlignment: MainAxisAlignment.center, children: [
                        Icon(Icons.logout_rounded, size: 18, color: pr.redText),
                        const SizedBox(width: 8),
                        Text('Sign out', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w600, color: pr.redText)),
                      ]),
                    ),
                  ),
                ),
                Padding(
                  padding: const EdgeInsets.all(16),
                  child: Text('PlaceReady · SilverOak University', textAlign: TextAlign.center, style: TextStyle(fontSize: 12.5, color: pr.ink3)),
                ),
              ],
            ),
          ),
        ]),
      ),
    );
  }

  Widget _iconTile(IconData icon, {bool danger = false}) {
    final pr = context.pr;
    return Container(
      width: 34,
      height: 34,
      decoration: BoxDecoration(color: danger ? pr.redSoft : pr.surface2, borderRadius: BorderRadius.circular(10)),
      child: Icon(icon, size: 18, color: danger ? pr.redText : pr.ink2),
    );
  }

  Widget _appearanceRow() {
    final pr = context.pr;
    final ctl = context.watch<ThemeController>();
    Widget opt(String label, IconData icon, bool dark) {
      final on = ctl.isDark == dark;
      return Semantics(
        button: true,
        selected: on,
        label: '$label appearance',
        child: GestureDetector(
          onTap: () => ctl.setDark(dark),
          child: AnimatedContainer(
            duration: const Duration(milliseconds: 250),
            height: 30,
            padding: const EdgeInsets.symmetric(horizontal: 10),
            decoration: BoxDecoration(
              color: on ? pr.surface : Colors.transparent,
              borderRadius: BorderRadius.circular(8),
              boxShadow: on ? pr.shadow : null,
            ),
            child: Row(mainAxisSize: MainAxisSize.min, children: [
              Icon(icon, size: 14, color: on ? pr.ink : pr.ink3),
              const SizedBox(width: 5),
              Text(label, style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: on ? pr.ink : pr.ink3)),
            ]),
          ),
        ),
      );
    }

    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
      child: Row(children: [
        _iconTile(ctl.isDark ? Icons.dark_mode_outlined : Icons.light_mode_outlined),
        const SizedBox(width: 14),
        Expanded(child: Text('Appearance', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w600, color: pr.ink))),
        Container(
          padding: const EdgeInsets.all(3),
          decoration: BoxDecoration(color: pr.surface2, borderRadius: BorderRadius.circular(11)),
          child: Row(mainAxisSize: MainAxisSize.min, children: [
            opt('Light', Icons.light_mode_outlined, false),
            opt('Dark', Icons.dark_mode_outlined, true),
          ]),
        ),
      ]),
    );
  }

  Widget _kv(String label, String value, {bool mono = false}) {
    final pr = context.pr;
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
      child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(label, style: TextStyle(fontSize: 15, color: pr.ink2)),
        const SizedBox(width: 16),
        Expanded(
          child: Text(value, textAlign: TextAlign.right, style: mono ? PR.mono(15, weight: FontWeight.w500, color: pr.ink) : TextStyle(fontSize: 15, color: pr.ink)),
        ),
      ]),
    );
  }

  Widget _skillChip(String label) {
    final pr = context.pr;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 5),
      decoration: BoxDecoration(color: pr.priSoft, borderRadius: BorderRadius.circular(999)),
      child: Text(label, style: TextStyle(fontSize: 13, fontWeight: FontWeight.w500, color: pr.priText)),
    );
  }
}
