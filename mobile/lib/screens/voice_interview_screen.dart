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
import '../widgets/ui.dart';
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
  // Who is talking right now (LiveKit active-speaker events) — drives the orb + speaker label.
  bool _agentSpeaking = false;
  bool _youSpeaking = false;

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
      listener.on<lk.ActiveSpeakersChangedEvent>((e) {
        if (!mounted) return;
        setState(() {
          _agentSpeaking = e.speakers.any((p) => p is lk.RemoteParticipant);
          _youSpeaking = e.speakers.any((p) => p is lk.LocalParticipant);
        });
      });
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
      competencies: [
        for (final (key, label) in const [
          ('communication', 'Communication'),
          ('technical_accuracy', 'Technical accuracy'),
          ('confidence', 'Confidence'),
          ('relevance', 'Relevance'),
        ])
          if (b[key] is num) (label, (b[key] as num).round().clamp(0, 100)),
      ],
    );
    setState(() => _step = _Step.report);
    Navigator.pushReplacement(context, MaterialPageRoute(builder: (_) => FeedbackReportScreen(report: report)));
  }

  // ---------------------------------------------------------------- UI
  // The interview room is always dark (both themes), like a call screen.

  static const _bg = Color(0xFF06100A);
  static const _green = Color(0xFF66D598);
  static const _white70 = Color(0xB3FFFFFF);

  String get _langLabel =>
      _languages.isEmpty ? '' : _languages.firstWhere((l) => l.code == _chosenLanguage, orElse: () => _languages.first).native;

  @override
  Widget build(BuildContext context) {
    return PopScope(
      canPop: _step != _Step.live,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop && _step == _Step.live) _endInterview();
      },
      child: Scaffold(
        backgroundColor: _bg,
        body: DefaultTextStyle.merge(
          style: const TextStyle(color: Colors.white),
          child: Stack(children: [
            const Positioned(left: -80, right: -80, top: 120, child: _Glow()),
            SafeArea(
              child: Column(children: [
                _header(),
                Expanded(
                  child: AnimatedSwitcher(
                    duration: MediaQuery.maybeDisableAnimationsOf(context) ?? false ? Duration.zero : const Duration(milliseconds: 350),
                    child: KeyedSubtree(key: ValueKey(_step == _Step.report ? _Step.ending : _step), child: _body()),
                  ),
                ),
              ]),
            ),
          ]),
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
      padding: const EdgeInsets.fromLTRB(16, 6, 16, 0),
      child: Row(children: [
        _glassButton(
          icon: _step == _Step.live ? Icons.close_rounded : Icons.arrow_back_rounded,
          tooltip: _step == _Step.live ? 'End interview' : 'Back',
          onTap: () => _step == _Step.live ? _endInterview() : Navigator.pop(context),
        ),
        const SizedBox(width: 12),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text('AI interview · ${widget.moduleKey}', maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w600, color: Colors.white)),
            const Text('Drive round · graded', style: TextStyle(fontSize: 12.5, color: Color(0xA6FFFFFF))),
          ]),
        ),
        if (_step == _Step.live)
          Semantics(
            label: 'Time left $mm:$ss',
            child: AnimatedContainer(
              duration: const Duration(milliseconds: 300),
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 7),
              decoration: BoxDecoration(
                color: low ? const Color(0x33F29590) : Colors.white.withValues(alpha: 0.1),
                borderRadius: BorderRadius.circular(99),
              ),
              child: Text('$mm:$ss', style: PR.mono(14, color: low ? const Color(0xFFF29590) : Colors.white)),
            ),
          ),
      ]),
    );
  }

  Widget _glassButton({required IconData icon, required String tooltip, required VoidCallback onTap}) => Tooltip(
        message: tooltip,
        child: Material(
          color: Colors.white.withValues(alpha: 0.1),
          shape: const CircleBorder(),
          child: InkWell(
            customBorder: const CircleBorder(),
            onTap: onTap,
            child: SizedBox(width: 40, height: 40, child: Icon(icon, size: 19, color: Colors.white)),
          ),
        ),
      );

  Widget _whiteButton({required String label, IconData? trailing, VoidCallback? onTap}) => SizedBox(
        width: double.infinity,
        height: 58,
        child: FilledButton(
          onPressed: onTap,
          style: FilledButton.styleFrom(
            backgroundColor: Colors.white,
            foregroundColor: _bg,
            disabledBackgroundColor: Colors.white.withValues(alpha: 0.18),
            disabledForegroundColor: Colors.white.withValues(alpha: 0.6),
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
          ),
          child: Row(mainAxisSize: MainAxisSize.min, children: [
            Text(label, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600)),
            if (trailing != null) ...[const SizedBox(width: 8), Icon(trailing, size: 19)],
          ]),
        ),
      );

  Widget _body() => switch (_step) {
        _Step.preflight => _preflight(),
        _Step.connecting => _connecting(),
        _Step.live => _liveView(),
        _Step.ending || _Step.report => _endingView(),
      };

  Widget _preflight() {
    final info = widget.interview;
    final exhausted = widget.interview?.exhausted ?? false;
    final attemptsLine = info == null
        ? null
        : info.attemptsAllowed == null
            ? 'Unlimited attempts · ${info.timeMin} minutes'
            : 'Attempt ${info.attemptsUsed + 1} of ${info.attemptsAllowed} · ${info.timeMin} minutes';
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Expanded(
        child: ListView(
          padding: const EdgeInsets.fromLTRB(24, 28, 24, 16),
          children: [
            Text('BEFORE WE BEGIN', style: PR.caps(color: _green, size: 12)),
            const SizedBox(height: 10),
            Text.rich(
              TextSpan(children: [
                const TextSpan(text: 'Find a quiet spot, then '),
                TextSpan(text: 'talk it through', style: PR.serif(44, color: Colors.white, italic: true, height: 1)),
                const TextSpan(text: '.'),
              ]),
              style: PR.serif(44, color: Colors.white, height: 1),
            ),
            const SizedBox(height: 12),
            const Text(
              'You will speak with an AI interviewer in real time. Keep your mic close and answer naturally. The timer starts when you join.',
              style: TextStyle(fontSize: 16, height: 1.5, color: _white70),
            ),
            const SizedBox(height: 24),
            Container(
              padding: const EdgeInsets.all(18),
              decoration: BoxDecoration(
                color: Colors.white.withValues(alpha: 0.06),
                border: Border.all(color: Colors.white.withValues(alpha: 0.08)),
                borderRadius: BorderRadius.circular(24),
              ),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                if (attemptsLine != null) ...[
                  Row(children: [
                    const Icon(Icons.timer_outlined, size: 18, color: _green),
                    const SizedBox(width: 10),
                    Expanded(child: Text(attemptsLine, style: const TextStyle(fontSize: 14.5, fontWeight: FontWeight.w600, color: Colors.white))),
                  ]),
                  const SizedBox(height: 12),
                ],
                const Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Padding(padding: EdgeInsets.only(top: 1), child: Icon(Icons.warning_amber_rounded, size: 18, color: Color(0xFFE8C47A))),
                  SizedBox(width: 10),
                  Expanded(
                    child: Text(
                      'Once you join, leaving the interview — going back, closing or switching away from the app, or losing connection — ends it and uses this attempt. You cannot rejoin.',
                      style: TextStyle(fontSize: 14, height: 1.45, color: _white70),
                    ),
                  ),
                ]),
              ]),
            ),
            if (_languages.length > 1) ...[
              const SizedBox(height: 22),
              const Text('Interview language', style: TextStyle(fontSize: 13, color: Color(0xA6FFFFFF))),
              const SizedBox(height: 8),
              Wrap(spacing: 8, runSpacing: 8, children: [
                for (final l in _languages)
                  Semantics(
                    selected: _chosenLanguage == l.code,
                    button: true,
                    child: Pressable(
                      onTap: () => _pickLanguage(l.code),
                      child: AnimatedContainer(
                        duration: const Duration(milliseconds: 200),
                        padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 10),
                        decoration: BoxDecoration(
                          color: _chosenLanguage == l.code ? Colors.white : Colors.white.withValues(alpha: 0.08),
                          borderRadius: BorderRadius.circular(99),
                        ),
                        child: Text(l.native,
                            style: TextStyle(fontSize: 15, fontWeight: FontWeight.w600, color: _chosenLanguage == l.code ? _bg : Colors.white)),
                      ),
                    ),
                  ),
              ]),
              const SizedBox(height: 8),
              const Text('The interviewer speaks and listens in this language. Mixing in English is fine.',
                  style: TextStyle(fontSize: 13, height: 1.4, color: Color(0x8CFFFFFF))),
            ],
            if (_micDenied) ...[
              const SizedBox(height: 18),
              _alert(Icons.mic_off_rounded, 'Microphone access is required. Enable it in Settings and try again.',
                  action: TextButton(onPressed: openAppSettings, style: TextButton.styleFrom(foregroundColor: _green), child: const Text('Open settings'))),
            ],
            if (_error != null) ...[
              const SizedBox(height: 18),
              _alert(Icons.error_outline_rounded, _error!),
            ],
          ],
        ),
      ),
      Padding(
        padding: const EdgeInsets.fromLTRB(24, 8, 24, 20),
        child: _whiteButton(
          label: exhausted ? 'No attempts left' : 'Join interview',
          trailing: exhausted ? null : Icons.arrow_forward_rounded,
          onTap: exhausted ? null : _begin,
        ),
      ),
    ]);
  }

  Widget _alert(IconData icon, String text, {Widget? action}) => Container(
        padding: const EdgeInsets.fromLTRB(14, 12, 8, 12),
        decoration: BoxDecoration(color: const Color(0x26F29590), borderRadius: BorderRadius.circular(16)),
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Padding(padding: const EdgeInsets.only(top: 1), child: Icon(icon, size: 18, color: const Color(0xFFF29590))),
          const SizedBox(width: 10),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(text, style: const TextStyle(fontSize: 14, height: 1.4, color: Colors.white)),
              ?action,
            ]),
          ),
        ]),
      );

  Widget _connecting() => Center(
        child: Padding(
          padding: const EdgeInsets.all(30),
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            const _Orb(size: 120, speaking: false),
            const SizedBox(height: 28),
            Text('Connecting you to your interviewer…', textAlign: TextAlign.center, style: PR.serif(28, color: Colors.white)),
            const SizedBox(height: 10),
            const Text('This takes a few seconds. Your interviewer will greet you first.',
                textAlign: TextAlign.center, style: TextStyle(fontSize: 15, height: 1.5, color: _white70)),
          ]),
        ),
      );

  Widget _liveView() {
    _TranscriptTurn? latest;
    for (final t in _turns.reversed) {
      if (!t.candidate) {
        latest = t;
        break;
      }
    }
    final label = _agentSpeaking
        ? 'Interviewer is speaking'
        : _youSpeaking
            ? 'Listening…'
            : (latest == null ? 'Your interviewer is about to speak' : 'Your turn — speak naturally');
    return Column(children: [
      const SizedBox(height: 14),
      Container(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 5),
        decoration: BoxDecoration(color: Colors.white.withValues(alpha: 0.08), borderRadius: BorderRadius.circular(99)),
        child: Row(mainAxisSize: MainAxisSize.min, children: [
          const PulseDot(color: Color(0xFFF29590), size: 6),
          const SizedBox(width: 7),
          Text(_langLabel.isEmpty ? 'Live' : 'Live · $_langLabel', style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: Color(0xD9FFFFFF))),
        ]),
      ),
      const SizedBox(height: 18),
      _Orb(size: 150, speaking: _agentSpeaking),
      const SizedBox(height: 18),
      Semantics(liveRegion: true, child: Text(label.toUpperCase(), style: PR.caps(color: _green, size: 12.5))),
      Padding(
        padding: const EdgeInsets.fromLTRB(24, 10, 24, 0),
        child: AnimatedSwitcher(
          duration: const Duration(milliseconds: 300),
          child: Text(
            latest?.text ?? 'Connected — say hello when you hear the interviewer.',
            key: ValueKey(latest?.segmentId ?? 'none'),
            textAlign: TextAlign.center,
            maxLines: 4,
            overflow: TextOverflow.ellipsis,
            style: PR.serif(24, color: Colors.white, height: 1.2),
          ),
        ),
      ),
      const SizedBox(height: 16),
      Expanded(
        child: _turns.isEmpty
            ? const SizedBox.shrink()
            : Container(
                margin: const EdgeInsets.symmetric(horizontal: 16),
                decoration: BoxDecoration(
                  color: Colors.white.withValues(alpha: 0.05),
                  border: Border.all(color: Colors.white.withValues(alpha: 0.07)),
                  borderRadius: BorderRadius.circular(20),
                ),
                child: ListView.builder(
                  controller: _scroll,
                  padding: const EdgeInsets.fromLTRB(14, 12, 14, 12),
                  itemCount: _turns.length,
                  itemBuilder: (_, i) {
                    final t = _turns[i];
                    return Padding(
                      padding: const EdgeInsets.only(bottom: 10),
                      child: Column(crossAxisAlignment: t.candidate ? CrossAxisAlignment.end : CrossAxisAlignment.start, children: [
                        Text(t.candidate ? 'YOU' : 'INTERVIEWER', style: PR.caps(color: t.candidate ? const Color(0x8CFFFFFF) : _green, size: 10.5)),
                        const SizedBox(height: 3),
                        Container(
                          padding: const EdgeInsets.symmetric(horizontal: 13, vertical: 10),
                          constraints: const BoxConstraints(maxWidth: 300),
                          decoration: BoxDecoration(
                            color: t.candidate ? const Color(0x332FA862) : Colors.white.withValues(alpha: 0.08),
                            borderRadius: BorderRadius.circular(14),
                          ),
                          child: Text(t.text, textDirection: TextDirection.ltr, style: const TextStyle(fontSize: 14, height: 1.45, color: Colors.white)),
                        ),
                      ]),
                    );
                  },
                ),
              ),
      ),
      Padding(
        padding: const EdgeInsets.fromLTRB(24, 14, 24, 20),
        child: Column(children: [
          Row(mainAxisAlignment: MainAxisAlignment.center, children: [
            Icon(Icons.mic_rounded, size: 16, color: _youSpeaking ? _green : const Color(0x8CFFFFFF)),
            const SizedBox(width: 6),
            const Text('Mic is live — just speak to answer', style: TextStyle(fontSize: 13, color: Color(0x8CFFFFFF))),
          ]),
          const SizedBox(height: 12),
          SizedBox(
            width: double.infinity,
            height: 58,
            child: FilledButton.icon(
              onPressed: _endInterview,
              icon: const Icon(Icons.call_end_rounded, size: 19),
              style: FilledButton.styleFrom(
                backgroundColor: const Color(0x33F29590),
                foregroundColor: const Color(0xFFF7B4B0),
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
              ),
              label: const Text('End interview', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w600)),
            ),
          ),
        ]),
      ),
    ]);
  }

  Widget _endingView() {
    final pending = _scorePending;
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Expanded(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(30),
            child: Column(mainAxisSize: MainAxisSize.min, children: [
              Container(
                width: 76,
                height: 76,
                decoration: BoxDecoration(shape: BoxShape.circle, color: _green.withValues(alpha: 0.16)),
                child: Icon(pending ? Icons.hourglass_bottom_rounded : Icons.check_rounded, size: 34, color: _green),
              ),
              const SizedBox(height: 22),
              Text(pending ? 'Score on its way' : 'Interview complete', textAlign: TextAlign.center, style: PR.serif(36, color: Colors.white)),
              const SizedBox(height: 12),
              Text(
                pending
                    ? 'Your interview is submitted and is being evaluated. Check back on this drive in a few minutes.'
                    : 'Scoring your answers…',
                textAlign: TextAlign.center,
                style: const TextStyle(fontSize: 15.5, height: 1.5, color: _white70),
              ),
              if (!pending) ...[
                const SizedBox(height: 22),
                const SizedBox(width: 30, height: 30, child: CircularProgressIndicator(strokeWidth: 3, color: _green)),
              ],
            ]),
          ),
        ),
      ),
      if (pending) Padding(padding: const EdgeInsets.fromLTRB(24, 8, 24, 20), child: _whiteButton(label: 'Back to drive', onTap: () => Navigator.pop(context))),
    ]);
  }
}

