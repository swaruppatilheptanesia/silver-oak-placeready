import 'package:flutter/material.dart';
import '../mock/assessment_fixtures.dart';
import '../theme.dart';

/// Technical assessment: intro (problem + sample I/O) → work (coding editor +
/// Run tests + MCQ + CV-aware short answer) → scored result. Mirrors the
/// prototype's coding-stream technical stage.
class TechnicalScreen extends StatefulWidget {
  final bool practice;
  const TechnicalScreen({super.key, this.practice = false});
  @override
  State<TechnicalScreen> createState() => _TechnicalScreenState();
}

enum _Phase { intro, work, result }

const _editorBg = Color(0xFF15221B);
const _editorBar = Color(0xFF10190F);
const _editorFg = Color(0xFFE4EFE8);

class _TechnicalScreenState extends State<TechnicalScreen> {
  _Phase _phase = _Phase.intro;
  late final TextEditingController _code = TextEditingController(text: technicalStarter);
  bool _ran = false;
  final Map<int, int> _mcq = {};
  final List<String> _short = ['', ''];

  @override
  void dispose() {
    _code.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: PRColors.background,
      body: SafeArea(
        child: switch (_phase) {
          _Phase.intro => _intro(),
          _Phase.work => _work(),
          _Phase.result => _result(),
        },
      ),
    );
  }

  Widget _intro() {
    return Padding(
      padding: const EdgeInsets.fromLTRB(18, 14, 18, 22),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Align(alignment: Alignment.centerLeft, child: TextButton.icon(onPressed: () => Navigator.pop(context), icon: const Icon(Icons.arrow_back, size: 16), label: const Text('Back'), style: TextButton.styleFrom(foregroundColor: PRColors.muted, padding: EdgeInsets.zero))),
        const SizedBox(height: 8),
        Text(technicalTitle, style: PR.serif(23)),
        const SizedBox(height: 12),
        const Text(technicalStatement, style: TextStyle(fontSize: 13.5, color: PRColors.muted, height: 1.5)),
        const SizedBox(height: 16),
        Container(
          width: double.infinity,
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(color: _editorBg, border: Border.all(color: PRColors.border), borderRadius: BorderRadius.circular(12)),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text('Sample input', style: PR.mono(11, weight: FontWeight.w400, color: PRColors.muted)),
            const SizedBox(height: 4),
            Text(technicalSampleIn, style: PR.mono(12.5, weight: FontWeight.w400, color: _editorFg)),
            const SizedBox(height: 10),
            Text('Sample output', style: PR.mono(11, weight: FontWeight.w400, color: PRColors.muted)),
            const SizedBox(height: 4),
            Text(technicalSampleOut, style: PR.mono(12.5, weight: FontWeight.w400, color: _editorFg)),
          ]),
        ),
        const Spacer(),
        SizedBox(width: double.infinity, height: 50, child: FilledButton(onPressed: () => setState(() => _phase = _Phase.work), style: FilledButton.styleFrom(backgroundColor: PRColors.primary, foregroundColor: Colors.white, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14))), child: const Text('Start assessment', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w600)))),
      ]),
    );
  }

  Widget _work() {
    return ListView(padding: const EdgeInsets.all(16), children: [
      // ---- coding ----
      Text(technicalTitle, style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: PRColors.foreground)),
      const SizedBox(height: 8),
      Container(
        decoration: const BoxDecoration(color: _editorBar, borderRadius: BorderRadius.vertical(top: Radius.circular(10))),
        padding: const EdgeInsets.symmetric(horizontal: 13, vertical: 8),
        child: Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [Text('JavaScript', style: PR.mono(11.5, color: const Color(0xFFA8C0B4))), const Text('Editor', style: TextStyle(fontSize: 10.5, color: Color(0xFF8FA79A)))]),
      ),
      Container(
        decoration: const BoxDecoration(color: _editorBg, borderRadius: BorderRadius.vertical(bottom: Radius.circular(10))),
        padding: const EdgeInsets.symmetric(horizontal: 13, vertical: 11),
        child: TextField(
          controller: _code,
          minLines: 6,
          maxLines: 12,
          cursorColor: _editorFg,
          style: PR.mono(12.5, weight: FontWeight.w400, color: _editorFg),
          decoration: const InputDecoration(isDense: true, filled: false, border: InputBorder.none, enabledBorder: InputBorder.none, focusedBorder: InputBorder.none, contentPadding: EdgeInsets.zero),
        ),
      ),
      const SizedBox(height: 10),
      OutlinedButton.icon(
        onPressed: () => setState(() => _ran = true),
        icon: const Icon(Icons.play_arrow, size: 16),
        label: const Text('Run tests', style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600)),
        style: OutlinedButton.styleFrom(side: const BorderSide(color: PRColors.primary), foregroundColor: PRColors.primary, minimumSize: const Size(0, 40), padding: const EdgeInsets.symmetric(horizontal: 18), shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10))),
      ),
      if (_ran) ...[
        const SizedBox(height: 12),
        for (final t in mockTechTests)
          Padding(
            padding: const EdgeInsets.only(bottom: 6),
            child: Row(children: [
              Icon(t.pass ? Icons.check_circle : Icons.cancel, size: 15, color: t.pass ? PRColors.primary : PRColors.destructive),
              const SizedBox(width: 8),
              Text(t.name, style: PR.mono(12, weight: FontWeight.w400, color: t.pass ? PRColors.primary : PRColors.destructive)),
            ]),
          ),
      ],
      const SizedBox(height: 20),

      // ---- MCQ ----
      const Text('MULTIPLE CHOICE', style: PR.labelCaps),
      const SizedBox(height: 12),
      for (int qi = 0; qi < mockTechMcq.length; qi++) ...[_mcqBlock(qi), const SizedBox(height: 16)],

      // ---- CV-aware short answer ----
      const SizedBox(height: 4),
      const Text('CV-AWARE SHORT ANSWER', style: PR.labelCaps),
      const SizedBox(height: 12),
      for (int i = 0; i < mockTechShort.length; i++) ...[_shortBlock(i), const SizedBox(height: 14)],

      const SizedBox(height: 6),
      SizedBox(height: 48, child: FilledButton(onPressed: () => setState(() => _phase = _Phase.result), style: FilledButton.styleFrom(backgroundColor: PRColors.primary, foregroundColor: Colors.white, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14))), child: const Text('Submit assessment', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w600)))),
    ]);
  }

  Widget _mcqBlock(int qi) {
    final q = mockTechMcq[qi];
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Text(q.q, style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w500, color: PRColors.foreground)),
      const SizedBox(height: 8),
      for (int oi = 0; oi < q.opts.length; oi++) ...[
        InkWell(
          borderRadius: BorderRadius.circular(10),
          onTap: () => setState(() => _mcq[qi] = oi),
          child: Container(
            padding: const EdgeInsets.symmetric(horizontal: 13, vertical: 11),
            decoration: BoxDecoration(color: _mcq[qi] == oi ? PRColors.primary.withValues(alpha: 0.08) : PRColors.card, border: Border.all(color: _mcq[qi] == oi ? PRColors.primary : PRColors.border, width: 1.5), borderRadius: BorderRadius.circular(10)),
            child: Text(q.opts[oi], style: const TextStyle(fontSize: 13, color: PRColors.foreground)),
          ),
        ),
        if (oi < q.opts.length - 1) const SizedBox(height: 7),
      ],
    ]);
  }

  Widget _shortBlock(int i) {
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Text(mockTechShort[i].q, style: const TextStyle(fontSize: 13, color: PRColors.foreground)),
      const SizedBox(height: 7),
      TextField(
        minLines: 3,
        maxLines: 5,
        onChanged: (v) => _short[i] = v,
        decoration: InputDecoration(
          hintText: mockTechShort[i].placeholder,
          isDense: true,
          filled: true,
          fillColor: PRColors.card,
          contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
          border: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: const BorderSide(color: PRColors.border)),
          enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: const BorderSide(color: PRColors.border)),
          focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: const BorderSide(color: PRColors.primary, width: 1.5)),
        ),
      ),
    ]);
  }

  Widget _result() {
    return Padding(
      padding: const EdgeInsets.fromLTRB(18, 24, 18, 22),
      child: Column(children: [
        const SizedBox(height: 16),
        Container(width: 64, height: 64, alignment: Alignment.center, decoration: BoxDecoration(shape: BoxShape.circle, color: PRColors.primary.withValues(alpha: 0.14)), child: const Icon(Icons.check, size: 28, color: PRColors.primary)),
        const SizedBox(height: 16),
        Text('Submitted · scored $technicalResultScore', style: PR.serif(22), textAlign: TextAlign.center),
        const SizedBox(height: 10),
        Text(
          widget.practice ? 'Your technical run is scored and logged for review.' : technicalResultNote,
          textAlign: TextAlign.center,
          style: const TextStyle(fontSize: 13.5, color: PRColors.muted, height: 1.5),
        ),
        const Spacer(),
        SizedBox(width: double.infinity, height: 48, child: FilledButton(onPressed: () => Navigator.pop(context), style: FilledButton.styleFrom(backgroundColor: PRColors.primary, foregroundColor: Colors.white, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14))), child: const Text('Back to drive', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w600)))),
      ]),
    );
  }
}
