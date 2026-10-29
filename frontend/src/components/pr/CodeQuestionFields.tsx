import { useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Eye, EyeOff, Play, Plus, Trash2 } from "lucide-react";
import { questionBankService } from "@/services/placereadyService";
import {
  CODE_LANGUAGES,
  codeLanguageLabel,
  type CodingConfig,
  type SqlConfig,
} from "@/lib/codeQuestion";
import { cn } from "@/lib/utils";

/**
 * SR 17 — authoring fields for a coding question (allowed languages, per-language starter code, test
 * cases, limits) or a SQL question (schema, reference query, expected output). Shared by the question
 * bank editor and the assessment builder. "Run reference solution" fills expected outputs through the
 * code runner so TPOs never have to type program output by hand.
 */
export function CodeQuestionFields({
  family,
  coding,
  sql,
  onCoding,
  onSql,
  referenceSolution,
  onReferenceSolution,
  compact = false,
}: {
  family: "code" | "sql";
  coding: CodingConfig;
  sql: SqlConfig;
  onCoding: (c: CodingConfig) => void;
  onSql: (s: SqlConfig) => void;
  /** The model solution (bank questions keep it in `reference_answer`). */
  referenceSolution: string;
  onReferenceSolution: (v: string) => void;
  compact?: boolean;
}) {
  const langsQ = useQuery({ queryKey: ["pr", "code-languages"], queryFn: () => questionBankService.codeLanguages(), staleTime: 60_000 });
  const runnerUp = langsQ.data?.configured === true && !langsQ.data.error;
  const available = useMemo(() => new Set((langsQ.data?.data ?? []).filter((l) => l.available).map((l) => l.id)), [langsQ.data]);

  const label = cn("text-[11.5px] font-semibold text-foreground", compact && "text-[11px]");
  const input = cn("w-full rounded-[9px] border-[1.5px] border-input bg-background px-3 py-2 text-[12.5px] text-foreground outline-none focus:border-primary", compact && "h-9 text-[12px]");
  const mono = "font-mono text-[12.5px] leading-[1.5]";
  const area = cn("w-full resize-y rounded-[9px] border-[1.5px] border-input bg-background p-2.5 text-foreground outline-none focus:border-primary", mono);

  const runnerNote = langsQ.isLoading ? null : runnerUp ? null : (
    <div className="rounded-[9px] border border-dashed border-[hsl(var(--chart-3))]/50 bg-[hsl(var(--chart-3))]/[0.07] px-3 py-2 text-[11.5px] text-foreground">
      Code runner not reachable{langsQ.data?.error ? ` (${langsQ.data.error})` : ""} — expected outputs must be typed by hand, and students' answers will wait for manual review until it is back.
    </div>
  );

  if (family === "sql") return <SqlFields sql={sql} onSql={onSql} runnerUp={runnerUp} runnerNote={runnerNote} label={label} area={area} />;

  return (
    <CodingFields
      coding={coding}
      onCoding={onCoding}
      available={available}
      runnerUp={runnerUp}
      runnerNote={runnerNote}
      referenceSolution={referenceSolution}
      onReferenceSolution={onReferenceSolution}
      label={label}
      input={input}
      area={area}
      compact={compact}
    />
  );
}

