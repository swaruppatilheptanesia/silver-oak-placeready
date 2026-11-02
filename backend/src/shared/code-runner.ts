/**
 * Code runner — SR 17 (coding tests on the web).
 *
 * Runner-agnostic interface + the fixed language catalog. The concrete engine is picked by env
 * (`PR_CODE_RUNNER_KIND`): `piston` = self-hosted Piston (`code-runner-piston.ts`, needs Docker on the
 * host), `onlinecompiler` = the hosted onlinecompiler.io API (`code-runner-onlinecompiler.ts`, API key, no
 * infra — its `run-tests` endpoint judges a whole test set in ONE request, see `runTestCases`). A Judge0
 * adapter would be another sibling file. When nothing is configured the feature degrades (no runs, code
 * answers fall to manual review) — it never crashes the server.
 */
import { env } from '../config/env';
import { logger } from '../config/logger';
import { OnlineCompilerRunner } from './code-runner-onlinecompiler';
import { PistonRunner } from './code-runner-piston';

/** Languages a coding question may allow. `id` is what question configs and answer captures store. */
export const CODE_LANGUAGES = [
  { id: 'python', label: 'Python 3', file: 'main.py', compiled: false },
  { id: 'cpp', label: 'C++ (GCC)', file: 'main.cpp', compiled: true },
  { id: 'c', label: 'C (GCC)', file: 'main.c', compiled: true },
  { id: 'java', label: 'Java', file: 'Main.java', compiled: true }, // the public class must be `Main`
  { id: 'javascript', label: 'JavaScript (Node.js)', file: 'main.js', compiled: false },
  { id: 'csharp', label: 'C# (.NET)', file: 'Main.cs', compiled: true },
  { id: 'go', label: 'Go', file: 'main.go', compiled: true },
  { id: 'sql', label: 'SQL (SQLite)', file: 'query.sql', compiled: false },
] as const;

export type CodeLanguageId = (typeof CODE_LANGUAGES)[number]['id'];
export const CODE_LANGUAGE_IDS = CODE_LANGUAGES.map((l) => l.id) as [CodeLanguageId, ...CodeLanguageId[]];
/** Languages for `coding` questions (everything except SQL, which is its own question type). */
export const PROGRAM_LANGUAGE_IDS = CODE_LANGUAGE_IDS.filter((id) => id !== 'sql') as [CodeLanguageId, ...CodeLanguageId[]];

const byId = new Map<string, (typeof CODE_LANGUAGES)[number]>(CODE_LANGUAGES.map((l) => [l.id, l]));
export const isCodeLanguage = (id: unknown): id is CodeLanguageId => typeof id === 'string' && byId.has(id);
export const languageLabel = (id: string) => byId.get(id)?.label ?? id;
export const languageFile = (id: string) => byId.get(id)?.file ?? 'main.txt';
export const isCompiledLanguage = (id: string) => byId.get(id)?.compiled ?? false;

export interface RunLimits {
  /** Wall-clock limit for the run step (ms). */
  timeMs?: number;
  memoryMb?: number;
  compileTimeMs?: number;
}

export interface RunRequest {
  language: CodeLanguageId;
  source: string;
  stdin?: string;
  limits?: RunLimits;
}

export interface RunResult {
  stdout: string;
  stderr: string;
  exitCode: number | null;
  /** Killed by the time (or memory) limit. */
  timedOut: boolean;
  /** Compiler output when compilation failed (null = compiled / interpreted). */
  compileError: string | null;
  timeMs: number;
}

/** One test case of a judged run (visible or hidden). */
export interface TestCaseSpec {
  input: string;
  expected_output: string;
  hidden: boolean;
  weight: number;
}

export interface TestRunRequest {
  language: CodeLanguageId;
  source: string;
  tests: TestCaseSpec[];
  limits?: RunLimits;
  /** Compare output as an unordered set of lines (SQL `order_insensitive`). */
  orderInsensitive?: boolean;
  /** Epoch ms; tests not started by then are returned `skipped` (grading budget). */
  deadline?: number;
}

export interface TestCaseOutcome {
  passed: boolean;
  /** Not run (budget spent / earlier compile error). */
  skipped: boolean;
  timedOut: boolean;
  exitCode: number | null;
  timeMs: number;
  /** Empty for hidden tests on runners that withhold their output. */
  stdout: string;
  stderr: string;
}

export interface TestRunResult {
  compileError: string | null;
  tests: TestCaseOutcome[];
}

export interface CodeRunner {
  readonly kind: string;
  runCode(req: RunRequest): Promise<RunResult>;
  /**
   * Judge a whole test set in as few requests as the runner allows (hosted judges bill + rate-limit per
   * request). Optional — `runTestCases` falls back to one `runCode` per test.
   */
  runTests?(req: TestRunRequest): Promise<TestRunResult>;
  /** Catalog ids this runner can actually execute right now. */
  listLanguages(): Promise<CodeLanguageId[]>;
}

/** The runner is configured but can't be reached / errored — callers degrade (review, 503). */
export class CodeRunnerUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CodeRunnerUnavailableError';
  }
}

let runner: CodeRunner | null | undefined; // undefined = not resolved yet

/**
 * The configured runner, or null when nothing is configured: `onlinecompiler` needs `PR_CODE_RUNNER_KEY`
 * (URL optional), every other kind needs `PR_CODE_RUNNER_URL`.
 */
