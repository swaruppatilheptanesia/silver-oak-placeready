import 'dart:math' as math;
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../core/pr_service.dart' show CodeRunResultDto;
import '../core/test_proctor.dart';
import '../mock/assessment_fixtures.dart';
import '../theme.dart';
import '../widgets/code_question_editor.dart';
import '../widgets/ui.dart' show Pressable;

/// Shared building blocks for the graded-assessment journey screens:
/// the multi-format question renderer, the score ring, the per-question
/// evaluation pill and the 5-tier band helpers. Kept out of pr_widgets.dart
/// (owned elsewhere) but built purely on PRColors / PR tokens.

// ---- editor / code surface tones (prototype's near-black green editor) ----
const _editorBg = Color(0xFF15221B);
const _editorFg = Color(0xFFE4EFE8);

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

Color evalColor(QEval ev, [PrTokens? pr]) => switch (ev) {
      QEval.auto => pr?.priText ?? PRColors.primary,
      QEval.ai => pr?.violet ?? PRColors.secondary,
      QEval.manual => pr?.amberText ?? PRColors.chart3,
    };

/// Per-question evaluation pill (Auto-scored / AI-evaluated / Manual review).
class EvalPill extends StatelessWidget {
  final QEval ev;
  const EvalPill(this.ev, {super.key});
  @override
  Widget build(BuildContext context) {
    final label = evalMeta(ev).$1;
    final c = evalColor(ev, context.pr);
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
      decoration: BoxDecoration(color: c.withValues(alpha: 0.12), borderRadius: BorderRadius.circular(999)),
      child: Text(label, style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w600, color: c)),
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
        painter: _RingPaint(pct / 100, color, size * 0.083, context.pr.surface2),
        child: Center(
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            Text(centerText ?? '$pct%', style: PR.mono(size * 0.26, color: context.pr.ink)),
            const SizedBox(height: 2),
            Text(sub, style: TextStyle(fontSize: size * 0.08, color: context.pr.ink3)),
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
  final Color track;
  _RingPaint(this.pct, this.color, this.stroke, this.track);
  @override
  void paint(Canvas canvas, Size size) {
    final center = (Offset.zero & size).center;
    final radius = (size.width - stroke) / 2;
    canvas.drawCircle(center, radius, Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = stroke
      ..color = track);
    canvas.drawArc(Rect.fromCircle(center: center, radius: radius), -math.pi / 2, 2 * math.pi * pct.clamp(0, 1), false,
        Paint()
          ..style = PaintingStyle.stroke
          ..strokeCap = StrokeCap.round
          ..strokeWidth = stroke
          ..color = color);
  }

  @override
  bool shouldRepaint(_RingPaint old) => old.pct != pct || old.color != color || old.track != track;
}

/// Renders any question family. `resp` is the current per-question answer map;
/// `onSet` merges a patch into it (the parent owns the map + setState).
class QuestionRenderer extends StatelessWidget {
  final AItem q;
  final Map<String, dynamic> resp;
  final void Function(Map<String, dynamic> patch) onSet;
  /// SR 39: called when a paste into an answer field is blocked (the player logs it).
  final VoidCallback? onPasteBlocked;
  /// SR 17: runs a coding / SQL answer on the server (null = no runner → Run disabled).
  final Future<CodeRunResultDto> Function(AItem q, String language, String source, String? stdin)? onRunCode;
  const QuestionRenderer({super.key, required this.q, required this.resp, required this.onSet, this.onPasteBlocked, this.onRunCode});

  @override
  Widget build(BuildContext context) => _QR(q, resp, onSet, onPasteBlocked, onRunCode, context.pr).build();
}

/// Builds one question family against the theme tokens (dark mode aware).
class _QR {
  final AItem q;
  final Map<String, dynamic> resp;
  final void Function(Map<String, dynamic> patch) onSet;
  final VoidCallback? onPasteBlocked;
  final Future<CodeRunResultDto> Function(AItem q, String language, String source, String? stdin)? onRunCode;
  final PrTokens pr;
  _QR(this.q, this.resp, this.onSet, this.onPasteBlocked, this.onRunCode, this.pr);

  List<TextInputFormatter> get _noPaste => [PasteGuardFormatter(onBlocked: onPasteBlocked)];

