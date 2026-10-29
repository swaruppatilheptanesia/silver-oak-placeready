/**
 * PlaceReady fixed Question-Type catalog (the "Question Types Library").
 *
 * This is platform reference data, identical for every tenant, so it lives as a code constant
 * (not a DB table). `PrQuestion.question_type_key` is validated against `QUESTION_TYPE_KEYS`.
 * `evaluation` decides grading: `auto` (scored by the engine), `manual` (faculty/TPO review),
 * `ai` (AI evaluation — wired in a later phase; treated as manual/pending until then).
 */

export type QuestionEvaluation = 'auto' | 'ai' | 'manual';

export interface QuestionTypeDef {
  key: string;
  name: string;
  category: string;
  family: string;
  evaluation: QuestionEvaluation;
}

export const QUESTION_TYPE_CATALOG: QuestionTypeDef[] = [
  // Objective
  { key: 'single_choice', name: 'Single Choice (MCQ)', category: 'Objective', family: 'single', evaluation: 'auto' },
  { key: 'multiple_choice', name: 'Multiple Choice', category: 'Objective', family: 'multi', evaluation: 'auto' },
  { key: 'true_false', name: 'True / False', category: 'Objective', family: 'single', evaluation: 'auto' },
  { key: 'yes_no', name: 'Yes / No', category: 'Objective', family: 'single', evaluation: 'auto' },
  { key: 'dropdown', name: 'Dropdown', category: 'Objective', family: 'single', evaluation: 'auto' },

  // Short Answer
  { key: 'short_answer', name: 'Short Answer', category: 'Short Answer', family: 'short', evaluation: 'auto' },
  { key: 'fill_blank', name: 'Fill in the Blank', category: 'Short Answer', family: 'short', evaluation: 'auto' },

  // Descriptive
  { key: 'long_answer', name: 'Long Answer', category: 'Descriptive', family: 'long', evaluation: 'manual' },
  { key: 'essay', name: 'Essay', category: 'Descriptive', family: 'long', evaluation: 'manual' },
  { key: 'case_study', name: 'Case Study', category: 'Descriptive', family: 'long', evaluation: 'manual' },

  // Match & Order
  { key: 'match', name: 'Match the Following', category: 'Match & Order', family: 'match', evaluation: 'auto' },
  { key: 'ordering', name: 'Ordering / Sequence', category: 'Match & Order', family: 'order', evaluation: 'auto' },

  // Coding & SQL
  { key: 'coding', name: 'Coding (Compiler)', category: 'Coding & SQL', family: 'code', evaluation: 'auto' },
  { key: 'sql', name: 'SQL Query', category: 'Coding & SQL', family: 'sql', evaluation: 'auto' },
  { key: 'debugging', name: 'Debugging', category: 'Coding & SQL', family: 'code', evaluation: 'auto' },
  { key: 'code_completion', name: 'Code Completion', category: 'Coding & SQL', family: 'code', evaluation: 'auto' },
  { key: 'pseudocode', name: 'Pseudocode', category: 'Coding & SQL', family: 'code', evaluation: 'manual' },

  // Aptitude & Reasoning
  { key: 'numerical', name: 'Numerical', category: 'Aptitude & Reasoning', family: 'short', evaluation: 'auto' },
  { key: 'integer', name: 'Integer Answer', category: 'Aptitude & Reasoning', family: 'short', evaluation: 'auto' },
  { key: 'data_interpretation', name: 'Data Interpretation', category: 'Aptitude & Reasoning', family: 'single', evaluation: 'auto' },
  { key: 'logical', name: 'Logical Reasoning', category: 'Aptitude & Reasoning', family: 'single', evaluation: 'auto' },

  // Comprehension
  { key: 'passage', name: 'Reading Comprehension', category: 'Comprehension', family: 'passage', evaluation: 'auto' },

  // Rating & Survey (psychometric)
  { key: 'likert', name: 'Likert / Rating', category: 'Rating & Survey', family: 'rating', evaluation: 'auto' },

  // Media & Upload
  { key: 'file_upload', name: 'File Upload', category: 'Media & Upload', family: 'upload', evaluation: 'manual' },
  { key: 'image_upload', name: 'Image Upload', category: 'Media & Upload', family: 'upload', evaluation: 'manual' },
  { key: 'video_response', name: 'Video Response', category: 'Media & Upload', family: 'record', evaluation: 'ai' },
  { key: 'audio_response', name: 'Audio Response', category: 'Media & Upload', family: 'record', evaluation: 'ai' },
];

export const QUESTION_TYPE_KEYS: readonly string[] = QUESTION_TYPE_CATALOG.map((t) => t.key);

/** Auto-graded types that run through the code runner (SR 17) — a paper holding any of these is web-only. */
export const CODE_TYPE_KEYS: readonly string[] = QUESTION_TYPE_CATALOG.filter(
  (t) => (t.family === 'code' || t.family === 'sql') && t.evaluation === 'auto',
).map((t) => t.key);

const catalogByKey = new Map(QUESTION_TYPE_CATALOG.map((t) => [t.key, t]));

export function isValidQuestionTypeKey(key: string): boolean {
  return catalogByKey.has(key);
}

export function getQuestionType(key: string): QuestionTypeDef | undefined {
  return catalogByKey.get(key);
}

/** Difficulty labels accepted on a question (validated by Zod). */
export const QUESTION_DIFFICULTIES = ['easy', 'medium', 'hard', 'open'] as const;
export type QuestionDifficulty = (typeof QUESTION_DIFFICULTIES)[number];
