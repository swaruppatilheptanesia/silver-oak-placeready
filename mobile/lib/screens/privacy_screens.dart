import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../core/auth.dart';
import '../core/pr_service.dart';
import '../mock/fixtures.dart';
import '../theme.dart';
import '../widgets/ui.dart';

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
    final pr = context.pr;
    return _PrivacyScaffold(
      title: 'Consent & data',
      child: ListView(padding: EdgeInsets.fromLTRB(16, 18, 16, 24 + MediaQuery.paddingOf(context).bottom), children: [
        Text('Choose what PlaceReady may do with your data. You can change these any time.', style: TextStyle(fontSize: 15, color: pr.ink2, height: 1.45)),
        const SizedBox(height: 16),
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
              _row(i),
            ],
          ]),
        ),
      ]),
    );
  }

  Widget _row(int i) {
    final pr = context.pr;
    final c = mockConsentItems[i];
    final on = _on[i] ?? false;
    return InkWell(
      onTap: () => setState(() => _on[i] = !on),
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
          Switch(value: on, onChanged: (v) => setState(() => _on[i] = v)),
        ]),
      ),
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
    return _PrivacyScaffold(
      title: 'Account deletion',
      child: _loading
          ? const Padding(padding: EdgeInsets.all(16), child: SkeletonList(count: 3, height: 90))
          : (_existing != null ? _pending(_existing!) : _form()),
    );
  }

  Widget _form() {
    final pr = context.pr;
    final ink = TextStyle(fontWeight: FontWeight.w600, color: pr.ink);
    return ListView(padding: EdgeInsets.fromLTRB(16, 18, 16, 24 + MediaQuery.paddingOf(context).bottom), children: [
      Text('Request account deletion', style: PR.serif(32, color: pr.ink, height: 1.05)),
      const SizedBox(height: 12),
      Text.rich(
        TextSpan(children: [
          const TextSpan(text: 'This starts a governed flow: your '),
          TextSpan(text: 'TPO Head approves', style: ink),
          const TextSpan(text: ', then an '),
          TextSpan(text: 'Administrator executes', style: ink),
          const TextSpan(text: ' the deletion. Nothing is deleted instantly.'),
        ]),
        style: TextStyle(fontSize: 15, color: pr.ink2, height: 1.5),
      ),
      const SizedBox(height: 16),
      Container(
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(color: pr.redSoft, borderRadius: BorderRadius.circular(PR.radius)),
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Icon(Icons.warning_amber_rounded, size: 18, color: pr.redText),
          const SizedBox(width: 10),
          Expanded(
            child: Text('This will remove your CV, assessment history, and feedback reports. It cannot be undone once executed.',
                style: TextStyle(fontSize: 14, color: pr.redText, height: 1.45)),
          ),
        ]),
      ),
      const SizedBox(height: 20),
      CapsLabel('Reason', color: pr.ink3),
      const SizedBox(height: 8),
      TextField(
        controller: _reason,
        maxLines: 3,
        decoration: const InputDecoration(hintText: 'e.g. Graduated — requesting erasure of my placement data.'),
      ),
      const SizedBox(height: 18),
      PrimaryButton(label: _submitting ? 'Submitting…' : 'Submit deletion request', loading: _submitting, variant: ButtonVariant.danger, onPressed: _submitting ? null : _submit),
      const SizedBox(height: 6),
      PrimaryButton(label: 'Cancel', variant: ButtonVariant.ghost, onPressed: () => Navigator.pop(context)),
    ]);
  }

  Widget _pending(DeletionRequestDto req) {
    final pr = context.pr;
    final approved = req.status == 'approved';
    return Center(
      child: SingleChildScrollView(
        padding: const EdgeInsets.all(28),
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          IconBadge(Icons.check_rounded, tone: PrTone.pri, size: 64),
          const SizedBox(height: 18),
          Text('Request submitted', textAlign: TextAlign.center, style: PR.serif(32, color: pr.ink)),
          const SizedBox(height: 10),
          Text(
            approved
                ? 'Your request is approved and awaiting administrator execution. You\'ll be notified when it completes.'
                : 'Your request is pending TPO Head approval, then administrator execution. You\'ll be notified at each step.',
            textAlign: TextAlign.center,
            style: TextStyle(fontSize: 15, color: pr.ink2, height: 1.5),
          ),
          const SizedBox(height: 14),
          StatusChip(approved ? 'Approved · awaiting execution' : 'Pending TPO approval', tone: approved ? PrTone.pri : PrTone.amber),
          const SizedBox(height: 24),
          PrimaryButton(label: 'Done', variant: ButtonVariant.secondary, expand: false, onPressed: () => Navigator.pop(context)),
        ]),
      ),
    );
  }
}

/// Back-button header + body, matching the other pushed screens.
class _PrivacyScaffold extends StatelessWidget {
  final String title;
  final Widget child;
  const _PrivacyScaffold({required this.title, required this.child});

  @override
  Widget build(BuildContext context) {
    final pr = context.pr;
    return Scaffold(
      backgroundColor: pr.bg,
      body: SafeArea(
        bottom: false,
        child: Column(children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 6, 16, 0),
            child: Row(children: [
              CircleIconButton(icon: Icons.arrow_back_rounded, tooltip: 'Back', onTap: () => Navigator.pop(context)),
              const SizedBox(width: 12),
              Text(title, style: TextStyle(fontSize: 17, fontWeight: FontWeight.w600, color: pr.ink)),
            ]),
          ),
          Expanded(child: child),
        ]),
      ),
    );
  }
}
