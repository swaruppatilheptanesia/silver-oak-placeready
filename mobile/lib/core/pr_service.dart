import 'dart:convert';

import 'package:camera/camera.dart' show XFile;
import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart' show kIsWeb;

import '../mock/assessment_fixtures.dart';
import 'platform_info.dart';

/// Typed client for the PlaceReady service (/pr/*), layered over the shared PR [Dio] from
/// `AuthController.prApi.dio`. Maps JSON into the app's existing assessment models so the player
/// renders live definitions, and into lightweight DTOs for drives/funnel/results/videos.
///
/// Scoring is server-side now: the player submits captured answers and renders the returned
/// [AttemptResultDto] instead of grading locally.
class PrService {
  final Dio _dio;
  PrService(this._dio);

  /// Companies the TPO groups practice videos under (SR 46). `GET /pr/videos/companies`.
  Future<List<PrVideoCompanyDto>> videoCompanies() async {
    final res = await _dio.get('/pr/videos/companies');
    _ensureOk(res);
    final list = (res.data['data'] as List?) ?? const [];
    return list
        .map((e) => PrVideoCompanyDto.fromJson(Map<String, dynamic>.from(e as Map)))
        .where((c) => c.id.isNotEmpty && c.name.isNotEmpty)
        .toList();
  }

  // -------------------------------------------------------------------------
  // Drives (student-scoped)
  // -------------------------------------------------------------------------

  /// The student's registered drives + per-stage progress. `GET /pr/drives/mine`.
  Future<List<StudentDriveDto>> myDrives() async {
    final res = await _dio.get('/pr/drives/mine');
    _ensureOk(res);
    final list = (res.data['data'] as List?) ?? const [];
    return list.map((e) => StudentDriveDto.fromJson(Map<String, dynamic>.from(e as Map))).toList();
  }

  /// One drive scoped to the student (stages + assessment ids + gate state + videos). `GET /pr/drives/:id/mine`.
  Future<StudentDriveDto> myDrive(String id) async {
    final res = await _dio.get('/pr/drives/$id/mine');
    _ensureOk(res);
    return StudentDriveDto.fromJson(Map<String, dynamic>.from(res.data as Map));
  }

  /// The student's own per-drive report (readiness, rounds, skills, what to work on, mocks, videos).
  /// `GET /pr/drives/:id/my-report` (SR 22).
  Future<DriveReportDto> myDriveReport(String id) async {
    final res = await _dio.get('/pr/drives/$id/my-report');
    _ensureOk(res);
    return DriveReportDto.fromJson(Map<String, dynamic>.from(res.data as Map));
  }

  /// The student's own Group Discussion feedback for a drive (read-only). `GET /pr/drives/:id/gd/mine`.
  Future<GdFeedbackDto> myGdFeedback(String driveId) async {
    final res = await _dio.get('/pr/drives/$driveId/gd/mine');
    _ensureOk(res);
    return GdFeedbackDto.fromJson(Map<String, dynamic>.from(res.data as Map));
  }

  // -------------------------------------------------------------------------
  // AI voice interviews
  // -------------------------------------------------------------------------

  /// Start a NEW AI voice-interview attempt (no resume) for a drive's AI module. The backend enforces the
  /// attempt budget + gate locks + time limit; this returns the LiveKit join credentials.
  /// `POST /pr/interviews/start`.
  Future<InterviewStartDto> startInterview(String driveId, String moduleKey, {String? language}) async {
    final res = await _dio.post('/pr/interviews/start', data: {
      'drive_id': driveId,
      'module_key': moduleKey,
      'language': ?language, // Batch F — the student's interview language
    });
    _ensureOk(res);
    return InterviewStartDto.fromJson(Map<String, dynamic>.from(res.data as Map));
  }

  /// One of the caller's own interview sessions — polled for the score after the interview ends.
  /// `GET /pr/interviews/sessions/:id`.
  Future<InterviewSessionDto> interviewSession(String id) async {
    final res = await _dio.get('/pr/interviews/sessions/$id');
    _ensureOk(res);
    return InterviewSessionDto.fromJson(Map<String, dynamic>.from(res.data as Map));
  }

  // -------------------------------------------------------------------------
  // Assessments (take + score)
  // -------------------------------------------------------------------------

  /// Student-facing assessment definition (answer keys already stripped). `GET /pr/assessments/:id`.
  Future<AsmMetaX> assessmentDefinition(String id) async {
    final res = await _dio.get('/pr/assessments/$id');
    _ensureOk(res);
    return _asmFromJson(Map<String, dynamic>.from(res.data as Map));
  }

  /// Start an attempt; returns the attempt id. `POST /pr/assessments/:id/attempts`. Sends where the
  /// player runs — a paper with coding questions is refused outside the web app (SR 17).
  Future<String> startAttempt(String assessmentId) async {
    final res = await _dio.post('/pr/assessments/$assessmentId/attempts', data: {'platform': clientPlatform});
    _ensureOk(res);
    return res.data['attempt_id'] as String;
  }

  /// SR 17 — run a coding / SQL answer against the question's sample tests (+ optional custom stdin)
  /// while the attempt is open. `POST /pr/assessments/:id/attempts/:aid/run`.
  Future<CodeRunResultDto> runCode(
    String assessmentId,
    String attemptId, {
    required String questionId,
    required String language,
    required String source,
    String? stdin,
  }) async {
    final res = await _dio.post(
      '/pr/assessments/$assessmentId/attempts/$attemptId/run',
      data: {'question_id': questionId, 'language': language, 'source': source, 'stdin': ?stdin},
    );
    _ensureOk(res);
    return CodeRunResultDto.fromJson(Map<String, dynamic>.from(res.data as Map));
  }

  /// Submit captured answers and get the server-scored result.
  /// `responses` is the player's `_resp` map ({ qid: captureMap }); int-keyed capture maps
  /// (match/assign/matrix) are normalized to string keys here so JSON encoding never throws.
  Future<AttemptResultDto> submitAttempt(
    String assessmentId,
    String attemptId,
    Map<String, Map<String, dynamic>> responses, {
    String submitReason = 'manual', // manual | timeout | violations (SR 39)
  }) async {
    final normalized = responses.map((qid, cap) => MapEntry(qid, _normalizeCapture(cap)));
    final res = await _dio.post(
      '/pr/assessments/$assessmentId/attempts/$attemptId/submit',
      data: {'responses': normalized, 'submit_reason': submitReason},
    );
    _ensureOk(res);
    return AttemptResultDto.fromJson(Map<String, dynamic>.from(res.data as Map));
  }

  /// SR 39 proctoring — log an app switch / blocked paste on the open attempt. The server count is
  /// authoritative; `autoSubmit` means the limit was reached and the player must submit now.
  Future<ViolationAck> reportViolation(String assessmentId, String attemptId, String type, {int? awaySec}) async {
    final res = await _dio.post(
      '/pr/assessments/$assessmentId/attempts/$attemptId/violations',
      data: {'type': type, 'at': DateTime.now().toUtc().toIso8601String(), 'away_sec': ?awaySec},
    );
    _ensureOk(res);
    final m = Map<String, dynamic>.from(res.data as Map);
    return ViolationAck(
      count: (m['count'] as num?)?.toInt() ?? 0,
      max: (m['max'] as num?)?.toInt() ?? 0,
      autoSubmit: m['auto_submit'] == true,
    );
  }

  // -------------------------------------------------------------------------
  // Practice & progress (student self-serve)
  // -------------------------------------------------------------------------

  /// Standalone practice tests available to the student (not tied to a drive, grouped by category).
  /// `GET /pr/assessments/practice`.
  Future<List<PracticeTestDto>> practiceAssessments() async {
    final res = await _dio.get('/pr/assessments/practice');
    _ensureOk(res);
    final list = (res.data['data'] as List?) ?? const [];
    return list.map((e) => PracticeTestDto.fromJson(Map<String, dynamic>.from(e as Map))).toList();
  }

  /// The student's completed practice attempts, newest first. `GET /pr/assessments/attempts/mine`.
  Future<List<PracticeAttemptDto>> myPracticeHistory() async {
    final res = await _dio.get('/pr/assessments/attempts/mine');
    _ensureOk(res);
    final list = (res.data['data'] as List?) ?? const [];
    return list.map((e) => PracticeAttemptDto.fromJson(Map<String, dynamic>.from(e as Map))).toList();
  }

  /// The student's own readiness (overall + band + weighted pillars). `GET /pr/readiness/mine`.
  /// Practice attempts are excluded by design — only drive-graded stages feed this.
  Future<ReadinessDto> myReadiness() async {
    final res = await _dio.get('/pr/readiness/mine');
    _ensureOk(res);
    return ReadinessDto.fromJson(Map<String, dynamic>.from(res.data as Map));
  }

