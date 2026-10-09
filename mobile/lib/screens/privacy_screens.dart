import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../core/auth.dart';
import '../core/pr_service.dart';
import '../mock/fixtures.dart';
import '../theme.dart';

/// Consent & data-processing settings (editable anytime).
class ConsentScreen extends StatefulWidget {
  const ConsentScreen({super.key});
  @override
  State<ConsentScreen> createState() => _ConsentScreenState();
}

class _ConsentScreenState extends State<ConsentScreen> {
  final _on = <int, bool>{for (int i = 0; i < mockConsentItems.length; i++) i: mockConsentItems[i].defaultOn};

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(backgroundColor: PRColors.card, surfaceTintColor: Colors.transparent, elevation: 0, title: Text('Consent & data', style: PR.serif(18)), bottom: const PreferredSize(preferredSize: Size.fromHeight(1), child: Divider(height: 1, color: PRColors.border))),
      body: ListView(padding: const EdgeInsets.all(18), children: [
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
        const SizedBox(height: 12),
        for (int i = 0; i < mockConsentItems.length; i++) ...[_row(i), const SizedBox(height: 10)],
      ]),
    );
  }

  Widget _row(int i) {
    final c = mockConsentItems[i];
    final on = _on[i] ?? false;
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(color: PRColors.card, border: Border.all(color: PRColors.border), borderRadius: BorderRadius.circular(12)),
      child: Row(children: [
        Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(c.label, style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w600, color: PRColors.foreground)),
          const SizedBox(height: 3),
          Text(c.desc, style: const TextStyle(fontSize: 12, color: PRColors.muted, height: 1.4)),
        ])),
        const SizedBox(width: 12),
        GestureDetector(
          onTap: () => setState(() => _on[i] = !on),
          child: AnimatedContainer(duration: const Duration(milliseconds: 150), width: 44, height: 24, decoration: BoxDecoration(color: on ? PRColors.primary : PRColors.muted.withValues(alpha: 0.4), borderRadius: BorderRadius.circular(999)),
            child: AnimatedAlign(duration: const Duration(milliseconds: 150), alignment: on ? Alignment.centerRight : Alignment.centerLeft, child: Container(width: 20, height: 20, margin: const EdgeInsets.all(2), decoration: const BoxDecoration(color: Colors.white, shape: BoxShape.circle)))),
        ),
      ]),
    );
  }
}

/// Governed account-deletion request (student initiates → TPO Head approves → Admin executes).
class DeletionScreen extends StatefulWidget {
  const DeletionScreen({super.key});
  @override
  State<DeletionScreen> createState() => _DeletionScreenState();
}

class _DeletionScreenState extends State<DeletionScreen> {
  final _reason = TextEditingController();
  bool _loading = true;
  bool _submitting = false;
  DeletionRequestDto? _existing; // an open request, if any

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _reason.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    try {
      final rows = await PrService(context.read<AuthController>().prApi.dio).myDeletionRequests();
      if (!mounted) return;
      setState(() {
        _existing = rows.where((r) => r.isOpen).isNotEmpty ? rows.firstWhere((r) => r.isOpen) : null;
        _loading = false;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() => _loading = false);
    }
  }