/// Soft green glow behind the room that slowly breathes.
class _Glow extends StatefulWidget {
  const _Glow();
  @override
  State<_Glow> createState() => _GlowState();
}

class _GlowState extends State<_Glow> with SingleTickerProviderStateMixin {
  late final AnimationController _c = AnimationController(vsync: this, duration: const Duration(seconds: 6));

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final reduce = MediaQuery.maybeDisableAnimationsOf(context) ?? false;
    if (reduce) {
      _c.stop();
    } else if (!_c.isAnimating) {
      _c.repeat(reverse: true);
    }
  }

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => AnimatedBuilder(
        animation: _c,
        builder: (_, _) => Transform.scale(
          scale: 0.92 + 0.12 * Curves.easeInOut.transform(_c.value),
          child: const AspectRatio(
            aspectRatio: 1,
            child: DecoratedBox(
              decoration: BoxDecoration(
                shape: BoxShape.circle,
                gradient: RadialGradient(colors: [Color(0x522FA862), Color(0x002FA862)], stops: [0, 0.65]),
              ),
            ),
          ),
        ),
      );
}

/// The interviewer orb: breathes gently, and sends out ripple rings while the AI is speaking.
class _Orb extends StatefulWidget {
  final double size;
  final bool speaking;
  const _Orb({required this.size, required this.speaking});
  @override
  State<_Orb> createState() => _OrbState();
}

