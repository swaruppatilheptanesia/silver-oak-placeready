import 'dart:math' as math;
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../core/test_proctor.dart';
import '../mock/assessment_fixtures.dart';
import '../theme.dart';

/// Shared building blocks for the graded-assessment journey screens:
/// the multi-format question renderer, the score ring, the per-question
/// evaluation pill and the 5-tier band helpers. Kept out of pr_widgets.dart
/// (owned elsewhere) but built purely on PRColors / PR tokens.

// ---- editor / code surface tones (prototype's near-black green editor) ----
const _editorBg = Color(0xFF15221B);
const _editorBar = Color(0xFF10190F);
const _editorFg = Color(0xFFE4EFE8);
const _editorMuted = Color(0xFF8FA79A);

/// 5-tier readiness band label from a marks-weighted percentage.
/// Mirrors prototype: >=91 Highly Recommended … else Beginner.
String bandLabelFor(int pct) => pct >= 91
    ? 'Highly Recommended'
    : pct >= 76
        ? 'Placement Ready'
        : pct >= 61
            ? 'Job Ready'
            : pct >= 41
                ? 'Developing'
                : 'Beginner';

const _developingAmber = Color(0xFFDC910E); // hsl(38 88% 46%)

Color bandColorFor(int pct) => pct >= 76
    ? PRColors.primary
    : pct >= 61
        ? PRColors.chart3
        : pct >= 41
            ? _developingAmber
            : PRColors.secondary;

Color evalColor(QEval ev) => switch (ev) {
      QEval.auto => PRColors.primary,
      QEval.ai => PRColors.secondary,
      QEval.manual => PRColors.chart3,
    };

/// Per-question evaluation pill (Auto-scored / AI-evaluated / Manual review).
class EvalPill extends StatelessWidget {
  final QEval ev;
  const EvalPill(this.ev, {super.key});
  @override
  Widget build(BuildContext context) {
    final label = evalMeta(ev).$1;
    final c = evalColor(ev);
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
      decoration: BoxDecoration(color: c.withValues(alpha: 0.12), borderRadius: BorderRadius.circular(999)),
      child: Text(label.toUpperCase(),
          style: TextStyle(fontSize: 9.5, fontWeight: FontWeight.w700, letterSpacing: 0.3, color: c)),
    );
  }
}

/// Score ring showing "{pct}%" over a band-coloured arc + muted track.
class ScoreRing extends StatelessWidget {
  final int pct;
  final double size;
  final Color color;
  final String sub;
  final String? centerText; // overrides "{pct}%" (e.g. aptitude "74 / 100")
  const ScoreRing({super.key, required this.pct, this.size = 132, required this.color, this.sub = 'auto-scored', this.centerText});

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      width: size,
      height: size,
      child: CustomPaint(
        painter: _RingPaint(pct / 100, color, size * 0.083),
        child: Center(
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            Text(centerText ?? '$pct%', style: PR.mono(size * 0.26)),
            const SizedBox(height: 2),
            Text(sub, style: TextStyle(fontSize: size * 0.08, color: PRColors.muted)),
          ]),
        ),
      ),
    );
  }
}

class _RingPaint extends CustomPainter {
  final double pct;
  final Color color;
  final double stroke;
  _RingPaint(this.pct, this.color, this.stroke);
  @override
  void paint(Canvas canvas, Size size) {
    final center = (Offset.zero & size).center;
    final radius = (size.width - stroke) / 2;
    canvas.drawCircle(center, radius, Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = stroke
      ..color = PRColors.muted.withValues(alpha: 0.28));
    canvas.drawArc(Rect.fromCircle(center: center, radius: radius), -math.pi / 2, 2 * math.pi * pct.clamp(0, 1), false,
        Paint()
          ..style = PaintingStyle.stroke
          ..strokeCap = StrokeCap.round
          ..strokeWidth = stroke
          ..color = color);
  }

  @override
  bool shouldRepaint(_RingPaint old) => old.pct != pct || old.color != color;
}

