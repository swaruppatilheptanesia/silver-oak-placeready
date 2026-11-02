import 'dart:async';
import 'dart:convert' show utf8;

import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:flutter/material.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:livekit_client/livekit_client.dart' as lk;
import 'package:permission_handler/permission_handler.dart';
import 'package:provider/provider.dart';

import '../core/auth.dart';
import '../core/pr_service.dart';
import '../mock/assessment_fixtures.dart' show FbReport;
import '../theme.dart';
import 'feedback_report_screen.dart';

/// AI voice interview for a drive's AI module: mic-consent preflight → connect to the LiveKit room
/// (the backend starts a fresh attempt and dispatches the AI interviewer) → live turn-by-turn
/// transcript with a countdown → score polling → feedback report. Time limit + attempts are
/// enforced server-side; this screen only reflects them.
class VoiceInterviewScreen extends StatefulWidget {
  final String driveId;
  final String moduleKey;
  final PrStageInterviewDto? interview; // launch info from the drive detail (attempts/time)
  const VoiceInterviewScreen({super.key, required this.driveId, required this.moduleKey, this.interview});

  @override
  State<VoiceInterviewScreen> createState() => _VoiceInterviewScreenState();
}

enum _Step { preflight, connecting, live, ending, report }

class _TranscriptTurn {
  final String segmentId;
  final bool candidate;
  String text;
  _TranscriptTurn(this.segmentId, this.candidate, this.text);
}

class _VoiceInterviewScreenState extends State<VoiceInterviewScreen> {
  late final PrService _svc;

  _Step _step = _Step.preflight;
  String? _error; // human message for the error view
  bool _micDenied = false;

  InterviewStartDto? _session;
  lk.Room? _room;
  lk.EventsListener<lk.RoomEvent>? _listener;
  final List<_TranscriptTurn> _turns = [];
  final ScrollController _scroll = ScrollController();

  // Batch F — the interview language (chip on the preflight screen; last choice remembered on this phone).
  static const _langPrefKey = 'pr_interview_language';
  String? _language;

  Timer? _ticker; // countdown repaint
  Timer? _pollTimer; // score polling
  int _pollCount = 0;
  bool _scorePending = false;
  AppLifecycleListener? _lifecycle;

  @override
  void initState() {
    super.initState();
    _svc = PrService(context.read<AuthController>().prApi.dio);
    _loadLanguagePref();
    // No resume: switching away from the app (home, another app, a phone call) ends the interview
    // and uses the attempt. `inactive` is ignored (it also fires for system sheets/permission prompts).
    if (!kIsWeb) {
      _lifecycle = AppLifecycleListener(onStateChange: (state) {
        if (_step == _Step.live && (state == AppLifecycleState.paused || state == AppLifecycleState.detached)) {
          _room?.disconnect();
          _finishToScoring();
        }
      });
    }
  }

  @override
  void dispose() {
    _lifecycle?.dispose();
    _ticker?.cancel();
    _pollTimer?.cancel();
    _listener?.dispose();
    final room = _room;
    if (room != null) {
      room.unregisterTextStreamHandler('lk.transcription');
      room.disconnect();
    }
    _scroll.dispose();
    super.dispose();
  }

  // ---------------------------------------------------------------- language

  List<InterviewLanguageDto> get _languages => widget.interview?.languages ?? const [];

  Future<void> _loadLanguagePref() async {
    try {
      final saved = await const FlutterSecureStorage().read(key: _langPrefKey);
      if (!mounted) return;
      if (saved != null && _languages.any((l) => l.code == saved)) setState(() => _language = saved);
    } catch (_) {
      // default stays
    }
  }

  void _pickLanguage(String code) {
    setState(() => _language = code);
    const FlutterSecureStorage().write(key: _langPrefKey, value: code).catchError((_) {});
  }

  String get _chosenLanguage => _language ?? (_languages.isNotEmpty ? _languages.first.code : 'en-IN');