class _OrbState extends State<_Orb> with SingleTickerProviderStateMixin {
  late final AnimationController _c = AnimationController(vsync: this, duration: const Duration(milliseconds: 2200));
  bool _reduce = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _reduce = MediaQuery.maybeDisableAnimationsOf(context) ?? false;
    if (_reduce) {
      _c.stop();
    } else if (!_c.isAnimating) {
      _c.repeat();
    }
  }

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final s = widget.size;
    return SizedBox(
      width: s * 1.3,
      height: s * 1.3,
      child: AnimatedBuilder(
        animation: _c,
        builder: (_, _) {
          final t = _c.value;
          final breathe = 1 + (widget.speaking ? 0.06 : 0.03) * (0.5 - (t - 0.5).abs()) * 2;
          return Stack(alignment: Alignment.center, children: [
            if (widget.speaking && !_reduce)
              for (final offset in const [0.0, 0.5])
                Builder(builder: (_) {
                  final p = (t + offset) % 1.0;
                  return Opacity(
                    opacity: (1 - p) * 0.7,
                    child: Container(
                      width: s * (1 + 0.3 * p),
                      height: s * (1 + 0.3 * p),
                      decoration: BoxDecoration(shape: BoxShape.circle, border: Border.all(color: const Color(0x9966D598), width: 1.5)),
                    ),
                  );
                }),
            Transform.scale(
              scale: breathe,
              child: Container(
                width: s,
                height: s,
                decoration: BoxDecoration(
                  shape: BoxShape.circle,
                  gradient: const RadialGradient(
                    center: Alignment(-0.32, -0.44),
                    colors: [Color(0xFFA6F0C6), Color(0xFF2FA862), Color(0xFF0C4E2A)],
                    stops: [0, 0.45, 0.85],
                  ),
                  boxShadow: [BoxShadow(color: const Color(0xFF2FA862).withValues(alpha: widget.speaking ? 0.55 : 0.4), blurRadius: 80)],
                ),
              ),
            ),
          ]);
        },
      ),
    );
  }
}
