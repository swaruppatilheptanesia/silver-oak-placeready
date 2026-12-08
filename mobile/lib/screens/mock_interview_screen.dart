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

/// Practice interview — records one real video answer per question (camera + mic), uploads each to
/// the PlaceReady backend, then submits the session for staff review. Requires a published interview.
class MockInterviewScreen extends StatefulWidget {
  final String interviewId;
  final String interviewName;
  /// SR 54 — start a new attempt of a drive-stage communication test.
  final bool retake;
  const MockInterviewScreen({super.key, required this.interviewId, required this.interviewName, this.retake = false});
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
          _Phase.loading || _Phase.submitting => _loadingView(_phase == _Phase.submitting ? 'Submitting your answers…' : 'Opening the camera…'),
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
          _Phase.record => _record(),
        },
      ),
    );
  }

  Widget _topBar({Widget? trailing, Widget? middle}) => SafeArea(
        bottom: false,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(16, 6, 16, 0),
          child: Row(children: [
            _glass(Icons.close_rounded, 'Close', () => Navigator.pop(context), size: 40),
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

  Widget _whiteButton(String label, VoidCallback? onTap, {IconData? trailing, double height = 54}) => SizedBox(
        width: double.infinity,
        height: height,
        child: FilledButton(
          onPressed: onTap,
          style: FilledButton.styleFrom(
            backgroundColor: Colors.white,
            foregroundColor: _bg,
            disabledBackgroundColor: Colors.white.withValues(alpha: 0.16),
            disabledForegroundColor: Colors.white.withValues(alpha: 0.55),
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18)),
          ),
          child: Row(mainAxisSize: MainAxisSize.min, children: [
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
                    'Your coordinator will review your answers and leave comments. Open this interview again any time to see the score and comments once it\'s reviewed.',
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

  Widget _record() {
    final allDone = _uploaded.length == _qs.length;
    final recording = _rec == _RecState.recording;
    final uploading = _rec == _RecState.uploading;
    final recorded = _rec == _RecState.recorded;
    final hint = switch (_rec) {
      _RecState.idle => 'Tap to record · ${_fmt(_timeLimit)} max',
      _RecState.recording => 'Tap to stop',
      _RecState.uploading => 'Uploading…',
      _RecState.recorded => 'Answer saved${_durations[_idx] != null ? ' · ${_durations[_idx]}' : ''}',
    };
    final canSubmit = _uploaded.isNotEmpty && !recording && !uploading;
    return Stack(children: [
      Positioned.fill(child: _cameraLayer()),
      // Legibility scrims top and bottom.
      const Positioned.fill(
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
      ),
      // Face guide.
      if (!recorded)
        Align(
          alignment: const Alignment(0, 0.05),
          child: IgnorePointer(
            child: CustomPaint(size: const Size(210, 280), painter: _DashedOvalPainter(color: Colors.white.withValues(alpha: recording ? 0.18 : 0.3))),
          ),
        ),
      Column(children: [
        _topBar(
          middle: Row(children: [
            for (var i = 0; i < _qs.length; i++) ...[
              if (i > 0) const SizedBox(width: 5),
              Expanded(
                child: Semantics(
                  button: true,
                  label: 'Question ${i + 1}${_uploaded.contains(i) ? ', recorded' : ''}',
                  child: GestureDetector(
                    behavior: HitTestBehavior.opaque,
                    onTap: recording || uploading ? null : () => _goto(i),
                    child: Padding(
                      padding: const EdgeInsets.symmetric(vertical: 10),
                      child: AnimatedContainer(
                        duration: const Duration(milliseconds: 400),
                        height: 4,
                        decoration: BoxDecoration(
                          color: _uploaded.contains(i) ? const Color(0xFF4CC47E) : (i == _idx ? Colors.white : Colors.white.withValues(alpha: 0.25)),
                          borderRadius: BorderRadius.circular(2),
                        ),
                      ),
                    ),
                  ),
                ),
              ),
            ],
          ]),
          trailing: recording
              ? Container(
                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                  decoration: BoxDecoration(color: _recRed.withValues(alpha: 0.9), borderRadius: BorderRadius.circular(99)),
                  child: Row(mainAxisSize: MainAxisSize.min, children: [
                    const PulseDot(color: Colors.white, size: 7),
                    const SizedBox(width: 6),
                    Text(_fmt(_elapsed), style: PR.mono(13, color: Colors.white)),
                  ]),
                )
              : Text('${_uploaded.length}/${_qs.length}', style: PR.mono(13, color: _white70)),
        ),
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 0),
          child: ClipRRect(
            borderRadius: BorderRadius.circular(22),
            child: BackdropFilter(
              filter: ImageFilter.blur(sigmaX: 18, sigmaY: 18),
              child: Container(
                width: double.infinity,
                padding: const EdgeInsets.fromLTRB(18, 16, 18, 16),
                decoration: BoxDecoration(
                  color: Colors.white.withValues(alpha: 0.1),
                  border: Border.all(color: Colors.white.withValues(alpha: 0.1)),
                  borderRadius: BorderRadius.circular(22),
                ),
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Row(children: [
                    Expanded(child: Text('Question ${_idx + 1} of ${_qs.length}'.toUpperCase(), style: PR.caps(color: _white70, size: 12))),
                    const Icon(Icons.schedule_rounded, size: 14, color: _white70),
                    const SizedBox(width: 4),
                    Text('${_fmt(_timeLimit)} to answer', style: const TextStyle(fontSize: 12.5, color: _white70)),
                  ]),
                  const SizedBox(height: 6),
                  AnimatedSwitcher(
                    duration: const Duration(milliseconds: 300),
                    child: Text(_qs[_idx].prompt, key: ValueKey(_idx), style: PR.serif(27, color: Colors.white, height: 1.12)),
                  ),
                ]),
              ),
            ),
          ),
        ),
        const Spacer(),
        SafeArea(
          top: false,
          child: Padding(
            padding: const EdgeInsets.fromLTRB(20, 0, 20, 16),
            child: Column(children: [
              Semantics(liveRegion: true, child: Text(hint, style: const TextStyle(fontSize: 14, color: _white70))),
              const SizedBox(height: 14),
              Row(mainAxisAlignment: MainAxisAlignment.center, children: [
                recorded
                    ? _glass(Icons.replay_rounded, 'Re-record', () => setState(() => _rec = _RecState.idle))
                    : _glass(Icons.chevron_left_rounded, 'Previous question', _idx > 0 && !recording && !uploading ? () => _goto(_idx - 1) : null),
                const SizedBox(width: 30),
                _RecordButton(
                  state: _rec,
                  progress: _timeLimit == 0 ? 0 : _elapsed / _timeLimit,
                  onTap: switch (_rec) {
                    _RecState.idle => _startRec,
                    _RecState.recording => _stopRec,
                    _ => null,
                  },
                ),
                const SizedBox(width: 30),
                _glass(Icons.chevron_right_rounded, 'Next question', _idx < _qs.length - 1 && !recording && !uploading ? () => _goto(_idx + 1) : null),
              ]),
              const SizedBox(height: 18),
              _whiteButton(
                allDone ? 'Submit for review' : 'Submit ${_uploaded.length} of ${_qs.length} for review',
                canSubmit ? _submit : null,
                trailing: Icons.arrow_forward_rounded,
              ),
            ]),
          ),
        ),
      ]),
    ]);
  }
}