  // ---------------------------------------------------------------- start/join

  Future<void> _begin() async {
    // On the web the browser asks for the microphone itself when LiveKit opens it (permission_handler
    // has no web implementation for it).
    final mic = kIsWeb ? null : await Permission.microphone.request();
    if (!mounted) return;
    if (mic != null && !mic.isGranted) {
      setState(() => _micDenied = true);
      return;
    }
    setState(() {
      _step = _Step.connecting;
      _error = null;
      _micDenied = false;
    });
    try {
      final session = await _svc.startInterview(widget.driveId, widget.moduleKey, language: _chosenLanguage);
      final room = lk.Room();
      final listener = room.createListener();
      room.registerTextStreamHandler('lk.transcription', _onTranscription);
      listener.on<lk.RoomDisconnectedEvent>((_) => _onRoomClosed());
      await room.connect(session.wsUrl, session.token);
      await room.localParticipant?.setMicrophoneEnabled(true);
      if (!mounted) {
        room.disconnect();
        return;
      }
      setState(() {
        _session = session;
        _room = room;
        _listener = listener;
        _step = _Step.live;
      });
      _ticker = Timer.periodic(const Duration(seconds: 1), (_) {
        if (!mounted) return;
        setState(() {}); // repaint countdown
        if (_remaining() <= Duration.zero) {
          // Hard stop reached — the agent closes the room; move to scoring regardless.
          _finishToScoring();
        }
      });
    } on PrApiException catch (e) {
      if (!mounted) return;
      setState(() {
        _step = _Step.preflight;
        _error = e.message;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _step = _Step.preflight;
        _error = 'Could not connect to the interview. Check your connection and try again.';
      });
    }
  }

  // ---------------------------------------------------------------- transcript

  /// Live captions (SR 26). The agent streams its own words in sync with playback, so the bubble is
  /// updated chunk by chunk as the interviewer speaks; the student's line arrives once per sentence.
  Future<void> _onTranscription(lk.TextStreamReader reader, String participantIdentity) async {
    final info = reader.info;
    final segmentId = info?.attributes['lk.segment_id'] ?? info?.id ?? 'seg-${_turns.length}';
    final candidate = participantIdentity.startsWith('student-');
    var text = '';
    try {
      await for (final chunk in reader) {
        text += utf8.decode(chunk.content, allowMalformed: true);
        _upsertTurn(segmentId, candidate, text);
      }
    } catch (_) {
      // stream closed early — keep what we have
    }
    _upsertTurn(segmentId, candidate, text);
  }