/// Renders any question family. `resp` is the current per-question answer map;
/// `onSet` merges a patch into it (the parent owns the map + setState).
class QuestionRenderer extends StatelessWidget {
  final AItem q;
  final Map<String, dynamic> resp;
  final void Function(Map<String, dynamic> patch) onSet;
  /// SR 39: called when a paste into an answer field is blocked (the player logs it).
  final VoidCallback? onPasteBlocked;
  const QuestionRenderer({super.key, required this.q, required this.resp, required this.onSet, this.onPasteBlocked});

  /// Paste is disabled in every typed answer: no clipboard toolbar + large-insert guard (SR 39).
  List<TextInputFormatter> get _noPaste => [PasteGuardFormatter(onBlocked: onPasteBlocked)];

  @override
  Widget build(BuildContext context) {
    return switch (q.fam) {
      QFamily.single => _single(),
      QFamily.multi => _multi(),
      QFamily.short => _short(),
      QFamily.long => _long(),
      QFamily.match => _match(),
      QFamily.order => _order(),
      QFamily.code || QFamily.sql => _code(),
      QFamily.upload => _upload(),
      QFamily.record => _record(),
      QFamily.dragdrop => _dragdrop(),
      QFamily.hotspot => _hotspot(),
      QFamily.matrix => _matrix(),
      QFamily.rating => _rating(),
      QFamily.passage => _passage(),
    };
  }

