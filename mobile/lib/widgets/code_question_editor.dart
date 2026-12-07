import 'package:flutter/material.dart';
import 'package:re_editor/re_editor.dart';
import 'package:re_highlight/languages/c.dart';
import 'package:re_highlight/languages/cpp.dart';
import 'package:re_highlight/languages/csharp.dart';
import 'package:re_highlight/languages/go.dart';
import 'package:re_highlight/languages/java.dart';
import 'package:re_highlight/languages/javascript.dart';
import 'package:re_highlight/languages/python.dart';
import 'package:re_highlight/languages/sql.dart';
import 'package:re_highlight/re_highlight.dart' show Mode;
import 'package:re_highlight/styles/atom-one-dark.dart';

import '../core/pr_service.dart';
import '../core/test_proctor.dart';
import '../mock/assessment_fixtures.dart';
import '../theme.dart';
import 'ui.dart';

/// Runs the student's code against the question's sample tests (and an optional custom input) — wired
/// to `POST /pr/assessments/:id/attempts/:aid/run` by the player. `null` = no runner (fixture mode /
/// runner not configured): the Run button is disabled and the answer is still graded on submit.
typedef CodeRunHandler = Future<CodeRunResultDto> Function(String language, String source, String? stdin);

/// Catalog ids (as the backend stores them) → labels.
const codeLanguageLabels = <String, String>{
  'python': 'Python 3',
  'cpp': 'C++',
  'c': 'C',
  'java': 'Java',
  'javascript': 'JavaScript',
  'csharp': 'C#',
  'go': 'Go',
  'sql': 'SQL (SQLite)',
};

const _editorBg = Color(0xFF0C1410);
const _editorBar = Color(0xFF0C1410);
const _editorFg = Color(0xFFE4EFE8);
const _editorMuted = Color(0xFF8FA79A);
const _pass = Color(0xFF3FB950);
const _fail = Color(0xFFF07178);

Mode _modeFor(String lang) => switch (lang) {
  'cpp' => langCpp,
  'c' => langC,
  'java' => langJava,
  'javascript' => langJavascript,
  'csharp' => langCsharp,
  'go' => langGo,
  'sql' => langSql,
  _ => langPython,
};

/// No cut / copy / paste keyboard shortcuts in the editor (SR 39); everything else keeps its default.
class _NoClipboardShortcuts extends CodeShortcutsActivatorsBuilder {
  const _NoClipboardShortcuts();
  @override
  List<ShortcutActivator>? build(CodeShortcutType type) {
    if (type == CodeShortcutType.paste || type == CodeShortcutType.cut || type == CodeShortcutType.copy) return null;
    return const DefaultCodeShortcutsActivatorsBuilder().build(type);
  }
}

/// No selection toolbar (the mobile long-press cut/copy/paste bubble).
class _NoToolbar implements SelectionToolbarController {
  const _NoToolbar();
  @override
  void show({
    required BuildContext context,
    required CodeLineEditingController controller,
    required TextSelectionToolbarAnchors anchors,
    Rect? renderRect,
    required LayerLink layerLink,
    required ValueNotifier<bool> visibility,
  }) {}
  @override
  void hide(BuildContext context) {}
}

/// Coding / SQL answer editor (SR 17): language picker, syntax-highlighted editor with line numbers,
/// "Run" against the visible sample tests + a custom input, and the hidden-test note. The answer is
/// reported as `{ v: source, lang }`; only what the student types is reported (a pristine starter isn't
/// an answer).
class CodeQuestionEditor extends StatefulWidget {
  final AItem q;
  final Map<String, dynamic> resp;
  final void Function(Map<String, dynamic> patch) onSet;
  final VoidCallback? onPasteBlocked;
  final CodeRunHandler? onRun;
  const CodeQuestionEditor({super.key, required this.q, required this.resp, required this.onSet, this.onPasteBlocked, this.onRun});

  @override
  State<CodeQuestionEditor> createState() => _CodeQuestionEditorState();
}

class _CodeQuestionEditorState extends State<CodeQuestionEditor> {
  late String _lang;
  late CodeLineEditingController _controller;
  late String _lastText;
  bool _programmatic = false;
  final Map<String, String> _buffers = {};
  final TextEditingController _stdin = TextEditingController();
  CodeRunResultDto? _result;
  bool _running = false;
  String? _runError;
  bool _schemaOpen = false;

  bool get _isSql => widget.q.fam == QFamily.sql;
  List<String> get _languages => _isSql ? const ['sql'] : (widget.q.languages.isNotEmpty ? widget.q.languages : const ['python']);