  // -------------------------------------------------------------------------
  // Practice videos
  // -------------------------------------------------------------------------

  /// Practice video library. `GET /pr/videos`.
  Future<List<PrVideoDto>> videos({String? search}) async {
    final res = await _dio.get('/pr/videos', queryParameters: {if (search != null && search.isNotEmpty) 'search': search});
    _ensureOk(res);
    final list = (res.data['data'] as List?) ?? const [];
    return list.map((e) => PrVideoDto.fromJson(Map<String, dynamic>.from(e as Map))).toList();
  }

  /// One page of active practice videos, filtered by category/subcategory/company/search.
  /// `GET /pr/videos?active=true&page&limit&category_id&sub_category_id&company_id&search`.
  Future<PrVideoPage> videosPaged({
    String? search,
    String? categoryId,
    String? subCategoryId,
    String? companyId,
    int page = 1,
    int limit = 10,
  }) async {
    final res = await _dio.get('/pr/videos', queryParameters: {
      'active': 'true',
      'page': page,
      'limit': limit,
      if (search != null && search.isNotEmpty) 'search': search,
      if (categoryId != null && categoryId.isNotEmpty) 'category_id': categoryId,
      if (subCategoryId != null && subCategoryId.isNotEmpty) 'sub_category_id': subCategoryId,
      if (companyId != null && companyId.isNotEmpty) 'company_id': companyId,
    });
    _ensureOk(res);
    return PrVideoPage.fromJson(Map<String, dynamic>.from(res.data as Map));
  }

  /// Record that the student opened a practice video (feeds the TPO Practice report).
  /// Best-effort — never throws. `POST /pr/videos/:id/progress`.
  Future<void> recordVideoView(String videoId) async {
    if (videoId.isEmpty) return;
    try {
      await _dio.post('/pr/videos/$videoId/progress', data: {'progress_pct': 0});
    } catch (_) {}
  }

  /// Practice video categories (+ subcategories). `GET /pr/videos/categories`.
  Future<List<PrVideoCategoryDto>> videoCategories() async {
    final res = await _dio.get('/pr/videos/categories');
    _ensureOk(res);
    final list = (res.data['data'] as List?) ?? const [];
    return list.map((e) => PrVideoCategoryDto.fromJson(Map<String, dynamic>.from(e as Map))).toList();
  }

  // -------------------------------------------------------------------------
  // Nudges (student inbox)
  // -------------------------------------------------------------------------

  /// The student's in-app nudges, newest first. `GET /pr/nudges/mine`.
  Future<List<StudentNudgeDto>> myNudges() async {
    final res = await _dio.get('/pr/nudges/mine');
    _ensureOk(res);
    final list = (res.data['data'] as List?) ?? const [];
    return list.map((e) => StudentNudgeDto.fromJson(Map<String, dynamic>.from(e as Map))).toList();
  }

  /// Mark one nudge receipt read. `POST /pr/nudges/mine/:id/read`.
  Future<void> markNudgeRead(String recipientId) async {
    final res = await _dio.post('/pr/nudges/mine/$recipientId/read');
    _ensureOk(res);
  }

  // -------------------------------------------------------------------------
  // Notifications (Batch J — SR 28/36): unified feed (drive / stage / result / mock / SOU event / nudge)
  // -------------------------------------------------------------------------

  /// The student's notifications, newest first, with the unread total. `GET /pr/notifications/mine`.
  Future<NotificationPageDto> myNotifications({int page = 1, int limit = 30}) async {
    final res = await _dio.get('/pr/notifications/mine', queryParameters: {'page': page, 'limit': limit});
    _ensureOk(res);
    final m = Map<String, dynamic>.from(res.data as Map);
    return NotificationPageDto(
      items: ((m['data'] as List?) ?? const []).map((e) => PrNotificationDto.fromJson(Map<String, dynamic>.from(e as Map))).toList(),
      unread: (m['unread_count'] as num?)?.toInt() ?? 0,
    );
  }

  Future<void> markNotificationRead(String id) async {
    final res = await _dio.post('/pr/notifications/mine/$id/read');
    _ensureOk(res);
  }

  Future<void> markAllNotificationsRead() async {
    final res = await _dio.post('/pr/notifications/mine/read-all');
    _ensureOk(res);
  }

  /// Register this phone's FCM token for push. `POST /pr/notifications/devices`.
  Future<void> registerDevice(String token, String platform) async {
    final res = await _dio.post('/pr/notifications/devices', data: {'token': token, 'platform': platform});
    _ensureOk(res);
  }

  /// Stop push to this phone (logout). `DELETE /pr/notifications/devices`.
  Future<void> unregisterDevice(String token) async {
    final res = await _dio.delete('/pr/notifications/devices', data: {'token': token});
    _ensureOk(res);
  }

  // -------------------------------------------------------------------------
  // Mock interviews (record one clip per question → submit → staff review)
  // -------------------------------------------------------------------------

  /// Published mock interviews available to the student (+ the caller's session status).
  /// `GET /pr/mock-interviews/mine`.
  Future<List<MockInterviewDto>> mockInterviews() async {
    final res = await _dio.get('/pr/mock-interviews/mine');
    _ensureOk(res);
    final list = (res.data['data'] as List?) ?? const [];
    return list.map((e) => MockInterviewDto.fromJson(Map<String, dynamic>.from(e as Map))).toList();
  }

  /// Start (or resume) a session; returns the ordered questions + the per-question time limit.
  /// `POST /pr/mock-interviews/:id/sessions`. SR 54: [retake] starts a new attempt of a drive-stage
  /// communication test (within the stage's attempts; an in-progress attempt is still resumed).
  Future<MockSessionStartDto> startMockSession(String interviewId, {bool retake = false}) async {
    final res = await _dio.post('/pr/mock-interviews/$interviewId/sessions', data: retake ? {'retake': true} : null);
    _ensureOk(res);
    return MockSessionStartDto.fromJson(Map<String, dynamic>.from(res.data as Map));
  }

  /// Upload one question's recording (multipart). `POST /pr/mock-interviews/sessions/:sid/answers`.
  /// Sends bytes (works on web, where the recording is a `blob:` URL, and on phones) with an explicit
  /// video content type — the backend only accepts video/* or audio/* parts.
  Future<void> uploadMockAnswer(
    String sessionId,
    String questionId,
    XFile file, {
    int? durationSec,
  }) async {
    final (mime, ext) = _recordingType(file);
    final slash = mime.indexOf('/');
    final form = FormData.fromMap({
      'question_id': questionId,
      'duration_sec': ?durationSec,
      'file': MultipartFile.fromBytes(
        await file.readAsBytes(),
        filename: 'answer$ext',
        contentType: DioMediaType(mime.substring(0, slash), mime.substring(slash + 1)),
      ),
    });
    final res = await _dio.post('/pr/mock-interviews/sessions/$sessionId/answers', data: form);
    _ensureOk(res);
  }

  /// Upload the whole interview as ONE continuous video, with the second each question started at (in
  /// the order answered). `POST /pr/mock-interviews/sessions/:sid/video`. Phones stream the file from
  /// disk (a long recording never sits in memory); web sends the blob's bytes. [onProgress] gets 0..1.
  Future<void> uploadMockVideo(
    String sessionId,
    XFile file, {
    required int durationSec,
    required List<({String questionId, int startSec})> segments,
    void Function(double)? onProgress,
  }) async {
    final (mime, ext) = _recordingType(file);
    final slash = mime.indexOf('/');
    final type = DioMediaType(mime.substring(0, slash), mime.substring(slash + 1));
    final part = kIsWeb
        ? MultipartFile.fromBytes(await file.readAsBytes(), filename: 'interview$ext', contentType: type)
        : await MultipartFile.fromFile(file.path, filename: 'interview$ext', contentType: type);
    final form = FormData.fromMap({
      'duration_sec': durationSec,
      'segments': jsonEncode([for (final x in segments) {'question_id': x.questionId, 'start_sec': x.startSec}]),
      'file': part,
    });
    final res = await _dio.post(
      '/pr/mock-interviews/sessions/$sessionId/video',
      data: form,
      onSendProgress: onProgress == null ? null : (sent, total) => onProgress(total > 0 ? sent / total : 0),
    );
    _ensureOk(res);
  }

  /// (mime, extension) for a camera recording — from the XFile's mime (web) or its file extension (phones).
  static (String, String) _recordingType(XFile file) {
    const byExt = {'.webm': 'video/webm', '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.m4a': 'audio/mp4'};
    final reported = (file.mimeType ?? '').split(';').first.trim().toLowerCase();
    if (reported.startsWith('video/') || reported.startsWith('audio/')) {
      final ext = byExt.entries.firstWhere((e) => e.value == reported, orElse: () => const MapEntry('.mp4', '')).key;
      return (reported, ext);
    }
    final name = (file.name.isNotEmpty ? file.name : file.path).toLowerCase();
    for (final e in byExt.entries) {
      if (name.endsWith(e.key)) return (e.value, e.key);
    }
    return ('video/mp4', '.mp4');
  }

