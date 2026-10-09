/**
 * Standard PlaceReady Test Types seeded for every tenant (per the requirements PDF §3).
 * Seeded lazily by `ensureTenantPlaceReadySeeded` and in prisma/seed.ts. TPO staff can add
 * custom types on top; standard ones carry is_standard=true. AI types set is_ai=true but their
 * AI evaluation is wired in a later phase.
 */
export interface StandardTestTypeSeed {
  name: string;
  label: string;
  is_ai?: boolean;
  /** Module evaluation mode this test type maps to in a drive: auto-graded | AI | manual (e.g. GD). */
  evaluation?: 'auto' | 'ai' | 'manual';
}

export const STANDARD_TEST_TYPES: StandardTestTypeSeed[] = [
  { name: 'Aptitude', label: 'Aptitude Test', evaluation: 'auto' },
  { name: 'Technical', label: 'Technical Test', evaluation: 'auto' },
  { name: 'English Proficiency', label: 'English Proficiency Test', evaluation: 'auto' },
  { name: 'Psychometric', label: 'Psychometric Test', evaluation: 'auto' },
  { name: 'Group Discussion', label: 'Group Discussion', evaluation: 'manual' },
  { name: 'AI HR Interview', label: 'AI HR Interview', is_ai: true, evaluation: 'ai' },
  { name: 'AI Communication', label: 'AI Communication', is_ai: true, evaluation: 'ai' },
];

/** Bump when STANDARD_TEST_TYPES changes so the lazy ensure re-runs for already-seeded tenants. */
export const PLACEREADY_SEED_VERSION = 1;
