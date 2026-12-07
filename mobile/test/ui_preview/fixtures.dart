// Fixture JSON for the screen previews (shapes follow lib/core/pr_service.dart fromJson).
import 'harness.dart';

Map<String, Object?> stage(String key,
        {String kind = 'auto',
        String status = 'notStarted',
        bool gate = false,
        bool locked = false,
        String? lockReason,
        int gateThreshold = 0,
        int? score,
        String? assessmentId = 'a1',
        bool webOnly = false,
        Map<String, Object?>? attempts}) =>
    {
      'key': key,
      'kind': kind,
      'status': status,
      'is_gate': gate,
      'locked': locked,
      'lock_reason': lockReason,
      'gate_threshold': gateThreshold,
      'score': score,
      'assessment_id': assessmentId,
      'web_only': webOnly,
      'attempts': attempts,
    };

final infosys = {
  'id': 'd1',
  'name': 'Infosys Campus Hiring 2026',
  'company': 'Infosys',
  'type': 'Graded',
  'status': 'Registration open',
  'eligible': 'B.Tech CE · CGPA ≥ 6.5',
  'threshold': 70,
  'cleared_count': 1,
  'total_stages': 4,
  'gate_cleared': true,
  'drive_readiness': {'overall': 64, 'band': 'Needs work'},
  'stages': [
    stage('Aptitude test', status: 'passed', gate: true, gateThreshold: 60, score: 78),
    stage('Technical round', attempts: {'attempts_allowed': 2, 'attempts_used': 0}),
    stage('AI interview', kind: 'ai', status: 'locked', locked: true, lockReason: 'manual', assessmentId: null),
    stage('Group discussion', kind: 'manual', status: 'locked', locked: true, lockReason: 'gate', assessmentId: null),
  ],
  'videos': [
    {'id': 'v1', 'video_id': 'pv1', 'title': 'Two-pointer patterns', 'url': 'https://example.com', 'source': 'YouTube', 'duration': '12 min'},
    {'id': 'v2', 'video_id': 'pv2', 'title': 'Cracking the GD round', 'url': 'https://example.com', 'source': 'YouTube', 'duration': '8 min'},
  ],
};

final tcs = {
  'id': 'd2',
  'name': 'TCS NQT Drive',
  'company': 'Tata Consultancy Services',
  'type': 'Graded',
  'status': 'Published',
  'eligible': 'All branches',
  'threshold': 60,
  'cleared_count': 0,
  'total_stages': 3,
  'drive_readiness': null,
  'stages': [
    stage('Coding test', webOnly: true),
    stage('Technical interview', status: 'locked', locked: true, lockReason: 'gate', assessmentId: null),
    stage('HR round', kind: 'manual', status: 'locked', locked: true, assessmentId: null),
  ],
  'videos': [],
};

final practiceDrive = {
  'id': 'd3',
  'name': 'Aptitude practice set',
  'company': 'PlaceReady',
  'type': 'Practice',
  'status': 'Published',
  'eligible': '',
  'threshold': 0,
  'cleared_count': 1,
  'total_stages': 2,
  'stages': [
    stage('Quant basics', status: 'completed'),
    stage('Logical reasoning'),
  ],
  'videos': [],
};

final closedDrive = {
  'id': 'd4',
  'name': 'Wipro Elite 2026',
  'company': 'Wipro',
  'type': 'Graded',
  'status': 'Closed',
  'eligible': 'B.Tech',
  'threshold': 65,
  'cleared_count': 1,
  'total_stages': 3,
  'drive_readiness': {'overall': 52, 'band': 'At risk'},
  'stages': [
    stage('Aptitude test', status: 'passed', gate: true, gateThreshold: 55, score: 61),
    stage('Technical round', status: 'failed', attempts: {'attempts_allowed': 1, 'attempts_used': 1}),
    stage('HR round', kind: 'manual', status: 'locked', locked: true, assessmentId: null),
  ],
  'videos': [],
};

final readiness = {
  'overall': 64,
  'band': 'Needs work',
  'stages_total': 3,
  'drives_total': 2,
  'pillars': [
    {'label': 'Aptitude', 'score': 78, 'weight': 30, 'count': 2},
    {'label': 'Technical', 'score': 58, 'weight': 35, 'count': 1},
    {'label': 'Communication', 'score': 61, 'weight': 20, 'count': 0},
    {'label': 'Psychometric', 'score': 0, 'weight': 15, 'count': 0},
  ],
  'stages': [
    {'stage_key': 'Aptitude test', 'pillar': 'Aptitude', 'status': 'passed', 'score': 78, 'drive': 'Infosys Campus Hiring 2026'},
    {'stage_key': 'Aptitude screen', 'pillar': 'Aptitude', 'status': 'passed', 'score': 77, 'drive': 'Wipro Elite NTH'},
    {'stage_key': 'Technical MCQ', 'pillar': 'Technical', 'status': 'failed', 'score': 58, 'drive': 'Wipro Elite NTH'},
    {'stage_key': 'AI interview', 'pillar': 'Communication', 'status': 'pending_review', 'score': null, 'drive': 'Infosys Campus Hiring 2026'},
  ],
};

final notifications = {
  'data': [
    {'id': 'n1', 'type': 'stage', 'title': 'Technical round unlocked', 'body': 'You cleared the Infosys aptitude gate.', 'data': {'route': 'drive', 'drive_id': 'd1'}, 'read': false, 'created_at': DateTime.now().subtract(const Duration(minutes: 12)).toIso8601String()},
    {'id': 'n2', 'type': 'result', 'title': 'Aptitude test scored', 'body': '78 / 100 — above the cut-off.', 'data': {}, 'read': false, 'created_at': DateTime.now().subtract(const Duration(hours: 2)).toIso8601String()},
    {'id': 'n3', 'type': 'drive', 'title': 'New drive: TCS NQT', 'body': 'You are eligible. Registration closes Friday.', 'data': {'route': 'drives'}, 'read': true, 'created_at': DateTime.now().subtract(const Duration(days: 2)).toIso8601String()},
  ],
  'unread_count': 2,
};

Fixtures baseFixtures() => {
      '/pr/drives/mine': {'data': [infosys, tcs, practiceDrive, closedDrive]},
      '/pr/drives/d1/mine': infosys,
      '/pr/drives/d2/mine': tcs,
      '/pr/drives/d3/mine': practiceDrive,
      '/pr/drives/d4/mine': closedDrive,
      '/pr/readiness/mine': readiness,
      '/pr/notifications/mine': notifications,
    };