export function getCodeRunner(): CodeRunner | null {
  if (runner !== undefined) return runner;
  const url = env.codeRunnerUrl.trim().replace(/\/+$/, '');
  const kind = env.codeRunnerKind.trim().toLowerCase();
  if (kind === 'onlinecompiler') {
    const key = env.codeRunnerKey.trim();
    if (!key) {
      logger.warn('PR_CODE_RUNNER_KIND=onlinecompiler but PR_CODE_RUNNER_KEY is empty — code runner disabled');
      runner = null;
      return runner;
    }
    runner = new OnlineCompilerRunner({
      baseUrl: url || OnlineCompilerRunner.DEFAULT_URL,
      apiKey: key,
      timeoutMs: env.codeRunnerTimeoutMs,
      batch: env.codeRunnerBatch,
      compilerOverrides: env.codeRunnerCompilers,
    });
    return runner;
  }
  if (!url) {
    runner = null;
    return runner;
  }
  // Piston (the default); an unknown kind falls back to it rather than silently disabling the feature.
  runner = new PistonRunner(url, env.codeRunnerTimeoutMs);
  return runner;
}

/** Test hook. */
export function setCodeRunnerForTests(r: CodeRunner | null | undefined) {
  runner = r;
}

// ---------------------------------------------------------------------------
// Output comparison
// ---------------------------------------------------------------------------

/** Per-line trailing whitespace dropped, CRLF → LF, trailing blank lines dropped. */
export function normalizeOutput(s: string): string {
  return s
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/g, ''))
    .join('\n')
    .replace(/\n+$/g, '');
}

/** Whether a program's output matches the expected output (optionally ignoring line order, for SQL). */
export function outputsMatch(actual: string, expected: string, opts: { orderInsensitive?: boolean } = {}): boolean {
  const a = normalizeOutput(actual);
  const e = normalizeOutput(expected);
  if (!opts.orderInsensitive) return a === e;
  const sortLines = (s: string) => s.split('\n').sort().join('\n');
  return sortLines(a) === sortLines(e);
}

/**
 * The SQLite script a SQL answer runs: the question's schema, then the student's query with `.dot`
 * commands stripped (they drive the sqlite3 shell itself — `.shell`, `.output`, … must never run).
 * Output is pipe-separated rows with a header line, which is also what the TPO's expected output holds.
 */
export function sqlProgram(schemaSql: string, query: string): string {
  const safeQuery = query
    .split('\n')
    .filter((line) => !line.trim().startsWith('.'))
    .join('\n');
  return `${schemaSql.trim()}\n.mode list\n.headers on\n${safeQuery.trim()}\n`;
}

/** Run `fn` over `xs` with at most `limit` in flight; results keep input order. */
export async function mapLimit<T, R>(xs: T[], limit: number, fn: (x: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(xs.length);
  let next = 0;
  const workers = Array.from({ length: Math.max(1, Math.min(limit, xs.length)) }, async () => {
    while (next < xs.length) {
      const i = next++;
      out[i] = await fn(xs[i], i);
    }
  });
  await Promise.all(workers);
  return out;
}

/** How many single runs may be in flight when a runner has no batch endpoint. */
export const CODE_RUN_CONCURRENCY = 3;

const skippedOutcome = (): TestCaseOutcome => ({ passed: false, skipped: true, timedOut: false, exitCode: null, timeMs: 0, stdout: '', stderr: '' });

/**
 * Judge `tests` with the runner. Uses the runner's batch `runTests` when it has one, else one `runCode`
 * per test: compiled languages run the first test alone so a compile error short-circuits the rest, the
 * remaining tests run `CODE_RUN_CONCURRENCY` at a time, and tests not started before `deadline` come back
 * `skipped`. Pass/fail is decided here with `outputsMatch` so both paths grade identically.
 */
export async function runTestCases(runner: CodeRunner, req: TestRunRequest): Promise<TestRunResult> {
  if (!req.tests.length) return { compileError: null, tests: [] };
  if (runner.runTests) return runner.runTests(req);

  const outcomes: TestCaseOutcome[] = new Array(req.tests.length);
  let compileError: string | null = null;
  const pastDeadline = () => req.deadline !== undefined && Date.now() > req.deadline;

  const runOne = async (i: number) => {
    if (pastDeadline()) {
      outcomes[i] = skippedOutcome();
      return;
    }
    const r = await runner.runCode({ language: req.language, source: req.source, stdin: req.tests[i].input, limits: req.limits });
    if (r.compileError) compileError = r.compileError;
    const passed = !r.compileError && !r.timedOut && r.exitCode === 0 && outputsMatch(r.stdout, req.tests[i].expected_output, { orderInsensitive: req.orderInsensitive });
    outcomes[i] = { passed, skipped: false, timedOut: r.timedOut, exitCode: r.exitCode, timeMs: r.timeMs, stdout: r.stdout, stderr: r.stderr };
  };

  let from = 0;
  if (isCompiledLanguage(req.language)) {
    await runOne(0);
    from = 1;
    if (compileError) {
      for (let i = 1; i < req.tests.length; i++) outcomes[i] = skippedOutcome();
      return { compileError, tests: outcomes };
    }
  }
  await mapLimit(req.tests.slice(from).map((_, k) => k + from), CODE_RUN_CONCURRENCY, runOne);
  return { compileError, tests: outcomes };
}

/** Head of a possibly huge program output for storage/display. */
export function headOf(s: string, max = 2000): string {
  return s.length > max ? `${s.slice(0, max)}\n… (truncated)` : s;
}
