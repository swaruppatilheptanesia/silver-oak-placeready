/**
 * Nudges targeting fixtures — mirrors the prototype buildTpoView() nudge logic
 * (nudgeCohorts / tNudgeModeBtns / nDriveAudDefs, PlaceReady.dc.html ~L5468-5507).
 * Pure config + derivation helpers over MOCK_STUDENTS / MOCK_DRIVES. No backend.
 */

import type { MockStudent, MockDrive } from "@/mock/fixtures";

/** Targeting mode segmented control (prototype tNudgeModeBtns). */
export type NudgeMode = "cohort" | "institute" | "drive";
export const NUDGE_MODES: { key: NudgeMode; label: string }[] = [
  { key: "cohort", label: "Cohort" },
  { key: "institute", label: "Institute › Course › Branch" },
  { key: "drive", label: "Drive" },
];

/**
 * Cohort presets (prototype nudgeCohorts). "Aptitude gate pending" == the
 * student's aptitude stage sits below the standard 60 aptitude gate.
 */
export const APTITUDE_GATE = 60;
export type CohortKey = "at-risk" | "gate-pending" | "eng-cse" | "all-scope";
export interface CohortPreset {
  key: CohortKey;
  label: string;
  match: (s: MockStudent) => boolean;
}
export const NUDGE_COHORTS: CohortPreset[] = [
  { key: "at-risk", label: "At-risk students", match: (s) => s.status === "At risk" },
  { key: "gate-pending", label: "Aptitude gate pending", match: (s) => s.stages.aptitude < APTITUDE_GATE },
  { key: "eng-cse", label: "Engineering · CSE", match: (s) => s.college === "Engineering" && s.stream === "CSE" },
  { key: "all-scope", label: "Everyone in scope", match: () => true },
];

/** Drive audience selector (prototype nDriveAudDefs). */
export type DriveAudience = "registered" | "eligible" | "unregistered";
export const DRIVE_AUDIENCES: { key: DriveAudience; label: string }[] = [
  { key: "registered", label: "Registered students" },
  { key: "eligible", label: "All eligible students" },
  { key: "unregistered", label: "Eligible but not registered" },
];

/** Reach for a drive audience (prototype nDriveCount). */
export function driveAudienceCount(drive: MockDrive | undefined, aud: DriveAudience): number {
  if (!drive) return 0;
  if (aud === "registered") return drive.registered;
  if (aud === "eligible") return drive.eligibleCount;
  return Math.max(0, (drive.eligibleCount || 0) - (drive.registered || 0));
}

/** College -> course label (prototype courseOf). Each institute maps to one course. */
export const courseOf = (college: string): string =>
  college === "Engineering"
    ? "B.Tech"
    : college === "Commerce"
      ? "B.Com"
      : college === "Science"
        ? "B.Sc"
        : college;

/** "N student" / "N students". */
export const studentsLabel = (n: number): string => `${n} ${n === 1 ? "student" : "students"}`;
