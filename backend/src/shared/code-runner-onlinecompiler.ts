/**
 * onlinecompiler.io adapter (https://onlinecompiler.io/docs) — the HOSTED runner behind `getCodeRunner()`
 * when `PR_CODE_RUNNER_KIND=onlinecompiler`. No infrastructure: an API key (`PR_CODE_RUNNER_KEY`, sent raw in
 * the `Authorization` header) and HTTPS. Free plan (commercial use allowed): 100,000 runs/month, 30 requests
 * per minute per ACCOUNT, 2 runs at once, 8 tests per judged request — so everything that can be batched is:
 *  - `runTests`  → `POST /api/run-tests/`     one request per (chunk of) test set; each test bills as one run.
 *  - `runCode`   → `POST /api/run-code-sync/` single run (custom stdin, staff "run reference", SQL expected output).
 * A 429 (busy / plan limit) is retried twice with backoff, then surfaces as `CodeRunnerUnavailableError` so
 * grading degrades to `review_pending` and the TPO can "Re-run grading".
 *
 * ⚠ Compiler ids carry versions (`python-3.14`, `gcc-15`, …) and roll over time; override with
 * `PR_CODE_RUNNER_COMPILERS='{"python":"python-3.15"}'` rather than editing code.
 */
import { logger } from '../config/logger';
import {
  CodeRunnerUnavailableError,
  CODE_LANGUAGE_IDS,
  isCompiledLanguage,
  type CodeLanguageId,
  type CodeRunner,
  type RunRequest,
  type RunResult,
  type TestCaseOutcome,
  type TestRunRequest,
  type TestRunResult,
} from './code-runner';

/** Catalog id → onlinecompiler.io compiler id (docs/compilers, 2026-10). */
const DEFAULT_COMPILERS: Record<CodeLanguageId, string> = {
  python: 'python-3.14',
  cpp: 'g++-15',
  c: 'gcc-15',
  java: 'openjdk-25', // file is named after the public class → `Main`
  javascript: 'nodejs-24',
  csharp: 'dotnet-csharp-10',
  go: 'go-1.26',
  sql: 'sqlite-3',
};

/** Hard platform ceilings (docs/limits). */
const MAX_TIME_LIMIT_SEC = 30;
const OUTPUT_CAP = 64 * 1024;
const RETRY_DELAYS_MS = [1_500, 3_000];

interface RunCodeSyncResponse {
  output?: string;
  error?: string;
  status?: 'success' | 'error';
  exit_code?: number | null;
  signal?: number | null;
  truncated?: boolean;
  time?: number | null; // run-command wall time, seconds
  total?: number | null; // incl. compilation, seconds
  memory?: number | null; // KB
}

type Verdict =
  | 'accepted'
  | 'wrong_answer'
  | 'compilation_error'
  | 'runtime_error'
  | 'time_limit_exceeded'
  | 'memory_limit_exceeded'
  | 'output_limit_exceeded'
  | 'internal_error'
  | 'skipped';

interface RunTestsResponse {
  verdict?: Verdict | 'incomplete';
  score?: number;
  passed?: number;
  total?: number;
  compile_error?: string | null;
  tests?: {
    verdict: Verdict;
    hidden: boolean;
    time?: number | null;
    memory?: number | null;
    exit_code?: number | null;
    signal?: number | null;
    output?: string;
    error?: string;
    truncated?: boolean;
  }[];
}

const cap = (s: string | undefined) => (s ?? '').slice(0, OUTPUT_CAP);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export interface OnlineCompilerOptions {
  baseUrl: string;
  apiKey: string;
  timeoutMs: number;
  /** Max tests per `run-tests` request (plan limit; Free = 8). */
  batch: number;
  /** JSON object of catalog id → compiler id overrides (may be empty). */
  compilerOverrides?: string;
}

export class OnlineCompilerRunner implements CodeRunner {
  static readonly DEFAULT_URL = 'https://api.onlinecompiler.io';
  readonly kind = 'onlinecompiler';
  private readonly compilers: Record<CodeLanguageId, string>;
  private readonly batch: number;
  private reachableAt = 0;
  private reachable = false;

  constructor(private readonly opts: OnlineCompilerOptions) {
    this.compilers = { ...DEFAULT_COMPILERS };
    if (opts.compilerOverrides?.trim()) {
      try {
        const o = JSON.parse(opts.compilerOverrides) as Record<string, unknown>;
        for (const id of CODE_LANGUAGE_IDS) if (typeof o[id] === 'string' && o[id]) this.compilers[id] = o[id] as string;
      } catch {
        logger.warn('PR_CODE_RUNNER_COMPILERS is not valid JSON — using the built-in compiler ids');
      }
    }
    this.batch = Math.max(1, Math.min(80, opts.batch || 8));
  }