  String _starterFor(String lang) => widget.q.starters[lang] ?? widget.q.starters['_'] ?? widget.q.starter;

  @override
  void initState() {
    super.initState();
    final saved = widget.resp['lang'] as String?;
    _lang = saved != null && _languages.contains(saved) ? saved : _languages.first;
    final text = (widget.resp['v'] as String?) ?? _starterFor(_lang);
    _controller = CodeLineEditingController.fromText(text);
    _lastText = text;
    _controller.addListener(_onChanged);
  }

  @override
  void dispose() {
    _controller.removeListener(_onChanged);
    _controller.dispose();
    _stdin.dispose();
    super.dispose();
  }

  /// Every edit goes through here: a single insert larger than the paste-guard burst is reverted and
  /// reported (SR 39), everything else is the student's answer.
  void _onChanged() {
    final t = _controller.text;
    if (_programmatic) {
      _lastText = t;
      return;
    }
    if (t == _lastText) return;
    if (t.length - _lastText.length > 20) {
      _setText(_lastText);
      widget.onPasteBlocked?.call();
      return;
    }
    _lastText = t;
    widget.onSet({'v': t, 'lang': _lang});
  }

  void _setText(String text) {
    _programmatic = true;
    _controller.text = text;
    _programmatic = false;
    _lastText = text;
  }

  void _switchLanguage(String lang) {
    if (lang == _lang) return;
    _buffers[_lang] = _controller.text;
    setState(() {
      _lang = lang;
      _result = null;
      _runError = null;
    });
    final typed = _buffers[lang];
    _setText(typed ?? _starterFor(lang));
    widget.onSet({'v': typed ?? '', 'lang': lang});
  }

