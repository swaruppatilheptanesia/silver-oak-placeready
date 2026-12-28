/**
 * Backfill PlaceReady students' SPI / CPI / CGPA (pr_students.current_semester_*) and their 10th / 12th-or-diploma
 * boards + passing years (board10 / passing_year10 / board12_or_diploma / passing_year12_or_diploma) from the ERP/CRM.
 *
 * Boards/years: the CRM used to send one placeholder for most students ("DIPLOMA/LJ UNI", 2020/2023); the LIVE CRM
 * is fixed, so every student's board/year fields are compared and re-synced (CRM is the source of truth). Run it on
 * the server whose .env points at the LIVE CRM.
 *
 * The CRM renamed its score fields (currentSemesterSPI/CPI/CGPA → spi/cpi/cgpa) and signup only read the
 * old names, so every student's scores stayed null — readiness and the student profile then show no CGPA.
 * Signup is fixed (crm-client `crmScores`); this script repairs existing students by re-fetching each one's
 * CRM detail by enrollment number. Best-effort per student.
 *
 * Usage (from placeready/backend/):
 *   npx tsx scripts/backfill-student-scores-from-crm.ts               # dry-run: report what would change
 *   npx tsx scripts/backfill-student-scores-from-crm.ts --apply       # write students with no CGPA/CPI
 *   npx tsx scripts/backfill-student-scores-from-crm.ts --apply --all # refresh every student
 */

import { prisma } from '../src/config/database';
import { cleanString, crmScores, fetchStudentFromCrm, parseInteger } from '../src/shared/utils/crm-client';

const APPLY = process.argv.includes('--apply');
const ALL = process.argv.includes('--all');

async function main() {
  console.log(`Backfill SPI/CPI/CGPA from CRM — ${APPLY ? 'APPLY (writing)' : 'DRY-RUN (no writes)'}${ALL ? ' [refresh all]' : ''}`);

  const students = await prisma.student.findMany({
    where: { enrollment_number: { not: '' } },
    select: {
      id: true,
      enrollment_number: true,
      full_name: true,
      current_semester_spi: true,
      current_semester_cpi: true,
      current_semester_cgpa: true,
      board10: true,
      passing_year10: true,
      board12_or_diploma: true,
      passing_year12_or_diploma: true,
    },
    orderBy: { enrollment_number: 'asc' },
  });
  // Scores: only students missing them (or --all). Boards/years: every student.
  const wantsScores = (s: (typeof students)[number]) => ALL || (!s.current_semester_cgpa && !s.current_semester_cpi);
  console.log(`Students: ${students.length} · score candidates: ${students.filter(wantsScores).length}`);

  let updated = 0;
  let noScore = 0;
  let failed = 0;
  let unchanged = 0;
  const boardSets = new Map<string, number>();

  for (const s of students) {
    let crm: Awaited<ReturnType<typeof fetchStudentFromCrm>>;
    try {
      crm = await fetchStudentFromCrm(s.enrollment_number);
    } catch (err) {
      failed += 1;
      console.log(`  ! ${s.enrollment_number} (${s.full_name}) — CRM lookup failed: ${(err as Error).message}`);
      continue;
    }
    const data: Record<string, string | number | null> = {};
    const diff: string[] = [];

    const scores = crmScores(crm);
    if (wantsScores(s)) {
      if (scores.cgpa === null && scores.cpi === null && scores.spi === null) {
        noScore += 1;
      } else if (s.current_semester_spi !== scores.spi || s.current_semester_cpi !== scores.cpi || s.current_semester_cgpa !== scores.cgpa) {
        Object.assign(data, { current_semester_spi: scores.spi, current_semester_cpi: scores.cpi, current_semester_cgpa: scores.cgpa });
        diff.push(
          `spi ${s.current_semester_spi ?? '-'}→${scores.spi ?? '-'} · cpi ${s.current_semester_cpi ?? '-'}→${scores.cpi ?? '-'} · ` +
            `cgpa ${s.current_semester_cgpa ?? '-'}→${scores.cgpa ?? '-'}`,
        );
      }
    }

    const boards = {
      board10: cleanString(crm.board10),
      passing_year10: parseInteger(crm.passingYear10),
      board12_or_diploma: cleanString(crm.board12OrDiploma),
      passing_year12_or_diploma: parseInteger(crm.passingYear12OrDiploma),
    };
    if (boards.board10 || boards.board12_or_diploma) {
      const key = [boards.board10, boards.passing_year10, boards.board12_or_diploma, boards.passing_year12_or_diploma].join(' / ');
      boardSets.set(key, (boardSets.get(key) ?? 0) + 1);
    }
    for (const [k, v] of Object.entries(boards) as [keyof typeof boards, string | number | null][]) {
      if ((s[k] ?? null) !== v) {
        data[k] = v;
        diff.push(`${k} ${s[k] ?? '-'}→${v ?? '-'}`);
      }
    }

    if (!diff.length) {
      unchanged += 1;
      continue;
    }
    console.log(`  + ${s.enrollment_number} (${s.full_name}) — ${diff.join(' · ')}`);
    updated += 1;
    if (APPLY) await prisma.student.update({ where: { id: s.id }, data });
  }

  console.log(`\nSummary: ${updated} to update, ${unchanged} already correct, ${noScore} no CRM score, ${failed} CRM failures.`);
  // Placeholder guard: real boards/years vary per student; one identical set for a large share = staging data.
  const withBoards = [...boardSets.values()].reduce((a, b) => a + b, 0);
  const [topSet, topCount] = [...boardSets].sort((a, b) => b[1] - a[1])[0] ?? ['', 0];
  if (withBoards >= 5 && topCount / withBoards >= 0.3) {
    console.log(
      `\n⚠ WARNING: ${topCount} of ${withBoards} students share the SAME boards/years (${topSet}).` +
        `\n  This CRM still looks like placeholder data — check the CRM URL points at the LIVE CRM before --apply.`,
    );
  }
  if (!APPLY) console.log('Dry-run only. Re-run with --apply to write.');
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