  // ---- shared bits ----
  Widget _optionRow(String label, bool sel, VoidCallback onTap, {bool check = false}) => InkWell(
        borderRadius: BorderRadius.circular(11),
        onTap: onTap,
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
          decoration: BoxDecoration(
            color: sel ? PRColors.primary.withValues(alpha: 0.07) : PRColors.card,
            border: Border.all(color: sel ? PRColors.primary : PRColors.border, width: 1.5),
            borderRadius: BorderRadius.circular(11),
          ),
          child: Row(children: [
            Container(
              width: 22,
              height: 22,
              alignment: Alignment.center,
              decoration: BoxDecoration(
                shape: check ? BoxShape.rectangle : BoxShape.circle,
                borderRadius: check ? BorderRadius.circular(6) : null,
                border: Border.all(color: sel ? PRColors.primary : PRColors.border, width: 1.5),
                color: sel ? PRColors.primary : Colors.transparent,
              ),
              child: sel
                  ? Container(width: 8, height: 8, decoration: BoxDecoration(color: Colors.white, shape: check ? BoxShape.rectangle : BoxShape.circle, borderRadius: check ? BorderRadius.circular(2) : null))
                  : null,
            ),
            const SizedBox(width: 11),
            Expanded(child: Text(label, style: const TextStyle(fontSize: 13.5, color: PRColors.foreground))),
          ]),
        ),
      );

  InputDecoration _dec(String? hint) => InputDecoration(
        hintText: hint,
        isDense: true,
        contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
        filled: true,
        fillColor: PRColors.card,
        border: OutlineInputBorder(borderRadius: BorderRadius.circular(11), borderSide: const BorderSide(color: PRColors.border)),
        enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(11), borderSide: const BorderSide(color: PRColors.border)),
        focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(11), borderSide: const BorderSide(color: PRColors.primary, width: 1.5)),
      );

  // ---- families ----
  Widget _single() {
    if (q.dropdown) {
      return DropdownButtonFormField<int>(
        initialValue: resp['v'] as int?,
        decoration: _dec('Select an option…'),
        items: [for (int i = 0; i < q.options.length; i++) DropdownMenuItem(value: i, child: Text(q.options[i]))],
        onChanged: (v) => onSet({'v': v}),
      );
    }
    return Column(children: [
      for (int i = 0; i < q.options.length; i++) ...[
        _optionRow(q.options[i], resp['v'] == i, () => onSet({'v': i})),
        if (i < q.options.length - 1) const SizedBox(height: 9),
      ],
    ]);
  }

  Widget _multi() {
    final arr = List<int>.from((resp['multi'] as List?) ?? const []);
    return Column(children: [
      for (int i = 0; i < q.options.length; i++) ...[
        _optionRow(q.options[i], arr.contains(i), () {
          final a = List<int>.from(arr);
          a.contains(i) ? a.remove(i) : a.add(i);
          onSet({'multi': a});
        }, check: true),
        if (i < q.options.length - 1) const SizedBox(height: 9),
      ],
    ]);
  }

  Widget _short() {
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      if (q.snippet != null) ...[
        Container(
          width: double.infinity,
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
          decoration: BoxDecoration(color: _editorBg, borderRadius: BorderRadius.circular(10)),
          child: Text(q.snippet!, style: PR.mono(12.5, weight: FontWeight.w400, color: _editorFg)),
        ),
        const SizedBox(height: 12),
      ],
      if (q.blank != null) ...[
        Text(q.blank!, style: const TextStyle(fontSize: 15, color: PRColors.foreground, height: 1.7)),
        const SizedBox(height: 13),
      ],
      Row(children: [
        if (q.suffix != null) ...[Text(q.suffix!, style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w700, color: PRColors.muted)), const SizedBox(width: 10)],
        Expanded(
          child: TextFormField(
            initialValue: resp['v'] as String?,
            contextMenuBuilder: noPasteContextMenu,
            inputFormatters: _noPaste,
            decoration: _dec(q.placeholder ?? 'Your answer'),
            onChanged: (v) => onSet({'v': v}),
          ),
        ),
      ]),
    ]);
  }

  Widget _long() {
    final txt = (resp['v'] as String?) ?? '';
    final words = txt.trim().isEmpty ? 0 : txt.trim().split(RegExp(r'\s+')).length;
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      if (q.scenario != null) ...[
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 15, vertical: 13),
          decoration: BoxDecoration(color: PRColors.accent, border: Border.all(color: PRColors.border), borderRadius: BorderRadius.circular(11)),
          child: Text(q.scenario!, style: const TextStyle(fontSize: 13, color: PRColors.accentFg, height: 1.55)),
        ),
        const SizedBox(height: 12),
      ],
      if (q.figure != null) ...[Center(child: _figure(q.figure!)), const SizedBox(height: 13)],
      TextFormField(
        initialValue: txt,
        contextMenuBuilder: noPasteContextMenu,
        inputFormatters: _noPaste,
        minLines: 5,
        maxLines: 10,
        decoration: _dec(q.placeholder ?? 'Write your response…'),
        onChanged: (v) => onSet({'v': v}),
      ),
      const SizedBox(height: 6),
      Align(alignment: Alignment.centerRight, child: Text('$words words', style: const TextStyle(fontSize: 11, color: PRColors.muted))),
    ]);
  }

  Widget _figure(String kind) => Container(
        width: 260,
        height: 120,
        decoration: BoxDecoration(color: PRColors.card, border: Border.all(color: PRColors.border), borderRadius: BorderRadius.circular(10)),
        child: kind == 'bars'
            ? CustomPaint(painter: _BarsPaint())
            : Center(child: Text(kind == 'flow' ? 'Start → x = 5 → Print x → End' : 'Labelled diagram', style: PR.mono(11, weight: FontWeight.w400, color: PRColors.accentFg))),
      );

  Widget _match() {
    final picks = Map<int, String>.from((resp['match'] as Map?)?.cast<int, String>() ?? const {});
    return Column(children: [
      for (int i = 0; i < q.left.length; i++) ...[
        Row(children: [
          Expanded(
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 13, vertical: 11),
              decoration: BoxDecoration(color: PRColors.card, border: Border.all(color: PRColors.border, width: 1.5), borderRadius: BorderRadius.circular(10)),
              child: Text(q.left[i], style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: PRColors.foreground)),
            ),
          ),
          const Padding(padding: EdgeInsets.symmetric(horizontal: 8), child: Text('→', style: TextStyle(color: PRColors.muted))),
          Expanded(
            flex: 2,
            child: DropdownButtonFormField<String>(
              initialValue: picks[i],
              isExpanded: true,
              decoration: _dec('Match…'),
              items: [for (final r in q.right) DropdownMenuItem(value: r, child: Text(r, overflow: TextOverflow.ellipsis))],
              onChanged: (v) {
                final p = Map<int, String>.from(picks);
                if (v != null) p[i] = v;
                onSet({'match': p});
              },
            ),
          ),
        ]),
        if (i < q.left.length - 1) const SizedBox(height: 11),
      ],
    ]);
  }

  Widget _order() {
    final items = List<String>.from((resp['order'] as List?) ?? q.orderItems);
    void move(int i, int d) {
      final j = i + d;
      if (j < 0 || j >= items.length) return;
      final a = List<String>.from(items);
      final t = a[i];
      a[i] = a[j];
      a[j] = t;
      onSet({'order': a});
    }

    return Column(children: [
      for (int i = 0; i < items.length; i++) ...[
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
          decoration: BoxDecoration(color: PRColors.card, border: Border.all(color: PRColors.border, width: 1.5), borderRadius: BorderRadius.circular(11)),
          child: Row(children: [
            Container(width: 26, height: 26, alignment: Alignment.center, decoration: BoxDecoration(color: PRColors.accent, borderRadius: BorderRadius.circular(8)), child: Text('${i + 1}', style: PR.mono(12, color: PRColors.accentFg))),
            const SizedBox(width: 11),
            Expanded(child: Text(items[i], style: const TextStyle(fontSize: 13.5, color: PRColors.foreground))),
            _iconBtn(Icons.keyboard_arrow_up, () => move(i, -1)),
            const SizedBox(width: 6),
            _iconBtn(Icons.keyboard_arrow_down, () => move(i, 1)),
          ]),
        ),
        if (i < items.length - 1) const SizedBox(height: 9),
      ],
    ]);
  }

  Widget _iconBtn(IconData icon, VoidCallback onTap) => InkWell(
        borderRadius: BorderRadius.circular(8),
        onTap: onTap,
        child: Container(width: 32, height: 32, alignment: Alignment.center, decoration: BoxDecoration(color: PRColors.card, border: Border.all(color: PRColors.border), borderRadius: BorderRadius.circular(8)), child: Icon(icon, size: 18, color: PRColors.foreground)),
      );

  Widget _code() {
    final lang = q.fam == QFamily.sql ? 'SQL' : q.lang;
    final val = (resp['v'] as String?) ?? q.starter;
    final ran = resp['ran'] == true;
    final isSql = q.fam == QFamily.sql;
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Container(
        decoration: const BoxDecoration(color: _editorBar, borderRadius: BorderRadius.vertical(top: Radius.circular(10))),
        padding: const EdgeInsets.symmetric(horizontal: 13, vertical: 8),
        child: Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
          Text(lang, style: PR.mono(11.5, color: const Color(0xFFA8C0B4))),
          const Text('Editor', style: TextStyle(fontSize: 10.5, color: _editorMuted)),
        ]),
      ),
      Container(
        decoration: const BoxDecoration(color: _editorBg, borderRadius: BorderRadius.vertical(bottom: Radius.circular(10))),
        padding: const EdgeInsets.symmetric(horizontal: 13, vertical: 11),
        child: TextFormField(
          initialValue: val,
          contextMenuBuilder: noPasteContextMenu,
          inputFormatters: _noPaste,
          minLines: 6,
          maxLines: 14,
          cursorColor: _editorFg,
          style: PR.mono(12.5, weight: FontWeight.w400, color: _editorFg),
          decoration: const InputDecoration(isDense: true, filled: false, border: InputBorder.none, enabledBorder: InputBorder.none, focusedBorder: InputBorder.none, contentPadding: EdgeInsets.zero),
          onChanged: (v) => onSet({'v': v}),
        ),
      ),
      const SizedBox(height: 11),
      Row(children: [
        OutlinedButton(
          onPressed: () => onSet({'ran': true}),
          style: OutlinedButton.styleFrom(side: const BorderSide(color: PRColors.primary), foregroundColor: PRColors.primary, minimumSize: const Size(0, 38), padding: const EdgeInsets.symmetric(horizontal: 16), shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(9))),
          child: Text(isSql ? 'Run query' : 'Run tests', style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600)),
        ),
        const SizedBox(width: 11),
        Expanded(child: Text(q.tests > 0 ? '${q.tests} hidden test cases' : 'Evaluated on submit', style: const TextStyle(fontSize: 11.5, color: PRColors.muted))),
      ]),
      if (ran) ...[
        const SizedBox(height: 11),
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 13, vertical: 10),
          decoration: BoxDecoration(color: PRColors.primary.withValues(alpha: 0.08), border: Border.all(color: PRColors.primary.withValues(alpha: 0.3)), borderRadius: BorderRadius.circular(9)),
          child: Row(children: [
            const Icon(Icons.check_circle_outline, size: 15, color: PRColors.primary),
            const SizedBox(width: 8),
            Expanded(child: Text(isSql ? 'Query executed · 3 rows returned' : 'Compiled · sample tests passed', style: const TextStyle(fontSize: 12.5, color: PRColors.primary))),
          ]),
        ),
      ],
    ]);
  }

  Widget _upload() {
    final file = resp['file'] as String?;
    return InkWell(
      borderRadius: BorderRadius.circular(13),
      onTap: () => onSet({'file': q.uploadSample ?? 'upload.${q.uploadKind == 'image' ? 'png' : q.uploadKind == 'video' ? 'mp4' : 'pdf'}'}),
      child: Container(
        width: double.infinity,
        constraints: const BoxConstraints(minHeight: 150),
        padding: const EdgeInsets.all(20),
        decoration: BoxDecoration(
          color: file != null ? PRColors.primary.withValues(alpha: 0.06) : PRColors.card,
          borderRadius: BorderRadius.circular(13),
        ),
        foregroundDecoration: _DashBorder(color: file != null ? PRColors.primary : PRColors.border, radius: 13),
        child: Column(mainAxisAlignment: MainAxisAlignment.center, children: [
          Icon(file != null ? Icons.check_circle : Icons.upload_file, size: 26, color: file != null ? PRColors.primary : PRColors.muted),
          const SizedBox(height: 10),
          Text(file ?? 'Drop your ${q.uploadKind} here or tap to browse', style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w600, color: PRColors.foreground), textAlign: TextAlign.center),
          if (q.uploadHint.isNotEmpty) ...[const SizedBox(height: 5), Text(q.uploadHint, style: const TextStyle(fontSize: 11.5, color: PRColors.muted))],
        ]),
      ),
    );
  }

  Widget _record() {
    final on = resp['rec'] == true;
    return Column(children: [
      Text('${q.uploadKind == 'video' ? 'Camera + mic' : 'Microphone'} · up to ${q.recordLimit}', style: const TextStyle(fontSize: 12, color: PRColors.muted)),
      const SizedBox(height: 13),
      InkWell(
        borderRadius: BorderRadius.circular(999),
        onTap: () => onSet({'rec': !on}),
        child: Container(width: 80, height: 80, alignment: Alignment.center, decoration: BoxDecoration(shape: BoxShape.circle, color: on ? PRColors.destructive : PRColors.primary, boxShadow: PR.shadowMd), child: Icon(q.uploadKind == 'video' ? Icons.videocam : Icons.mic, size: 30, color: Colors.white)),
      ),
      const SizedBox(height: 13),
      Text(on ? '● 00:07 recording…' : '00:00', style: PR.mono(15, color: on ? PRColors.destructive : PRColors.muted)),
      const SizedBox(height: 10),
      if (on) _waveBars() else Text(q.ev == QEval.ai ? 'AI transcribes & scores fluency, confidence and content' : 'Recording stored for review', style: const TextStyle(fontSize: 11.5, color: PRColors.muted)),
    ]);
  }

  Widget _waveBars() => Row(mainAxisAlignment: MainAxisAlignment.center, crossAxisAlignment: CrossAxisAlignment.end, children: [
        for (final h in const <double>[6, 14, 22, 12, 18, 9, 20, 13, 7, 16, 10, 19])
          Padding(padding: const EdgeInsets.symmetric(horizontal: 1.5), child: Container(width: 4, height: h, decoration: BoxDecoration(color: PRColors.primary, borderRadius: BorderRadius.circular(2)))),
      ]);

  Widget _dragdrop() {
    final asg = Map<int, String>.from((resp['assign'] as Map?)?.cast<int, String>() ?? const {});
    final used = asg.values.toSet();
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Wrap(spacing: 8, runSpacing: 8, children: [
        for (final l in q.ddLabels)
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 13, vertical: 8),
            decoration: BoxDecoration(color: used.contains(l) ? PRColors.muted.withValues(alpha: 0.2) : PRColors.accent, border: Border.all(color: PRColors.border, width: 1.5), borderRadius: BorderRadius.circular(999)),
            child: Text(l, style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600, color: used.contains(l) ? PRColors.muted : PRColors.accentFg)),
          ),
      ]),
      const SizedBox(height: 14),
      for (int i = 0; i < q.ddTargets.length; i++) ...[
        Row(children: [
          Expanded(child: Text(q.ddTargets[i], style: const TextStyle(fontSize: 13, color: PRColors.foreground))),
          const SizedBox(width: 12),
          Expanded(
            child: DropdownButtonFormField<String>(
              initialValue: asg[i],
              isExpanded: true,
              decoration: _dec('Drop label…'),
              items: [for (final l in q.ddLabels) DropdownMenuItem(value: l, child: Text(l))],
              onChanged: (v) {
                final a = Map<int, String>.from(asg);
                if (v != null) a[i] = v;
                onSet({'assign': a});
              },
            ),
          ),
        ]),
        if (i < q.ddTargets.length - 1) const SizedBox(height: 10),
      ],
    ]);
  }

  Widget _hotspot() {
    final picked = resp['spot'] as int?;
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Text('Click the correct area', style: const TextStyle(fontSize: 12.5, color: PRColors.muted)),
      const SizedBox(height: 10),
      LayoutBuilder(builder: (context, c) {
        final w = c.maxWidth;
        final h = w * (200 / 360);
        return SizedBox(
          width: w,
          height: h,
          child: Stack(children: [
            Container(decoration: BoxDecoration(color: PRColors.accent.withValues(alpha: 0.4), border: Border.all(color: PRColors.border), borderRadius: BorderRadius.circular(12))),
            for (int i = 0; i < q.regions.length; i++)
              Positioned(
                left: q.regions[i].x / 360 * w,
                top: q.regions[i].y / 200 * h,
                width: q.regions[i].w / 360 * w,
                height: q.regions[i].h / 200 * h,
                child: GestureDetector(
                  onTap: () => onSet({'spot': i}),
                  child: Container(
                    alignment: Alignment.center,
                    decoration: BoxDecoration(color: picked == i ? PRColors.primary.withValues(alpha: 0.22) : PRColors.card, border: Border.all(color: picked == i ? PRColors.primary : PRColors.border, width: picked == i ? 2 : 1.2), borderRadius: BorderRadius.circular(8)),
                    child: Text(q.regions[i].label, style: TextStyle(fontSize: 11, color: picked == i ? PRColors.primary : PRColors.muted)),
                  ),
                ),
              ),
          ]),
        );
      }),
    ]);
  }

  Widget _matrix() {
    final vals = Map<int, int>.from((resp['matrix'] as Map?)?.cast<int, int>() ?? const {});
    return Column(children: [
      for (int i = 0; i < q.matrixRows.length; i++) ...[
        Row(children: [
          Expanded(child: Text(q.matrixRows[i], style: const TextStyle(fontSize: 13, color: PRColors.foreground))),
          Row(children: [
            for (int n = 1; n <= q.matrixScale; n++) ...[
              _scaleBtn('$n', vals[i] == n, () {
                final a = Map<int, int>.from(vals);
                a[i] = n;
                onSet({'matrix': a});
              }),
              if (n < q.matrixScale) const SizedBox(width: 6),
            ],
          ]),
        ]),
        if (i < q.matrixRows.length - 1) const SizedBox(height: 10),
      ],
    ]);
  }

  Widget _rating() {
    final cur = (resp['v'] as int?) ?? 0;
    return Wrap(spacing: 7, runSpacing: 7, children: [
      for (int n = 1; n <= q.ratingMax; n++) _scaleBtn('$n', cur == n, () => onSet({'v': n}), size: 40),
    ]);
  }

  Widget _scaleBtn(String label, bool sel, VoidCallback onTap, {double size = 34}) => InkWell(
        borderRadius: BorderRadius.circular(size >= 40 ? 10 : 8),
        onTap: onTap,
        child: Container(
          width: size,
          height: size,
          alignment: Alignment.center,
          decoration: BoxDecoration(color: sel ? PRColors.primary : PRColors.card, border: Border.all(color: sel ? PRColors.primary : PRColors.border, width: 1.5), borderRadius: BorderRadius.circular(size >= 40 ? 10 : 8)),
          child: Text(label, style: PR.mono(size >= 40 ? 14 : 12.5, color: sel ? Colors.white : PRColors.foreground)),
        ),
      );

  Widget _passage() {
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      if (q.passageAudio) ...[
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 15, vertical: 13),
          decoration: BoxDecoration(color: PRColors.accent.withValues(alpha: 0.5), border: Border.all(color: PRColors.border), borderRadius: BorderRadius.circular(12)),
          child: Row(children: [
            InkWell(onTap: () => onSet({'played': true}), borderRadius: BorderRadius.circular(999), child: Container(width: 42, height: 42, alignment: Alignment.center, decoration: const BoxDecoration(shape: BoxShape.circle, color: PRColors.primary), child: const Icon(Icons.play_arrow, size: 20, color: Colors.white))),
            const SizedBox(width: 12),
            Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              ClipRRect(borderRadius: BorderRadius.circular(999), child: LinearProgressIndicator(value: resp['played'] == true ? 1 : 0, minHeight: 6, backgroundColor: PRColors.muted.withValues(alpha: 0.35), color: PRColors.primary)),
              const SizedBox(height: 6),
              const Text('Listening passage · 0:42', style: TextStyle(fontSize: 11.5, color: PRColors.muted)),
            ])),
          ]),
        ),
        const SizedBox(height: 14),
      ],
      if (q.passage != null) ...[
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
          decoration: BoxDecoration(color: PRColors.card, border: Border.all(color: PRColors.border), borderRadius: BorderRadius.circular(12)),
          child: Text(q.passage!, style: const TextStyle(fontSize: 13, height: 1.65, color: PRColors.foreground)),
        ),
        const SizedBox(height: 14),
      ],
      Text(q.sub ?? 'Answer the question below.', style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: PRColors.foreground)),
      const SizedBox(height: 10),
      if (q.subOptions.isNotEmpty)
        Column(children: [
          for (int i = 0; i < q.subOptions.length; i++) ...[
            _optionRow(q.subOptions[i], resp['v'] == i, () => onSet({'v': i})),
            if (i < q.subOptions.length - 1) const SizedBox(height: 9),
          ],
        ])
      else
        TextFormField(
          initialValue: resp['v'] as String?,
          contextMenuBuilder: noPasteContextMenu,
          inputFormatters: _noPaste,
          decoration: _dec(q.placeholder ?? 'Your answer'),
          onChanged: (v) => onSet({'v': v}),
        ),
    ]);
  }
}