  /// A student's own submitted session (+ reviewer score/comments once reviewed).
  /// `GET /pr/mock-interviews/sessions/:sid/mine`.
  Future<MockSessionDetailDto> myMockSession(String sessionId) async {
    final res = await _dio.get('/pr/mock-interviews/sessions/$sessionId/mine');
    _ensureOk(res);
    return MockSessionDetailDto.fromJson(Map<String, dynamic>.from(res.data as Map));
  }

  /// Absolute URL for a stored recording (`/api/pr/media/<file>`), resolved against the API origin.
  String mediaUrl(String path) => Uri.parse(_dio.options.baseUrl).resolve(path).toString();

  /// Finalize a session once all answers are recorded. `POST /pr/mock-interviews/sessions/:sid/submit`.
  Future<void> submitMockSession(String sessionId) async {
    final res = await _dio.post('/pr/mock-interviews/sessions/$sessionId/submit');
    _ensureOk(res);
  }

  // -------------------------------------------------------------------------
  // Data deletion (student-initiated; TPO approves, admin executes)
  // -------------------------------------------------------------------------

  /// Request erasure of the student's own PlaceReady data. `POST /pr/admin/deletion-requests`.
  Future<DeletionRequestDto> requestDataDeletion(String reason) async {
    final res = await _dio.post('/pr/admin/deletion-requests', data: {'reason': reason});
    _ensureOk(res);
    return DeletionRequestDto.fromJson(Map<String, dynamic>.from(res.data as Map));
  }

  /// The student's own deletion requests, newest first. `GET /pr/admin/deletion-requests/mine`.
  Future<List<DeletionRequestDto>> myDeletionRequests() async {
    final res = await _dio.get('/pr/admin/deletion-requests/mine');
    _ensureOk(res);
    final list = (res.data['data'] as List?) ?? const [];
    return list.map((e) => DeletionRequestDto.fromJson(Map<String, dynamic>.from(e as Map))).toList();
  }

  // -------------------------------------------------------------------------
  // Helpers
  // -------------------------------------------------------------------------

  /// Throw a [PrApiException] on any non-2xx (the Dio client resolves 4xx rather than throwing).
  void _ensureOk(Response res) {
    final code = res.statusCode ?? 0;
    if (code >= 200 && code < 300) return;
    throw PrApiException(_extractError(res.data) ?? 'Request failed ($code)', code);
  }

  String? _extractError(dynamic body) {
    if (body is Map) {
      final err = body['error'];
      if (err is Map && err['message'] is String) return err['message'] as String;
      if (body['message'] is String) return body['message'] as String;
    }
    return null;
  }

  /// Convert int-keyed capture sub-maps (match/assign/matrix) to string keys for JSON encoding.
  Map<String, dynamic> _normalizeCapture(Map<String, dynamic> cap) {
    final out = <String, dynamic>{};
    cap.forEach((k, v) {
      if (v is Map) {
        out[k] = v.map((mk, mv) => MapEntry(mk.toString(), mv));
      } else {
        out[k] = v;
      }
    });
    return out;
  }

  AsmMetaX _asmFromJson(Map<String, dynamic> json) {
    final sections = (json['sections'] as List?) ?? const [];
    return AsmMetaX(
      name: (json['name'] as String?) ?? 'Assessment',
      durationMin: (json['duration_min'] as num?)?.toInt() ?? 20,
      cutoff: (json['cutoff'] as num?)?.toInt() ?? 60,
      maxViolations: ((json['proctoring'] as Map?)?['max_violations'] as num?)?.toInt() ?? 3,
      webOnly: json['web_only'] == true,
      webUrl: json['web_url'] as String?,
      codeRunner: json['code_runner'] == true,
      sections: sections.map((s) {
        final sm = Map<String, dynamic>.from(s as Map);
        final name = (sm['name'] as String?) ?? 'Section';
        final qs = (sm['questions'] as List?) ?? const [];
        return AsmSection(name, qs.map((q) => _aitemFromJson(Map<String, dynamic>.from(q as Map), name)).toList());
      }).toList(),
    );
  }

  AItem _aitemFromJson(Map<String, dynamic> q, String section) {
    final cfg = Map<String, dynamic>.from((q['config'] as Map?) ?? const {});
    final regions = (cfg['regions'] as List?)
            ?.map((r) {
              final rm = Map<String, dynamic>.from(r as Map);
              return HotRegion(
                (rm['x'] as num?)?.toDouble() ?? 0,
                (rm['y'] as num?)?.toDouble() ?? 0,
                (rm['w'] as num?)?.toDouble() ?? 0,
                (rm['h'] as num?)?.toDouble() ?? 0,
                (rm['label'] as String?) ?? '',
              );
            })
            .toList() ??
        const <HotRegion>[];
    return AItem(
      qid: (q['id'] as String?) ?? 'q',
      section: section,
      fam: _famFromStr((q['family'] as String?) ?? 'short'),
      ev: _evFromStr((q['eval'] as String?) ?? 'manual'),
      prompt: (q['prompt'] as String?) ?? '',
      marks: (q['marks'] as num?)?.toInt() ?? 1,
      options: _strList(cfg['options']),
      dropdown: cfg['dropdown'] == true,
      placeholder: cfg['placeholder'] as String?,
      snippet: cfg['snippet'] as String?,
      blank: cfg['blank'] as String?,
      suffix: cfg['suffix'] as String?,
      scenario: cfg['scenario'] as String?,
      figure: cfg['figure'] as String?,
      left: _strList(cfg['left']),
      right: _strList(cfg['right']),
      orderItems: _strList(cfg['orderItems']),
      lang: (cfg['lang'] as String?) ?? 'Code',
      tests: (cfg['tests'] as num?)?.toInt() ?? 0,
      // Legacy single starter string; a new-style coding config carries a per-language MAP here (see `starters`).
      starter: cfg['starter'] is String ? cfg['starter'] as String : '',
      // SR 17 — live coding / SQL config (hidden tests + answer keys already removed by the server).
      languages: _strList(cfg['languages']),
      starters: cfg['starter'] is Map
          ? (cfg['starter'] as Map).map((k, v) => MapEntry(k.toString(), v.toString()))
          : (cfg['starter'] is String && (cfg['starter'] as String).isNotEmpty ? {'_': cfg['starter'] as String} : const <String, String>{}),
      sampleTests: (cfg['test_cases'] as List?)
              ?.map((t) {
                final m = Map<String, dynamic>.from(t as Map);
                return SampleTest((m['input'] ?? '').toString(), (m['expected_output'] ?? '').toString());
              })
              .toList() ??
          const [],
      hiddenTests: (cfg['hidden_tests'] as num?)?.toInt() ?? 0,
      timeLimitSec: (cfg['time_limit_sec'] as num?)?.toInt() ?? 2,
      schemaSql: cfg['schema_sql'] as String?,
      showExpected: cfg['show_expected'] == true,
      expectedOutput: cfg['expected_output'] as String?,
      uploadKind: (cfg['uploadKind'] as String?) ?? 'file',
      uploadHint: (cfg['uploadHint'] as String?) ?? '',
      uploadSample: cfg['uploadSample'] as String?,
      recordLimit: (cfg['recordLimit'] as String?) ?? '2 min',
      ddLabels: _strList(cfg['ddLabels']),
      ddTargets: _strList(cfg['ddTargets']),
      regions: regions,
      matrixRows: _strList(cfg['matrixRows']),
      matrixScale: (cfg['matrixScale'] as num?)?.toInt() ?? 5,
      ratingMax: (cfg['ratingMax'] as num?)?.toInt() ?? 5,
      passage: cfg['passage'] as String?,
      passageAudio: cfg['passageAudio'] == true,
      sub: cfg['sub'] as String?,
      subOptions: _strList(cfg['subOptions']),
      // answer keys (correct/correctMulti/answerKey/hotspotCorrect/subCorrect) are intentionally
      // absent — stripped server-side; the player no longer grades locally.
    );
  }

  List<String> _strList(dynamic v) => v is List ? v.map((e) => e.toString()).toList() : const [];
  QFamily _famFromStr(String s) => QFamily.values.firstWhere((f) => f.name == s, orElse: () => QFamily.short);
  QEval _evFromStr(String s) => QEval.values.firstWhere((e) => e.name == s, orElse: () => QEval.manual);
}

/// A failed PlaceReady request (non-2xx), carrying a human-readable message + HTTP status.
class PrApiException implements Exception {
  final String message;
  final int status;
  PrApiException(this.message, this.status);
  @override
  String toString() => message;
}

// ---------------------------------------------------------------------------
// DTOs
// ---------------------------------------------------------------------------

