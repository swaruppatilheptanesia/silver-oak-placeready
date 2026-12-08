import 'dart:async';
import 'dart:math' as math;
import 'dart:ui' show ImageFilter;
import 'package:camera/camera.dart';
import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:flutter/material.dart';
import 'package:permission_handler/permission_handler.dart';
import 'package:provider/provider.dart';
import '../core/auth.dart';
import '../core/media_saver.dart';
import '../core/pr_service.dart';
import '../theme.dart';
import '../widgets/ui.dart';
import 'mock_review_screen.dart';

/// Mock interview — the whole interview is ONE continuous video (camera + mic). The questions come in a
/// random order (set per student by the backend); the student taps "Next question" after each answer,
/// which marks where the next question starts in the video. After the last one the recording stops, the
/// student sees the question list with timestamps (no playback before submitting) and submits — the
/// video + segment marks are uploaded together and the session goes to staff review.
class MockInterviewScreen extends StatefulWidget {
  final String interviewId;
  final String interviewName;
  /// SR 54 — start a new attempt of a drive-stage communication test.
  final bool retake;
  const MockInterviewScreen({super.key, required this.interviewId, required this.interviewName, this.retake = false});
  @override
  State<MockInterviewScreen> createState() => _MockInterviewScreenState();
}

enum _Phase { loading, denied, error, intro, recording, finished, uploading, done }

class _MockInterviewScreenState extends State<MockInterviewScreen> {
  late final PrService _pr;
  _Phase _phase = _Phase.loading;
  String _error = '';
  String _errorTitle = 'Something went wrong';
  String _deniedDetail = ''; // raw camera error code, shown small so a blocked camera can be diagnosed
  bool _settingsFix = false; // phone permission permanently denied → only the OS settings can fix it

  CameraController? _cam;
  String _sessionId = '';
  int _timeLimit = 120; // suggested seconds per answer; the whole video is capped at questions × this
  List<MockQuestionDto> _qs = const [];