  Future<void> _submit() async {
    final reason = _reason.text.trim();
    if (reason.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Please add a short reason.'), duration: Duration(seconds: 2)));
      return;
    }
    setState(() => _submitting = true);
    try {
      final req = await PrService(context.read<AuthController>().prApi.dio).requestDataDeletion(reason);
      if (!mounted) return;
      setState(() { _existing = req; _submitting = false; });
    } catch (e) {
      if (!mounted) return;
      setState(() => _submitting = false);
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e is PrApiException ? e.message : 'Could not submit request'), duration: const Duration(seconds: 2)));
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(backgroundColor: PRColors.card, surfaceTintColor: Colors.transparent, elevation: 0, title: Text('Account deletion', style: PR.serif(18)), bottom: const PreferredSize(preferredSize: Size.fromHeight(1), child: Divider(height: 1, color: PRColors.border))),
      body: Padding(
        padding: const EdgeInsets.all(18),
        child: _loading ? const Center(child: CircularProgressIndicator()) : (_existing != null ? _pending(_existing!) : _form()),
      ),
    );
  }

  Widget _form() => ListView(children: [
        Text('Request account deletion', style: PR.serif(21)),
        const SizedBox(height: 10),
        const Text.rich(TextSpan(children: [
          TextSpan(text: 'This starts a governed flow: your '),
          TextSpan(text: 'TPO Head approves', style: TextStyle(fontWeight: FontWeight.w700, color: PRColors.foreground)),
          TextSpan(text: ', then an '),
          TextSpan(text: 'Administrator executes', style: TextStyle(fontWeight: FontWeight.w700, color: PRColors.foreground)),
          TextSpan(text: ' the deletion. Nothing is deleted instantly.'),
        ]), style: TextStyle(fontSize: 13.5, color: PRColors.muted, height: 1.5)),
        const SizedBox(height: 16),
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 13),
          decoration: BoxDecoration(color: PRColors.destructive.withValues(alpha: 0.08), border: Border.all(color: PRColors.destructive.withValues(alpha: 0.3)), borderRadius: BorderRadius.circular(12)),
          child: const Text('This will remove your CV, assessment history, and feedback reports. It cannot be undone once executed.', style: TextStyle(fontSize: 12.5, color: PRColors.destructive, height: 1.45)),
        ),
        const SizedBox(height: 16),
        const Text('REASON', style: PR.labelCaps),
        const SizedBox(height: 8),
        TextField(
          controller: _reason,
          maxLines: 3,
          decoration: InputDecoration(
            hintText: 'e.g. Graduated — requesting erasure of my placement data.',
            filled: true,
            fillColor: PRColors.card,
            border: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: const BorderSide(color: PRColors.border)),
            enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: const BorderSide(color: PRColors.border)),
          ),
        ),
        const SizedBox(height: 16),
        SizedBox(height: 48, child: FilledButton(onPressed: _submitting ? null : _submit, style: FilledButton.styleFrom(backgroundColor: PRColors.destructive, foregroundColor: Colors.white, disabledBackgroundColor: PRColors.border, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14))), child: Text(_submitting ? 'Submitting…' : 'Submit deletion request', style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w600)))),
        const SizedBox(height: 8),
        Center(child: TextButton(onPressed: () => Navigator.pop(context), style: TextButton.styleFrom(foregroundColor: PRColors.muted), child: const Text('Cancel'))),
      ]);

  Widget _pending(DeletionRequestDto req) {
    final approved = req.status == 'approved';
    return Column(mainAxisAlignment: MainAxisAlignment.center, crossAxisAlignment: CrossAxisAlignment.center, children: [
      Container(width: 60, height: 60, alignment: Alignment.center, decoration: BoxDecoration(color: PRColors.primary.withValues(alpha: 0.14), shape: BoxShape.circle), child: const Icon(Icons.check_rounded, color: PRColors.primary, size: 28)),
      const SizedBox(height: 14),
      Text('Request submitted', style: PR.serif(20)),
      const SizedBox(height: 10),
      SizedBox(width: 290, child: Text(
        approved
            ? 'Your request is approved and awaiting administrator execution. You\'ll be notified when it completes.'
            : 'Your request is pending TPO Head approval, then administrator execution. You\'ll be notified at each step.',
        textAlign: TextAlign.center, style: const TextStyle(fontSize: 13.5, color: PRColors.muted, height: 1.5))),
      const SizedBox(height: 18),
      OutlinedButton(onPressed: () => Navigator.pop(context), style: OutlinedButton.styleFrom(minimumSize: const Size(0, 46), padding: const EdgeInsets.symmetric(horizontal: 24), side: const BorderSide(color: PRColors.border), foregroundColor: PRColors.foreground, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12))), child: const Text('Done', style: TextStyle(fontWeight: FontWeight.w600))),
    ]);
  }
}
