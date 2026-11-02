/**
 * Coding / SQL question config (SR 17) — mirrors backend `shared/code-config.ts` (no shared package;
 * the server is authoritative). Stored on `Question.correct` (banks) and in a paper question's `config`.
 */

export interface CodeTestCase {
  input: string;
  expected_output: string;
  hidden: boolean;
  marks_weight: number;
}

export interface CodingConfig {
  languages: string[];
  starter: Record<string, string>;
  test_cases: CodeTestCase[];
  time_limit_sec: number;
  memory_mb: number;
}

export interface SqlConfig {
  schema_sql: string;
  reference_query: string;
  expected_output: string | null;
  show_expected: boolean;
  order_insensitive: boolean;
}

/** Languages a coding question may allow (ids are what the backend / Piston runner know). */
export const CODE_LANGUAGES: { id: string; label: string }[] = [
  { id: "python", label: "Python 3" },
  { id: "cpp", label: "C++" },
  { id: "c", label: "C" },
  { id: "java", label: "Java" },
  { id: "javascript", label: "JavaScript" },
  { id: "csharp", label: "C#" },
  { id: "go", label: "Go" },
];
export const CODE_LANGUAGE_IDS = CODE_LANGUAGES.map((l) => l.id);
export const codeLanguageLabel = (id: string) => CODE_LANGUAGES.find((l) => l.id === id)?.label ?? id;

/** Legacy console labels (and ids) → ids. */
const LEGACY_LANG: Record<string, string> = {
  python: "python", python3: "python", "c++": "cpp", cpp: "cpp", c: "c", java: "java",
  javascript: "javascript", js: "javascript", "c#": "csharp", csharp: "csharp", go: "go", golang: "go",
};
export const toLanguageId = (v: string): string | null => LEGACY_LANG[v.trim().toLowerCase()] ?? null;

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

export const emptyCodingConfig = (): CodingConfig => ({
  languages: ["python"],
  starter: {},
  test_cases: [{ input: "", expected_output: "", hidden: false, marks_weight: 1 }],
  time_limit_sec: 2,
  memory_mb: 256,
});

export const emptySqlConfig = (): SqlConfig => ({
  schema_sql: "",
  reference_query: "",
  expected_output: null,
  show_expected: false,
  order_insensitive: true,
});

/** Any stored coding config (new or legacy `{lang, starter, tests}`) → the full editable shape. */
export function normalizeCodingConfig(raw: unknown): CodingConfig {
  const r = isObj(raw) ? raw : {};
  if (Array.isArray(r.languages) || Array.isArray(r.test_cases)) {
    const languages = (Array.isArray(r.languages) ? r.languages : []).map(String).filter((id) => CODE_LANGUAGE_IDS.includes(id));
    const starterRaw = r.starter;
    const starter: Record<string, string> =
      typeof starterRaw === "string" ? (starterRaw ? { [languages[0] ?? "python"]: starterRaw } : {}) : isObj(starterRaw) ? Object.fromEntries(Object.entries(starterRaw).map(([k, v]) => [k, String(v ?? "")])) : {};
    const test_cases: CodeTestCase[] = (Array.isArray(r.test_cases) ? r.test_cases : []).map((t) => {
      const o = isObj(t) ? t : {};
      return {
        input: String(o.input ?? ""),
        expected_output: String(o.expected_output ?? ""),
        hidden: o.hidden === true,
        marks_weight: typeof o.marks_weight === "number" && o.marks_weight > 0 ? o.marks_weight : 1,
      };
    });
    return {
      languages: languages.length ? languages : ["python"],
      starter,
      test_cases: test_cases.length ? test_cases : emptyCodingConfig().test_cases,
      time_limit_sec: typeof r.time_limit_sec === "number" ? r.time_limit_sec : 2,
      memory_mb: typeof r.memory_mb === "number" ? r.memory_mb : 256,
    };
  }
  const legacyLang = typeof r.lang === "string" ? toLanguageId(r.lang) : null;
  const languages = legacyLang ? [legacyLang] : ["python"];
  const starterText = typeof r.starter === "string" ? r.starter : "";
  return { ...emptyCodingConfig(), languages, starter: starterText ? { [languages[0]]: starterText } : {} };
}

export function normalizeSqlConfig(raw: unknown): SqlConfig {
  const r = isObj(raw) ? raw : {};
  if (typeof r.schema_sql === "string") {
    return {
      schema_sql: r.schema_sql,
      reference_query: typeof r.reference_query === "string" ? r.reference_query : "",
      expected_output: typeof r.expected_output === "string" ? r.expected_output : null,
      show_expected: r.show_expected === true,
      order_insensitive: r.order_insensitive !== false,
    };
  }
  // Legacy SQL rows stored only a "starter / expected query" text — treat it as the reference query.
  return { ...emptySqlConfig(), reference_query: typeof r.starter === "string" ? r.starter : "" };
}

/** Test cases that count (an all-blank row is ignored). */
export const meaningfulTestCases = (cfg: CodingConfig) => cfg.test_cases.filter((t) => t.input.trim() !== "" || t.expected_output.trim() !== "");

/** Whether a stored config can be auto-graded by the runner (legacy / incomplete → manual review). */
export function isCodeConfigComplete(family: string, raw: unknown): boolean {
  if (family === "code") {
    const r = isObj(raw) ? raw : {};
    return Array.isArray(r.test_cases) && r.test_cases.length > 0 && Array.isArray(r.languages) && r.languages.length > 0;
  }
  if (family === "sql") {
    const r = isObj(raw) ? raw : {};
    return typeof r.schema_sql === "string" && r.schema_sql.trim() !== "" && typeof r.expected_output === "string";
  }
  return true;
}

/** The `correct` payload the backend expects for a coding question (blank rows dropped, starter trimmed). */
export function codingConfigPayload(cfg: CodingConfig): Record<string, unknown> {
  const starter = Object.fromEntries(Object.entries(cfg.starter).filter(([k, v]) => cfg.languages.includes(k) && v.trim() !== ""));
  return {
    languages: cfg.languages,
    starter,
    test_cases: meaningfulTestCases(cfg).map((t) => ({ input: t.input, expected_output: t.expected_output, hidden: t.hidden, marks_weight: t.marks_weight })),
    time_limit_sec: cfg.time_limit_sec,
    memory_mb: cfg.memory_mb,
  };
}

export function sqlConfigPayload(cfg: SqlConfig): Record<string, unknown> {
  return {
    schema_sql: cfg.schema_sql,
    reference_query: cfg.reference_query.trim() || null,
    expected_output: cfg.expected_output,
    show_expected: cfg.show_expected,
    order_insensitive: cfg.order_insensitive,
  };
}
