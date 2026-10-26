import 'dart:async';
import 'package:camera/camera.dart';
import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:flutter/material.dart';
import 'package:permission_handler/permission_handler.dart';
import 'package:provider/provider.dart';
import '../core/auth.dart';
import '../core/media_saver.dart';
import '../core/pr_service.dart';
import '../theme.dart';
import '../widgets/pr_widgets.dart';
import 'mock_review_screen.dart';

/// Practice interview — records one real video answer per question (camera + mic), uploads each to
/// the PlaceReady backend, then submits the session for staff review. Requires a published interview.
class MockInterviewScreen extends StatefulWidget {
  final String interviewId;
  final String interviewName;
  const MockInterviewScreen({super.key, required this.interviewId, required this.interviewName});
  @override
  State<MockInterviewScreen> createState() => _MockInterviewScreenState();
}

enum _Phase { loading, denied, error, record, submitting, done }
enum _RecState { idle, recording, uploading, recorded }

class _MockInterviewScreenState extends State<MockInterviewScreen> {
  bool _savedNoticeShown = false; // one "saved to gallery" confirmation per session
  late final PrService _pr;
  _Phase _phase = _Phase.loading;
  String _error = '';
  String _errorTitle = 'Something went wrong';
  String _deniedDetail = ''; // raw camera error code, shown small so a blocked camera can be diagnosed
  bool _settingsFix = false; // phone permission permanently denied → only the OS settings can fix it

  CameraController? _cam;
  String _sessionId = '';
  int _timeLimit = 120;
  List<MockQuestionDto> _qs = const [];
  final Set<int> _uploaded = {};
  final Map<int, String> _durations = {};

  int _idx = 0;
  _RecState _rec = _RecState.idle;
  int _elapsed = 0;
  Timer? _timer;

  @override
  void initState() {
    super.initState();
    _pr = PrService(context.read<AuthController>().prApi.dio);
    _init();
  }

  Future<void> _init() async {
    final previous = _cam;
    _cam = null;
    await previous?.dispose();
    if (mounted) setState(() => _phase = _Phase.loading);
    try {
      // Phones: ask through the OS first. Web: skip permission_handler — initialising the camera below
      // makes the browser show ONE prompt for camera + mic, and its errors are mapped by _cameraError.
      if (!kIsWeb) {
        final cam = await Permission.camera.request();
        final mic = await Permission.microphone.request();
        if (!cam.isGranted || !mic.isGranted) {
          final permanent = cam.isPermanentlyDenied || mic.isPermanentlyDenied || cam.isRestricted || mic.isRestricted;
          _deny(settings: permanent);
          return;
        }
      }
      final cameras = await availableCameras();
      if (cameras.isEmpty) {
        _fail('No camera found', 'Connect a camera (or use a device that has one) and try again.');
        return;
      }
      final front = cameras.firstWhere((c) => c.lensDirection == CameraLensDirection.front, orElse: () => cameras.first);
      final controller = CameraController(front, ResolutionPreset.medium, enableAudio: true);
      await controller.initialize();

      // Camera works — only now open (or resume) the session, so a camera problem never leaves an empty one.
      final session = await _pr.startMockSession(widget.interviewId);
      if (!mounted) {
        await controller.dispose();
        return;
      }
      if (!session.recordable) {
        // Already submitted/reviewed (e.g. opened from a stale list) — show the read-only result instead.
        await controller.dispose();
        if (!mounted) return;
        Navigator.pushReplacement(context, MaterialPageRoute(builder: (_) => MockReviewScreen(sessionId: session.sessionId, interviewName: widget.interviewName)));
        return;
      }
      final indexById = {for (var i = 0; i < session.questions.length; i++) session.questions[i].id: i};
      setState(() {
        _cam = controller;
        _sessionId = session.sessionId;
        _timeLimit = session.timeLimitSec;
        _qs = session.questions;
        // Resume: mark questions already recorded in an earlier visit.
        _uploaded.clear();
        _durations.clear();
        for (final a in session.answers) {
          final i = indexById[a.questionId];
          if (i == null) continue;
          _uploaded.add(i);
          if (a.durationSec != null) _durations[i] = _fmt(a.durationSec!);
        }
        _idx = _qs.isEmpty ? 0 : List.generate(_qs.length, (i) => i).firstWhere((i) => !_uploaded.contains(i), orElse: () => 0);
        _rec = _uploaded.contains(_idx) ? _RecState.recorded : _RecState.idle;
        _phase = session.questions.isEmpty ? _Phase.error : _Phase.record;
        if (session.questions.isEmpty) {
          _errorTitle = 'No questions';
          _error = 'This interview has no questions yet.';
        }
      });
    } on CameraException catch (e) {
      _cameraError(e);
    } on PrApiException catch (e) {
      _fail('Could not open the interview', e.message);
    } catch (e) {
      _fail('Something went wrong', e.toString());
    }
  }

