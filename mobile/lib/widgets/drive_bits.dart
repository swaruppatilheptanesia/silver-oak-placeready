import 'package:flutter/material.dart';

import '../core/pr_service.dart';
import 'ui.dart';

/// Shared drive presentation helpers (list card, detail header, Today hero).

const _tints = [Color(0xFF1F6FB2), Color(0xFF1F8A4C), Color(0xFF7A4FD0), Color(0xFFB4532A), Color(0xFF0F7A7A), Color(0xFF932222)];

/// Stable brand-ish tint per company/drive name.
Color driveTint(String seed) {
  var h = 0;
  for (final c in seed.codeUnits) {
    h = (h * 31 + c) & 0x7fffffff;
  }
  return _tints[h % _tints.length];
}

/// Up to two initials from the company (or drive) name.
String driveMono(StudentDriveDto d) {
  final src = (d.company.trim().isNotEmpty ? d.company : d.name).trim();
  final words = src.split(RegExp(r'[\s\-_/]+')).where((w) => w.isNotEmpty && RegExp(r'[A-Za-z0-9]').hasMatch(w)).toList();
  if (words.isEmpty) return '?';
  if (words.length == 1) return words.first.substring(0, words.first.length >= 2 ? 2 : 1).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}

/// A drive is "live" while it's open to the student.
bool driveLive(StudentDriveDto d) => d.status == 'Registration open' || d.status == 'Published';

/// The student's next action: first unlocked stage not yet cleared or failed.
PrStageDto? driveNextStage(StudentDriveDto d) {
  for (final s in d.stages) {
    if (!s.locked && !s.cleared && !s.failed) return s;
  }
  return null;
}

/// Segment states for a drive's stage bar.
List<SegState> driveSegStates(StudentDriveDto d) {
  final next = driveNextStage(d);
  return [
    for (final s in d.stages)
      s.cleared
          ? SegState.done
          : s.failed
              ? SegState.failed
              : s.status == 'pending_review'
                  ? SegState.pending
                  : identical(s, next)
                      ? SegState.current
                      : SegState.locked,
  ];
}

/// Rounded tile with the drive's initials.
class DriveMonoTile extends StatelessWidget {
  final StudentDriveDto drive;
  final double size;
  const DriveMonoTile({super.key, required this.drive, this.size = 46});
  @override
  Widget build(BuildContext context) => Container(
        width: size,
        height: size,
        alignment: Alignment.center,
        decoration: BoxDecoration(color: driveTint(drive.company.isEmpty ? drive.name : drive.company), borderRadius: BorderRadius.circular(size * 0.3)),
        child: Text(driveMono(drive),
            style: TextStyle(color: Colors.white, fontSize: size * 0.35, fontWeight: FontWeight.w700, letterSpacing: -0.3)),
      );
}