  Widget build() {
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
  Widget _optionRow(String label, bool sel, VoidCallback onTap, {bool check = false, int index = 0}) => _OptionRow(
        label: label,
        letter: String.fromCharCode(65 + (index % 26)),
        selected: sel,
        multi: check,
        onTap: onTap,
      );

  InputDecoration _dec(String? hint) => InputDecoration(hintText: hint); // themed by buildTheme()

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
        _optionRow(q.options[i], resp['v'] == i, () => onSet({'v': i}), index: i),
        if (i < q.options.length - 1) const SizedBox(height: 10),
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
        }, check: true, index: i),
        if (i < q.options.length - 1) const SizedBox(height: 10),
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
        Text(q.blank!, style: TextStyle(fontSize: 15, color: pr.ink, height: 1.7)),
        const SizedBox(height: 13),
      ],
      Row(children: [
        if (q.suffix != null) ...[Text(q.suffix!, style: TextStyle(fontSize: 15, fontWeight: FontWeight.w700, color: pr.ink3)), const SizedBox(width: 10)],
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
          decoration: BoxDecoration(color: pr.priSoft, border: Border.all(color: pr.line2), borderRadius: BorderRadius.circular(11)),
          child: Text(q.scenario!, style: TextStyle(fontSize: 13, color: pr.priText, height: 1.55)),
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
      Align(alignment: Alignment.centerRight, child: Text('$words words', style: TextStyle(fontSize: 11, color: pr.ink3))),
    ]);
  }

  Widget _figure(String kind) => Container(
        width: 260,
        height: 120,
        decoration: BoxDecoration(color: pr.surface, border: Border.all(color: pr.line2), borderRadius: BorderRadius.circular(10)),
        child: kind == 'bars'
            ? CustomPaint(painter: _BarsPaint())
            : Center(child: Text(kind == 'flow' ? 'Start → x = 5 → Print x → End' : 'Labelled diagram', style: PR.mono(11, weight: FontWeight.w400, color: pr.priText))),
      );

  Widget _match() {
    final picks = Map<int, String>.from((resp['match'] as Map?)?.cast<int, String>() ?? const {});
    return Column(children: [
      for (int i = 0; i < q.left.length; i++) ...[
        Row(children: [
          Expanded(
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 13, vertical: 11),
              decoration: BoxDecoration(color: pr.surface, border: Border.all(color: pr.line2, width: 1.5), borderRadius: BorderRadius.circular(10)),
              child: Text(q.left[i], style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: pr.ink)),
            ),
          ),
          Padding(padding: EdgeInsets.symmetric(horizontal: 8), child: Text('→', style: TextStyle(color: pr.ink3))),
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
          decoration: BoxDecoration(color: pr.surface, border: Border.all(color: pr.line2, width: 1.5), borderRadius: BorderRadius.circular(11)),
          child: Row(children: [
            Container(width: 26, height: 26, alignment: Alignment.center, decoration: BoxDecoration(color: pr.priSoft, borderRadius: BorderRadius.circular(8)), child: Text('${i + 1}', style: PR.mono(12, color: pr.priText))),
            const SizedBox(width: 11),
            Expanded(child: Text(items[i], style: TextStyle(fontSize: 13.5, color: pr.ink))),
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
        child: Container(width: 32, height: 32, alignment: Alignment.center, decoration: BoxDecoration(color: pr.surface, border: Border.all(color: pr.line2), borderRadius: BorderRadius.circular(8)), child: Icon(icon, size: 18, color: pr.ink)),
      );

  /// Coding / SQL (SR 17): syntax-highlighted editor, language picker, Run against sample tests.
  Widget _code() => CodeQuestionEditor(
        q: q,
        resp: resp,
        onSet: onSet,
        onPasteBlocked: onPasteBlocked,
        onRun: onRunCode == null ? null : (lang, source, stdin) => onRunCode!(q, lang, source, stdin),
      );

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
          color: file != null ? pr.priSoft : pr.surface,
          borderRadius: BorderRadius.circular(13),
        ),
        foregroundDecoration: _DashBorder(color: file != null ? pr.pri : pr.line2, radius: 13),
        child: Column(mainAxisAlignment: MainAxisAlignment.center, children: [
          Icon(file != null ? Icons.check_circle : Icons.upload_file, size: 26, color: file != null ? pr.pri : pr.ink3),
          const SizedBox(height: 10),
          Text(file ?? 'Drop your ${q.uploadKind} here or tap to browse', style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w600, color: pr.ink), textAlign: TextAlign.center),
          if (q.uploadHint.isNotEmpty) ...[const SizedBox(height: 5), Text(q.uploadHint, style: TextStyle(fontSize: 11.5, color: pr.ink3))],
        ]),
      ),
    );
  }

  Widget _record() {
    final on = resp['rec'] == true;
    return Column(children: [
      Text('${q.uploadKind == 'video' ? 'Camera + mic' : 'Microphone'} · up to ${q.recordLimit}', style: TextStyle(fontSize: 12, color: pr.ink3)),
      const SizedBox(height: 13),
      InkWell(
        borderRadius: BorderRadius.circular(999),
        onTap: () => onSet({'rec': !on}),
        child: Container(width: 80, height: 80, alignment: Alignment.center, decoration: BoxDecoration(shape: BoxShape.circle, color: on ? pr.red : pr.pri, boxShadow: PR.shadowMd), child: Icon(q.uploadKind == 'video' ? Icons.videocam : Icons.mic, size: 30, color: Colors.white)),
      ),
      const SizedBox(height: 13),
      Text(on ? '● 00:07 recording…' : '00:00', style: PR.mono(15, color: on ? pr.red : pr.ink3)),
      const SizedBox(height: 10),
      if (on) _waveBars() else Text(q.ev == QEval.ai ? 'AI transcribes & scores fluency, confidence and content' : 'Recording stored for review', style: TextStyle(fontSize: 11.5, color: pr.ink3)),
    ]);
  }

  Widget _waveBars() => Row(mainAxisAlignment: MainAxisAlignment.center, crossAxisAlignment: CrossAxisAlignment.end, children: [
        for (final h in const <double>[6, 14, 22, 12, 18, 9, 20, 13, 7, 16, 10, 19])
          Padding(padding: const EdgeInsets.symmetric(horizontal: 1.5), child: Container(width: 4, height: h, decoration: BoxDecoration(color: pr.pri, borderRadius: BorderRadius.circular(2)))),
      ]);

  Widget _dragdrop() {
    final asg = Map<int, String>.from((resp['assign'] as Map?)?.cast<int, String>() ?? const {});
    final used = asg.values.toSet();
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Wrap(spacing: 8, runSpacing: 8, children: [
        for (final l in q.ddLabels)
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 13, vertical: 8),
            decoration: BoxDecoration(color: used.contains(l) ? pr.surface2 : pr.priSoft, border: Border.all(color: pr.line2, width: 1.5), borderRadius: BorderRadius.circular(999)),
            child: Text(l, style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600, color: used.contains(l) ? pr.ink3 : pr.priText)),
          ),
      ]),
      const SizedBox(height: 14),
      for (int i = 0; i < q.ddTargets.length; i++) ...[
        Row(children: [
          Expanded(child: Text(q.ddTargets[i], style: TextStyle(fontSize: 13, color: pr.ink))),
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
      Text('Click the correct area', style: TextStyle(fontSize: 12.5, color: pr.ink3)),
      const SizedBox(height: 10),
      LayoutBuilder(builder: (context, c) {
        final w = c.maxWidth;
        final h = w * (200 / 360);
        return SizedBox(
          width: w,
          height: h,
          child: Stack(children: [
            Container(decoration: BoxDecoration(color: pr.surface2, border: Border.all(color: pr.line2), borderRadius: BorderRadius.circular(12))),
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
                    decoration: BoxDecoration(color: picked == i ? pr.priSoft : pr.surface, border: Border.all(color: picked == i ? pr.pri : pr.line2, width: picked == i ? 2 : 1.2), borderRadius: BorderRadius.circular(8)),
                    child: Text(q.regions[i].label, style: TextStyle(fontSize: 11, color: picked == i ? pr.pri : pr.ink3)),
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
          Expanded(child: Text(q.matrixRows[i], style: TextStyle(fontSize: 13, color: pr.ink))),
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
          decoration: BoxDecoration(color: sel ? pr.pri : pr.surface, border: Border.all(color: sel ? pr.pri : pr.line2, width: 1.5), borderRadius: BorderRadius.circular(size >= 40 ? 10 : 8)),
          child: Text(label, style: PR.mono(size >= 40 ? 14 : 12.5, color: sel ? pr.priInk : pr.ink)),
        ),
      );

  Widget _passage() {
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      if (q.passageAudio) ...[
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 15, vertical: 13),
          decoration: BoxDecoration(color: pr.surface2, border: Border.all(color: pr.line2), borderRadius: BorderRadius.circular(12)),
          child: Row(children: [
            InkWell(onTap: () => onSet({'played': true}), borderRadius: BorderRadius.circular(999), child: Container(width: 42, height: 42, alignment: Alignment.center, decoration: BoxDecoration(shape: BoxShape.circle, color: pr.pri), child: Icon(Icons.play_arrow, size: 20, color: Colors.white))),
            const SizedBox(width: 12),
            Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              ClipRRect(borderRadius: BorderRadius.circular(999), child: LinearProgressIndicator(value: resp['played'] == true ? 1 : 0, minHeight: 6, backgroundColor: pr.surface2, color: pr.pri)),
              const SizedBox(height: 6),
              Text('Listening passage · 0:42', style: TextStyle(fontSize: 11.5, color: pr.ink3)),
            ])),
          ]),
        ),
        const SizedBox(height: 14),
      ],
      if (q.passage != null) ...[
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
          decoration: BoxDecoration(color: pr.surface, border: Border.all(color: pr.line2), borderRadius: BorderRadius.circular(12)),
          child: Text(q.passage!, style: TextStyle(fontSize: 13, height: 1.65, color: pr.ink)),
        ),
        const SizedBox(height: 14),
      ],
      Text(q.sub ?? 'Answer the question below.', style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: pr.ink)),
      const SizedBox(height: 10),
      if (q.subOptions.isNotEmpty)
        Column(children: [
          for (int i = 0; i < q.subOptions.length; i++) ...[
            _optionRow(q.subOptions[i], resp['v'] == i, () => onSet({'v': i}), index: i),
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

/// Answer option: letter badge, label and a check when selected (single + multi choice).
class _OptionRow extends StatelessWidget {
  final String label;
  final String letter;
  final bool selected;
  final bool multi;
  final VoidCallback onTap;
  const _OptionRow({required this.label, required this.letter, required this.selected, required this.multi, required this.onTap});

  @override
  Widget build(BuildContext context) {
    final pr = context.pr;
    const dur = Duration(milliseconds: 220);
    return Semantics(
      selected: selected,
      button: true,
      child: Pressable(
        onTap: onTap,
        child: AnimatedContainer(
          duration: dur,
          curve: Curves.easeOutCubic,
          constraints: const BoxConstraints(minHeight: 60),
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
          decoration: BoxDecoration(
            color: selected ? pr.priSoft : pr.surface,
            border: Border.all(color: selected ? pr.pri : pr.line2, width: 1.5),
            borderRadius: BorderRadius.circular(18),
            boxShadow: selected ? [BoxShadow(color: pr.pri.withValues(alpha: 0.18), blurRadius: 16, offset: const Offset(0, 6))] : null,
          ),
          child: Row(children: [
            AnimatedContainer(
              duration: dur,
              width: 34,
              height: 34,
              alignment: Alignment.center,
              decoration: BoxDecoration(color: selected ? pr.pri : pr.surface2, borderRadius: BorderRadius.circular(11)),
              child: Text(letter, style: TextStyle(fontSize: 14, fontWeight: FontWeight.w700, color: selected ? pr.priInk : pr.ink2)),
            ),
            const SizedBox(width: 14),
            Expanded(child: Text(label, style: TextStyle(fontSize: 16, fontWeight: FontWeight.w500, color: pr.ink, height: 1.35))),
            AnimatedScale(
              scale: selected ? 1 : 0,
              duration: dur,
              curve: Curves.easeOutBack,
              child: Container(
                width: 22,
                height: 22,
                margin: const EdgeInsets.only(left: 8),
                decoration: BoxDecoration(color: pr.pri, shape: multi ? BoxShape.rectangle : BoxShape.circle, borderRadius: multi ? BorderRadius.circular(6) : null),
                child: Icon(Icons.check_rounded, size: 15, color: pr.priInk),
              ),
            ),
          ]),
        ),
      ),
    );
  }
}
