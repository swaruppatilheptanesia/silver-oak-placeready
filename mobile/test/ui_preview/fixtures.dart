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
        Map<String, Object?>? attempts,
        Map<String, Object?>? mockInterview}) =>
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
      'mock_interview': mockInterview,
    };

/// SR 54 — the TPO Communication Practice test behind a `mock` stage (+ the student's session).
Map<String, Object?> commTest(String id, String name, {Map<String, Object?>? session, int? attemptsAllowed = 1, int attemptsUsed = 0, bool canRetake = false}) => {
      'id': id,
      'name': name,
      'type': 'communication',
      'status': 'Published',
      'question_count': 3,
      'time_limit_sec': 120,
      'session': session,
      'attempts_allowed': attemptsAllowed,
      'attempts_used': attemptsUsed,
      'can_retake': canRetake,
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
  'total_stages': 5,
  'gate_cleared': true,
  'drive_readiness': {'overall': 64, 'band': 'Needs work'},
  'stages': [
    stage('Aptitude test', status: 'passed', gate: true, gateThreshold: 60, score: 78),
    stage('Technical round', attempts: {'attempts_allowed': 2, 'attempts_used': 0}),
    // SR 54 — reviewed below the gate, 1 of 2 attempts used → Retake + View feedback.
    stage('Communication · HR round', kind: 'mock', status: 'failed', gate: true, gateThreshold: 60, score: 52, assessmentId: null,
        mockInterview: commTest('c1', 'HR round',
            session: {'id': 's2', 'status': 'reviewed', 'attempt_no': 1, 'overall_score': 52}, attemptsAllowed: 2, attemptsUsed: 1, canRetake: true)),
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
  'total_stages': 4,
  'drive_readiness': null,
  'stages': [
    stage('Coding test', webOnly: true),
    stage('Communication round', kind: 'mock', assessmentId: null, mockInterview: commTest('c2', 'Communication round')),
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


String _ago(int days) => DateTime.now().subtract(Duration(days: days)).toIso8601String();

final practiceTests = {
  'data': [
    {'id': 'p1', 'name': 'Quant warm-up', 'category': 'Aptitude', 'duration_min': 20, 'cutoff': 50, 'question_count': 15},
    {'id': 'p2', 'name': 'Logical reasoning set B', 'category': 'Aptitude', 'duration_min': 25, 'cutoff': 50, 'question_count': 20},
    {'id': 'p3', 'name': 'DSA fundamentals', 'category': 'Technical', 'duration_min': 30, 'cutoff': 60, 'question_count': 12},
    {'id': 'p4', 'name': 'SQL joins drill', 'category': 'Technical', 'duration_min': 30, 'cutoff': 60, 'question_count': 4, 'web_only': true, 'web_url': 'https://example.test/app'},
    {'id': 'p5', 'name': 'Work-style profile', 'category': 'Psychometric', 'duration_min': 15, 'cutoff': 0, 'question_count': 30},
  ],
};

final practiceHistory = {
  'data': [
    {'attempt_id': 'a5', 'assessment_id': 'p1', 'name': 'Quant warm-up', 'category': 'Aptitude', 'pct': 78, 'band': 'On track', 'passed': true, 'submitted_at': _ago(1)},
    {'attempt_id': 'a4', 'assessment_id': 'p1', 'name': 'Quant warm-up', 'category': 'Aptitude', 'pct': 70, 'band': 'Needs work', 'passed': true, 'submitted_at': _ago(3)},
    {'attempt_id': 'a3', 'assessment_id': 'p3', 'name': 'DSA fundamentals', 'category': 'Technical', 'pct': 58, 'band': 'At risk', 'passed': false, 'submitted_at': _ago(4)},
    {'attempt_id': 'a2', 'assessment_id': 'p1', 'name': 'Quant warm-up', 'category': 'Aptitude', 'pct': 52, 'band': 'At risk', 'passed': true, 'submitted_at': _ago(8)},
    {'attempt_id': 'a1', 'assessment_id': 'p1', 'name': 'Quant warm-up', 'category': 'Aptitude', 'pct': 44, 'band': 'At risk', 'passed': false, 'submitted_at': _ago(12)},
  ],
};

final mockInterviews = {
  'data': [
    {'id': 'm1', 'name': 'HR basics', 'question_count': 3, 'time_limit_sec': 120, 'session': {'id': 's1', 'status': 'reviewed', 'overall_score': 76}},
    {'id': 'm2', 'name': 'Infosys HR prep', 'question_count': 5, 'time_limit_sec': 120, 'session': {'id': 's2', 'status': 'in_progress'}},
    {'id': 'm3', 'name': 'Tell me about yourself', 'question_count': 1, 'time_limit_sec': 120},
    // SR 54 — a communication test must never show in the Practice list (the app filters it out).
    {'id': 'c9', 'name': 'Communication test (drive only)', 'type': 'communication', 'question_count': 2, 'time_limit_sec': 120},
  ],
};

/// A single-video mock session (current app). [legacy] = an older per-question session.
Map<String, dynamic> mockSession(String status, {bool legacy = false}) => {
      'id': 's1',
      'interview': {'name': 'HR basics'},
      'status': status,
      if (status == 'reviewed') 'overall_score': 74,
      if (status == 'reviewed') 'reviewed_at': '2026-11-28T10:00:00Z',
      if (!legacy) ...{
        'mode': 'single_video',
        'video_url': '/api/pr/media/v1.mp4',
        'video_kind': 'video',
        'duration_sec': 412,
        'segments': [
          {'no': 1, 'prompt': 'Describe a time you faced a setback. How did you handle it?', 'start_sec': 0, 'end_sec': 104},
          {'no': 2, 'prompt': 'Tell me about yourself and why this role interests you.', 'start_sec': 104, 'end_sec': 221},
          {'no': 3, 'prompt': 'What do you know about our company and this job role?', 'start_sec': 221, 'end_sec': 318},
          {'no': 4, 'prompt': 'Tell me about a time you worked in a team under pressure.', 'start_sec': 318, 'end_sec': 412},
        ],
        'rubric': status == 'reviewed'
            ? [
                {'key': 'soft_skills', 'label': 'Soft Skills', 'score': 8},
                {'key': 'role_knowledge', 'label': 'Role Knowledge · Answer Accuracy', 'score': 7},
                {'key': 'company_knowledge', 'label': 'Knowledge about Company', 'score': 6},
                {'key': 'job_role_knowledge', 'label': 'Knowledge about Job Role', 'score': 7},
                {'key': 'confidence', 'label': 'Confidence & Professionalism', 'score': 9},
              ]
            : [],
        if (status == 'reviewed') 'feedback': 'Clear structure and good eye contact. Read up on the company before the interview — your answer to #3 stayed generic.',
        'answers': [],
      },
      if (legacy)
        'answers': [
          {
            'prompt': 'Tell me about yourself.',
            'media_url': '/api/pr/media/a1.mp4',
            'media_kind': 'video',
            'duration_sec': 94,
            'comments': status == 'reviewed' ? [{'body': 'Good structure. Open with your strongest project, not your school.', 'author_name': 'Prof. Mehta'}] : [],
          },
          {'prompt': 'Why do you want to join this company?', 'media_url': '/api/pr/media/a2.mp4', 'media_kind': 'video', 'duration_sec': 71, 'comments': []},
          {'prompt': 'Describe a time you handled a conflict in a team.', 'media_url': '/api/pr/media/a3.mp4', 'media_kind': 'audio', 'duration_sec': 112, 'comments': []},
        ],
    };

final driveReport = {
  'drive': {'id': 'd1', 'name': 'Infosys SE 2027', 'company': 'Infosys', 'threshold': 65},
  'readiness': {
    'assessed': true,
    'overall': 62,
    'band': 'Developing',
    'meets_threshold': false,
    'gap': 3,
    'pillars': [
      {'label': 'Aptitude', 'score': 78, 'weight': 30, 'count': 1},
      {'label': 'Technical', 'score': 54, 'weight': 40, 'count': 1},
      {'label': 'Communication', 'score': 61, 'weight': 30, 'count': 1},
    ],
  },
  'progress': {'cleared_count': 2, 'total_stages': 4},
  'test_scores': [{'stage': 'Aptitude test', 'score': 78}, {'stage': 'Technical MCQ', 'score': 54}],
  'written': 66,
  'live': 58,
  'rounds': [
    {'stage_key': 'HR interview', 'kind': 'ai', 'score': 61, 'dims': [{'label': 'Communication', 'score10': 7}, {'label': 'Confidence', 'score10': 5}, {'label': 'Relevance', 'score10': 6}], 'summary': 'Clear answers, but examples were thin.', 'improvements': ['Lead with one concrete project', 'Slow down on the opener']},
  ],
  'skills': [
    {'test': 'Technical MCQ', 'earned': 13.5, 'possible': 25, 'pct': 54, 'skills': [
      {'skill': 'Data structures', 'earned': 6, 'possible': 8, 'pct': 75, 'weak': false},
      {'skill': 'DBMS', 'earned': 3, 'possible': 8, 'pct': 38, 'weak': true},
      {'skill': 'OOP', 'earned': 4.5, 'possible': 9, 'pct': 50, 'weak': true},
    ]},
  ],
  'work_on': [{'title': 'DBMS joins', 'detail': 'you lost most marks on multi-table queries'}, {'title': 'Spoken examples', 'detail': 'use STAR for each answer'}],
  'ai_summary': {
    'verdict': 'Close to the cut-off. Technical depth is the swing factor.',
    'swot': {'strengths': ['Quant accuracy'], 'weaknesses': ['DBMS', 'OOP'], 'opportunities': ['Technical round retake'], 'threats': ['Time pressure in coding']},
  },
  'mocks': [{'session_id': 's1', 'name': 'HR basics', 'status': 'reviewed', 'score': 76}, {'session_id': 's2', 'name': 'Infosys HR prep', 'status': 'submitted'}],
  'videos': [{'video_id': 'v1', 'title': 'SQL joins in 12 minutes', 'url': 'https://youtu.be/x', 'duration': '12:04', 'opened': true}, {'video_id': 'v2', 'title': 'STAR answers for HR rounds', 'url': 'https://youtu.be/x', 'duration': '6:40', 'opened': false}],
};

final videoCategories = {
  'data': [
    {'id': 'c1', 'name': 'Aptitude', 'subcategories': [{'id': 's1', 'name': 'Quant'}, {'id': 's2', 'name': 'Logical'}]},
    {'id': 'c2', 'name': 'Coding', 'subcategories': []},
    {'id': 'c3', 'name': 'GD', 'subcategories': []},
    {'id': 'c4', 'name': 'Interview', 'subcategories': []},
  ],
};

final videoCompanies = {
  'data': [
    {'id': 'vc1', 'name': 'Infosys', '_count': {'videos': 3}},
    {'id': 'vc2', 'name': 'TCS', '_count': {'videos': 2}},
  ],
};

final videosPage = {
  'data': [
    {'id': 'v1', 'title': 'Cracking the GD round', 'url': 'https://youtu.be/x', 'source': 'YouTube', 'duration': '8:12', 'category': {'name': 'GD'}, 'company': {'id': 'vc2', 'name': 'TCS'}},
    {'id': 'v2', 'title': 'Percentages in 10 minutes', 'url': 'https://youtu.be/x', 'source': 'YouTube', 'duration': '10:04', 'category': {'name': 'Aptitude'}, 'sub_category': {'name': 'Quant'}},
    {'id': 'v3', 'title': 'STAR answers for HR rounds', 'url': 'https://youtu.be/x', 'source': 'YouTube', 'duration': '6:40', 'category': {'name': 'Interview'}, 'note': 'Watch before your HR mock.'},
    {'id': 'v4', 'title': 'Two-pointer patterns', 'url': 'https://youtu.be/x', 'source': 'YouTube', 'duration': '12:30', 'category': {'name': 'Coding'}, 'company': {'id': 'vc1', 'name': 'Infosys'}},
  ],
  'pagination': {'page': 1, 'limit': 8, 'total': 12, 'total_pages': 2, 'has_next': true, 'has_prev': false},
};

Fixtures baseFixtures() => {
      '/pr/drives/mine': {'data': [infosys, tcs, practiceDrive, closedDrive]},
      '/pr/drives/d1/mine': infosys,
      '/pr/drives/d2/mine': tcs,
      '/pr/drives/d3/mine': practiceDrive,
      '/pr/drives/d4/mine': closedDrive,
      '/pr/readiness/mine': readiness,
      '/pr/assessments/practice': practiceTests,
      '/pr/assessments/attempts/mine': practiceHistory,
      '/pr/mock-interviews/mine': mockInterviews,
      '/pr/videos/categories': videoCategories,
      '/pr/videos/companies': videoCompanies,
      '/pr/videos': videosPage,
      '/pr/notifications/mine': notifications,
      '/pr/students/me': {
        'student': {'full_name': 'Aarav Mehta', 'enrollment_number': '2301031000418', 'batch': '2027', 'institute': 'SOCET', 'course': 'B.Tech', 'branch': 'Computer Engineering'},
        'academic': {'cgpa': 8.1},
        'skills': ['Java', 'SQL', {'name': 'React'}],
      },
      '/pr/admin/deletion-requests/mine': {'data': []},
      '/pr/drives/d1/my-report': driveReport,
      '/pr/mock-interviews/sessions/s1/mine': mockSession('reviewed'),
      '/pr/mock-interviews/sessions/s2/mine': mockSession('submitted'),
      '/pr/mock-interviews/sessions/s3/mine': mockSession('reviewed', legacy: true),
    };

/// [baseFixtures] with 12 drives, so the Drives list pages (8 per page).
Fixtures manyDrivesFixtures() {
  const companies = ['Accenture', 'Capgemini', 'Cognizant', 'Deloitte', 'HCLTech', 'IBM', 'L&T Infotech', 'Zoho'];
  return {
    ...baseFixtures(),
    '/pr/drives/mine': {
      'data': [
        infosys,
        tcs,
        practiceDrive,
        closedDrive,
        for (var i = 0; i < companies.length; i++) {...infosys, 'id': 'm$i', 'name': '${companies[i]} Campus Drive', 'company': companies[i]},
      ],
    },
  };
}