class _BarsPaint extends CustomPainter {
  @override
  void paint(Canvas canvas, Size size) {
    const bars = [46.0, 74, 38, 64, 52];
    final colors = [PRColors.chart1, PRColors.chart2, PRColors.chart3, PRColors.chart4, PRColors.chart5];
    final bw = size.width / (bars.length * 1.6);
    final gap = bw * 0.6;
    for (int i = 0; i < bars.length; i++) {
      final h = bars[i] / 74 * (size.height - 20);
      final x = 14 + i * (bw + gap);
      canvas.drawRRect(RRect.fromRectAndRadius(Rect.fromLTWH(x, size.height - 12 - h, bw, h), const Radius.circular(3)), Paint()..color = colors[i % colors.length]);
    }
  }

  @override
  bool shouldRepaint(_) => false;
}

/// Dashed rounded-rect border used by the upload drop zone.
class _DashBorder extends Decoration {
  final Color color;
  final double radius;
  const _DashBorder({required this.color, required this.radius});
  @override
  BoxPainter createBoxPainter([VoidCallback? onChanged]) => _DashPainter(color, radius);
}

class _DashPainter extends BoxPainter {
  final Color color;
  final double radius;
  _DashPainter(this.color, this.radius);
  @override
  void paint(Canvas canvas, Offset offset, ImageConfiguration cfg) {
    final rect = offset & cfg.size!;
    final rrect = RRect.fromRectAndRadius(rect.deflate(0.75), Radius.circular(radius));
    final path = Path()..addRRect(rrect);
    final dashed = Path();
    for (final metric in path.computeMetrics()) {
      double d = 0;
      while (d < metric.length) {
        dashed.addPath(metric.extractPath(d, d + 6), Offset.zero);
        d += 11;
      }
    }
    canvas.drawPath(dashed, Paint()..color = color..style = PaintingStyle.stroke..strokeWidth = 1.5);
  }
}