  void _deny({required bool settings}) {
    if (!mounted) return;
    setState(() {
      _settingsFix = settings;
      _phase = _Phase.denied;
    });
  }

  void _fail(String title, String body) {
    if (!mounted) return;
    setState(() {
      _errorTitle = title;
      _error = body;
      _phase = _Phase.error;
    });
  }

  /// Map camera plugin errors (web: getUserMedia DOMException names / camera_web codes; phones:
  /// CameraAccessDenied…) to a message the student can act on.
  void _cameraError(CameraException e) {
    final code = e.code.toLowerCase();
    if (code.contains('denied') || code.contains('notallowed') || code.contains('permission') || code.contains('restricted')) {
      _deniedDetail = '${e.code}${e.description != null ? ' — ${e.description}' : ''}';
      _deny(settings: !kIsWeb);
    } else if (code.contains('notfound')) {
      _fail('No camera found', 'Connect a camera (or use a device that has one) and try again.');
    } else if (code.contains('notreadable') || code.contains('trackstart') || code.contains('abort')) {
      _fail('Camera is busy', 'Another app or browser tab is using the camera or microphone. Close it, then try again.');
    } else if (code.contains('security') || code.contains('type') || code.contains('notsupported')) {
      _fail('Camera not available here', 'The camera only works on a secure page (https or localhost) in a supported browser.');
    } else {
      _fail('Camera error', e.description ?? e.code);
    }
  }

  @override
  void dispose() {
    _timer?.cancel();
    _cam?.dispose();
    super.dispose();
  }

  String _fmt(int s) => '${s ~/ 60}:${(s % 60).toString().padLeft(2, '0')}';

  Future<void> _startRec() async {
    final cam = _cam;
    if (cam == null || !cam.value.isInitialized || cam.value.isRecordingVideo) return;
    try {
      await cam.startVideoRecording();
      if (!mounted) return;
      setState(() { _rec = _RecState.recording; _elapsed = 0; });
      _timer = Timer.periodic(const Duration(seconds: 1), (_) {
        if (!mounted) return;
        setState(() => _elapsed++);
        if (_elapsed >= _timeLimit) _stopRec();
      });
    } catch (e) {
      _toast('Could not start recording: $e');
    }
  }

  Future<void> _stopRec() async {
    _timer?.cancel();
    final cam = _cam;
    if (cam == null || !cam.value.isRecordingVideo) return;
    final seconds = _elapsed;
    setState(() => _rec = _RecState.uploading);
    try {
      final file = await cam.stopVideoRecording();
      unawaited(_saveToGallery(file)); // SR 35 — keep a copy on the phone; never blocks the upload
      await _pr.uploadMockAnswer(_sessionId, _qs[_idx].id, file, durationSec: seconds);
      if (!mounted) return;
      setState(() { _rec = _RecState.recorded; _uploaded.add(_idx); _durations[_idx] = _fmt(seconds); });
    } catch (e) {
      if (!mounted) return;
      setState(() => _rec = _RecState.idle);
      _toast(e is PrApiException ? 'Upload failed: ${e.message}' : 'Upload failed — check your connection and record again.');
    }
  }

  void _goto(int i) {
    _timer?.cancel();
    setState(() { _idx = i; _rec = _uploaded.contains(i) ? _RecState.recorded : _RecState.idle; });
  }

  Future<void> _submit() async {
    setState(() => _phase = _Phase.submitting);
    try {
      await _pr.submitMockSession(_sessionId);
      await _cam?.dispose(); // done recording — release the camera light
      _cam = null;
      if (!mounted) return;
      setState(() => _phase = _Phase.done);
    } catch (e) {
      if (!mounted) return;
      setState(() => _phase = _Phase.record);
      _toast(e is PrApiException ? e.message : 'Could not submit — try again.');
    }
  }

  /// Best-effort copy of the recorded answer to the phone gallery ("PlaceReady" album), if enabled.
  Future<void> _saveToGallery(XFile file) async {
    if (!await MediaSaver.isEnabled()) return;
    final err = await MediaSaver.saveVideo(file.path);
    if (!mounted) return;
    if (err == null) {
      if (!_savedNoticeShown) {
        _savedNoticeShown = true;
        _toast('Saved to your gallery (${MediaSaver.album} album)');
      }
    } else if (err != 'unsupported') {
      _toast("Couldn't save a copy to your gallery: $err");
    }
  }