/// The big record control: red dot → rounded square while recording (ring fills to the time limit),
/// spinner while uploading, green check once saved.
class _RecordButton extends StatelessWidget {
  final _RecState state;
  final double progress;
  final VoidCallback? onTap;
  const _RecordButton({required this.state, required this.progress, required this.onTap});

  @override
  Widget build(BuildContext context) {
    final label = switch (state) {
      _RecState.idle => 'Start recording',
      _RecState.recording => 'Stop and upload',
      _RecState.uploading => 'Uploading',
      _RecState.recorded => 'Answer saved',
    };
    const red = Color(0xFFC9403A);
    return Semantics(
      button: true,
      label: label,
      child: GestureDetector(
        onTap: onTap,
        child: SizedBox(
          width: 92,
          height: 92,
          child: Stack(alignment: Alignment.center, children: [
            CustomPaint(size: const Size(92, 92), painter: _RecRingPainter(progress: state == _RecState.recording ? progress : 0)),
            switch (state) {
              _RecState.uploading => const SizedBox(width: 30, height: 30, child: CircularProgressIndicator(strokeWidth: 3, color: Colors.white)),
              _RecState.recorded => Container(
                  width: 66,
                  height: 66,
                  decoration: const BoxDecoration(shape: BoxShape.circle, color: Color(0xFF2FA862)),
                  child: const Icon(Icons.check_rounded, size: 30, color: Colors.white),
                ),
              _ => AnimatedContainer(
                  duration: const Duration(milliseconds: 250),
                  curve: Curves.easeOutBack,
                  width: state == _RecState.recording ? 30 : 66,
                  height: state == _RecState.recording ? 30 : 66,
                  decoration: BoxDecoration(color: red, borderRadius: BorderRadius.circular(state == _RecState.recording ? 8 : 33)),
                ),
            },
          ]),
        ),
      ),
    );
  }
}

class _RecRingPainter extends CustomPainter {
  final double progress;
  _RecRingPainter({required this.progress});
  @override
  void paint(Canvas canvas, Size size) {
    final c = size.center(Offset.zero);
    final r = size.width / 2 - 3;
    canvas.drawCircle(c, r, Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = 4
      ..color = Colors.white.withValues(alpha: 0.85));
    if (progress > 0) {
      canvas.drawArc(Rect.fromCircle(center: c, radius: r), -math.pi / 2, 2 * math.pi * progress.clamp(0, 1), false, Paint()
        ..style = PaintingStyle.stroke
        ..strokeWidth = 4
        ..strokeCap = StrokeCap.round
        ..color = const Color(0xFFC9403A));
    }
  }

  @override
  bool shouldRepaint(_RecRingPainter old) => old.progress != progress;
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