function CodingFields({
  coding, onCoding, available, runnerUp, runnerNote, referenceSolution, onReferenceSolution, label, input, area, compact,
}: {
  coding: CodingConfig; onCoding: (c: CodingConfig) => void; available: Set<string>; runnerUp: boolean; runnerNote: React.ReactNode;
  referenceSolution: string; onReferenceSolution: (v: string) => void; label: string; input: string; area: string; compact: boolean;
}) {
  const [starterLang, setStarterLang] = useState(coding.languages[0] ?? "python");
  const [refLang, setRefLang] = useState(coding.languages[0] ?? "python");
  const patch = (p: Partial<CodingConfig>) => onCoding({ ...coding, ...p });
  const setCase = (i: number, p: Partial<CodingConfig["test_cases"][number]>) =>
    patch({ test_cases: coding.test_cases.map((t, j) => (j === i ? { ...t, ...p } : t)) });
  const activeStarter = coding.languages.includes(starterLang) ? starterLang : coding.languages[0] ?? "python";
  const activeRef = coding.languages.includes(refLang) ? refLang : coding.languages[0] ?? "python";

  const toggleLang = (id: string) => {
    const has = coding.languages.includes(id);
    if (has && coding.languages.length === 1) return;
    patch({ languages: has ? coding.languages.filter((l) => l !== id) : [...coding.languages, id] });
  };

  const fill = useMutation({
    mutationFn: () =>
      questionBankService.codeRun({ language: activeRef, source: referenceSolution, tests: coding.test_cases.map((t) => ({ input: t.input })) }),
    onSuccess: (r) => {
      if (r.compile_error) {
        toast.error(`Reference solution did not compile: ${r.compile_error.slice(0, 200)}`);
        return;
      }
      const failed = r.results.filter((x) => x.timed_out || x.exit_code !== 0).length;
      patch({ test_cases: coding.test_cases.map((t, i) => ({ ...t, expected_output: (r.results[i]?.stdout ?? "").replace(/\s+$/g, "") })) });
      toast.success(failed ? `Filled ${r.results.length - failed} expected outputs — ${failed} run(s) failed, check them` : `Filled ${r.results.length} expected output${r.results.length === 1 ? "" : "s"} from the reference solution`);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <div className="flex flex-col gap-3">
      {runnerNote}
      <div>
        <div className={label}>Allowed languages <span className="font-medium text-muted-foreground">· the student picks one</span></div>
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {CODE_LANGUAGES.map((l) => {
            const on = coding.languages.includes(l.id);
            const ok = available.has(l.id);
            return (
              <button
                key={l.id}
                type="button"
                onClick={() => toggleLang(l.id)}
                title={ok ? undefined : "Not installed on the code runner"}
                className={cn(
                  "rounded-full border px-2.5 py-1 text-[11.5px] font-semibold transition-colors",
                  on ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-muted-foreground hover:bg-accent",
                  !ok && !on && "opacity-50",
                )}
              >
                {l.label}
                {!ok && <span className="ml-1 text-[10px] font-normal">(not installed)</span>}
              </button>
            );
          })}
        </div>
      </div>

      <div>
        <div className="flex flex-wrap items-center gap-2">
          <span className={label}>Starter code (optional)</span>
          {coding.languages.length > 1 && (
            <select value={activeStarter} onChange={(e) => setStarterLang(e.target.value)} className="h-7 rounded-md border border-input bg-background px-2 text-[11.5px]">
              {coding.languages.map((l) => <option key={l} value={l}>{codeLanguageLabel(l)}{coding.starter[l]?.trim() ? " ✓" : ""}</option>)}
            </select>
          )}
        </div>
        <textarea
          value={coding.starter[activeStarter] ?? ""}
          onChange={(e) => patch({ starter: { ...coding.starter, [activeStarter]: e.target.value } })}
          placeholder={activeStarter === "java" ? "public class Main {\n    public static void main(String[] args) {\n        // read from stdin, print to stdout\n    }\n}" : "# read from stdin, print to stdout"}
          className={cn(area, "mt-1.5", compact ? "min-h-[70px]" : "min-h-[90px]")}
        />
        {coding.languages.includes("java") && <div className="mt-1 text-[11px] text-muted-foreground">Java: the public class must be named <code>Main</code>.</div>}
      </div>

      <div>
        <div className="flex flex-wrap items-center gap-2">
          <span className={label}>Test cases <span className="font-medium text-muted-foreground">· program reads the input on stdin, must print exactly the expected output</span></span>
        </div>
        <div className="mt-1.5 flex flex-col gap-2">
          {coding.test_cases.map((t, i) => (
            <div key={i} className="rounded-[10px] border border-border bg-card p-2.5">
              <div className="grid grid-cols-2 gap-2">
                <label className="text-[10.5px] font-semibold uppercase tracking-wide text-muted-foreground">
                  Input
                  <textarea value={t.input} onChange={(e) => setCase(i, { input: e.target.value })} placeholder="3\n1 2 3" className={cn(area, "mt-1 min-h-[56px] text-[12px]")} />
                </label>
                <label className="text-[10.5px] font-semibold uppercase tracking-wide text-muted-foreground">
                  Expected output
                  <textarea value={t.expected_output} onChange={(e) => setCase(i, { expected_output: e.target.value })} placeholder="6" className={cn(area, "mt-1 min-h-[56px] text-[12px]")} />
                </label>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-3 text-[11.5px]">
                <button type="button" onClick={() => setCase(i, { hidden: !t.hidden })} className={cn("inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-semibold", t.hidden ? "border-secondary/40 bg-secondary/10 text-secondary" : "border-border text-muted-foreground")}>
                  {t.hidden ? <EyeOff size={12} /> : <Eye size={12} />} {t.hidden ? "Hidden — checked on submit only" : "Sample — shown to the student"}
                </button>
                <label className="inline-flex items-center gap-1.5 text-muted-foreground">
                  Weight
                  <input type="number" min={1} max={100} value={t.marks_weight} onChange={(e) => setCase(i, { marks_weight: Math.max(1, Math.min(100, +e.target.value || 1)) })} className="h-7 w-14 rounded-md border border-input bg-background px-2 text-center font-mono text-[11.5px]" />
                </label>
                <span className="font-mono text-[11px] text-muted-foreground">#{i + 1}</span>
                {coding.test_cases.length > 1 && (
                  <button type="button" onClick={() => patch({ test_cases: coding.test_cases.filter((_, j) => j !== i) })} className="ml-auto inline-flex items-center gap-1 text-destructive"><Trash2 size={13} /> Remove</button>
                )}
              </div>
            </div>
          ))}
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {coding.test_cases.length < 50 && (
            <button type="button" onClick={() => patch({ test_cases: [...coding.test_cases, { input: "", expected_output: "", hidden: coding.test_cases.length >= 1, marks_weight: 1 }] })} className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-2.5 py-1.5 text-[11.5px] font-semibold text-foreground hover:bg-accent">
              <Plus size={13} /> Add test case
            </button>
          )}
          <span className="text-[11px] text-muted-foreground">Credit = weighted share of passed tests. Keep 1–2 as samples, the rest hidden.</span>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <label className={label}>Time limit per test (s)
          <input type="number" min={1} max={10} value={coding.time_limit_sec} onChange={(e) => patch({ time_limit_sec: Math.max(1, Math.min(10, +e.target.value || 2)) })} className={cn(input, "mt-1.5 font-mono")} />
        </label>
        <label className={label}>Memory (MB)
          <input type="number" min={64} max={512} step={64} value={coding.memory_mb} onChange={(e) => patch({ memory_mb: Math.max(64, Math.min(512, +e.target.value || 256)) })} className={cn(input, "mt-1.5 font-mono")} />
        </label>
      </div>

      <div className="rounded-[10px] border border-border bg-accent/40 p-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className={label}>Reference solution <span className="font-medium text-muted-foreground">· never shown to students</span></span>
          <select value={activeRef} onChange={(e) => setRefLang(e.target.value)} className="h-7 rounded-md border border-input bg-background px-2 text-[11.5px]">
            {coding.languages.map((l) => <option key={l} value={l}>{codeLanguageLabel(l)}</option>)}
          </select>
          <button
            type="button"
            disabled={!runnerUp || !referenceSolution.trim() || fill.isPending}
            onClick={() => fill.mutate()}
            title={!runnerUp ? "Code runner not reachable" : !referenceSolution.trim() ? "Paste a solution first" : "Runs the solution on every test input and fills the expected outputs"}
            className="ml-auto inline-flex items-center gap-1.5 rounded-md bg-primary px-2.5 py-1.5 text-[11.5px] font-bold text-primary-foreground disabled:opacity-50"
          >
            <Play size={12} /> {fill.isPending ? "Running…" : "Run → fill expected outputs"}
          </button>
        </div>
        <textarea
          value={referenceSolution}
          onChange={(e) => onReferenceSolution(e.target.value)}
          placeholder="A correct solution in the selected language. Run it to fill every test's expected output."
          className={cn(area, "mt-2", compact ? "min-h-[80px]" : "min-h-[110px]")}
        />
      </div>
    </div>
  );
}

function SqlFields({
  sql, onSql, runnerUp, runnerNote, label, area,
}: { sql: SqlConfig; onSql: (s: SqlConfig) => void; runnerUp: boolean; runnerNote: React.ReactNode; label: string; area: string }) {
  const patch = (p: Partial<SqlConfig>) => onSql({ ...sql, ...p });
  const compute = useMutation({
    mutationFn: () => questionBankService.codeRun({ language: "sql", source: sql.reference_query, schema_sql: sql.schema_sql }),
    onSuccess: (r) => {
      const res = r.results[0];
      if (!res || res.exit_code !== 0 || res.timed_out) {
        toast.error(`Query failed: ${(res?.stderr || "timed out").slice(0, 200)}`);
        return;
      }
      patch({ expected_output: res.stdout.replace(/\s+$/g, "") });
      toast.success("Expected output computed from the reference query");
    },
    onError: (e: Error) => toast.error(e.message),
  });
  return (
    <div className="flex flex-col gap-3">
      {runnerNote}
      <label className={label}>Schema (tables + data) <span className="font-medium text-muted-foreground">· SQLite; shown to the student</span>
        <textarea value={sql.schema_sql} onChange={(e) => patch({ schema_sql: e.target.value })} placeholder={"CREATE TABLE emp(id INT, name TEXT, dept TEXT);\nINSERT INTO emp VALUES (1,'Asha','HR'),(2,'Ravi','IT');"} className={cn(area, "mt-1.5 min-h-[110px]")} />
      </label>
      <label className={label}>Reference query <span className="font-medium text-muted-foreground">· never shown to students</span>
        <textarea value={sql.reference_query} onChange={(e) => patch({ reference_query: e.target.value })} placeholder="SELECT dept, COUNT(*) FROM emp GROUP BY dept ORDER BY dept;" className={cn(area, "mt-1.5 min-h-[70px]")} />
      </label>
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <span className={label}>Expected output <span className="font-medium text-muted-foreground">· rows as col1|col2, header first</span></span>
          <button
            type="button"
            disabled={!runnerUp || !sql.reference_query.trim() || !sql.schema_sql.trim() || compute.isPending}
            onClick={() => compute.mutate()}
            title={!runnerUp ? "Code runner not reachable" : "Runs the reference query on the schema and stores its rows as the expected output"}
            className="ml-auto inline-flex items-center gap-1.5 rounded-md bg-primary px-2.5 py-1.5 text-[11.5px] font-bold text-primary-foreground disabled:opacity-50"
          >
            <Play size={12} /> {compute.isPending ? "Running…" : "Compute from reference query"}
          </button>
        </div>
        <textarea value={sql.expected_output ?? ""} onChange={(e) => patch({ expected_output: e.target.value })} placeholder={"dept|COUNT(*)\nHR|1\nIT|1"} className={cn(area, "mt-1.5 min-h-[70px]")} />
        {!sql.expected_output && sql.reference_query.trim() && <div className="mt-1 text-[11px] text-muted-foreground">Left empty → computed from the reference query when the question is saved (needs the code runner).</div>}
      </div>
      <div className="flex flex-wrap gap-4 text-[11.5px] text-foreground">
        <label className="inline-flex items-center gap-1.5"><input type="checkbox" checked={sql.order_insensitive} onChange={(e) => patch({ order_insensitive: e.target.checked })} /> Row order doesn't matter</label>
        <label className="inline-flex items-center gap-1.5"><input type="checkbox" checked={sql.show_expected} onChange={(e) => patch({ show_expected: e.target.checked })} /> Show the expected rows to the student</label>
      </div>
    </div>
  );
}