  Future<void> _run({bool custom = false}) async {
    final handler = widget.onRun;
    if (handler == null || _running) return;
    setState(() {
      _running = true;
      _runError = null;
    });
    try {
      final r = await handler(_lang, _controller.text, custom ? _stdin.text : null);
      if (!mounted) return;
      setState(() => _result = r);
    } catch (e) {
      if (!mounted) return;
      setState(() => _runError = e is PrApiException ? e.message : 'Could not run your code. Try again.');
    } finally {
      if (mounted) setState(() => _running = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final q = widget.q;
    final pr = context.pr;
    final mono = PR.mono(12.5, weight: FontWeight.w400, color: _editorFg);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        if (_isSql && (q.schemaSql ?? '').trim().isNotEmpty) ...[_schemaBox(q.schemaSql!), const SizedBox(height: 10)],
        // ---- editor card: language bar + editor ----
        Container(
          clipBehavior: Clip.antiAlias,
          decoration: BoxDecoration(
            color: _editorBg,
            borderRadius: BorderRadius.circular(18),
            border: Border.all(color: Colors.white.withValues(alpha: 0.06)),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Container(
                decoration: BoxDecoration(
                  color: _editorBar,
                  border: Border(bottom: BorderSide(color: Colors.white.withValues(alpha: 0.07))),
                ),
                padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 7),
                child: Row(
                  children: [
                    if (_languages.length > 1)
                      Container(
                        padding: const EdgeInsets.symmetric(horizontal: 8),
                        decoration: BoxDecoration(color: Colors.white.withValues(alpha: 0.08), borderRadius: BorderRadius.circular(7)),
                        child: DropdownButtonHideUnderline(
                          child: DropdownButton<String>(
                            value: _lang,
                            isDense: true,
                            dropdownColor: _editorBar,
                            iconEnabledColor: _editorMuted,
                            style: TextStyle(
                              fontSize: 12,
                              fontWeight: FontWeight.w600,
                              color: const Color(0xFFD5E0D9),
                              fontFamily: mono.fontFamily,
                            ),
                            items: [for (final l in _languages) DropdownMenuItem(value: l, child: Text(codeLanguageLabels[l] ?? l))],
                            onChanged: (v) => v == null ? null : _switchLanguage(v),
                          ),
                        ),
                      )
                    else
                      Container(
                        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                        decoration: BoxDecoration(color: Colors.white.withValues(alpha: 0.08), borderRadius: BorderRadius.circular(7)),
                        child: Text(
                          codeLanguageLabels[_lang] ?? _lang,
                          style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: const Color(0xFFD5E0D9)),
                        ),
                      ),
                    const Spacer(),
                    Text(
                      'paste disabled',
                      style: PR.mono(11.5, weight: FontWeight.w400, color: _editorMuted),
                    ),
                  ],
                ),
              ),
              // ---- editor ----
              SizedBox(
                height: 300,
                child: CodeEditor(
                  key: ValueKey('editor-${q.qid}-$_lang'),
                  controller: _controller,
                  wordWrap: false,
                  padding: const EdgeInsets.fromLTRB(6, 10, 10, 10),
                  shortcutsActivatorsBuilder: const _NoClipboardShortcuts(),
                  toolbarController: const _NoToolbar(),
                  style: CodeEditorStyle(
                    fontSize: 13,
                    fontFamily: mono.fontFamily,
                    fontFamilyFallback: mono.fontFamilyFallback,
                    textColor: _editorFg,
                    backgroundColor: _editorBg,
                    cursorColor: _editorFg,
                    cursorLineColor: Colors.white.withValues(alpha: 0.04),
                    selectionColor: PRColors.primary.withValues(alpha: 0.35),
                    codeTheme: CodeHighlightTheme(
                      languages: {_lang: CodeHighlightThemeMode(mode: _modeFor(_lang))},
                      theme: atomOneDarkTheme,
                    ),
                  ),
                  indicatorBuilder: (context, editingController, chunkController, notifier) => Padding(
                    padding: const EdgeInsets.only(left: 8, right: 6),
                    child: DefaultCodeLineNumber(
                      controller: editingController,
                      notifier: notifier,
                      textStyle: PR.mono(12, weight: FontWeight.w400, color: _editorMuted),
                      focusedTextStyle: PR.mono(12, weight: FontWeight.w600, color: const Color(0xFFA8C0B4)),
                    ),
                  ),
                ),
              ),
            ],
          ),
        ),
        const SizedBox(height: 12),
        // ---- run controls ----
        PrimaryButton(
          label: _isSql ? 'Run query' : 'Run sample tests',
          icon: Icons.play_arrow_rounded,
          variant: ButtonVariant.secondary,
          height: 46,
          loading: _running,
          onPressed: widget.onRun == null || _running ? null : () => _run(),
        ),
        const SizedBox(height: 8),
        Row(
          children: [
            Expanded(
              child: Text(
                widget.onRun == null
                    ? 'Code runner unavailable — your answer is still graded on submit.'
                    : _isSql
                    ? 'Checked against the expected result on submit.'
                    : q.hiddenTests > 0
                    ? '${q.sampleTests.length} sample test${q.sampleTests.length == 1 ? '' : 's'} · ${q.hiddenTests} hidden test${q.hiddenTests == 1 ? '' : 's'} checked on submit'
                    : '${q.sampleTests.length} sample test${q.sampleTests.length == 1 ? '' : 's'} · all checked on submit',
                style: TextStyle(fontSize: 12.5, color: pr.ink3, height: 1.4),
              ),
            ),
          ],
        ),
        if (!_isSql && widget.onRun != null) ...[
          const SizedBox(height: 10),
          Row(
            crossAxisAlignment: CrossAxisAlignment.end,
            children: [
              Expanded(
                child: TextField(
                  controller: _stdin,
                  contextMenuBuilder: noPasteContextMenu,
                  inputFormatters: [PasteGuardFormatter(onBlocked: widget.onPasteBlocked, maxBurst: 200)],
                  minLines: 1,
                  maxLines: 4,
                  style: PR.mono(12.5, weight: FontWeight.w400, color: pr.ink),
                  decoration: const InputDecoration(hintText: 'Custom input (stdin) — optional'),
                ),
              ),
              const SizedBox(width: 8),
              TextButton(
                onPressed: _running ? null : () => _run(custom: true),
                child: const Text('Run with my input', style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600)),
              ),
            ],
          ),
        ],
        if (_runError != null) ...[const SizedBox(height: 10), _note(_runError!, pr.redText, Icons.error_outline)],
        if (_result != null) ...[const SizedBox(height: 10), _results(_result!)],
      ],
    );
  }

  Widget _schemaBox(String schema) => Builder(
    builder: (context) {
      final pr = context.pr;
      return Container(
        clipBehavior: Clip.antiAlias,
        decoration: BoxDecoration(
          color: pr.surface,
          border: Border.all(color: pr.line),
          borderRadius: BorderRadius.circular(PR.radius),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            InkWell(
              onTap: () => setState(() => _schemaOpen = !_schemaOpen),
              child: Padding(
                padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
                child: Row(
                  children: [
                    Icon(Icons.table_chart_outlined, size: 16, color: pr.ink3),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Text(
                        'Tables (schema)',
                        style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w600, color: pr.ink),
                      ),
                    ),
                    Icon(_schemaOpen ? Icons.expand_less : Icons.expand_more, size: 18, color: pr.ink3),
                  ],
                ),
              ),
            ),
            if (_schemaOpen)
              Container(
                padding: const EdgeInsets.fromLTRB(12, 0, 12, 10),
                child: SelectableText(
                  schema,
                  style: PR.mono(11.5, weight: FontWeight.w400, color: pr.ink2),
                ),
              ),
          ],
        ),
      );
    },
  );

  Widget _results(CodeRunResultDto r) {
    final passed = r.tests.where((t) => t.passed).length;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        if (r.compileError != null) ...[_block('Compile error', r.compileError!, _fail), const SizedBox(height: 8)],
        if (r.tests.isNotEmpty) ...[
          Row(
            children: [
              Icon(
                passed == r.tests.length ? Icons.check_circle_outline : Icons.highlight_off,
                size: 15,
                color: passed == r.tests.length ? _pass : _fail,
              ),
              const SizedBox(width: 6),
              Text(
                _isSql
                    ? (passed == 1 ? 'Query result matches' : 'Query result does not match yet')
                    : '$passed of ${r.tests.length} sample tests passed',
                style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600, color: passed == r.tests.length ? _pass : _fail),
              ),
              const Spacer(),
              Text('${r.runsLeft} runs left this minute', style: TextStyle(fontSize: 11.5, color: context.pr.ink3)),
            ],
          ),
          const SizedBox(height: 8),
          for (final t in r.tests) ...[_testRow(t), const SizedBox(height: 6)],
        ],
        if (r.custom != null)
          _block(
            'Your input → output${r.custom!.timedOut
                ? ' (timed out)'
                : r.custom!.exitCode != 0
                ? ' (exit ${r.custom!.exitCode})'
                : ''}',
            r.custom!.stdout.isNotEmpty
                ? r.custom!.stdout
                : r.custom!.stderr.isNotEmpty
                ? r.custom!.stderr
                : '(no output)',
            r.custom!.exitCode == 0 && !r.custom!.timedOut ? _editorMuted : _fail,
          ),
      ],
    );
  }

  Widget _testRow(CodeTestRunDto t) {
    final color = t.passed ? _pass : _fail;
    final out = t.stdout.isNotEmpty ? t.stdout : t.stderr;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
      decoration: BoxDecoration(
        color: _editorBg,
        border: Border.all(color: color.withValues(alpha: 0.5)),
        borderRadius: BorderRadius.circular(12),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Icon(t.passed ? Icons.check : Icons.close, size: 14, color: color),
              const SizedBox(width: 6),
              Text(
                _isSql ? 'Result' : 'Test ${t.index + 1}',
                style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: color),
              ),
              const Spacer(),
              Text(t.timedOut ? 'time limit' : '${t.timeMs} ms', style: const TextStyle(fontSize: 10.5, color: _editorMuted)),
            ],
          ),
          if (!_isSql && t.input.isNotEmpty) _kv('Input', t.input),
          if (t.expected != null) _kv('Expected', t.expected!),
          _kv('Your output', out.isEmpty ? '(no output)' : out),
        ],
      ),
    );
  }

  Widget _kv(String k, String v) => Padding(
    padding: const EdgeInsets.only(top: 5),
    child: Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        SizedBox(
          width: 78,
          child: Text(k, style: const TextStyle(fontSize: 10.5, color: _editorMuted)),
        ),
        Expanded(
          child: Text(
            v,
            maxLines: 8,
            overflow: TextOverflow.ellipsis,
            style: PR.mono(11.5, weight: FontWeight.w400, color: _editorFg),
          ),
        ),
      ],
    ),
  );

  Widget _block(String title, String body, Color color) => Container(
    width: double.infinity,
    padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
    decoration: BoxDecoration(
      color: _editorBg,
      border: Border.all(color: color.withValues(alpha: 0.5)),
      borderRadius: BorderRadius.circular(12),
    ),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          title,
          style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w600, color: color),
        ),
        const SizedBox(height: 4),
        Text(
          body,
          maxLines: 14,
          overflow: TextOverflow.ellipsis,
          style: PR.mono(11.5, weight: FontWeight.w400, color: _editorFg),
        ),
      ],
    ),
  );

  Widget _note(String text, Color color, IconData icon) => Container(
    padding: const EdgeInsets.symmetric(horizontal: 13, vertical: 10),
    decoration: BoxDecoration(
      color: color.withValues(alpha: 0.08),
      border: Border.all(color: color.withValues(alpha: 0.3)),
      borderRadius: BorderRadius.circular(12),
    ),
    child: Row(
      children: [
        Icon(icon, size: 15, color: color),
        const SizedBox(width: 8),
        Expanded(
          child: Text(text, style: TextStyle(fontSize: 12.5, color: color)),
        ),
      ],
    ),
  );
}