/// One stage in a student's drive funnel.
class PrStageDto {
  final String key;
  final String kind; // auto | ai | manual | mock (SR 54: TPO Communication Practice)
  final String status; // passed | completed | failed | active | locked | notStarted | dropped | readonly
  final bool isGate;
  final bool locked;
  /// Why it's locked: 'gate' (an earlier gate isn't cleared) or 'manual' (waiting for a TPO unlock).
  final String? lockReason;
  /// Which attempt counts for the stage score: highest | average | latest.
  final String scoreRule;
  final int gateThreshold;
  final int? score;
  final String? assessmentId;
  final PrStageInterviewDto? interview; // present on kind=='ai' stages (detail read)
  final PrStageInterviewDto? attempts; // attempt budget on test (assessment-linked) stages (detail read)
  /// SR 17 — the stage has coding / SQL questions: taken in the web app only (`webUrl`).
  final bool webOnly;
  final String? webUrl;
  /// SR 54 — `mock` stages: the TPO Communication Practice test + this student's session (null = no test linked).
  final MockInterviewDto? mockInterview;

  PrStageDto({
    required this.key,
    required this.kind,
    required this.status,
    required this.isGate,
    required this.locked,
    this.lockReason,
    this.scoreRule = 'highest',
    required this.gateThreshold,
    this.score,
    this.assessmentId,
    this.interview,
    this.attempts,
    this.webOnly = false,
    this.webUrl,
    this.mockInterview,
  });

  bool get cleared => status == 'passed' || status == 'completed';
  bool get failed => status == 'failed' || status == 'dropped';

  factory PrStageDto.fromJson(Map<String, dynamic> j) => PrStageDto(
        key: (j['key'] as String?) ?? '',
        kind: (j['kind'] as String?) ?? 'auto',
        status: (j['status'] as String?) ?? 'notStarted',
        isGate: j['is_gate'] == true,
        locked: j['locked'] == true,
        lockReason: j['lock_reason'] as String?,
        scoreRule: (j['score_rule'] as String?) ?? 'highest',
        gateThreshold: (j['gate_threshold'] as num?)?.toInt() ?? 0,
        score: (j['score'] as num?)?.toInt(),
        assessmentId: j['assessment_id'] as String?,
        interview: j['interview'] is Map
            ? PrStageInterviewDto.fromJson(Map<String, dynamic>.from(j['interview'] as Map))
            : null,
        attempts: j['attempts'] is Map
            ? PrStageInterviewDto.fromJson(Map<String, dynamic>.from(j['attempts'] as Map))
            : null,
        webOnly: j['web_only'] == true,
        webUrl: j['web_url'] as String?,
        mockInterview: j['mock_interview'] is Map
            ? MockInterviewDto.fromJson(Map<String, dynamic>.from(j['mock_interview'] as Map))
            : null,
      );
}

/// AI voice-interview launch info on an `ai` stage: time limit + attempts budget (no resume).
class PrStageInterviewDto {
  final int timeMin;
  final int? attemptsAllowed; // null = unlimited
  final int attemptsUsed;
  /// Languages the student may run this interview in (Batch F); first is the default.
  final List<InterviewLanguageDto> languages;

  PrStageInterviewDto({
    required this.timeMin,
    required this.attemptsAllowed,
    required this.attemptsUsed,
    this.languages = const [InterviewLanguageDto(code: 'en-IN', label: 'English', native: 'English')],
  });

  bool get exhausted => attemptsAllowed != null && attemptsUsed >= attemptsAllowed!;

  factory PrStageInterviewDto.fromJson(Map<String, dynamic> j) => PrStageInterviewDto(
        timeMin: (j['time_min'] as num?)?.toInt() ?? 15,
        attemptsAllowed: (j['attempts_allowed'] as num?)?.toInt(),
        attemptsUsed: (j['attempts_used'] as num?)?.toInt() ?? 0,
        languages: (j['languages'] as List?)?.isNotEmpty == true
            ? (j['languages'] as List).map((e) => InterviewLanguageDto.fromJson(Map<String, dynamic>.from(e as Map))).toList()
            : const [InterviewLanguageDto(code: 'en-IN', label: 'English', native: 'English')],
      );
}

/// One interview language option (Batch F): BCP-47 code + English name + name in its own script.
class InterviewLanguageDto {
  final String code;
  final String label;
  final String native;
  const InterviewLanguageDto({required this.code, required this.label, required this.native});
  factory InterviewLanguageDto.fromJson(Map<String, dynamic> j) => InterviewLanguageDto(
        code: (j['code'] as String?) ?? 'en-IN',
        label: (j['label'] as String?) ?? 'English',
        native: (j['native'] as String?) ?? (j['label'] as String?) ?? 'English',
      );
}

/// Credentials to join a fresh AI interview room.
class InterviewStartDto {
  final String sessionId;
  final String token;
  final String wsUrl;
  final String roomName;
  final DateTime endsAt;
  final int timeMin;

  InterviewStartDto({
    required this.sessionId,
    required this.token,
    required this.wsUrl,
    required this.roomName,
    required this.endsAt,
    required this.timeMin,
  });

  factory InterviewStartDto.fromJson(Map<String, dynamic> j) => InterviewStartDto(
        sessionId: (j['session_id'] as String?) ?? '',
        token: (j['token'] as String?) ?? '',
        wsUrl: (j['ws_url'] as String?) ?? '',
        roomName: (j['room_name'] as String?) ?? '',
        endsAt: DateTime.tryParse((j['ends_at'] as String?) ?? '') ?? DateTime.now(),
        timeMin: (j['time_min'] as num?)?.toInt() ?? 15,
      );
}

/// A student's own interview session (polled for the score after the interview ends).
class InterviewSessionDto {
  final String id;
  final String status; // created | active | completed | scored | expired | failed
  final int? score;
  final Map<String, dynamic>? breakdown;

  InterviewSessionDto({required this.id, required this.status, this.score, this.breakdown});

  factory InterviewSessionDto.fromJson(Map<String, dynamic> j) => InterviewSessionDto(
        id: (j['id'] as String?) ?? '',
        status: (j['status'] as String?) ?? 'created',
        score: (j['score'] as num?)?.toInt(),
        breakdown: j['score_breakdown'] is Map ? Map<String, dynamic>.from(j['score_breakdown'] as Map) : null,
      );
}

/// A drive as seen by the student (list row or detail — assessment ids are null in the list).
class StudentDriveDto {
  final String id;
  final String name;
  final String company;
  final String type; // Graded | Practice
  final String status;
  final String eligible;
  final int threshold;
  final int clearedCount;
  final int totalStages;
  final bool gateCleared;
  final DriveReadinessDto? driveReadiness; // this drive's own readiness (null until a stage is scored)
  final List<PrStageDto> stages;
  final List<DriveVideoDto> videos;

  StudentDriveDto({
    required this.id,
    required this.name,
    required this.company,
    required this.type,
    required this.status,
    required this.eligible,
    required this.threshold,
    required this.clearedCount,
    required this.totalStages,
    required this.gateCleared,
    this.driveReadiness,
    required this.stages,
    required this.videos,
  });

  factory StudentDriveDto.fromJson(Map<String, dynamic> j) => StudentDriveDto(
        id: (j['id'] as String?) ?? '',
        name: (j['name'] as String?) ?? 'Drive',
        company: (j['company'] as String?) ?? '',
        type: (j['type'] as String?) ?? 'Graded',
        status: (j['status'] as String?) ?? 'Draft',
        eligible: (j['eligible'] as String?) ?? '',
        threshold: (j['threshold'] as num?)?.toInt() ?? 0,
        clearedCount: (j['cleared_count'] as num?)?.toInt() ?? 0,
        totalStages: (j['total_stages'] as num?)?.toInt() ?? 0,
        gateCleared: j['gate_cleared'] == true,
        driveReadiness: j['drive_readiness'] is Map ? DriveReadinessDto.fromJson(Map<String, dynamic>.from(j['drive_readiness'] as Map)) : null,
        stages: ((j['stages'] as List?) ?? const [])
            .map((s) => PrStageDto.fromJson(Map<String, dynamic>.from(s as Map)))
            .toList(),
        videos: ((j['videos'] as List?) ?? const [])
            .map((v) => DriveVideoDto.fromJson(Map<String, dynamic>.from(v as Map)))
            .toList(),
      );
}

/// A practice video attached to a drive ("Train for this drive").
class DriveVideoDto {
  final String id;
  final String videoId; // the practice video's id (for view tracking); `id` is the drive-video link
  final String title;
  final String url;
  final String source;
  final String? duration;
  final String? note;

  DriveVideoDto({required this.id, this.videoId = '', required this.title, required this.url, required this.source, this.duration, this.note});