  private async post<T>(path: string, body: unknown, timeoutMs: number): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      let res: Response;
      try {
        res = await fetch(`${this.opts.baseUrl}${path}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: this.opts.apiKey },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch (err) {
        logger.warn({ err, path }, 'onlinecompiler request failed');
        throw new CodeRunnerUnavailableError('Code runner is not reachable');
      }
      const json = (await res.json().catch(() => null)) as (T & { message?: string; error?: string }) | null;
      if (res.ok && json) return json;
      const msg = json?.message ?? json?.error ?? `HTTP ${res.status}`;
      if (res.status === 429 && attempt < RETRY_DELAYS_MS.length) {
        await sleep(RETRY_DELAYS_MS[attempt]);
        continue;
      }
      if (res.status === 429) throw new CodeRunnerUnavailableError('Code runner is busy (rate limit) — try again in a minute');
      if (res.status === 401 || res.status === 403) throw new CodeRunnerUnavailableError('Code runner rejected the API key');
      // 400 = a request it refuses (bad compiler id, payload too large) — unavailable from the grader's view.
      throw new CodeRunnerUnavailableError(`Code runner error: ${msg}`);
    }
  }

  /** The service is up (public `runtimes` endpoint, no key); cached 5 minutes. */
  async listLanguages(): Promise<CodeLanguageId[]> {
    if (Date.now() - this.reachableAt > 5 * 60_000) {
      try {
        const res = await fetch(`${this.opts.baseUrl}/api/v2/piston/runtimes`, { signal: AbortSignal.timeout(this.opts.timeoutMs) });
        this.reachable = res.ok;
      } catch {
        this.reachable = false;
      }
      this.reachableAt = Date.now();
    }
    if (!this.reachable) throw new CodeRunnerUnavailableError('Code runner is not reachable');
    return [...CODE_LANGUAGE_IDS];
  }

  private timeLimitSec(limits: RunRequest['limits']) {
    const sec = (limits?.timeMs ?? 3_000) / 1000;
    return Math.max(0.5, Math.min(MAX_TIME_LIMIT_SEC, sec));
  }

  async runCode(req: RunRequest): Promise<RunResult> {
    const started = Date.now();
    const r = await this.post<RunCodeSyncResponse>(
      '/api/run-code-sync/',
      { compiler: this.compilers[req.language], code: req.source, input: req.stdin ?? '', time_limit: this.timeLimitSec(req.limits) },
      Math.max(this.opts.timeoutMs, 45_000),
    );
    const exitCode = typeof r.exit_code === 'number' ? r.exit_code : null;
    const timedOut = exitCode === 124 || r.signal === 9 || exitCode === 137;
    // No separate compile stage in the response: a failed compile shows as status=error with no run wall time.
    const compileError =
      isCompiledLanguage(req.language) && r.status === 'error' && !timedOut && !r.output && (r.time === null || r.time === undefined || r.time === 0)
        ? cap(r.error) || 'Compilation failed'
        : null;
    return {
      stdout: cap(r.output),
      stderr: cap(r.error),
      exitCode,
      timedOut,
      compileError,
      timeMs: typeof r.total === 'number' ? Math.round(r.total * 1000) : Date.now() - started,
    };
  }

  /** `POST /api/run-tests/` in chunks of `batch`; pass/fail comes from the judge's verdict. */
  async runTests(req: TestRunRequest): Promise<TestRunResult> {
    const outcomes: TestCaseOutcome[] = [];
    let compileError: string | null = null;
    for (let from = 0; from < req.tests.length; from += this.batch) {
      const chunk = req.tests.slice(from, from + this.batch);
      if (compileError || (req.deadline !== undefined && Date.now() > req.deadline)) {
        for (const _ of chunk) outcomes.push({ passed: false, skipped: !compileError, timedOut: false, exitCode: null, timeMs: 0, stdout: '', stderr: '' });
        continue;
      }
      const r = await this.post<RunTestsResponse>(
        '/api/run-tests/',
        {
          compiler: this.compilers[req.language],
          code: req.source,
          tests: chunk.map((t) => ({ input: t.input, expected_output: t.expected_output, hidden: t.hidden, weight: t.weight })),
          time_limit: this.timeLimitSec(req.limits),
          checker: req.orderInsensitive ? 'rows' : 'trim',
          scoring: 'weighted',
          stop_on_failure: false,
        },
        Math.max(this.opts.timeoutMs, 75_000), // the judge's own budget is 60 s per request
      );
      if (r.compile_error) compileError = cap(r.compile_error);
      const rows = r.tests ?? [];
      chunk.forEach((_, i) => {
        const t = rows[i];
        if (!t) {
          outcomes.push({ passed: false, skipped: true, timedOut: false, exitCode: null, timeMs: 0, stdout: '', stderr: '' });
          return;
        }
        outcomes.push({
          passed: t.verdict === 'accepted',
          skipped: t.verdict === 'skipped',
          timedOut: t.verdict === 'time_limit_exceeded' || t.verdict === 'memory_limit_exceeded' || t.verdict === 'output_limit_exceeded',
          exitCode: typeof t.exit_code === 'number' ? t.exit_code : t.verdict === 'accepted' || t.verdict === 'wrong_answer' ? 0 : null,
          timeMs: typeof t.time === 'number' ? Math.round(t.time * 1000) : 0,
          stdout: cap(t.output),
          stderr: cap(t.error),
        });
      });
    }
    return { compileError, tests: outcomes };
  }
}
