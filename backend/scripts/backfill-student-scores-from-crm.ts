/**
 * Backfill PlaceReady students' SPI / CPI / CGPA (pr_students.current_semester_*) from the ERP/CRM.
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
import { crmScores, fetchStudentFromCrm } from '../src/shared/utils/crm-client';

const APPLY = process.argv.includes('--apply');
const ALL = process.argv.includes('--all');

async function main() {
  console.log(`Backfill SPI/CPI/CGPA from CRM — ${APPLY ? 'APPLY (writing)' : 'DRY-RUN (no writes)'}${ALL ? ' [refresh all]' : ''}`);

  const students = await prisma.student.findMany({
    where: { enrollment_number: { not: '' } },
    select: { id: true, enrollment_number: true, full_name: true, current_semester_spi: true, current_semester_cpi: true, current_semester_cgpa: true },
    orderBy: { enrollment_number: 'asc' },
  });
  const candidates = ALL ? students : students.filter((s) => !s.current_semester_cgpa && !s.current_semester_cpi);
  console.log(`Students: ${students.length} · candidates: ${candidates.length}`);

  let updated = 0;
  let noScore = 0;
  let failed = 0;
  let unchanged = 0;

  for (const s of candidates) {
    let scores: ReturnType<typeof crmScores>;
    try {
      scores = crmScores(await fetchStudentFromCrm(s.enrollment_number));
    } catch (err) {
      failed += 1;
      console.log(`  ! ${s.enrollment_number} (${s.full_name}) — CRM lookup failed: ${(err as Error).message}`);
      continue;
    }
    if (scores.cgpa === null && scores.cpi === null && scores.spi === null) {
      noScore += 1;
      console.log(`  · ${s.enrollment_number} (${s.full_name}) — no scores published in CRM`);
      continue;
    }
    if (s.current_semester_spi === scores.spi && s.current_semester_cpi === scores.cpi && s.current_semester_cgpa === scores.cgpa) {
      unchanged += 1;
      continue;
    }
    console.log(
      `  + ${s.enrollment_number} (${s.full_name}) — spi ${s.current_semester_spi ?? '-'}→${scores.spi ?? '-'} · ` +
        `cpi ${s.current_semester_cpi ?? '-'}→${scores.cpi ?? '-'} · cgpa ${s.current_semester_cgpa ?? '-'}→${scores.cgpa ?? '-'}`,
    );
    updated += 1;
    if (APPLY) {
      await prisma.student.update({
        where: { id: s.id },
        data: { current_semester_spi: scores.spi, current_semester_cpi: scores.cpi, current_semester_cgpa: scores.cgpa },
      });
    }
  }

  console.log(`\nSummary: ${updated} to update, ${unchanged} already correct, ${noScore} no CRM score, ${failed} CRM failures.`);
  if (!APPLY) console.log('Dry-run only. Re-run with --apply to write.');
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
