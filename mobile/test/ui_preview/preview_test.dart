// Renders revamped screens with fixture data → build/ui_preview/*.png (visual check, no assertions
// beyond "builds without layout errors").
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:placeready_mobile/screens/assessment_player_screen.dart';
import 'package:placeready_mobile/core/pr_service.dart';
import 'package:placeready_mobile/mock/assessment_fixtures.dart';
import 'package:placeready_mobile/screens/drive_detail_screen.dart';
import 'package:placeready_mobile/screens/feedback_report_screen.dart';
import 'package:placeready_mobile/screens/voice_interview_screen.dart';
import 'package:placeready_mobile/screens/home_screen.dart';
import 'package:placeready_mobile/screens/mock_review_screen.dart';
import 'package:placeready_mobile/screens/mock_interview_screen.dart';
import 'package:placeready_mobile/screens/profile_screen.dart';
import 'package:placeready_mobile/screens/login_screen.dart';
import 'package:placeready_mobile/screens/signup_screen.dart';
import 'package:placeready_mobile/screens/onboarding_screen.dart';
import 'package:placeready_mobile/screens/drive_report_screen.dart';
import 'package:placeready_mobile/screens/privacy_screens.dart';
import 'package:placeready_mobile/widgets/celebrate.dart';

import 'fixtures.dart';
import 'harness.dart';
import 'package:placeready_mobile/widgets/ui.dart' show Pressable;