  factory DriveVideoDto.fromJson(Map<String, dynamic> j) => DriveVideoDto(
        id: (j['id'] as String?) ?? '',
        videoId: (j['video_id'] as String?) ?? '',
        title: (j['title'] as String?) ?? 'Video',
        url: (j['url'] as String?) ?? '',
        source: (j['source'] as String?) ?? '',
        duration: j['duration'] as String?,
        note: j['note'] as String?,
      );
}

/// One Group Discussion rubric dimension + the student's 1–5 score.
class GdDimensionDto {
  final String label;
  final int score;
  GdDimensionDto({required this.label, required this.score});
  factory GdDimensionDto.fromJson(Map<String, dynamic> j) =>
      GdDimensionDto(label: (j['label'] as String?) ?? '', score: (j['score'] as num?)?.toInt() ?? 0);
}

/// The student's own Group Discussion feedback (read-only; GD does not affect readiness).
class GdFeedbackDto {
  final bool scored;
  final List<GdDimensionDto> dimensions;
  final double? overall;
  final String? notes;
  final bool absent;

  GdFeedbackDto({required this.scored, required this.dimensions, this.overall, this.notes, required this.absent});

  factory GdFeedbackDto.fromJson(Map<String, dynamic> j) => GdFeedbackDto(
        scored: j['scored'] == true,
        dimensions: ((j['dimensions'] as List?) ?? const [])
            .map((d) => GdDimensionDto.fromJson(Map<String, dynamic>.from(d as Map)))
            .toList(),
        overall: (j['overall'] as num?)?.toDouble(),
        notes: j['notes'] as String?,
        absent: j['absent'] == true,
      );
}

/// Per-section slice of a scored attempt.
class SectionResultDto {
  final String name;
  final int earned;
  final int possible;
  final int pct;
  SectionResultDto({required this.name, required this.earned, required this.possible, required this.pct});
  factory SectionResultDto.fromJson(Map<String, dynamic> j) => SectionResultDto(
        name: (j['name'] as String?) ?? '',
        earned: (j['earned'] as num?)?.toInt() ?? 0,
        possible: (j['possible'] as num?)?.toInt() ?? 0,
        pct: (j['pct'] as num?)?.toInt() ?? 0,
      );
}

/// Server-scored result of a submitted attempt.
class AttemptResultDto {
  final String attemptId;
  final int earned;
  final int possible;
  final int pct;
  final String band;
  final bool passed;
  final int cutoff;
  final int autoN;
  final int correctN;
  final int aiN;
  final int reviewN;
  final bool hasPending;
  final List<SectionResultDto> sections;
  final int violationCount; // SR 39: app switches during the attempt
  final String? submitReason; // manual | timeout | violations

  AttemptResultDto({
    required this.attemptId,
    required this.earned,
    required this.possible,
    required this.pct,
    required this.band,
    required this.passed,
    required this.cutoff,
    required this.autoN,
    required this.correctN,
    required this.aiN,
    required this.reviewN,
    required this.hasPending,
    required this.sections,
    this.violationCount = 0,
    this.submitReason,
  });

  factory AttemptResultDto.fromJson(Map<String, dynamic> j) => AttemptResultDto(
        attemptId: (j['attempt_id'] as String?) ?? '',
        earned: (j['earned'] as num?)?.toInt() ?? 0,
        possible: (j['possible'] as num?)?.toInt() ?? 0,
        pct: (j['pct'] as num?)?.toInt() ?? 0,
        band: (j['band'] as String?) ?? '',
        passed: j['passed'] == true,
        cutoff: (j['cutoff'] as num?)?.toInt() ?? 0,
        autoN: (j['auto_n'] as num?)?.toInt() ?? 0,
        correctN: (j['correct_n'] as num?)?.toInt() ?? 0,
        aiN: (j['ai_n'] as num?)?.toInt() ?? 0,
        reviewN: (j['review_n'] as num?)?.toInt() ?? 0,
        hasPending: j['has_pending'] == true,
        sections: ((j['sections'] as List?) ?? const [])
            .map((s) => SectionResultDto.fromJson(Map<String, dynamic>.from(s as Map)))
            .toList(),
        violationCount: (j['violation_count'] as num?)?.toInt() ?? 0,
        submitReason: j['submit_reason'] as String?,
      );
}

/// One in-app notification (Batch J). `data` holds the deep link: route + drive_id / session_id / …
class PrNotificationDto {
  final String id;
  final String type;
  final String title;
  final String? body;
  final Map<String, dynamic> data;
  final bool read;
  final String? createdAt;
  const PrNotificationDto({required this.id, required this.type, required this.title, this.body, this.data = const {}, this.read = false, this.createdAt});

  PrNotificationDto copyWith({bool? read}) =>
      PrNotificationDto(id: id, type: type, title: title, body: body, data: data, read: read ?? this.read, createdAt: createdAt);

  factory PrNotificationDto.fromJson(Map<String, dynamic> j) => PrNotificationDto(
        id: (j['id'] as String?) ?? '',
        type: (j['type'] as String?) ?? '',
        title: (j['title'] as String?) ?? '',
        body: j['body'] as String?,
        data: j['data'] is Map ? Map<String, dynamic>.from(j['data'] as Map) : const {},
        read: j['read'] == true,
        createdAt: j['created_at'] as String?,
      );
}

class NotificationPageDto {
  final List<PrNotificationDto> items;
  final int unread;
  const NotificationPageDto({required this.items, required this.unread});
}

/// SR 17 — one sample test's outcome from a "Run".
class CodeTestRunDto {
  final int index;
  final String input;
  final String? expected;
  final String stdout;
  final String stderr;
  final bool passed;
  final bool timedOut;
  final int timeMs;
  const CodeTestRunDto({required this.index, required this.input, this.expected, required this.stdout, required this.stderr, required this.passed, required this.timedOut, required this.timeMs});
  factory CodeTestRunDto.fromJson(Map<String, dynamic> j) => CodeTestRunDto(
        index: (j['index'] as num?)?.toInt() ?? 0,
        input: (j['input'] ?? '').toString(),
        expected: j['expected'] as String?,
        stdout: (j['stdout'] ?? '').toString(),
        stderr: (j['stderr'] ?? '').toString(),
        passed: j['passed'] == true,
        timedOut: j['timed_out'] == true,
        timeMs: (j['time_ms'] as num?)?.toInt() ?? 0,
      );
}

/// SR 17 — the custom-input run's outcome.
class CodeCustomRunDto {
  final String stdout;
  final String stderr;
  final int? exitCode;
  final bool timedOut;
  final int timeMs;
  const CodeCustomRunDto({required this.stdout, required this.stderr, this.exitCode, required this.timedOut, required this.timeMs});
  factory CodeCustomRunDto.fromJson(Map<String, dynamic> j) => CodeCustomRunDto(
        stdout: (j['stdout'] ?? '').toString(),
        stderr: (j['stderr'] ?? '').toString(),
        exitCode: (j['exit_code'] as num?)?.toInt(),
        timedOut: j['timed_out'] == true,
        timeMs: (j['time_ms'] as num?)?.toInt() ?? 0,
      );
}

/// SR 17 — reply to `POST …/run`: sample tests (visible only) + optional custom run + runs left this minute.
class CodeRunResultDto {
  final String language;
  final String? compileError;
  final List<CodeTestRunDto> tests;
  final CodeCustomRunDto? custom;
  final int runsLeft;
  const CodeRunResultDto({required this.language, this.compileError, required this.tests, this.custom, required this.runsLeft});
  factory CodeRunResultDto.fromJson(Map<String, dynamic> j) => CodeRunResultDto(
        language: (j['language'] as String?) ?? '',
        compileError: j['compile_error'] as String?,
        tests: ((j['tests'] as List?) ?? const []).map((t) => CodeTestRunDto.fromJson(Map<String, dynamic>.from(t as Map))).toList(),
        custom: j['custom'] is Map ? CodeCustomRunDto.fromJson(Map<String, dynamic>.from(j['custom'] as Map)) : null,
        runsLeft: (j['runs_left'] as num?)?.toInt() ?? 0,
      );
}

/// Server reply to a proctoring event (SR 39).
class ViolationAck {
  final int count;
  final int max;
  final bool autoSubmit;
  const ViolationAck({required this.count, required this.max, required this.autoSubmit});
}

/// A practice video.
class PrVideoDto {
  final String id;
  final String title;
  final String url;
  final String source;
  final String? duration;
  final String? note;
  final String? categoryName;
  final String? subCategoryName;
  final String? companyName;

  PrVideoDto({
    required this.id,
    required this.title,
    required this.url,
    required this.source,
    this.duration,
    this.note,
    this.categoryName,
    this.subCategoryName,
    this.companyName,
  });

