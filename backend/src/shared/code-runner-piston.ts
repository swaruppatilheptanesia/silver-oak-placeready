/**
 * Piston adapter (https://github.com/engineer-man/piston) — the self-hosted multi-language runner behind
 * `getCodeRunner()`. One `POST /api/v2/execute` per run (Piston compiles every time; there is no compile
 * cache). Runtime versions are resolved once from `GET /api/v2/runtimes` so the exact installed version
 * is pinned per process.
 */
import { logger } from '../config/logger';
import {
  CodeRunnerUnavailableError,
  languageFile,
  type CodeLanguageId,
  type CodeRunner,
  type RunRequest,
  type RunResult,
} from './code-runner';

/** Catalog id → Piston language names to look for (first installed wins). */
const PISTON_NAMES: Record<CodeLanguageId, string[]> = {
  python: ['python'],
  cpp: ['c++'],
  c: ['c'],
  java: ['java'],
  javascript: ['javascript'],
  csharp: ['csharp.net', 'csharp'],
  go: ['go'],
  sql: ['sqlite3'],
};

interface PistonRuntime {
  language: string;
  version: string;
  aliases?: string[];
}

interface PistonStage {
  stdout?: string;
  stderr?: string;
  output?: string;
  code?: number | null;
  signal?: string | null;
  status?: string | null;
  message?: string | null;
}

interface PistonExecuteResponse {
  run?: PistonStage;
  compile?: PistonStage;
  message?: string;
}

const OUTPUT_CAP = 64 * 1024;
const cap = (s: string | undefined) => (s ?? '').slice(0, OUTPUT_CAP);

export class PistonRunner implements CodeRunner {
  readonly kind = 'piston';
  private runtimes: Map<CodeLanguageId, PistonRuntime> | null = null;
  private runtimesAt = 0;

  constructor(
    private readonly baseUrl: string,
    private readonly timeoutMs: number,
  ) {}

  private async fetchJson<T>(path: string, init?: RequestInit): Promise<T> {
    let res: Response;
    try {
      res = await fetch(`${this.baseUrl}${path}`, { ...init, signal: AbortSignal.timeout(this.timeoutMs) });
    } catch (err) {
      logger.warn({ err, path }, 'Code runner request failed');
      throw new CodeRunnerUnavailableError('Code runner is not reachable');
    }
    const body = (await res.json().catch(() => null)) as T | { message?: string } | null;
    if (!res.ok) {
      const msg = (body as { message?: string } | null)?.message ?? `HTTP ${res.status}`;
      // 4xx = a request Piston rejects (unknown runtime, bad body) — still "unavailable" from the grader's view.
      throw new CodeRunnerUnavailableError(`Code runner error: ${msg}`);
    }
    return body as T;
  }

  /** Installed runtimes mapped onto the catalog (cached 5 minutes so a newly installed package shows up). */
  private async loadRuntimes(): Promise<Map<CodeLanguageId, PistonRuntime>> {
    if (this.runtimes && Date.now() - this.runtimesAt < 5 * 60_000) return this.runtimes;
    const list = await this.fetchJson<PistonRuntime[]>('/api/v2/runtimes');
    const map = new Map<CodeLanguageId, PistonRuntime>();
    for (const [id, names] of Object.entries(PISTON_NAMES) as [CodeLanguageId, string[]][]) {
      for (const name of names) {
        const rt = list.find((r) => r.language === name || r.aliases?.includes(name));
        if (rt) {
          map.set(id, rt);
          break;
        }
      }
    }
    this.runtimes = map;
    this.runtimesAt = Date.now();
    return map;
  }

  async listLanguages(): Promise<CodeLanguageId[]> {
    return [...(await this.loadRuntimes()).keys()];
  }

  async runCode(req: RunRequest): Promise<RunResult> {
    const rt = (await this.loadRuntimes()).get(req.language);
    if (!rt) throw new CodeRunnerUnavailableError(`Language "${req.language}" is not installed on the code runner`);
    const limits = req.limits ?? {};
    const started = Date.now();
    const res = await this.fetchJson<PistonExecuteResponse>('/api/v2/execute', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        language: rt.language,
        version: rt.version,
        files: [{ name: languageFile(req.language), content: req.source }],
        stdin: req.stdin ?? '',
        compile_timeout: limits.compileTimeMs ?? 20_000,
        run_timeout: limits.timeMs ?? 3_000,
        ...(limits.memoryMb ? { run_memory_limit: limits.memoryMb * 1024 * 1024 } : {}),
      }),
    });
    const timeMs = Date.now() - started;
    const compile = res.compile;
    if (compile && typeof compile.code === 'number' && compile.code !== 0) {
      return {
        stdout: '',
        stderr: cap(compile.stderr),
        exitCode: compile.code,
        timedOut: false,
        compileError: cap(compile.output || compile.stderr || compile.stdout) || 'Compilation failed',
        timeMs,
      };
    }
    const run = res.run ?? {};
    const timedOut = run.signal === 'SIGKILL' || run.status === 'TO' || run.status === 'OL' || run.status === 'EL';
    return {
      stdout: cap(run.stdout),
      stderr: cap(run.stderr),
      exitCode: typeof run.code === 'number' ? run.code : null,
      timedOut,
      compileError: null,
      timeMs,
    };
  }
}