void main() {
  for (final dark in [false, true]) {
    testWidgets('today ${dark ? 'dark' : 'light'}', (t) async {
      await shoot(t, 'today', () => const HomeScreen(), fixtures: baseFixtures(), dark: dark, height: 1250);
    });
    testWidgets('drives ${dark ? 'dark' : 'light'}', (t) async {
      await shoot(t, 'drives', () => const HomeScreen(), fixtures: baseFixtures(), dark: dark, height: 1300, act: (t) async {
        await t.tap(find.text('Drives').last);
      });
    });
    testWidgets('readiness ${dark ? 'dark' : 'light'}', (t) async {
      await shoot(t, 'readiness', () => const HomeScreen(), fixtures: baseFixtures(), dark: dark, height: 1500, act: (t) async {
        await t.tap(find.text('My Readiness').last);
      });
    });
    testWidgets('why sheet ${dark ? 'dark' : 'light'}', (t) async {
      await shoot(t, 'why_sheet', () => const HomeScreen(), fixtures: baseFixtures(), dark: dark, act: (t) async {
        await t.tap(find.text('My Readiness').last);
        for (var i = 0; i < 4; i++) {
          await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 20)));
          await t.pump(const Duration(milliseconds: 300));
        }
        await t.tap(find.textContaining('Aptitude', findRichText: true).first);
      });
    });
    for (final seg in ['Tests', 'Interviews', 'Videos']) {
      testWidgets('practice $seg ${dark ? 'dark' : 'light'}', (t) async {
        await shoot(t, 'practice_${seg.toLowerCase()}', () => const HomeScreen(), fixtures: baseFixtures(), dark: dark, height: 1500, act: (t) async {
          await t.tap(find.text('Practice').last);
          await t.pump(const Duration(milliseconds: 400));
          if (seg != 'Tests') await t.tap(find.text(seg).first);
        });
      });
    }
    testWidgets('player intro ${dark ? 'dark' : 'light'}', (t) async {
      await shoot(t, 'player_intro', () => const AssessmentPlayerScreen(), fixtures: baseFixtures(), dark: dark, height: 1100);
    });
    testWidgets('player run ${dark ? 'dark' : 'light'}', (t) async {
      await shoot(t, 'player_run', () => const AssessmentPlayerScreen(), fixtures: baseFixtures(), dark: dark, act: (t) async {
        await t.tap(find.text('Begin test'));
        await t.pump(const Duration(milliseconds: 500));
        await t.tap(find.text('Delhi').first);
      });
    });
    testWidgets('player code ${dark ? 'dark' : 'light'}', (t) async {
      await shoot(t, 'player_code', () => const AssessmentPlayerScreen(), fixtures: baseFixtures(), dark: dark, height: 1300, act: (t) async {
        await t.tap(find.text('Begin test'));
        await t.pump(const Duration(milliseconds: 500));
        await t.tap(find.byKey(const ValueKey('q-seg-5')));
      });
    });
    testWidgets('player result ${dark ? 'dark' : 'light'}', (t) async {
      await shoot(t, 'player_result', () => const AssessmentPlayerScreen(), fixtures: baseFixtures(), dark: dark, height: 1100, act: (t) async {
        await t.tap(find.text('Begin test'));
        await t.pump(const Duration(milliseconds: 500));
        await t.tap(find.byKey(const ValueKey('q-seg-13')));
        await t.pump(const Duration(milliseconds: 500));
        await t.tap(find.text('Submit test'));
      });
    });
    testWidgets('feedback ${dark ? 'dark' : 'light'}', (t) async {
      await shoot(t, 'feedback', () => const FeedbackReportScreen(report: _fb), fixtures: baseFixtures(), dark: dark, height: 1500);
    });
    testWidgets('mock review ${dark ? 'dark' : 'light'}', (t) async {
      await shoot(t, 'mock_review', () => const MockReviewScreen(sessionId: 's1', interviewName: 'HR basics'), fixtures: baseFixtures(), dark: dark, height: 1400);
    });
    testWidgets('profile ${dark ? 'dark' : 'light'}', (t) async {
      await shoot(t, 'profile', () => const ProfileScreen(), fixtures: baseFixtures(), dark: dark, height: 1400);
    });
    testWidgets('login ${dark ? 'dark' : 'light'}', (t) async {
      await shoot(t, 'login', () => const LoginScreen(), fixtures: baseFixtures(), dark: dark);
    });
    for (var slide = 0; slide < 3; slide++) {
      testWidgets('onboarding slide $slide ${dark ? 'dark' : 'light'}', (t) async {
        await shoot(t, 'onboarding_$slide', () => const OnboardingScreen(), fixtures: baseFixtures(), dark: dark, act: (t) async {
          for (var i = 0; i < slide; i++) {
            await t.tap(find.text('Next'));
            for (var f = 0; f < 12; f++) {
              await t.pump(const Duration(milliseconds: 80));
            }
          }
        });
      });
    }
    testWidgets('drive report ${dark ? 'dark' : 'light'}', (t) async {
      await shoot(t, 'drive_report', () => const DriveReportScreen(driveId: 'd1', driveName: 'Infosys'), fixtures: baseFixtures(), dark: dark, height: 2900);
    });
    testWidgets('drive detail ${dark ? 'dark' : 'light'}', (t) async {
      await shoot(t, 'drive_detail', () => const DriveDetailScreen(driveId: 'd1', driveName: 'Infosys'), fixtures: baseFixtures(), dark: dark, height: 1500);
    });
  }
  testWidgets('drives search', (t) async {
    await shoot(t, 'drives_search', () => const HomeScreen(), fixtures: manyDrivesFixtures(), act: (t) async {
      await t.tap(find.text('Drives').last);
      for (var i = 0; i < 4; i++) {
        await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 20)));
        await t.pump(const Duration(milliseconds: 300));
      }
      await t.enterText(find.byType(TextField).first, 'cap');
      await t.pump(const Duration(milliseconds: 400));
    });
  });
  testWidgets('drives no match', (t) async {
    await shoot(t, 'drives_nomatch', () => const HomeScreen(), fixtures: manyDrivesFixtures(), act: (t) async {
      await t.tap(find.text('Drives').last);
      for (var i = 0; i < 4; i++) {
        await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 20)));
        await t.pump(const Duration(milliseconds: 300));
      }
      await t.enterText(find.byType(TextField).first, 'xyz');
      await t.pump(const Duration(milliseconds: 400));
    });
  });
  for (final dark in [false, true]) {
    testWidgets('drives paged ${dark ? 'dark' : 'light'}', (t) async {
      await shoot(t, 'drives_paged', () => const HomeScreen(), fixtures: manyDrivesFixtures(), dark: dark, height: 2400, act: (t) async {
        await t.tap(find.text('Drives').last);
      });
    });
  }
  testWidgets('drives page 2', (t) async {
    await shoot(t, 'drives_page2', () => const HomeScreen(), fixtures: manyDrivesFixtures(), height: 2400, act: (t) async {
      await t.tap(find.text('Drives').last);
      for (var i = 0; i < 4; i++) {
        await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 20)));
        await t.pump(const Duration(milliseconds: 300));
      }
      await t.tap(find.text('Next'));
      await t.pump(const Duration(milliseconds: 500));
    });
  });
  testWidgets('voice preflight', (t) async {
    await shoot(t, 'voice_preflight', () => VoiceInterviewScreen(
          driveId: 'd1',
          moduleKey: 'HR interview',
          interview: PrStageInterviewDto(timeMin: 12, attemptsAllowed: 2, attemptsUsed: 0, languages: const [
            InterviewLanguageDto(code: 'en-IN', label: 'English', native: 'English'),
            InterviewLanguageDto(code: 'hi-IN', label: 'Hindi', native: 'हिन्दी'),
            InterviewLanguageDto(code: 'gu-IN', label: 'Gujarati', native: 'ગુજરાતી'),
          ]),
        ), fixtures: baseFixtures());
  });
  testWidgets('drive detail failed', (t) async {
    await shoot(t, 'drive_detail_failed', () => const DriveDetailScreen(driveId: 'd4', driveName: 'Wipro'), fixtures: baseFixtures(), height: 1100);
  });
  testWidgets('drive detail communication stage', (t) async {
    await shoot(t, 'drive_detail_mock', () => const DriveDetailScreen(driveId: 'd2', driveName: 'TCS'), fixtures: baseFixtures(), height: 1000);
  });
  testWidgets('drive detail practice', (t) async {
    await shoot(t, 'drive_detail_practice', () => const DriveDetailScreen(driveId: 'd3', driveName: 'Practice'), fixtures: baseFixtures(), height: 700);
  });
  testWidgets('mock review pending', (t) async {
    await shoot(t, 'mock_review_legacy', () => const MockReviewScreen(sessionId: 's3', interviewName: 'HR basics (older app)'), fixtures: baseFixtures(), height: 1400);
    await shoot(t, 'mock_review_pending', () => const MockReviewScreen(sessionId: 's2', interviewName: 'Infosys HR prep'), fixtures: baseFixtures(), height: 1100);
  });
  testWidgets('mock record error', (t) async {
    await shoot(t, 'mock_error', () => const MockInterviewScreen(interviewId: 'm2', interviewName: 'Infosys HR prep'), fixtures: baseFixtures());
  });
  testWidgets('consent', (t) async {
    await shoot(t, 'consent', () => const ConsentScreen(), fixtures: baseFixtures(), height: 1100);
  });
  testWidgets('deletion', (t) async {
    await shoot(t, 'deletion', () => const DeletionScreen(), fixtures: baseFixtures(), dark: true);
  });
  testWidgets('profile to dark', (t) async {
    await shoot(t, 'profile_toggled', () => const ProfileScreen(), fixtures: baseFixtures(), act: (t) async {
      await t.tap(find.text('Dark'));
      await t.pump(const Duration(milliseconds: 400));
    });
  });
  testWidgets('signup', (t) async {
    await shoot(t, 'signup', () => const SignupScreen(), fixtures: baseFixtures());
  });
  testWidgets('onboarding consent', (t) async {
    await shoot(t, 'onboarding_consent', () => const OnboardingScreen(), fixtures: baseFixtures(), height: 1000, act: (t) async {
      await t.tap(find.text('Skip'));
      await t.pump(const Duration(milliseconds: 400));
      await t.tap(find.text('Demo: toggle "under-18" state'));
    });
  });
  testWidgets('onboarding baseline', (t) async {
    await shoot(t, 'onboarding_diag', () => const OnboardingScreen(), fixtures: baseFixtures(), act: (t) async {
      await t.tap(find.text('Skip'));
      await t.pump(const Duration(milliseconds: 400));
      await t.tap(find.text('Continue'));
      await t.pump(const Duration(milliseconds: 400));
      await t.tap(find.text('Start baseline'));
      await t.pump(const Duration(milliseconds: 400));
      await t.tap(find.byType(Pressable).at(1));
    });
  });
  testWidgets('notifications', (t) async {
    await shoot(t, 'notifications', () => const HomeScreen(), fixtures: baseFixtures(), act: (t) async {
      await t.tap(find.byIcon(Icons.notifications_none_rounded).first);
    });
  });
  testWidgets('celebration', (t) async {
    await shoot(t, 'celebrate', () => const DriveDetailScreen(driveId: 'd1', driveName: 'Infosys'), fixtures: baseFixtures(), act: (t) async {
      final ctx = t.element(find.byType(DriveDetailScreen));
      showUnlockCelebration(ctx, eyebrow: 'Stage unlocked', title: 'Technical round', body: 'You cleared the Aptitude test gate for Infosys.', scoreLine: '78 / 60');
      await t.pump(const Duration(milliseconds: 900));
    });
  });
}

const _fb = FbReport(
  module: 'HR interview',
  title: 'HR interview — AI Interview',
  score: 76,
  takeaway: 'A confident, well-structured round — you lead with impact and back it with a specific example.',
  strengths: ['Clear opening — you named your role in the first sentence.', 'A specific example with a measurable result.'],
  improve: ['Answers ran long. Aim for 60–90 seconds.', 'Fewer filler words (“basically”, “like”).'],
  confidence: 'High',
  competencies: [('Communication', 80), ('Technical accuracy', 72), ('Confidence', 70), ('Relevance', 82)],
);