  factory PrVideoDto.fromJson(Map<String, dynamic> j) {
    final cat = j['category'] as Map?;
    final sub = j['sub_category'] as Map?;
    final company = j['company'] as Map?;
    return PrVideoDto(
      id: (j['id'] as String?) ?? '',
      title: (j['title'] as String?) ?? 'Video',
      url: (j['url'] as String?) ?? '',
      source: (j['source'] as String?) ?? '',
      duration: j['duration'] as String?,
      note: j['note'] as String?,
      categoryName: cat?['name'] as String?,
      subCategoryName: sub?['name'] as String?,
      companyName: company?['name'] as String?,
    );
  }
}

/// One in-app nudge in the student's inbox.
class StudentNudgeDto {
  final String id; // recipient row id (used to mark read)
  final String? title;
  final String message;
  final bool read;
  final String? createdAt;

  StudentNudgeDto({required this.id, this.title, required this.message, required this.read, this.createdAt});

  factory StudentNudgeDto.fromJson(Map<String, dynamic> j) => StudentNudgeDto(
        id: (j['id'] as String?) ?? '',
        title: j['title'] as String?,
        message: (j['message'] as String?) ?? '',
        read: j['read'] == true,
        createdAt: j['created_at'] as String?,
      );
}

/// A student's data-deletion request + its lifecycle status.
class DeletionRequestDto {
  final String id;
  final String status; // requested | approved | rejected | executed
  final String reason;
  final String? requestedAt;

  DeletionRequestDto({required this.id, required this.status, required this.reason, this.requestedAt});

  factory DeletionRequestDto.fromJson(Map<String, dynamic> j) => DeletionRequestDto(
        id: (j['id'] as String?) ?? '',
        status: (j['status'] as String?) ?? 'requested',
        reason: (j['reason'] as String?) ?? '',
        requestedAt: j['requested_at'] as String?,
      );

  bool get isOpen => status == 'requested' || status == 'approved';
}

/// A published mock interview as seen by a student.
class MockInterviewDto {
  final String id;
  final String name;
  /// SR 54: practice (Practice tab) | communication (taken from a drive's stage list).
  final String type;
  /// Draft | Published | Closed (a stage's test can't be started until it's Published).
  final String status;
  final String? driveId;
  final int questionCount;
  final int timeLimitSec;
  final String? sessionId;
  final String? sessionStatus; // in_progress | submitted | reviewed (null = not started)
  final int? overallScore;
  /// SR 54 — drive-stage communication tests: the latest attempt's number and the stage's attempt budget.
  final int attemptNo;
  final int? attemptsAllowed; // null = unlimited
  final int attemptsUsed;
  final bool canRetake;

  MockInterviewDto({
    required this.id,
    required this.name,
    this.type = 'practice',
    this.status = 'Published',
    this.driveId,
    required this.questionCount,
    required this.timeLimitSec,
    this.sessionId,
    this.sessionStatus,
    this.overallScore,
    this.attemptNo = 1,
    this.attemptsAllowed = 1,
    this.attemptsUsed = 0,
    this.canRetake = false,
  });

  /// Attempts still available on the stage (null = unlimited).
  int? get attemptsLeft => attemptsAllowed == null ? null : (attemptsAllowed! - attemptsUsed).clamp(0, 99);

  factory MockInterviewDto.fromJson(Map<String, dynamic> j) {
    final s = j['session'] as Map?;
    return MockInterviewDto(
      id: (j['id'] as String?) ?? '',
      name: (j['name'] as String?) ?? 'Mock interview',
      type: (j['type'] as String?) ?? 'practice',
      status: (j['status'] as String?) ?? 'Published',
      driveId: j['drive_id'] as String?,
      questionCount: (j['question_count'] as num?)?.toInt() ?? 0,
      timeLimitSec: (j['time_limit_sec'] as num?)?.toInt() ?? 120,
      sessionId: s?['id'] as String?,
      sessionStatus: s?['status'] as String?,
      overallScore: (s?['overall_score'] as num?)?.toInt(),
      attemptNo: (s?['attempt_no'] as num?)?.toInt() ?? 1,
      attemptsAllowed: j.containsKey('attempts_allowed') ? (j['attempts_allowed'] as num?)?.toInt() : 1,
      attemptsUsed: (j['attempts_used'] as num?)?.toInt() ?? 0,
      canRetake: j['can_retake'] == true,
    );
  }
}

/// One question in a mock interview.
class MockQuestionDto {
  final String id;
  final String prompt;
  MockQuestionDto({required this.id, required this.prompt});
  factory MockQuestionDto.fromJson(Map<String, dynamic> j) =>
      MockQuestionDto(id: (j['id'] as String?) ?? '', prompt: (j['prompt'] as String?) ?? '');
}

/// An answer already recorded in a session (returned on start/resume).
class MockAnswerRefDto {
  final String questionId;
  final int? durationSec;
  MockAnswerRefDto({required this.questionId, this.durationSec});
  factory MockAnswerRefDto.fromJson(Map<String, dynamic> j) => MockAnswerRefDto(
        questionId: (j['question_id'] as String?) ?? '',
        durationSec: (j['duration_sec'] as num?)?.toInt(),
      );
}

/// The payload returned when a student starts (or resumes) a mock-interview session.
class MockSessionStartDto {
  final String sessionId;
  final String status; // in_progress | submitted | reviewed
  final int timeLimitSec;
  final List<MockQuestionDto> questions;
  final List<MockAnswerRefDto> answers;
  MockSessionStartDto({required this.sessionId, required this.status, required this.timeLimitSec, required this.questions, this.answers = const []});
  bool get recordable => status == 'in_progress';
  factory MockSessionStartDto.fromJson(Map<String, dynamic> j) => MockSessionStartDto(
        sessionId: (j['session_id'] as String?) ?? '',
        status: (j['status'] as String?) ?? 'in_progress',
        timeLimitSec: (j['time_limit_sec'] as num?)?.toInt() ?? 120,
        questions: ((j['questions'] as List?) ?? const [])
            .map((q) => MockQuestionDto.fromJson(Map<String, dynamic>.from(q as Map)))
            .toList(),
        answers: ((j['answers'] as List?) ?? const [])
            .map((a) => MockAnswerRefDto.fromJson(Map<String, dynamic>.from(a as Map)))
            .toList(),
      );
}

/// A reviewer comment on one answer.
class MockCommentDto {
  final String body;
  final String? author;
  MockCommentDto({required this.body, this.author});
  factory MockCommentDto.fromJson(Map<String, dynamic> j) =>
      MockCommentDto(body: (j['body'] as String?) ?? '', author: j['author_name'] as String?);
}

/// One recorded answer in the student's own session view.
class MockSessionAnswerDto {
  final String prompt;
  final String? mediaUrl;
  final String mediaKind;
  final int? durationSec;
  final List<MockCommentDto> comments;
  MockSessionAnswerDto({required this.prompt, this.mediaUrl, required this.mediaKind, this.durationSec, this.comments = const []});
  factory MockSessionAnswerDto.fromJson(Map<String, dynamic> j) => MockSessionAnswerDto(
        prompt: (j['prompt'] as String?) ?? '',
        mediaUrl: j['media_url'] as String?,
        mediaKind: (j['media_kind'] as String?) ?? 'video',
        durationSec: (j['duration_sec'] as num?)?.toInt(),
        comments: ((j['comments'] as List?) ?? const [])
            .map((c) => MockCommentDto.fromJson(Map<String, dynamic>.from(c as Map)))
            .toList(),
      );
}

/// One question's part of a single-video session (seconds into the video, in the order answered).
class MockSegmentDto {
  final String prompt;
  final int startSec;
  final int endSec;
  MockSegmentDto({required this.prompt, required this.startSec, required this.endSec});
  factory MockSegmentDto.fromJson(Map<String, dynamic> j) => MockSegmentDto(
        prompt: (j['prompt'] as String?) ?? '',
        startSec: (j['start_sec'] as num?)?.toInt() ?? 0,
        endSec: (j['end_sec'] as num?)?.toInt() ?? 0,
      );
}

/// One rubric criterion the reviewer scored (1–10).
class MockRubricItemDto {
  final String key;
  final String label;
  final String hint;
  final int? score;
  MockRubricItemDto({required this.key, required this.label, this.hint = '', this.score});
  factory MockRubricItemDto.fromJson(Map<String, dynamic> j) => MockRubricItemDto(
        key: (j['key'] as String?) ?? '',
        label: (j['label'] as String?) ?? '',
        hint: (j['hint'] as String?) ?? '',
        score: (j['score'] as num?)?.toInt(),
      );
}