  void _upsertTurn(String segmentId, bool candidate, String text) {
    if (!mounted || text.trim().isEmpty) return;
    setState(() {
      final existing = _turns.where((t) => t.segmentId == segmentId).toList();
      if (existing.isNotEmpty) {
        existing.first.text = text;
      } else {
        _turns.add(_TranscriptTurn(segmentId, candidate, text));
      }
    });
    // Keep the newest bubble in view.
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (_scroll.hasClients) _scroll.animateTo(_scroll.position.maxScrollExtent, duration: const Duration(milliseconds: 250), curve: Curves.easeOut);
    });
  }

  // ---------------------------------------------------------------- end + score

  Duration _remaining() {
    final endsAt = _session?.endsAt;
    if (endsAt == null) return Duration.zero;
    final d = endsAt.difference(DateTime.now());
    return d.isNegative ? Duration.zero : d;
  }

  void _onRoomClosed() {
    if (!mounted || _step != _Step.live) return;
    // The agent closing the interview (natural end / hard stop) and the user leaving both land
    // here; either way the session is being completed server-side — go poll for the score.
    _finishToScoring();
  }

  Future<void> _endInterview() async {
    final confirm = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('End interview?'),
        content: const Text('This ends the interview and uses this attempt. Your answers so far will be scored.'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Keep going')),
          FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('End interview')),
        ],
      ),
    );
    if (confirm != true || !mounted) return;
    await _room?.disconnect();
    _finishToScoring();
  }

  void _finishToScoring() {
    if (_step == _Step.ending || _step == _Step.report || !mounted) return;
    _ticker?.cancel();
    setState(() => _step = _Step.ending);
    _pollCount = 0;
    _pollTimer = Timer.periodic(const Duration(seconds: 3), (_) => _pollScore());
    _pollScore();
  }

  Future<void> _pollScore() async {
    final session = _session;
    if (session == null || !mounted) return;
    _pollCount += 1;
    try {
      final s = await _svc.interviewSession(session.sessionId);
      if (!mounted) return;
      if (s.status == 'scored') {
        _pollTimer?.cancel();
        _openReport(s);
        return;
      }
    } catch (_) {
      /* transient — keep polling */
    }
    if (_pollCount >= 20 && mounted) {
      // ~60s without a score — scoring is still running server-side; let the student leave.
      _pollTimer?.cancel();
      setState(() => _scorePending = true);
    }
  }

  void _openReport(InterviewSessionDto s) {
    final b = s.breakdown ?? const <String, dynamic>{};
    List<String> strs(dynamic v) => v is List ? v.map((e) => e.toString()).toList() : const [];
    final confidenceScore = (b['confidence'] as num?)?.toInt() ?? 0;
    final report = FbReport(
      module: widget.moduleKey,
      title: '${widget.moduleKey} — AI Interview',
      score: s.score,
      takeaway: (b['summary'] as String?)?.trim().isNotEmpty == true
          ? b['summary'] as String
          : 'Your AI interview has been scored.',
      strengths: strs(b['strengths']),
      improve: strs(b['improvements']),
      confidence: confidenceScore >= 75 ? 'High' : confidenceScore >= 50 ? 'Medium' : 'Developing',
    );
    setState(() => _step = _Step.report);
    Navigator.pushReplacement(context, MaterialPageRoute(builder: (_) => FeedbackReportScreen(report: report)));
  }

  // ---------------------------------------------------------------- UI

  @override
  Widget build(BuildContext context) {
    return PopScope(
      canPop: _step != _Step.live,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop && _step == _Step.live) _endInterview();
      },
      child: Scaffold(
        backgroundColor: PRColors.background,
        body: SafeArea(
          child: Container(
            decoration: BoxDecoration(gradient: LinearGradient(begin: Alignment.topCenter, end: Alignment.bottomCenter, colors: [PRColors.primary.withValues(alpha: 0.06), PRColors.background])),
            child: Column(children: [
              _header(),
              Expanded(child: _body()),
            ]),
          ),
        ),
      ),
    );
  }

  Widget _header() {
    final remaining = _remaining();
    final mm = remaining.inMinutes.toString().padLeft(2, '0');
    final ss = (remaining.inSeconds % 60).toString().padLeft(2, '0');
    final low = remaining <= const Duration(minutes: 1);
    return Padding(
      padding: const EdgeInsets.fromLTRB(18, 12, 18, 6),
      child: Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
        InkWell(
          onTap: () => _step == _Step.live ? _endInterview() : Navigator.pop(context),
          borderRadius: BorderRadius.circular(10),
          child: Container(width: 36, height: 36, alignment: Alignment.center, decoration: BoxDecoration(color: PRColors.card, border: Border.all(color: PRColors.border), borderRadius: BorderRadius.circular(10)), child: const Icon(Icons.arrow_back, size: 18, color: PRColors.foreground)),
        ),
        Text(widget.moduleKey, style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: PRColors.foreground)),
        if (_step == _Step.live)
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
            decoration: BoxDecoration(color: low ? PRColors.secondary.withValues(alpha: 0.15) : PRColors.card, border: Border.all(color: low ? PRColors.secondary : PRColors.border), borderRadius: BorderRadius.circular(999)),
            child: Text('$mm:$ss', style: PR.mono(12.5).copyWith(fontWeight: FontWeight.w700, color: low ? PRColors.secondary : PRColors.foreground)),
          )
        else
          const SizedBox(width: 36),
      ]),
    );
  }

  Widget _body() => switch (_step) {
        _Step.preflight => _preflight(),
        _Step.connecting => _connecting(),
        _Step.live => _liveView(),
        _Step.ending || _Step.report => _endingView(),
      };

  Widget _centered(List<Widget> children) => Center(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(30),
          child: Column(mainAxisAlignment: MainAxisAlignment.center, children: children),
        ),
      );

  Widget _preflight() {
    final info = widget.interview;
    final attemptsLine = info == null
        ? null
        : info.attemptsAllowed == null
            ? 'Unlimited attempts · ${info.timeMin} minutes'
            : 'Attempt ${info.attemptsUsed + 1} of ${info.attemptsAllowed} · ${info.timeMin} minutes';
    return _centered([
      Container(width: 64, height: 64, alignment: Alignment.center, decoration: const BoxDecoration(shape: BoxShape.circle, color: PRColors.accent), child: const Icon(Icons.mic, size: 26, color: PRColors.accentFg)),
      const SizedBox(height: 16),
      Text('AI voice interview', style: PR.serif(21), textAlign: TextAlign.center),
      const SizedBox(height: 12),
      const Text(
        'You will speak with an AI interviewer in real time. Find a quiet spot, keep your mic close, and answer naturally. The timer starts when you join.',
        textAlign: TextAlign.center,
        style: TextStyle(fontSize: 13.5, color: PRColors.muted, height: 1.5),
      ),
      const SizedBox(height: 12),
      Container(
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 11),
        decoration: BoxDecoration(color: PRColors.secondary.withValues(alpha: 0.10), border: Border.all(color: PRColors.secondary.withValues(alpha: 0.35)), borderRadius: BorderRadius.circular(12)),
        child: const Text(
          'Once you join, leaving the interview — going back, closing or switching away from the app, or losing connection — ends it and uses this attempt. You cannot rejoin.',
          textAlign: TextAlign.center,
          style: TextStyle(fontSize: 12.5, color: PRColors.foreground, height: 1.45),
        ),
      ),
      if (attemptsLine != null) ...[
        const SizedBox(height: 10),
        Text(attemptsLine, textAlign: TextAlign.center, style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600, color: PRColors.foreground)),
      ],
      if (_languages.length > 1) ...[
        const SizedBox(height: 18),
        const Text('INTERVIEW LANGUAGE', style: PR.labelCaps),
        const SizedBox(height: 8),
        Wrap(
          spacing: 8,
          runSpacing: 8,
          alignment: WrapAlignment.center,
          children: [
            for (final l in _languages)
              ChoiceChip(
                label: Text(l.native, style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: _chosenLanguage == l.code ? Colors.white : PRColors.foreground)),
                selected: _chosenLanguage == l.code,
                onSelected: (_) => _pickLanguage(l.code),
                selectedColor: PRColors.primary,
                backgroundColor: PRColors.card,
                side: BorderSide(color: _chosenLanguage == l.code ? PRColors.primary : PRColors.border),
                showCheckmark: false,
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(999)),
              ),
          ],
        ),
        const SizedBox(height: 6),
        const Text('The interviewer speaks and listens in this language. Mixing in English is fine.', textAlign: TextAlign.center, style: TextStyle(fontSize: 11.5, color: PRColors.muted, height: 1.4)),
      ],
      if (_micDenied) ...[
        const SizedBox(height: 14),
        const Text('Microphone access is required. Enable it in Settings and try again.', textAlign: TextAlign.center, style: TextStyle(fontSize: 12.5, color: PRColors.secondary, height: 1.4)),
        const SizedBox(height: 8),
        TextButton(onPressed: openAppSettings, child: const Text('Open settings')),
      ],
      if (_error != null) ...[
        const SizedBox(height: 14),
        Text(_error!, textAlign: TextAlign.center, style: const TextStyle(fontSize: 12.5, color: PRColors.secondary, height: 1.4)),
      ],
      const SizedBox(height: 20),
      FilledButton(
        onPressed: (widget.interview?.exhausted ?? false) ? null : _begin,
        style: FilledButton.styleFrom(backgroundColor: PRColors.primary, foregroundColor: Colors.white, minimumSize: const Size(0, 48), padding: const EdgeInsets.symmetric(horizontal: 26), shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14))),
        child: Text(
          (widget.interview?.exhausted ?? false) ? 'No attempts left' : 'Join interview',
          style: const TextStyle(fontWeight: FontWeight.w600),
        ),
      ),
    ]);
  }

  Widget _connecting() => _centered([
        const SizedBox(width: 44, height: 44, child: CircularProgressIndicator(strokeWidth: 3)),
        const SizedBox(height: 18),
        Text('Connecting you to your interviewer…', style: PR.serif(18), textAlign: TextAlign.center),
        const SizedBox(height: 10),
        const Text('This takes a few seconds. Your interviewer will greet you first.', textAlign: TextAlign.center, style: TextStyle(fontSize: 13, color: PRColors.muted, height: 1.5)),
      ]);

  Widget _liveView() {
    return Column(children: [
      Container(
        width: double.infinity,
        padding: const EdgeInsets.fromLTRB(20, 10, 20, 8),
        child: Row(children: [
          Container(width: 8, height: 8, decoration: const BoxDecoration(shape: BoxShape.circle, color: PRColors.destructive)),
          const SizedBox(width: 7),
          const Text('LIVE TRANSCRIPT', style: PR.labelCaps),
          const Spacer(),
          if (_languages.isNotEmpty)
            Text(_languages.firstWhere((l) => l.code == _chosenLanguage, orElse: () => _languages.first).native, style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w600, color: PRColors.muted)),
        ]),
      ),
      Expanded(
        child: _turns.isEmpty
            ? _centered([
                _waveform(),
                const SizedBox(height: 16),
                const Text('Connected — your interviewer is about to speak.', textAlign: TextAlign.center, style: TextStyle(fontSize: 13.5, color: PRColors.muted, height: 1.5)),
              ])
            : ListView.builder(
                controller: _scroll,
                padding: const EdgeInsets.fromLTRB(20, 8, 20, 8),
                itemCount: _turns.length,
                itemBuilder: (_, i) {
                  final t = _turns[i];
                  return Padding(
                    padding: const EdgeInsets.only(bottom: 12),
                    child: Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      textDirection: t.candidate ? TextDirection.rtl : TextDirection.ltr,
                      children: [
                        Container(
                          width: 34,
                          height: 34,
                          alignment: Alignment.center,
                          decoration: BoxDecoration(shape: BoxShape.circle, color: t.candidate ? PRColors.accent : PRColors.primary),
                          child: t.candidate
                              ? const Icon(Icons.person, size: 16, color: PRColors.accentFg)
                              : const Icon(Icons.auto_awesome, size: 16, color: Colors.white),
                        ),
                        const SizedBox(width: 10),
                        Flexible(
                          child: Container(
                            padding: const EdgeInsets.symmetric(horizontal: 15, vertical: 13),
                            decoration: t.candidate
                                ? BoxDecoration(color: PRColors.primary.withValues(alpha: 0.10), border: Border.all(color: PRColors.primary.withValues(alpha: 0.25)), borderRadius: const BorderRadius.only(topLeft: Radius.circular(16), topRight: Radius.circular(4), bottomLeft: Radius.circular(16), bottomRight: Radius.circular(16)))
                                : const BoxDecoration(color: PRColors.card, border: Border.fromBorderSide(BorderSide(color: PRColors.border)), borderRadius: BorderRadius.only(topLeft: Radius.circular(4), topRight: Radius.circular(16), bottomLeft: Radius.circular(16), bottomRight: Radius.circular(16))),
                            child: Text(t.text, textDirection: TextDirection.ltr, style: const TextStyle(fontSize: 14, color: PRColors.foreground, height: 1.45)),
                          ),
                        ),
                      ],
                    ),
                  );
                },
              ),
      ),
      Padding(
        padding: const EdgeInsets.fromLTRB(20, 8, 20, 18),
        child: Column(children: [
          Row(mainAxisAlignment: MainAxisAlignment.center, children: [
            Container(width: 10, height: 10, decoration: const BoxDecoration(shape: BoxShape.circle, color: PRColors.primary)),
            const SizedBox(width: 8),
            const Text('Mic is live — just speak to answer', style: TextStyle(fontSize: 12.5, color: PRColors.muted)),
          ]),
          const SizedBox(height: 12),
          OutlinedButton.icon(
            onPressed: _endInterview,
            icon: const Icon(Icons.call_end, size: 17),
            style: OutlinedButton.styleFrom(side: BorderSide(color: PRColors.secondary.withValues(alpha: 0.6)), foregroundColor: PRColors.secondary, minimumSize: const Size(0, 46), padding: const EdgeInsets.symmetric(horizontal: 24), shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14))),
            label: const Text('End interview', style: TextStyle(fontWeight: FontWeight.w600)),
          ),
        ]),
      ),
    ]);
  }

  Widget _endingView() {
    if (_scorePending) {
      return _centered([
        Container(width: 60, height: 60, alignment: Alignment.center, decoration: BoxDecoration(shape: BoxShape.circle, color: PRColors.primary.withValues(alpha: 0.14)), child: const Icon(Icons.hourglass_bottom, size: 26, color: PRColors.primary)),
        const SizedBox(height: 16),
        Text('Score on its way', style: PR.serif(21), textAlign: TextAlign.center),
        const SizedBox(height: 12),
        const Text('Your interview is submitted and is being evaluated. Check back on this drive in a few minutes.', textAlign: TextAlign.center, style: TextStyle(fontSize: 13.5, color: PRColors.muted, height: 1.5)),
        const SizedBox(height: 20),
        FilledButton(
          onPressed: () => Navigator.pop(context),
          style: FilledButton.styleFrom(backgroundColor: PRColors.primary, foregroundColor: Colors.white, minimumSize: const Size(0, 48), padding: const EdgeInsets.symmetric(horizontal: 26), shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14))),
          child: const Text('Back to drive', style: TextStyle(fontWeight: FontWeight.w600)),
        ),
      ]);
    }
    return _centered([
      Container(width: 60, height: 60, alignment: Alignment.center, decoration: BoxDecoration(shape: BoxShape.circle, color: PRColors.primary.withValues(alpha: 0.14)), child: const Icon(Icons.check, size: 26, color: PRColors.primary)),
      const SizedBox(height: 16),
      Text('Interview complete', style: PR.serif(21), textAlign: TextAlign.center),
      const SizedBox(height: 12),
      const Text('Scoring your answers…', textAlign: TextAlign.center, style: TextStyle(fontSize: 13.5, color: PRColors.muted, height: 1.5)),
      const SizedBox(height: 18),
      const SizedBox(width: 30, height: 30, child: CircularProgressIndicator(strokeWidth: 3)),
    ]);
  }

  Widget _waveform() => Row(mainAxisAlignment: MainAxisAlignment.center, crossAxisAlignment: CrossAxisAlignment.end, children: [
        for (final h in const <double>[16, 30, 22, 40, 26, 34, 18])
          Padding(padding: const EdgeInsets.symmetric(horizontal: 2.5), child: Container(width: 5, height: h, decoration: BoxDecoration(color: PRColors.primary, borderRadius: BorderRadius.circular(3)))),
      ]);
}
