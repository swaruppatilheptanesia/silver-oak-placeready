import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../core/auth.dart';
import '../theme.dart';
import '../widgets/pr_widgets.dart';
import 'settings_screen.dart';

/// Student Profile — identity header, university-portal (CRM-seeded) student details fetched live from
/// the PlaceReady backend (`GET /pr/students/me`), and the Settings & privacy entry point.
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

  @override
  void initState() {
    super.initState();
    _load();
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

  @override
  Widget build(BuildContext context) {
    final cachedName = context.read<AuthController>().user?.name;
    final name = _name ?? cachedName ?? '—';
    final roll = _roll ?? '—';
    final batch = _batch ?? '—';
    final cgpa = _cgpa != null ? _cgpa!.toStringAsFixed(1) : '—';
    final cohort = [_institute, _course, _branch].where((x) => x != null && x.isNotEmpty).join(' · ');
    final initials = name == '—'
        ? '—'
        : name.split(' ').where((w) => w.isNotEmpty).map((w) => w[0]).take(2).join().toUpperCase();

    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Row(children: [
          Container(width: 60, height: 60, alignment: Alignment.center,
            decoration: BoxDecoration(color: PRColors.primary.withValues(alpha: 0.12), borderRadius: BorderRadius.circular(18)),
            child: Text(initials, style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w700, color: PRColors.primary))),
          const SizedBox(width: 14),
          Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(name, style: PR.serif(21)),
            const SizedBox(height: 3),
            Text(cohort.isNotEmpty ? cohort : 'University portal', style: const TextStyle(fontSize: 12.5, color: PRColors.muted)),
          ])),
        ]),
        const SizedBox(height: 16),
        PRCard(
          radius: 14,
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Row(children: [
              Text('STUDENT DETAILS · FROM UNIVERSITY PORTAL', style: PR.labelCaps),
              if (_loading) ...[
                const SizedBox(width: 8),
                const SizedBox(width: 11, height: 11, child: CircularProgressIndicator(strokeWidth: 1.6)),
              ],
            ]),
            const SizedBox(height: 12),
            Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Expanded(child: _detail('Enrollment no.', roll, mono: true)),
              const SizedBox(width: 12),
              Expanded(child: _detail('Batch', batch)),
            ]),
            if (_institute != null || _course != null) ...[
              const SizedBox(height: 12),
              Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Expanded(child: _detail('Institute', _institute ?? '—')),
                const SizedBox(width: 12),
                Expanded(child: _detail('Course', _course ?? '—')),
              ]),
            ],
            const SizedBox(height: 12),
            Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Expanded(child: _detail('Branch', _branch ?? '—')),
              const SizedBox(width: 12),
              Expanded(child: _detail('CGPA', cgpa)),
            ]),
            if (_skills.isNotEmpty) ...[
              const SizedBox(height: 14),
              const Text('Skills', style: TextStyle(fontSize: 11, color: PRColors.muted)),
              const SizedBox(height: 8),
              Wrap(spacing: 6, runSpacing: 6, children: [
                for (final sk in _skills) _skillChip(sk),
              ]),
            ],
          ]),
        ),
        const SizedBox(height: 14),
        PRCard(
          radius: 14,
          onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => const SettingsScreen())),
          child: Row(children: [
            const Icon(Icons.settings_outlined, size: 20, color: PRColors.muted),
            const SizedBox(width: 11),
            const Expanded(child: Text('Settings & privacy', style: TextStyle(fontSize: 14, fontWeight: FontWeight.w500, color: PRColors.foreground))),
            const Icon(Icons.chevron_right, color: PRColors.muted),
          ]),
        ),
        const SizedBox(height: 22),
        OutlinedButton.icon(
          onPressed: () => context.read<AuthController>().logout(),
          icon: const Icon(Icons.logout, size: 18),
          style: OutlinedButton.styleFrom(minimumSize: const Size.fromHeight(48), foregroundColor: PRColors.foreground, side: const BorderSide(color: PRColors.border), shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(PR.radius))),
          label: const Text('Sign out', style: TextStyle(fontWeight: FontWeight.w600)),
        ),
      ],
    );
  }

  Widget _detail(String label, String value, {bool mono = false}) => Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(label, style: const TextStyle(fontSize: 11, color: PRColors.muted)),
          const SizedBox(height: 2),
          Text(value, style: mono ? PR.mono(12.5, weight: FontWeight.w400) : const TextStyle(fontSize: 13, color: PRColors.foreground)),
        ],
      );

  Widget _skillChip(String label) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
        decoration: BoxDecoration(color: PRColors.accent, borderRadius: BorderRadius.circular(999)),
        child: Text(label, style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w500, color: PRColors.accentFg)),
      );
}