/// A student's own session — the recording always; score, rubric and feedback only once reviewed.
/// Current sessions are ONE video with question [segments]; older builds recorded per-question [answers].
class MockSessionDetailDto {
  final String id;
  final String interviewName;
  final String status; // in_progress | submitted | reviewed
  final int? overallScore;
  final DateTime? reviewedAt;
  final List<MockSessionAnswerDto> answers;
  final String? videoUrl;
  final String videoKind;
  final int? durationSec;
  final List<MockSegmentDto> segments;
  final List<MockRubricItemDto> rubric;
  final String? feedback;
  final bool avLimited;
  MockSessionDetailDto({
    required this.id,
    required this.interviewName,
    required this.status,
    this.overallScore,
    this.reviewedAt,
    this.answers = const [],
    this.videoUrl,
    this.videoKind = 'video',
    this.durationSec,
    this.segments = const [],
    this.rubric = const [],
    this.feedback,
    this.avLimited = false,
  });
  bool get reviewed => status == 'reviewed';
  bool get isSingleVideo => videoUrl != null;
  static List<Map<String, dynamic>> _maps(Object? v) => ((v as List?) ?? const []).map((e) => Map<String, dynamic>.from(e as Map)).toList();
  factory MockSessionDetailDto.fromJson(Map<String, dynamic> j) => MockSessionDetailDto(
        id: (j['id'] as String?) ?? '',
        interviewName: ((j['interview'] as Map?)?['name'] as String?) ?? 'Mock interview',
        status: (j['status'] as String?) ?? 'submitted',
        overallScore: (j['overall_score'] as num?)?.toInt(),
        reviewedAt: DateTime.tryParse((j['reviewed_at'] as String?) ?? ''),
        answers: _maps(j['answers']).map(MockSessionAnswerDto.fromJson).toList(),
        videoUrl: j['video_url'] as String?,
        videoKind: (j['video_kind'] as String?) ?? 'video',
        durationSec: (j['duration_sec'] as num?)?.toInt(),
        segments: _maps(j['segments']).map(MockSegmentDto.fromJson).toList(),
        rubric: _maps(j['rubric']).map(MockRubricItemDto.fromJson).toList(),
        feedback: j['feedback'] as String?,
        avLimited: j['av_limited'] == true,
      );
}

/// A standalone practice test in the student practice hub.
class PracticeTestDto {
  final String id;
  final String name;
  final String category;
  final int durationMin;
  final int cutoff;
  final int questionCount;
  /// SR 17 — coding / SQL practice tests are taken in the web app only.
  final bool webOnly;
  final String? webUrl;

  PracticeTestDto({
    required this.id,
    required this.name,
    required this.category,
    required this.durationMin,
    required this.cutoff,
    required this.questionCount,
    this.webOnly = false,
    this.webUrl,
  });

  factory PracticeTestDto.fromJson(Map<String, dynamic> j) => PracticeTestDto(
        id: (j['id'] as String?) ?? '',
        name: (j['name'] as String?) ?? 'Practice test',
        category: (j['category'] as String?) ?? 'General Practice',
        durationMin: (j['duration_min'] as num?)?.toInt() ?? 0,
        cutoff: (j['cutoff'] as num?)?.toInt() ?? 0,
        questionCount: (j['question_count'] as num?)?.toInt() ?? 0,
        webOnly: j['web_only'] == true,
        webUrl: j['web_url'] as String?,
      );
}

/// One of the student's completed practice attempts.
class PracticeAttemptDto {
  final String attemptId;
  final String assessmentId;
  final String name;
  final String category;
  final int pct;
  final String? band;
  final bool passed;
  final String? submittedAt;

  PracticeAttemptDto({
    required this.attemptId,
    required this.assessmentId,
    required this.name,
    required this.category,
    required this.pct,
    this.band,
    required this.passed,
    this.submittedAt,
  });

  factory PracticeAttemptDto.fromJson(Map<String, dynamic> j) => PracticeAttemptDto(
        attemptId: (j['attempt_id'] as String?) ?? '',
        assessmentId: (j['assessment_id'] as String?) ?? '',
        name: (j['name'] as String?) ?? 'Practice test',
        category: (j['category'] as String?) ?? 'General Practice',
        pct: (j['pct'] as num?)?.toInt() ?? 0,
        band: j['band'] as String?,
        passed: j['passed'] == true,
        submittedAt: j['submitted_at'] as String?,
      );
}

/// One weighted readiness pillar.
class ReadinessPillarDto {
  final String label;
  final int score;
  final int weight;
  final int count;
  ReadinessPillarDto({required this.label, required this.score, required this.weight, required this.count});
  factory ReadinessPillarDto.fromJson(Map<String, dynamic> j) => ReadinessPillarDto(
        label: (j['label'] as String?) ?? '',
        score: (j['score'] as num?)?.toInt() ?? 0,
        weight: (j['weight'] as num?)?.toInt() ?? 0,
        count: (j['count'] as num?)?.toInt() ?? 0,
      );
}

/// The student's own readiness snapshot (drive-graded only — practice is excluded).
class ReadinessDto {
  final int overall;
  final String band;
  final int stagesTotal;
  final int drivesTotal;
  final List<ReadinessPillarDto> pillars;
  /// The graded stage results behind the score (newest first) — powers "Why this score".
  final List<ReadinessStageDto> stages;

  ReadinessDto({
    required this.overall,
    required this.band,
    required this.stagesTotal,
    required this.drivesTotal,
    required this.pillars,
    this.stages = const [],
  });

  factory ReadinessDto.fromJson(Map<String, dynamic> j) => ReadinessDto(
        overall: (j['overall'] as num?)?.toInt() ?? 0,
        band: (j['band'] as String?) ?? '',
        stagesTotal: (j['stages_total'] as num?)?.toInt() ?? 0,
        drivesTotal: (j['drives_total'] as num?)?.toInt() ?? 0,
        pillars: ((j['pillars'] as List?) ?? const [])
            .map((p) => ReadinessPillarDto.fromJson(Map<String, dynamic>.from(p as Map)))
            .toList(),
        stages: ((j['stages'] as List?) ?? const [])
            .map((p) => ReadinessStageDto.fromJson(Map<String, dynamic>.from(p as Map)))
            .toList(),
      );
}

/// One graded stage result feeding readiness (`stages[]` of `/pr/readiness/mine`).
class ReadinessStageDto {
  final String stageKey;
  final String pillar;
  final String status;
  final int? score;
  final String drive;
  ReadinessStageDto({required this.stageKey, required this.pillar, required this.status, this.score, required this.drive});
  factory ReadinessStageDto.fromJson(Map<String, dynamic> j) => ReadinessStageDto(
        stageKey: (j['stage_key'] as String?) ?? '',
        pillar: (j['pillar'] as String?) ?? '',
        status: (j['status'] as String?) ?? '',
        score: (j['score'] as num?)?.toInt(),
        drive: (j['drive'] as String?) ?? '',
      );
}

/// A practice-video sub-category (id + name), nested under a category.
class PrVideoSubCategoryDto {
  final String id;
  final String name;

  PrVideoSubCategoryDto({required this.id, required this.name});

  factory PrVideoSubCategoryDto.fromJson(Map<String, dynamic> j) => PrVideoSubCategoryDto(
        id: (j['id'] as String?) ?? '',
        name: (j['name'] as String?) ?? '',
      );
}

/// A practice-video category (+ subcategories + video count).
class PrVideoCategoryDto {
  final String id;
  final String name;
  final int videoCount;
  final List<PrVideoSubCategoryDto> subcategories;

  PrVideoCategoryDto({required this.id, required this.name, required this.videoCount, required this.subcategories});

  factory PrVideoCategoryDto.fromJson(Map<String, dynamic> j) => PrVideoCategoryDto(
        id: (j['id'] as String?) ?? '',
        name: (j['name'] as String?) ?? '',
        videoCount: ((j['_count'] as Map?)?['videos'] as num?)?.toInt() ?? 0,
        subcategories: ((j['subcategories'] as List?) ?? const [])
            .map((s) => PrVideoSubCategoryDto.fromJson(Map<String, dynamic>.from(s as Map)))
            .where((s) => s.id.isNotEmpty && s.name.isNotEmpty)
            .toList(),
      );
}

/// A company practice videos are grouped under (SR 46).
class PrVideoCompanyDto {
  final String id;
  final String name;
  final int videoCount;

  PrVideoCompanyDto({required this.id, required this.name, required this.videoCount});

  factory PrVideoCompanyDto.fromJson(Map<String, dynamic> j) => PrVideoCompanyDto(
        id: (j['id'] as String?) ?? '',
        name: (j['name'] as String?) ?? '',
        videoCount: ((j['_count'] as Map?)?['videos'] as num?)?.toInt() ?? 0,
      );
}

/// A page of practice videos + its pagination envelope (`GET /pr/videos?page&limit`).
class PrVideoPage {
  final List<PrVideoDto> items;
  final int page;
  final int limit;
  final int total;
  final int totalPages;
  final bool hasNext;
  final bool hasPrev;

  PrVideoPage({
    required this.items,
    required this.page,
    required this.limit,
    required this.total,
    required this.totalPages,
    required this.hasNext,
    required this.hasPrev,
  });

