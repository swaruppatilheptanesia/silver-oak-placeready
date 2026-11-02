/**
 * Coding / SQL question configuration — SR 17.
 *
 * Stored on `PrQuestion.correct` (bank questions) and flattened into `PrAssessmentQuestion.config`
 * (paper questions). Validated by the question-bank and assessment Zod schemas through
 * `codeConfigIssues`, and normalised for grading / the student view through `normalizeCodingConfig`
 * / `normalizeSqlConfig`, which also upgrade the legacy `{ lang, starter, tests: <count> }` shape (no
 * test cases → the answer can only be reviewed manually).
 */
import { z } from 'zod';
import { CODE_LANGUAGE_IDS, PROGRAM_LANGUAGE_IDS, isCodeLanguage, type CodeLanguageId } from './code-runner';

export const testCaseSchema = z.object({
  input: z.string().max(16_000).optional().default(''),
  expected_output: z.string().max(16_000),
  hidden: z.boolean().optional().default(false),
  marks_weight: z.number().int().min(1).max(100).optional().default(1),
});

export const codingConfigSchema = z.object({
  languages: z.array(z.enum(PROGRAM_LANGUAGE_IDS)).min(1).max(PROGRAM_LANGUAGE_IDS.length),
  starter: z.union([z.string().max(20_000), z.record(z.string(), z.string().max(20_000))]).optional().default({}),
  test_cases: z.array(testCaseSchema).min(1).max(50),
  time_limit_sec: z.number().int().min(1).max(10).optional().default(2),
  memory_mb: z.number().int().min(64).max(512).optional().default(256),
});

export const sqlConfigSchema = z
  .object({
    schema_sql: z.string().max(64_000),
    reference_query: z.string().max(16_000).optional().nullable(),
    expected_output: z.string().max(64_000).optional().nullable(),
    show_expected: z.boolean().optional().default(false),
    order_insensitive: z.boolean().optional().default(true),
  })
  .refine((c) => !!c.reference_query?.trim() || typeof c.expected_output === 'string', {
    message: 'Provide a reference query or the expected output',
  });

export type TestCase = z.infer<typeof testCaseSchema>;
export interface CodingConfig {
  languages: CodeLanguageId[];
  starter: Record<string, string>;
  test_cases: TestCase[];
  time_limit_sec: number;
  memory_mb: number;
}
export interface SqlConfig {
  schema_sql: string;
  reference_query: string | null;
  expected_output: string | null;
  show_expected: boolean;
  order_insensitive: boolean;
}

/** Catalog families that run through the code runner. */
export const CODE_FAMILIES = new Set(['code', 'sql']);

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** New-shape detection: a coding config with the SR 17 fields (anything else is treated as legacy). */
export const isNewCodingConfig = (raw: unknown) => isObj(raw) && (Array.isArray(raw.languages) || Array.isArray(raw.test_cases));
export const isNewSqlConfig = (raw: unknown) => isObj(raw) && typeof raw.schema_sql === 'string';

/**
 * Validation messages for a question's code config (empty = valid). Legacy shapes pass untouched so
 * old banks keep working; anything carrying the new fields must be complete.
 */
export function codeConfigIssues(family: string, raw: unknown): string[] {
  if (family === 'code' && isNewCodingConfig(raw)) {
    const r = codingConfigSchema.safeParse(raw);
    return r.success ? [] : r.error.issues.map((i) => `${i.path.join('.') || 'config'}: ${i.message}`);
  }
  if (family === 'sql' && isNewSqlConfig(raw)) {
    const r = sqlConfigSchema.safeParse(raw);
    return r.success ? [] : r.error.issues.map((i) => `${i.path.join('.') || 'config'}: ${i.message}`);
  }
  return [];
}

/** Legacy console language labels → catalog ids. */
const LEGACY_LANG: Record<string, CodeLanguageId> = {
  python: 'python',
  python3: 'python',
  'c++': 'cpp',
  cpp: 'cpp',
  c: 'c',
  java: 'java',
  javascript: 'javascript',
  js: 'javascript',
  'c#': 'csharp',
  csharp: 'csharp',
  go: 'go',
  golang: 'go',
};

/** Normalise any stored coding config (new or legacy) into the full shape used by grading and the player. */
export function normalizeCodingConfig(raw: unknown): CodingConfig {
  const r = isObj(raw) ? raw : {};
  if (isNewCodingConfig(r)) {
    const parsed = codingConfigSchema.safeParse(r);
    if (parsed.success) {
      const starter = typeof parsed.data.starter === 'string' ? { [parsed.data.languages[0]]: parsed.data.starter } : parsed.data.starter;
      return { ...parsed.data, starter };
    }
  }
  const legacyLang = typeof r.lang === 'string' ? LEGACY_LANG[r.lang.trim().toLowerCase()] : undefined;
  const languages: CodeLanguageId[] = legacyLang ? [legacyLang] : [...PROGRAM_LANGUAGE_IDS];
  const starterText = typeof r.starter === 'string' ? r.starter : '';
  return {
    languages,
    starter: starterText ? { [languages[0]]: starterText } : {},
    test_cases: [],
    time_limit_sec: 2,
    memory_mb: 256,
  };
}

export function normalizeSqlConfig(raw: unknown): SqlConfig {
  const r = isObj(raw) ? raw : {};
  if (isNewSqlConfig(r)) {
    const parsed = sqlConfigSchema.safeParse(r);
    if (parsed.success) {
      return {
        schema_sql: parsed.data.schema_sql,
        reference_query: parsed.data.reference_query ?? null,
        expected_output: parsed.data.expected_output ?? null,
        show_expected: parsed.data.show_expected,
        order_insensitive: parsed.data.order_insensitive,
      };
    }
  }
  // Legacy SQL rows stored only a "starter / expected query" text — no schema, so nothing can run.
  return {
    schema_sql: '',
    reference_query: typeof r.starter === 'string' && r.starter.trim() ? r.starter : null,
    expected_output: null,
    show_expected: false,
    order_insensitive: true,
  };
}

/** True when the config carries everything needed to auto-grade. */
export function codingConfigGradable(cfg: CodingConfig): boolean {
  return cfg.test_cases.length > 0 && cfg.languages.every(isCodeLanguage);
}
export function sqlConfigGradable(cfg: SqlConfig): boolean {
  return cfg.schema_sql.trim() !== '' && typeof cfg.expected_output === 'string';
}

/** The ids a student may pick for a question (SQL questions always run as `sql`). */
export function allowedLanguages(family: string, config: unknown): CodeLanguageId[] {
  if (family === 'sql') return ['sql'];
  return normalizeCodingConfig(config).languages;
}

export { CODE_LANGUAGE_IDS };