  void _toast(String m) => ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(m), duration: const Duration(seconds: 2)));

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        backgroundColor: PRColors.card,
        surfaceTintColor: Colors.transparent,
        elevation: 0,
        title: Text(widget.interviewName, style: PR.serif(18)),
        bottom: const PreferredSize(preferredSize: Size.fromHeight(1), child: Divider(height: 1, color: PRColors.border)),
      ),
      body: switch (_phase) {
        _Phase.loading => const Center(child: CircularProgressIndicator()),
        _Phase.denied => _message(
            Icons.videocam_off_outlined,
            'Camera & microphone needed',
            kIsWeb
                ? 'Your browser blocked the camera or microphone for this page. Click the camera icon in the address bar, choose "Allow" for both, then tap Try again.'
                : _settingsFix
                    ? 'Camera or microphone access is turned off for PlaceReady. Turn both on in Settings, then tap Try again.'
                    : 'Allow camera and microphone access to record your answers.',
            detail: _deniedDetail,
            action: ('Try again', _init),
            secondary: _settingsFix ? ('Open settings', () async => openAppSettings()) : null,
          ),
        _Phase.error => _message(Icons.error_outline, _errorTitle, _error, action: ('Try again', _init), secondary: ('Go back', () async => Navigator.pop(context))),
        _Phase.submitting => const Center(child: CircularProgressIndicator()),
        _Phase.done => _done(),
        _Phase.record => _record(),
      },
    );
  }

  Widget _message(IconData icon, String title, String body, {String detail = '', (String, Future<void> Function())? action, (String, Future<void> Function())? secondary}) => Center(
        child: Padding(
          padding: const EdgeInsets.all(28),
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            Icon(icon, size: 40, color: PRColors.muted),
            const SizedBox(height: 14),
            Text(title, style: PR.serif(18), textAlign: TextAlign.center),
            const SizedBox(height: 8),
            Text(body, style: const TextStyle(fontSize: 13, color: PRColors.muted, height: 1.5), textAlign: TextAlign.center),
            if (detail.isNotEmpty) ...[
              const SizedBox(height: 10),
              Text('Browser said: $detail', style: PR.mono(10.5, color: PRColors.muted), textAlign: TextAlign.center),
            ],
            if (action != null) ...[
              const SizedBox(height: 18),
              FilledButton(
                onPressed: () => action.$2(),
                style: FilledButton.styleFrom(backgroundColor: PRColors.primary, foregroundColor: Colors.white, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14))),
                child: Text(action.$1),
              ),
            ],
            if (secondary != null) ...[
              const SizedBox(height: 6),
              TextButton(onPressed: () => secondary.$2(), style: TextButton.styleFrom(foregroundColor: PRColors.muted), child: Text(secondary.$1)),
            ],
          ]),
        ),
      );

  Widget _done() => Center(
        child: Padding(
          padding: const EdgeInsets.all(28),
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            const Icon(Icons.check_circle_outline, size: 46, color: PRColors.primary),
            const SizedBox(height: 14),
            Text('Submitted for review', style: PR.serif(19), textAlign: TextAlign.center),
            const SizedBox(height: 8),
            const Text('Your coordinator will review your answers and leave comments. Open this interview again any time to see the score and comments once it\'s reviewed.', style: TextStyle(fontSize: 13, color: PRColors.muted, height: 1.5), textAlign: TextAlign.center),
            const SizedBox(height: 18),
            FilledButton(
              onPressed: () => Navigator.pushReplacement(context, MaterialPageRoute(builder: (_) => MockReviewScreen(sessionId: _sessionId, interviewName: widget.interviewName))),
              style: FilledButton.styleFrom(backgroundColor: PRColors.primary, foregroundColor: Colors.white, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14))),
              child: const Text('View my submission'),
            ),
            TextButton(onPressed: () => Navigator.pop(context), style: TextButton.styleFrom(foregroundColor: PRColors.muted), child: const Text('Done')),
          ]),
        ),
      );

  Widget _record() {
    final cam = _cam;
    final allDone = _uploaded.length == _qs.length;
    return ListView(padding: const EdgeInsets.all(16), children: [
      Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
        Text('Question ${_idx + 1} of ${_qs.length}', style: PR.mono(11.5, weight: FontWeight.w600, color: PRColors.muted)),
        Pill('${_uploaded.length}/${_qs.length} recorded', color: PRColors.accentFg, bg: PRColors.accent),
      ]),
      const SizedBox(height: 14),
      PRCard(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
          Text('Q${_idx + 1}', style: PR.mono(11, color: PRColors.primary)),
          Container(padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 3), decoration: BoxDecoration(color: PRColors.accent, borderRadius: BorderRadius.circular(999)), child: Row(mainAxisSize: MainAxisSize.min, children: [const Icon(Icons.schedule, size: 12, color: PRColors.accentFg), const SizedBox(width: 5), Text('${_fmt(_timeLimit)} to answer', style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w700, color: PRColors.accentFg))])),
        ]),
        const SizedBox(height: 8),
        Text(_qs[_idx].prompt, style: PR.serif(17, weight: FontWeight.w400)),
      ])),
      const SizedBox(height: 14),
      AspectRatio(
        aspectRatio: 3 / 4,
        child: ClipRRect(
          borderRadius: BorderRadius.circular(16),
          child: Stack(fit: StackFit.expand, children: [
            if (cam != null && cam.value.isInitialized) CameraPreview(cam) else Container(color: const Color(0xFF1B2E23)),
            if (_rec == _RecState.recording) ...[
              Positioned(top: 12, left: 12, child: Container(
                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
                decoration: BoxDecoration(color: PRColors.secondary, borderRadius: BorderRadius.circular(999)),
                child: Row(mainAxisSize: MainAxisSize.min, children: [const CircleAvatar(radius: 3.5, backgroundColor: Colors.white), const SizedBox(width: 7), Text('REC ${_fmt(_elapsed)} / ${_fmt(_timeLimit)}', style: PR.mono(11, color: Colors.white))]),
              )),
              Positioned(left: 12, right: 12, bottom: 12, child: ClipRRect(borderRadius: BorderRadius.circular(999), child: LinearProgressIndicator(value: _timeLimit == 0 ? 0 : _elapsed / _timeLimit, minHeight: 5, backgroundColor: Colors.white24, color: Colors.white))),
            ],
            if (_rec == _RecState.uploading) Container(color: Colors.black38, child: const Center(child: CircularProgressIndicator(color: Colors.white))),
            if (_rec == _RecState.recorded)
              Positioned(top: 12, left: 12, child: Container(padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5), decoration: BoxDecoration(color: PRColors.card, borderRadius: BorderRadius.circular(999)), child: Text('Saved · ${_durations[_idx] ?? ''}', style: PR.mono(11)))),
          ]),
        ),
      ),
      const SizedBox(height: 14),
      if (_rec == _RecState.idle)
        SizedBox(height: 50, child: FilledButton.icon(onPressed: _startRec, icon: const Icon(Icons.fiber_manual_record, size: 16), label: const Text('Start recording', style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600)), style: FilledButton.styleFrom(backgroundColor: PRColors.secondary, foregroundColor: Colors.white, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14))))),
      if (_rec == _RecState.recording)
        SizedBox(height: 50, child: FilledButton.icon(onPressed: _stopRec, icon: const Icon(Icons.stop, size: 18), label: const Text('Stop & upload', style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600)), style: FilledButton.styleFrom(backgroundColor: PRColors.foreground, foregroundColor: Colors.white, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14))))),
      if (_rec == _RecState.uploading)
        const SizedBox(height: 50, child: Center(child: Text('Uploading…', style: TextStyle(fontSize: 13, color: PRColors.muted)))),
      if (_rec == _RecState.recorded)
        Row(children: [
          Expanded(child: SizedBox(height: 48, child: OutlinedButton(onPressed: () => setState(() => _rec = _RecState.idle), style: OutlinedButton.styleFrom(side: const BorderSide(color: PRColors.border, width: 1.5), foregroundColor: PRColors.foreground, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14))), child: const Text('Re-record', style: TextStyle(fontWeight: FontWeight.w600))))),
          if (_idx < _qs.length - 1) ...[
            const SizedBox(width: 10),
            Expanded(child: SizedBox(height: 48, child: FilledButton(onPressed: () => _goto(_idx + 1), style: FilledButton.styleFrom(backgroundColor: PRColors.primary, foregroundColor: Colors.white, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14))), child: const Text('Next question', style: TextStyle(fontWeight: FontWeight.w600))))),
          ],
        ]),
      const SizedBox(height: 12),
      Row(children: [
        if (_idx > 0) TextButton(onPressed: () => _goto(_idx - 1), style: TextButton.styleFrom(foregroundColor: PRColors.muted, padding: EdgeInsets.zero), child: const Text('Previous question', style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600))),
        const Spacer(),
      ]),
      const SizedBox(height: 8),
      SizedBox(height: 50, child: FilledButton(
        onPressed: _uploaded.isEmpty || _rec == _RecState.recording || _rec == _RecState.uploading ? null : _submit,
        style: FilledButton.styleFrom(backgroundColor: PRColors.primary, foregroundColor: Colors.white, disabledBackgroundColor: PRColors.border, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14))),
        child: Text(allDone ? 'Submit for review' : 'Submit ${_uploaded.length} of ${_qs.length} for review', style: const TextStyle(fontSize: 14.5, fontWeight: FontWeight.w600)),
      )),
    ]);
  }
}