  factory PrVideoPage.fromJson(Map<String, dynamic> j) {
    final list = (j['data'] as List?) ?? const [];
    final p = (j['pagination'] as Map?) ?? const {};
    return PrVideoPage(
      items: list.map((e) => PrVideoDto.fromJson(Map<String, dynamic>.from(e as Map))).toList(),
      page: (p['page'] as num?)?.toInt() ?? 1,
      limit: (p['limit'] as num?)?.toInt() ?? list.length,
      total: (p['total'] as num?)?.toInt() ?? list.length,
      totalPages: (p['total_pages'] as num?)?.toInt() ?? 1,
      hasNext: p['has_next'] == true,
      hasPrev: p['has_prev'] == true,
    );
  }
}


// ---------------------------------------------------------------------------
// Per-drive report (SR 22)
// ---------------------------------------------------------------------------

List<Map<String, dynamic>> _maps(dynamic v) => ((v as List?) ?? const []).map((e) => Map<String, dynamic>.from(e as Map)).toList();
List<String> _strs(dynamic v) => ((v as List?) ?? const []).whereType<String>().toList();
int? _int(dynamic v) => (v as num?)?.toInt();

/// One drive's own readiness score + band (drive list / detail).
class DriveReadinessDto {
  final int overall;
  final String band;
  DriveReadinessDto({required this.overall, required this.band});
  factory DriveReadinessDto.fromJson(Map<String, dynamic> j) =>
      DriveReadinessDto(overall: _int(j['overall']) ?? 0, band: (j['band'] as String?) ?? '');
}

class ReportRoundDto {
  final String stageKey;
  final String kind; // ai | gd
  final int? score;
  final List<({String label, int score10})> dims;
  final String? summary;
  final List<String> strengths;
  final List<String> improvements;
  ReportRoundDto({required this.stageKey, required this.kind, this.score, required this.dims, this.summary, required this.strengths, required this.improvements});
  factory ReportRoundDto.fromJson(Map<String, dynamic> j) => ReportRoundDto(
        stageKey: (j['stage_key'] as String?) ?? '',
        kind: (j['kind'] as String?) ?? 'ai',
        score: _int(j['score']),
        dims: _maps(j['dims']).map((d) => (label: (d['label'] as String?) ?? '', score10: _int(d['score10']) ?? 0)).toList(),
        summary: j['summary'] as String?,
        strengths: _strs(j['strengths']),
        improvements: _strs(j['improvements']),
      );
}

class SkillScoreDto {
  final String skill;
  final num earned;
  final int possible;
  final int pct;
  final bool weak;
  SkillScoreDto({required this.skill, required this.earned, required this.possible, required this.pct, required this.weak});
  factory SkillScoreDto.fromJson(Map<String, dynamic> j) => SkillScoreDto(
        skill: (j['skill'] as String?) ?? '',
        earned: (j['earned'] as num?) ?? 0,
        possible: _int(j['possible']) ?? 0,
        pct: _int(j['pct']) ?? 0,
        weak: j['weak'] == true,
      );
}

class TestSkillsDto {
  final String test;
  final num earned;
  final int possible;
  final int pct;
  final List<SkillScoreDto> skills;
  TestSkillsDto({required this.test, required this.earned, required this.possible, required this.pct, required this.skills});
  factory TestSkillsDto.fromJson(Map<String, dynamic> j) => TestSkillsDto(
        test: (j['test'] as String?) ?? '',
        earned: (j['earned'] as num?) ?? 0,
        possible: _int(j['possible']) ?? 0,
        pct: _int(j['pct']) ?? 0,
        skills: _maps(j['skills']).map(SkillScoreDto.fromJson).toList(),
      );
}

class AiSwotDto {
  final String verdict;
  final List<String> strengths, weaknesses, opportunities, threats;
  final String observation;
  AiSwotDto({required this.verdict, required this.strengths, required this.weaknesses, required this.opportunities, required this.threats, required this.observation});
  factory AiSwotDto.fromJson(Map<String, dynamic> j) {
    final swot = Map<String, dynamic>.from((j['swot'] as Map?) ?? const {});
    return AiSwotDto(
      verdict: (j['verdict'] as String?) ?? '',
      strengths: _strs(swot['strengths']),
      weaknesses: _strs(swot['weaknesses']),
      opportunities: _strs(swot['opportunities']),
      threats: _strs(swot['threats']),
      observation: (j['observation'] as String?) ?? '',
    );
  }
}

class DriveReportMockDto {
  final String sessionId;
  final String name;
  final String status; // in_progress | submitted | reviewed
  final int? score;
  final DateTime? submittedAt;
  DriveReportMockDto({required this.sessionId, required this.name, required this.status, this.score, this.submittedAt});
  factory DriveReportMockDto.fromJson(Map<String, dynamic> j) => DriveReportMockDto(
        sessionId: (j['session_id'] as String?) ?? '',
        name: (j['name'] as String?) ?? 'Mock interview',
        status: (j['status'] as String?) ?? '',
        score: _int(j['score']),
        submittedAt: DateTime.tryParse((j['submitted_at'] as String?) ?? ''),
      );
}

class DriveReportVideoDto {
  final String videoId;
  final String title;
  final String url;
  final String? duration;
  final bool opened;
  DriveReportVideoDto({required this.videoId, required this.title, required this.url, this.duration, required this.opened});
  factory DriveReportVideoDto.fromJson(Map<String, dynamic> j) => DriveReportVideoDto(
        videoId: (j['video_id'] as String?) ?? '',
        title: (j['title'] as String?) ?? 'Video',
        url: (j['url'] as String?) ?? '',
        duration: j['duration'] as String?,
        opened: j['opened'] == true,
      );
}

/// `GET /pr/drives/:id/my-report` — everything about one drive for the student.
class DriveReportDto {
  final String driveId;
  final String driveName;
  final String company;
  final int threshold;
  final bool assessed;
  final int? overall;
  final String? band;
  final List<ReadinessPillarDto> pillars;
  final bool? meetsThreshold;
  final int? gap;
  final int clearedCount;
  final int totalStages;
  final List<({String stage, int score})> testScores;
  final int? written;
  final int? live;
  final List<ReportRoundDto> rounds;
  final List<TestSkillsDto> skills;
  final List<({String title, String detail})> workOn;
  final AiSwotDto? aiSummary;
  final List<DriveReportMockDto> mocks;
  final List<DriveReportVideoDto> videos;

  DriveReportDto({
    required this.driveId,
    required this.driveName,
    required this.company,
    required this.threshold,
    required this.assessed,
    this.overall,
    this.band,
    required this.pillars,
    this.meetsThreshold,
    this.gap,
    required this.clearedCount,
    required this.totalStages,
    required this.testScores,
    this.written,
    this.live,
    required this.rounds,
    required this.skills,
    required this.workOn,
    this.aiSummary,
    required this.mocks,
    required this.videos,
  });

  factory DriveReportDto.fromJson(Map<String, dynamic> j) {
    final drive = Map<String, dynamic>.from((j['drive'] as Map?) ?? const {});
    final r = Map<String, dynamic>.from((j['readiness'] as Map?) ?? const {});
    final p = Map<String, dynamic>.from((j['progress'] as Map?) ?? const {});
    return DriveReportDto(
      driveId: (drive['id'] as String?) ?? '',
      driveName: (drive['name'] as String?) ?? 'Drive',
      company: (drive['company'] as String?) ?? '',
      threshold: _int(drive['threshold']) ?? 0,
      assessed: r['assessed'] == true,
      overall: _int(r['overall']),
      band: r['band'] as String?,
      pillars: _maps(r['pillars']).map(ReadinessPillarDto.fromJson).toList(),
      meetsThreshold: r['meets_threshold'] as bool?,
      gap: _int(r['gap']),
      clearedCount: _int(p['cleared_count']) ?? 0,
      totalStages: _int(p['total_stages']) ?? 0,
      testScores: _maps(j['test_scores']).map((t) => (stage: (t['stage'] as String?) ?? '', score: _int(t['score']) ?? 0)).toList(),
      written: _int(j['written']),
      live: _int(j['live']),
      rounds: _maps(j['rounds']).map(ReportRoundDto.fromJson).toList(),
      skills: _maps(j['skills']).map(TestSkillsDto.fromJson).toList(),
      workOn: _maps(j['work_on']).map((w) => (title: (w['title'] as String?) ?? '', detail: (w['detail'] as String?) ?? '')).toList(),
      aiSummary: j['ai_summary'] is Map ? AiSwotDto.fromJson(Map<String, dynamic>.from(j['ai_summary'] as Map)) : null,
      mocks: _maps(j['mocks']).map(DriveReportMockDto.fromJson).toList(),
      videos: _maps(j['videos']).map(DriveReportVideoDto.fromJson).toList(),
    );
  }
}