  // The one recording.
  int _idx = 0; // question on screen
  final List<int> _marks = []; // second (into the video) each question started at, in order answered
  final Stopwatch _clock = Stopwatch();
  Timer? _ticker;
  int _durationSec = 0;
  XFile? _file;
  bool _busy = false; // start/stop in flight
  double _progress = 0; // upload 0..1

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
      final session = await _pr.startMockSession(widget.interviewId, retake: widget.retake);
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
      setState(() {
        _cam = controller;
        _sessionId = session.sessionId;
        _timeLimit = session.timeLimitSec;
        _qs = session.questions; // already in this student's random order
        _file = null;
        _marks.clear();
        _phase = session.questions.isEmpty ? _Phase.error : _Phase.intro;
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
    _ticker?.cancel();
    _cam?.dispose();
    super.dispose();
  }

  String _fmt(int s) => '${s ~/ 60}:${(s % 60).toString().padLeft(2, '0')}';
  int get _now => _clock.elapsed.inSeconds;
  int get _cap => _qs.length * _timeLimit;

  Future<void> _start() async {
    final cam = _cam;
    if (_busy || cam == null || !cam.value.isInitialized || cam.value.isRecordingVideo) return;
    _busy = true;
    try {
      await cam.startVideoRecording();
      _clock
        ..reset()
        ..start();
      if (!mounted) return;
      setState(() {
        _idx = 0;
        _marks
          ..clear()
          ..add(0);
        _file = null;
        _phase = _Phase.recording;
      });
      _ticker = Timer.periodic(const Duration(milliseconds: 500), (_) {
        if (!mounted) return;
        setState(() {});
        if (_cap > 0 && _now >= _cap) _finish(auto: true);
      });
    } catch (e) {
      _toast('Could not start recording: $e');
    } finally {
      _busy = false;
    }
  }

  /// "Next question" — the next answer starts now.
  void _next() {
    if (_phase != _Phase.recording || _idx >= _qs.length - 1) return;
    setState(() {
      _idx++;
      _marks.add(math.max(_now, _marks.last));
    });
  }

  /// Stop the one recording (after the last question, or at the overall time cap).
  Future<void> _finish({bool auto = false}) async {
    final cam = _cam;
    if (_busy || _phase != _Phase.recording || cam == null) return;
    _busy = true;
    _ticker?.cancel();
    _clock.stop();
    try {
      final file = await cam.stopVideoRecording();
      unawaited(_saveToGallery(file)); // SR 35 — keep a copy on the phone; never blocks the upload
      if (!mounted) return;
      setState(() {
        // A time-capped stop can land before every question was reached; the rest start at the end.
        while (_marks.length < _qs.length) {
          _marks.add(_now);
        }
        _durationSec = math.max(1, math.max(_now, _marks.last));
        _file = file;
        _phase = _Phase.finished;
      });
      if (auto) _toast('Time is up — your recording was stopped.');
    } catch (e) {
      if (!mounted) return;
      setState(() => _phase = _Phase.intro);
      _toast('Recording failed — please record again.');
    } finally {
      _busy = false;
    }
  }

  /// Throw away the current recording (mid-way, or after finishing) and go back to the start.
  Future<void> _discard({required String title, required String body, required String confirm}) async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(title),
        content: Text(body),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
          TextButton(onPressed: () => Navigator.pop(ctx, true), child: Text(confirm)),
        ],
      ),
    );
    if (ok != true || !mounted) return;
    _ticker?.cancel();
    _clock
      ..stop()
      ..reset();
    final cam = _cam;
    if (cam != null && cam.value.isRecordingVideo) {
      try {
        await cam.stopVideoRecording();
      } catch (_) {}
    }
    if (!mounted) return;
    setState(() {
      _file = null;
      _marks.clear();
      _idx = 0;
      _phase = _Phase.intro;
    });
  }

  Future<void> _close() async {
    if (_phase == _Phase.recording || _phase == _Phase.finished) {
      final ok = await showDialog<bool>(
        context: context,
        builder: (ctx) => AlertDialog(
          title: const Text('Leave the interview?'),
          content: const Text('Your recording will be discarded. You can record it again later.'),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Stay')),
            TextButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Leave')),
          ],
        ),
      );
      if (ok != true || !mounted) return;
    }
    if (mounted) Navigator.pop(context);
  }

  Future<void> _submit() async {
    final file = _file;
    if (file == null) return;
    setState(() {
      _phase = _Phase.uploading;
      _progress = 0;
    });
    try {
      await _pr.uploadMockVideo(
        _sessionId,
        file,
        durationSec: _durationSec,
        segments: [for (var i = 0; i < _qs.length; i++) (questionId: _qs[i].id, startSec: _marks[i])],
        onProgress: (p) {
          if (mounted) setState(() => _progress = p);
        },
      );
      await _pr.submitMockSession(_sessionId);
      await _cam?.dispose(); // done recording — release the camera light
      _cam = null;
      if (!mounted) return;
      setState(() => _phase = _Phase.done);
    } catch (e) {
      if (!mounted) return;
      setState(() => _phase = _Phase.finished);
      _toast(e is PrApiException ? 'Upload failed: ${e.message}' : 'Upload failed — check your connection and tap Submit again.');
    }
  }

  /// Best-effort copy of the recording to the phone gallery ("PlaceReady" album), if enabled.
  Future<void> _saveToGallery(XFile file) async {
    if (!await MediaSaver.isEnabled()) return;
    final err = await MediaSaver.saveVideo(file.path);
    if (!mounted) return;
    if (err == null) {
      _toast('Saved to your gallery (${MediaSaver.album} album)');
    } else if (err != 'unsupported') {
      _toast("Couldn't save a copy to your gallery: $err");
    }
  }

  void _toast(String m) => ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(m), duration: const Duration(seconds: 2)));

  // ---------------------------------------------------------------- UI
  // Full-bleed dark camera screen in both themes.

  static const _bg = Color(0xFF0A100D);
  static const _recRed = Color(0xFFC9403A);
  static const _green = Color(0xFF2FA862);
  static const _white70 = Color(0xBFFFFFFF);

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: _bg,
      body: DefaultTextStyle.merge(
        style: const TextStyle(color: Colors.white),
        child: switch (_phase) {
          _Phase.loading => _loadingView('Opening the camera…'),
          _Phase.uploading => _uploadingView(),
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
          _Phase.error => _message(Icons.error_outline_rounded, _errorTitle, _error, action: ('Try again', _init), secondary: ('Go back', () async => Navigator.pop(context))),
          _Phase.done => _done(),
          _Phase.intro => _intro(),
          _Phase.recording => _recording(),
          _Phase.finished => _finished(),
        },
      ),
    );
  }

  Widget _topBar({Widget? trailing, Widget? middle}) => SafeArea(
        bottom: false,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(16, 6, 16, 0),
          child: Row(children: [
            _glass(Icons.close_rounded, 'Close', _close, size: 40),
            const SizedBox(width: 12),
            Expanded(child: middle ?? Text(widget.interviewName, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w600, color: Colors.white))),
            if (trailing != null) ...[const SizedBox(width: 12), trailing],
          ]),
        ),
      );

  Widget _glass(IconData icon, String tooltip, VoidCallback? onTap, {double size = 52}) => Tooltip(
        message: tooltip,
        child: Opacity(
          opacity: onTap == null ? 0.35 : 1,
          child: ClipOval(
            child: BackdropFilter(
              filter: ImageFilter.blur(sigmaX: 10, sigmaY: 10),
              child: Material(
                color: Colors.white.withValues(alpha: 0.12),
                child: InkWell(onTap: onTap, child: SizedBox(width: size, height: size, child: Icon(icon, size: size * 0.4, color: Colors.white))),
              ),
            ),
          ),
        ),
      );

  Widget _whiteButton(String label, VoidCallback? onTap, {IconData? trailing, IconData? leading, double height = 54, bool red = false}) => SizedBox(
        width: double.infinity,
        height: height,
        child: FilledButton(
          onPressed: onTap,
          style: FilledButton.styleFrom(
            backgroundColor: red ? _recRed : Colors.white,
            foregroundColor: red ? Colors.white : _bg,
            disabledBackgroundColor: Colors.white.withValues(alpha: 0.16),
            disabledForegroundColor: Colors.white.withValues(alpha: 0.55),
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18)),
          ),
          child: Row(mainAxisSize: MainAxisSize.min, children: [
            if (leading != null) ...[Icon(leading, size: 18), const SizedBox(width: 8)],
            Flexible(child: Text(label, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600))),
            if (trailing != null) ...[const SizedBox(width: 8), Icon(trailing, size: 18)],
          ]),
        ),
      );

  Widget _loadingView(String text) => Column(children: [
        _topBar(),
        Expanded(
          child: Center(
            child: Column(mainAxisSize: MainAxisSize.min, children: [
              const SizedBox(width: 34, height: 34, child: CircularProgressIndicator(strokeWidth: 3, color: Colors.white)),
              const SizedBox(height: 16),
              Text(text, style: const TextStyle(fontSize: 15, color: _white70)),
            ]),
          ),
        ),
      ]);

  Widget _message(IconData icon, String title, String body, {String detail = '', (String, Future<void> Function())? action, (String, Future<void> Function())? secondary}) => Column(children: [
        _topBar(),
        Expanded(
          child: Center(
            child: SingleChildScrollView(
              padding: const EdgeInsets.all(30),
              child: Column(mainAxisSize: MainAxisSize.min, children: [
                Container(
                  width: 76,
                  height: 76,
                  decoration: BoxDecoration(shape: BoxShape.circle, color: Colors.white.withValues(alpha: 0.1)),
                  child: Icon(icon, size: 34, color: Colors.white),
                ),
                const SizedBox(height: 20),
                Text(title, textAlign: TextAlign.center, style: PR.serif(32, color: Colors.white)),
                const SizedBox(height: 10),
                Text(body, textAlign: TextAlign.center, style: const TextStyle(fontSize: 15, height: 1.5, color: _white70)),
                if (detail.isNotEmpty) ...[
                  const SizedBox(height: 12),
                  Text('Browser said: $detail', textAlign: TextAlign.center, style: PR.mono(11.5, weight: FontWeight.w400, color: const Color(0x80FFFFFF))),
                ],
              ]),
            ),
          ),
        ),
        SafeArea(
          top: false,
          child: Padding(
            padding: const EdgeInsets.fromLTRB(24, 8, 24, 16),
            child: Column(children: [
              if (action != null) _whiteButton(action.$1, () => action.$2()),
              if (secondary != null) ...[
                const SizedBox(height: 6),
                TextButton(onPressed: () => secondary.$2(), style: TextButton.styleFrom(foregroundColor: _white70), child: Text(secondary.$1)),
              ],
            ]),
          ),
        ),
      ]);

  Widget _done() => Stack(children: [
        Positioned.fill(
          child: DecoratedBox(
            decoration: BoxDecoration(gradient: RadialGradient(center: const Alignment(0, -0.3), radius: 0.9, colors: [_green.withValues(alpha: 0.28), _bg])),
          ),
        ),
        Column(children: [
          _topBar(),
          Expanded(
            child: Center(
              child: SingleChildScrollView(
                padding: const EdgeInsets.symmetric(horizontal: 32),
                child: Column(mainAxisSize: MainAxisSize.min, children: [
                  TweenAnimationBuilder<double>(
                    tween: Tween(begin: 0.6, end: 1),
                    duration: const Duration(milliseconds: 600),
                    curve: Curves.elasticOut,
                    builder: (_, v, child) => Transform.scale(scale: v, child: child),
                    child: Container(
                      width: 88,
                      height: 88,
                      decoration: const BoxDecoration(shape: BoxShape.circle, color: _green),
                      child: const Icon(Icons.check_rounded, size: 42, color: Colors.white),
                    ),
                  ),
                  const SizedBox(height: 24),
                  Text('Submitted for review', textAlign: TextAlign.center, style: PR.serif(38, color: Colors.white)),
                  const SizedBox(height: 10),
                  const Text(
                    'Your coordinator will watch your interview question by question and score it. Open this interview again any time to see your score and feedback once it\'s reviewed.',
                    textAlign: TextAlign.center,
                    style: TextStyle(fontSize: 15, height: 1.5, color: _white70),
                  ),
                ]),
              ),
            ),
          ),
          SafeArea(
            top: false,
            child: Padding(
              padding: const EdgeInsets.fromLTRB(24, 8, 24, 16),
              child: Column(children: [
                _whiteButton('View my submission',
                    () => Navigator.pushReplacement(context, MaterialPageRoute(builder: (_) => MockReviewScreen(sessionId: _sessionId, interviewName: widget.interviewName)))),
                const SizedBox(height: 6),
                TextButton(onPressed: () => Navigator.pop(context), style: TextButton.styleFrom(foregroundColor: _white70), child: const Text('Done')),
              ]),
            ),
          ),
        ]),
      ]);

  Widget _cameraLayer() {
    final cam = _cam;
    if (cam == null || !cam.value.isInitialized) {
      return const DecoratedBox(decoration: BoxDecoration(gradient: RadialGradient(center: Alignment(0, -0.3), radius: 1.2, colors: [Color(0xFF24302A), _bg], stops: [0, 0.7])));
    }
    final size = cam.value.previewSize;
    if (size == null) return Center(child: CameraPreview(cam));
    // Fill the screen (crop) — preview sizes are reported in landscape.
    return ClipRect(
      child: FittedBox(
        fit: BoxFit.cover,
        child: SizedBox(width: size.height, height: size.width, child: CameraPreview(cam)),
      ),
    );
  }

  Widget _uploadingView() => Column(children: [
        _topBar(),
        Expanded(
          child: Center(
            child: Column(mainAxisSize: MainAxisSize.min, children: [
              SizedBox(
                width: 64,
                height: 64,
                child: CircularProgressIndicator(strokeWidth: 4, value: _progress > 0 && _progress < 1 ? _progress : null, color: Colors.white, backgroundColor: Colors.white.withValues(alpha: 0.12)),
              ),
              const SizedBox(height: 18),
              Text(_progress >= 1 ? 'Submitting…' : 'Uploading your interview… ${(_progress * 100).round()}%', style: const TextStyle(fontSize: 15, color: _white70)),
              const SizedBox(height: 6),
              const Text('Keep the app open until this finishes.', style: TextStyle(fontSize: 13, color: Color(0x80FFFFFF))),
            ]),
          ),
        ),
      ]);

  Widget _glassCard({required Widget child, EdgeInsets padding = const EdgeInsets.fromLTRB(18, 16, 18, 16)}) => ClipRRect(
        borderRadius: BorderRadius.circular(22),
        child: BackdropFilter(
          filter: ImageFilter.blur(sigmaX: 18, sigmaY: 18),
          child: Container(
            width: double.infinity,
            padding: padding,
            decoration: BoxDecoration(
              color: Colors.white.withValues(alpha: 0.1),
              border: Border.all(color: Colors.white.withValues(alpha: 0.1)),
              borderRadius: BorderRadius.circular(22),
            ),
            child: child,
          ),
        ),
      );

  static const _scrim = Positioned.fill(
    child: DecoratedBox(
      decoration: BoxDecoration(
        gradient: LinearGradient(
          begin: Alignment.topCenter,
          end: Alignment.bottomCenter,
          colors: [Color(0x99000000), Color(0x00000000), Color(0x00000000), Color(0xB3000000)],
          stops: [0, 0.32, 0.55, 1],
        ),
      ),
    ),
  );

  Widget _faceGuide(double alpha) => Align(
        alignment: const Alignment(0, 0.12),
        child: IgnorePointer(child: CustomPaint(size: const Size(190, 250), painter: _DashedOvalPainter(color: Colors.white.withValues(alpha: alpha)))),
      );

  /// Before recording: how it works + the camera preview.
  Widget _intro() {
    final n = _qs.length;
    final mins = (_timeLimit / 60).round().clamp(1, 99);
    Widget step(int k, String text) => Padding(
          padding: const EdgeInsets.only(top: 10),
          child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Container(
              width: 22,
              height: 22,
              alignment: Alignment.center,
              decoration: BoxDecoration(shape: BoxShape.circle, color: _green.withValues(alpha: 0.9)),
              child: Text('$k', style: PR.mono(11, color: Colors.white)),
            ),
            const SizedBox(width: 10),
            Expanded(child: Text(text, style: const TextStyle(fontSize: 14, height: 1.35, color: Colors.white))),
          ]),
        );
    return Stack(children: [
      Positioned.fill(child: _cameraLayer()),
      _scrim,
      _faceGuide(0.3),
      Column(children: [
        _topBar(),
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 0),
          child: _glassCard(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text('MOCK INTERVIEW', style: PR.caps(color: _white70, size: 12)),
              const SizedBox(height: 4),
              Text('$n question${n == 1 ? '' : 's'}, one video', style: PR.serif(27, color: Colors.white, height: 1.12)),
              step(1, 'Questions come in a random order, different for every student.'),
              step(2, 'Start recording once and answer every question in the same video.'),
              step(3, 'When you finish an answer, tap Next question.'),
              step(4, 'After the last question, tap Finish recording and submit.'),
            ]),
          ),
        ),
        const Spacer(),
        SafeArea(
          top: false,
          child: Padding(
            padding: const EdgeInsets.fromLTRB(20, 0, 20, 16),
            child: Column(children: [
              Text('About $mins min per answer · front camera and mic on', textAlign: TextAlign.center, style: const TextStyle(fontSize: 13.5, color: _white70)),
              const SizedBox(height: 14),
              _whiteButton('Start recording', _start, leading: Icons.fiber_manual_record_rounded, red: true),
            ]),
          ),
        ),
      ]),
    ]);
  }

  /// Recording: one question at a time over the live camera; Next marks where the next answer starts.
  Widget _recording() {
    final last = _idx == _qs.length - 1;
    final answerSec = _now - (_marks.isEmpty ? 0 : _marks.last);
    final over = answerSec > _timeLimit;
    return Stack(children: [
      Positioned.fill(child: _cameraLayer()),
      _scrim,
      Column(children: [
        _topBar(
          middle: Row(children: [
            for (var i = 0; i < _qs.length; i++) ...[
              if (i > 0) const SizedBox(width: 5),
              Expanded(
                child: AnimatedContainer(
                  duration: const Duration(milliseconds: 400),
                  height: 4,
                  decoration: BoxDecoration(
                    color: i < _idx ? const Color(0xFF4CC47E) : (i == _idx ? Colors.white : Colors.white.withValues(alpha: 0.25)),
                    borderRadius: BorderRadius.circular(2),
                  ),
                ),
              ),
            ],
          ]),
          trailing: Semantics(
            label: 'Recording, ${_fmt(_now)}',
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
              decoration: BoxDecoration(color: _recRed.withValues(alpha: 0.9), borderRadius: BorderRadius.circular(99)),
              child: Row(mainAxisSize: MainAxisSize.min, children: [
                const PulseDot(color: Colors.white, size: 7),
                const SizedBox(width: 6),
                Text(_fmt(_now), style: PR.mono(13, color: Colors.white)),
              ]),
            ),
          ),
        ),
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 0),
          child: _glassCard(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text('Question ${_idx + 1} of ${_qs.length}'.toUpperCase(), style: PR.caps(color: _white70, size: 12)),
              const SizedBox(height: 6),
              AnimatedSwitcher(
                duration: const Duration(milliseconds: 300),
                child: Text(_qs[_idx].prompt, key: ValueKey(_idx), style: PR.serif(27, color: Colors.white, height: 1.12)),
              ),
            ]),
          ),
        ),
        const Spacer(),
        SafeArea(
          top: false,
          child: Padding(
            padding: const EdgeInsets.fromLTRB(20, 0, 20, 12),
            child: Column(children: [
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
                decoration: BoxDecoration(color: Colors.black.withValues(alpha: 0.45), borderRadius: BorderRadius.circular(12)),
                child: Row(children: [
                  const Text('This answer ', style: TextStyle(fontSize: 13, color: _white70)),
                  Text(_fmt(answerSec), style: PR.mono(13, color: over ? const Color(0xFFF2B33D) : Colors.white)),
                  const Spacer(),
                  Text('Suggested ≤ ${_fmt(_timeLimit)}', style: TextStyle(fontSize: 12.5, color: over ? const Color(0xFFF2B33D) : _white70)),
                ]),
              ),
              const SizedBox(height: 14),
              last
                  ? _whiteButton('Finish recording', _busy ? null : () => _finish(), leading: Icons.stop_rounded, red: true)
                  : _whiteButton('Next question', _next, trailing: Icons.arrow_forward_rounded),
              const SizedBox(height: 4),
              TextButton(
                onPressed: () => _discard(title: 'Discard and restart?', body: 'This recording will be thrown away and you start again from the first question.', confirm: 'Discard'),
                style: TextButton.styleFrom(foregroundColor: _white70),
                child: const Text('Discard & restart'),
              ),
            ]),
          ),
        ),
      ]),
    ]);
  }

  /// After recording: the question list with timestamps (no playback before submitting) + Submit.
  Widget _finished() {
    final n = _qs.length;
    return Stack(children: [
      Positioned.fill(
        child: DecoratedBox(
          decoration: BoxDecoration(gradient: RadialGradient(center: const Alignment(0, -0.6), radius: 1.1, colors: [_green.withValues(alpha: 0.2), _bg])),
        ),
      ),
      Column(children: [
        _topBar(),
        Expanded(
          child: ListView(
            padding: const EdgeInsets.fromLTRB(16, 20, 16, 16),
            children: [
              Center(
                child: Container(
                  width: 64,
                  height: 64,
                  decoration: BoxDecoration(shape: BoxShape.circle, color: Colors.white.withValues(alpha: 0.1)),
                  child: const Icon(Icons.videocam_rounded, size: 30, color: Colors.white),
                ),
              ),
              const SizedBox(height: 14),
              Text('Recording complete', textAlign: TextAlign.center, style: PR.serif(32, color: Colors.white)),
              const SizedBox(height: 8),
              Text('${_fmt(_durationSec)} · $n question${n == 1 ? '' : 's'} in one video. Submit it for review — your coordinator will watch it question by question.',
                  textAlign: TextAlign.center, style: const TextStyle(fontSize: 14.5, height: 1.45, color: _white70)),
              const SizedBox(height: 20),
              _glassCard(
                padding: const EdgeInsets.fromLTRB(16, 14, 16, 6),
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text('YOUR ANSWERS IN THIS VIDEO', style: PR.caps(color: _white70, size: 11.5)),
                  for (var i = 0; i < n; i++)
                    Container(
                      padding: const EdgeInsets.symmetric(vertical: 10),
                      decoration: BoxDecoration(border: i < n - 1 ? Border(bottom: BorderSide(color: Colors.white.withValues(alpha: 0.1))) : null),
                      child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        SizedBox(width: 28, child: Text('#${i + 1}', style: PR.mono(12, color: const Color(0xFF4CC47E)))),
                        Expanded(child: Text(_qs[i].prompt, style: const TextStyle(fontSize: 14, height: 1.35, color: Colors.white))),
                        const SizedBox(width: 8),
                        Text('${_fmt(_marks[i])}–${_fmt(i < n - 1 ? _marks[i + 1] : _durationSec)}', style: PR.mono(11.5, weight: FontWeight.w500, color: _white70)),
                      ]),
                    ),
                ]),
              ),
            ],
          ),
        ),
        SafeArea(
          top: false,
          child: Padding(
            padding: const EdgeInsets.fromLTRB(24, 8, 24, 16),
            child: Column(children: [
              _whiteButton('Submit for review', _submit, trailing: Icons.arrow_forward_rounded),
              const SizedBox(height: 6),
              TextButton(
                onPressed: () => _discard(title: 'Record again?', body: 'This recording will be thrown away and you record the interview again.', confirm: 'Re-record'),
                style: TextButton.styleFrom(foregroundColor: _white70),
                child: const Text('Re-record'),
              ),
            ]),
          ),
        ),
      ]),
    ]);
  }
}

class _DashedOvalPainter extends CustomPainter {
  final Color color;
  _DashedOvalPainter({required this.color});
  @override
  void paint(Canvas canvas, Size size) {
    final path = Path()..addOval(Offset.zero & size);
    final paint = Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = 2
      ..color = color;
    for (final m in path.computeMetrics()) {
      for (double d = 0; d < m.length; d += 14) {
        canvas.drawPath(m.extractPath(d, d + 7), paint);
      }
    }
  }

  @override
  bool shouldRepaint(_DashedOvalPainter old) => old.color != color;
}
