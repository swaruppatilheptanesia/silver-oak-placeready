import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Plus, Eye, ArrowLeft, ChevronUp, ChevronDown, Trash2, Clock, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { assessmentService, type CreateAssessmentPayload } from "@/services/placereadyService";

/** Assessment Builder + Preview-as-student, wired to the PlaceReady assessments API. */

type Ev = "auto" | "manual" | "ai";
interface QType { key: string; name: string; ev: Ev; cat: string; }

/** Local question-type key → backend QFamily (the 15-family allow-list). */
const FAMILY_MAP: Record<string, string> = {
  mcq: "single",
  msq: "multi",
  tf: "single",
  fib: "short",
  short: "short",
  long: "long",
  coding: "code",
  audio: "record",
};

const QTYPE_CATALOG: QType[] = [
  { key: "mcq", name: "Multiple choice", ev: "auto", cat: "Objective" },
  { key: "msq", name: "Multiple select", ev: "auto", cat: "Objective" },
  { key: "tf", name: "True / False", ev: "auto", cat: "Objective" },
  { key: "fib", name: "Fill in the blank", ev: "auto", cat: "Objective" },
  { key: "short", name: "Short answer", ev: "manual", cat: "Subjective" },
  { key: "long", name: "Long answer / essay", ev: "ai", cat: "Subjective" },
  { key: "coding", name: "Coding problem", ev: "auto", cat: "Coding" },
  { key: "audio", name: "Audio response", ev: "ai", cat: "Media" },
];
const CATS = ["Objective", "Subjective", "Coding", "Media"];

function evPill(ev: Ev) {
  return ev === "auto" ? "bg-[hsl(var(--primary)/0.12)] text-primary"
    : ev === "ai" ? "bg-[hsl(var(--chart-3)/0.18)] text-[hsl(var(--chart-3))]"
    : "bg-[hsl(var(--secondary)/0.12)] text-secondary";
}
const evLabel = (ev: Ev) => (ev === "auto" ? "Auto-graded" : ev === "ai" ? "AI-evaluated" : "Manual");

interface Q {
  id: string; type: QType; text: string; marks: number; diff: "Easy" | "Medium" | "Hard";
  // Per-family authoring config (only the fields relevant to `type.key` are used).
  options?: string[];        // mcq / msq / tf — rendered by the player + previewed
  correct?: number;          // mcq / tf — correct option index (grader key)
  correctMulti?: number[];   // msq — correct option indices (grader key)
  answerKey?: string;        // fib — accepted answer (grader key)
  placeholder?: string;      // fib / short / long — input hint
  lang?: string;             // coding — language label
  starter?: string;          // coding — starter code
  tests?: number;            // coding — hidden test count
  recordLimit?: string;      // audio — max recording length
}
interface Section { id: string; name: string; questions: Q[]; picking: boolean; }

const CODE_LANGS = ["Python", "Java", "C++", "JavaScript", "SQL"];
const RECORD_LIMITS = ["1 min", "2 min", "3 min", "5 min"];

/** Per-family seed fields for a freshly-added question. */
function seedFields(key: string): Partial<Q> {
  switch (key) {
    case "mcq": return { options: ["", "", "", ""] };
    case "msq": return { options: ["", "", "", ""], correctMulti: [] };
    case "tf": return { options: ["True", "False"], correct: 0 };
    case "fib": return { answerKey: "" };
    case "coding": return { lang: "Python", starter: "", tests: 0 };
    case "audio": return { recordLimit: "2 min" };
    default: return {};
  }
}

/** Assemble a question's backend `config` — always carries difficulty; adds family-specific keys.
 *  Key names match both the backend grader (correct/correctMulti/answerKey) and the mobile
 *  player renderer (options/placeholder/lang/starter/tests/recordLimit). */
function buildConfig(q: Q): Record<string, unknown> {
  const cfg: Record<string, unknown> = { difficulty: q.diff };
  const key = q.type.key;
  if (key === "mcq" || key === "msq" || key === "tf") {
    const opts = (q.options ?? []).map((o) => o.trim());
    cfg.options = key === "tf" ? ["True", "False"] : opts.filter((o) => o !== "");
    if (key === "msq") cfg.correctMulti = remapCorrectMulti(opts, q.correctMulti ?? []);
    else if (typeof q.correct === "number") cfg.correct = remapCorrect(opts, q.correct, key);
  } else if (key === "fib") {
    if (q.answerKey?.trim()) cfg.answerKey = q.answerKey.trim();
    if (q.placeholder?.trim()) cfg.placeholder = q.placeholder.trim();
  } else if (key === "short" || key === "long") {
    if (q.placeholder?.trim()) cfg.placeholder = q.placeholder.trim();
  } else if (key === "coding") {
    cfg.lang = q.lang || "Code";
    if (q.starter?.trim()) cfg.starter = q.starter;
    if (q.tests && q.tests > 0) cfg.tests = q.tests;
  } else if (key === "audio") {
    cfg.recordLimit = q.recordLimit || "2 min";
  }
  return cfg;
}

/** Re-index a single-correct pick after blank options are dropped (tf keeps its raw index). */
function remapCorrect(rawOpts: string[], correct: number, key: string): number {
  if (key === "tf") return correct;
  const kept: number[] = [];
  rawOpts.forEach((o, i) => { if (o !== "") kept.push(i); });
  const at = kept.indexOf(correct);
  return at >= 0 ? at : 0;
}

/** Re-index multi-correct picks after blank options are dropped. */
function remapCorrectMulti(rawOpts: string[], correctMulti: number[]): number[] {
  const kept: number[] = [];
  rawOpts.forEach((o, i) => { if (o !== "") kept.push(i); });
  return correctMulti.map((c) => kept.indexOf(c)).filter((i) => i >= 0);
}

/** First auto-gradable question that would silently score as review-only — a human message, or null.
 *  Guards the loop: an auto objective question with no key never earns marks server-side. */
function firstGradingProblem(sections: Section[]): string | null {
  let n = 0;
  for (const s of sections) {
    for (const q of s.questions) {
      n++;
      const key = q.type.key;
      const opts = (q.options ?? []).map((o) => o.trim()).filter((o) => o !== "");
      if ((key === "mcq" || key === "tf")) {
        if (key === "mcq" && opts.length < 2) return `Q${n}: add at least 2 options.`;
        if (typeof q.correct !== "number") return `Q${n}: mark the correct answer.`;
      } else if (key === "msq") {
        if (opts.length < 2) return `Q${n}: add at least 2 options.`;
        if (!q.correctMulti || q.correctMulti.length === 0) return `Q${n}: mark at least one correct option.`;
      } else if (key === "fib") {
        if (!q.answerKey?.trim()) return `Q${n}: enter the accepted answer.`;
      }
    }
  }
  return null;
}

let seq = 0;
const uid = () => `x${++seq}`;

export default function AssessmentBuilderTab() {
  const [name, setName] = useState("Untitled assessment");
  const [category, setCategory] = useState(""); // student practice category (→ module_key)
  const [preview, setPreview] = useState(false);
  const [duration, setDuration] = useState(60);
  const [cutoff, setCutoff] = useState(40);
  const [maxViolations, setMaxViolations] = useState(3); // SR 39: auto-submit after N app switches (0 = log only)
  const [neg, setNeg] = useState(false);
  const [negVal, setNegVal] = useState(0.25);
  const [shuffleQ, setShuffleQ] = useState(true);
  const [shuffleOpt, setShuffleOpt] = useState(false);
  const [attempts, setAttempts] = useState(1);
  const [sections, setSections] = useState<Section[]>([
    { id: uid(), name: "Section A · Aptitude", questions: [
      { id: uid(), type: QTYPE_CATALOG[0], text: "If a train travels 60 km in 45 minutes, what is its speed in km/h?", marks: 2, diff: "Easy", options: ["45 km/h", "60 km/h", "75 km/h", "80 km/h"], correct: 3 },
      { id: uid(), type: QTYPE_CATALOG[2], text: "A prime number is divisible only by 1 and itself.", marks: 1, diff: "Easy", options: ["True", "False"], correct: 0 },
    ], picking: false },
  ]);

  const qc = useQueryClient();
  const savedQuery = useQuery({ queryKey: ["pr", "assessments"], queryFn: () => assessmentService.list() });
  const savedCount = savedQuery.data?.length ?? 0;

  const totals = useMemo(() => {
    const qs = sections.flatMap((s) => s.questions);
    const mix: Record<Ev, number> = { auto: 0, manual: 0, ai: 0 };
    qs.forEach((q) => { mix[q.type.ev]++; });
    return { marks: qs.reduce((a, q) => a + q.marks, 0), q: qs.length, sections: sections.length, mix };
  }, [sections]);

  /** Assemble the create payload from the builder's sections/questions. */
  const buildPayload = (): CreateAssessmentPayload => ({
    name: name.trim() || "Untitled assessment",
    // Standalone (no drive) → appears in the student practice hub, grouped by this category label.
    module_key: category.trim() || undefined,
    duration_min: Math.max(1, Math.min(600, duration)),
    cutoff: Math.max(0, Math.min(100, cutoff)),
    max_violations: Math.max(0, Math.min(20, maxViolations)),
    sections: sections.map((s, si) => ({
      name: s.name.trim() || `Section ${si + 1}`,
      sort_order: si,
      questions: s.questions.map((q, qi) => ({
        family: FAMILY_MAP[q.type.key] ?? "short",
        eval: q.type.ev,
        prompt: q.text.trim() || "Untitled question",
        marks: q.marks,
        config: buildConfig(q),
        sort_order: qi,
      })),
    })),
  });

  const publishMut = useMutation({
    mutationFn: () => assessmentService.create(buildPayload()),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ["pr", "assessments"] });
      toast.success(`Assessment “${res.name}” saved`);
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed to save assessment"),
  });

  const publish = () => {
    if (totals.q === 0) { toast.error("Add at least one question before publishing."); return; }
    const problem = firstGradingProblem(sections);
    if (problem) { toast.error(problem); return; }
    publishMut.mutate();
  };

  const patchSection = (id: string, p: Partial<Section>) => setSections((prev) => prev.map((s) => (s.id === id ? { ...s, ...p } : s)));
  const addSection = () => setSections((prev) => [...prev, { id: uid(), name: `Section ${String.fromCharCode(65 + prev.length)}`, questions: [], picking: false }]);
  const delSection = (id: string) => setSections((prev) => prev.filter((s) => s.id !== id));
  const addQuestion = (secId: string, t: QType) => setSections((prev) => prev.map((s) => s.id === secId ? { ...s, picking: false, questions: [...s.questions, { id: uid(), type: t, text: "", marks: t.ev === "auto" ? 2 : 5, diff: "Medium", ...seedFields(t.key) }] } : s));
  const patchQ = (secId: string, qId: string, p: Partial<Q>) => setSections((prev) => prev.map((s) => s.id === secId ? { ...s, questions: s.questions.map((q) => (q.id === qId ? { ...q, ...p } : q)) } : s));
  const moveQ = (secId: string, idx: number, dir: -1 | 1) => setSections((prev) => prev.map((s) => {
    if (s.id !== secId) return s; const qs = [...s.questions]; const j = idx + dir;
    if (j < 0 || j >= qs.length) return s; [qs[idx], qs[j]] = [qs[j], qs[idx]]; return { ...s, questions: qs };
  }));
  const delQ = (secId: string, qId: string) => setSections((prev) => prev.map((s) => s.id === secId ? { ...s, questions: s.questions.filter((q) => q.id !== qId) } : s));

  if (preview) return <Preview name={name} sections={sections} duration={duration} cutoff={cutoff} totals={totals} onBack={() => setPreview(false)} />;

  return (
    <>
      <div className="mb-5 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-[260px] flex-1">
          <input value={name} onChange={(e) => setName(e.target.value)} className="w-full max-w-[520px] border-b-[1.5px] border-dashed border-border bg-transparent pb-2 pt-0.5 font-serif text-[24px] font-semibold text-foreground outline-none focus:border-primary" />
          <div className="mt-2 text-[12.5px] text-muted-foreground">Assessment paper · assemble sections, questions &amp; scoring rules{savedCount > 0 && <> · <span className="font-semibold text-foreground">{savedCount}</span> saved</>}</div>
        </div>
        <div className="flex flex-wrap gap-2.5">
          <button onClick={() => setPreview(true)} className="flex h-11 items-center gap-[7px] rounded-[11px] border border-border bg-card px-[18px] text-[13.5px] font-semibold text-foreground"><Eye size={15} /> Preview as student</button>
          <button onClick={publish} disabled={publishMut.isPending} className="flex h-11 items-center gap-[7px] rounded-[11px] bg-primary px-[22px] text-[13.5px] font-semibold text-primary-foreground shadow-sm disabled:opacity-60">{publishMut.isPending && <Loader2 size={15} className="animate-spin" />} Publish</button>
        </div>
      </div>

      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[1fr_322px]">
        {/* Sections */}
        <div className="flex flex-col gap-4">
          {sections.map((sec) => (
            <div key={sec.id} className="rounded-[var(--radius)] border border-border bg-card p-[18px] shadow-sm">
              <div className="mb-3.5 flex items-center gap-2.5">
                <input value={sec.name} onChange={(e) => patchSection(sec.id, { name: e.target.value })} className="flex-1 border-b-[1.5px] border-transparent bg-transparent text-[15px] font-bold text-foreground outline-none focus:border-primary" />
                <span className="flex-none rounded-full bg-popover px-2.5 py-1 text-[11px] font-semibold text-muted-foreground">{sec.questions.length} Q</span>
                {sections.length > 1 && <button onClick={() => delSection(sec.id)} className="flex h-8 w-8 items-center justify-center rounded-lg border border-border text-destructive"><Trash2 size={14} /></button>}
              </div>
              {sec.questions.length > 0 && (
                <div className="mb-3 flex flex-col gap-2.5">
                  {sec.questions.map((q, qi) => (
                    <div key={q.id} className="rounded-[12px] border border-border bg-background p-3.5">
                      <div className="mb-2 flex items-center gap-2.5">
                        <span className="flex-none font-mono text-[11px] font-bold text-muted-foreground">Q{qi + 1}</span>
                        <span className="flex-1 text-[11.5px] font-semibold text-foreground">{q.type.name}</span>
                        <span className={cn("rounded-full px-2 py-0.5 text-[10px] font-bold", evPill(q.type.ev))}>{evLabel(q.type.ev)}</span>
                      </div>
                      <textarea value={q.text} onChange={(e) => patchQ(sec.id, q.id, { text: e.target.value })} placeholder="Type the question…" className="min-h-[44px] w-full resize-y rounded-[9px] border-[1.5px] border-input bg-card px-3 py-2 text-[13px] leading-relaxed text-foreground outline-none" />
                      <QEditor secId={sec.id} q={q} patchQ={patchQ} />
                      <div className="mt-2.5 flex flex-wrap items-center gap-3">
                        <span className="flex items-center gap-1.5 text-[11.5px] text-muted-foreground">Marks<input value={q.marks} onChange={(e) => patchQ(sec.id, q.id, { marks: +e.target.value || 0 })} className="h-8 w-[52px] rounded-md border-[1.5px] border-input bg-card text-center font-mono text-[13px]" /></span>
                        <div className="flex gap-1.5">
                          {(["Easy", "Medium", "Hard"] as const).map((d) => (
                            <button key={d} onClick={() => patchQ(sec.id, q.id, { diff: d })} className={cn("h-8 rounded-md border px-2.5 text-[11.5px] font-semibold", q.diff === d ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-foreground")}>{d}</button>
                          ))}
                        </div>
                        <div className="flex-1" />
                        <button onClick={() => moveQ(sec.id, qi, -1)} className="flex h-8 w-8 items-center justify-center rounded-lg border border-border text-foreground"><ChevronUp size={14} /></button>
                        <button onClick={() => moveQ(sec.id, qi, 1)} className="flex h-8 w-8 items-center justify-center rounded-lg border border-border text-foreground"><ChevronDown size={14} /></button>
                        <button onClick={() => delQ(sec.id, q.id)} className="flex h-8 w-8 items-center justify-center rounded-lg border border-border text-destructive"><Trash2 size={14} /></button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
              {sec.picking ? (
                <div className="rounded-[12px] border-[1.5px] border-[hsl(var(--primary)/0.4)] bg-[hsl(var(--accent)/0.4)] p-3.5">
                  <div className="mb-2.5 flex items-center justify-between"><span className="text-[12.5px] font-bold text-foreground">Pick a question type</span><button onClick={() => patchSection(sec.id, { picking: false })} className="text-xs text-muted-foreground">Close</button></div>
                  {CATS.map((cat) => (
                    <div key={cat} className="mb-2">
                      <div className="mb-1.5 text-[10px] font-bold uppercase tracking-wide text-muted-foreground">{cat}</div>
                      <div className="flex flex-wrap gap-1.5">
                        {QTYPE_CATALOG.filter((t) => t.cat === cat).map((t) => (
                          <button key={t.key} onClick={() => addQuestion(sec.id, t)} className="rounded-lg border border-border bg-card px-3 py-1.5 text-[12px] font-semibold text-foreground hover:border-primary">{t.name}</button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <button onClick={() => patchSection(sec.id, { picking: true })} className="flex h-11 w-full items-center justify-center gap-2 rounded-[11px] border-[1.5px] border-dashed border-border bg-card text-[13px] font-semibold text-primary"><Plus size={15} /> Add question</button>
              )}
            </div>
          ))}
          <button onClick={addSection} className="flex h-12 w-full items-center justify-center gap-2 rounded-[12px] border-[1.5px] border-dashed border-border text-[13.5px] font-semibold text-foreground"><Plus size={15} /> Add section</button>
        </div>

        {/* Rules panel */}
        <div className="sticky top-5 rounded-[var(--radius)] border border-border bg-card p-5 shadow-sm">
          <div className="mb-3.5 text-[13px] font-bold text-foreground">Scoring &amp; rules</div>
          <div className="mb-[18px] grid grid-cols-3 gap-2.5">
            {[[totals.marks, "marks"], [totals.q, "questions"], [totals.sections, "sections"]].map(([v, l]) => (
              <div key={l as string} className="rounded-[11px] bg-popover px-1 py-3 text-center"><div className="font-mono text-[22px] font-bold leading-none text-foreground">{v}</div><div className="mt-1 text-[10px] text-muted-foreground">{l}</div></div>
            ))}
          </div>
          <div className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Grading mix</div>
          <div className="mb-[18px] flex flex-col gap-2.5">
            {(["auto", "manual", "ai"] as Ev[]).map((ev) => {
              const c = totals.mix[ev]; const pct = totals.q ? (c / totals.q) * 100 : 0;
              return (
                <div key={ev} className="flex items-center gap-2.5">
                  <span className={cn("h-2.5 w-2.5 rounded-[3px]", ev === "auto" ? "bg-primary" : ev === "ai" ? "bg-[hsl(var(--chart-3))]" : "bg-secondary")} />
                  <span className="flex-1 text-xs text-foreground">{evLabel(ev)}</span>
                  <div className="h-[7px] w-[70px] overflow-hidden rounded-full bg-[hsl(var(--muted)/0.35)]"><div className="h-full rounded-full" style={{ width: `${pct}%`, background: ev === "auto" ? "hsl(var(--primary))" : ev === "ai" ? "hsl(var(--chart-3))" : "hsl(var(--secondary))" }} /></div>
                  <span className="w-[18px] text-right font-mono text-xs font-bold text-foreground">{c}</span>
                </div>
              );
            })}
          </div>
          <div className="mb-3.5 grid grid-cols-2 gap-3">
            <label className="text-[11.5px] font-semibold text-foreground">Duration (min)<input value={duration} onChange={(e) => setDuration(+e.target.value || 0)} className="mt-1.5 h-10 w-full rounded-[9px] border-[1.5px] border-input bg-background px-3 font-mono text-[13px] outline-none" /></label>
            <label className="text-[11.5px] font-semibold text-foreground">Cut-off (%)<input value={cutoff} onChange={(e) => setCutoff(+e.target.value || 0)} className="mt-1.5 h-10 w-full rounded-[9px] border-[1.5px] border-input bg-background px-3 font-mono text-[13px] outline-none" /></label>
          </div>
          <label className="mb-3.5 block text-[11.5px] font-semibold text-foreground">Max app switches
            <input type="number" min={0} max={20} value={maxViolations} onChange={(e) => setMaxViolations(Math.max(0, Math.min(20, Math.floor(+e.target.value) || 0)))} className="mt-1.5 h-10 w-full rounded-[9px] border-[1.5px] border-input bg-background px-3 font-mono text-[13px] outline-none" />
            <span className="mt-1 block text-[10.5px] font-normal text-muted-foreground">Proctoring: copy-paste is always blocked. Leaving the app is logged with a warning; at this count the test submits automatically. 0 = warn and log only.</span>
          </label>
          <label className="mb-3.5 block text-[11.5px] font-semibold text-foreground">Practice category<input value={category} onChange={(e) => setCategory(e.target.value)} placeholder="e.g. Aptitude, Technical, Psychometric" className="mt-1.5 h-10 w-full rounded-[9px] border-[1.5px] border-input bg-background px-3 text-[13px] outline-none" /><span className="mt-1 block text-[10.5px] font-normal text-muted-foreground">Groups this test in the student Practice hub. Leave blank for “General Practice”.</span></label>
          <div className="flex flex-col">
            <Toggle label="Negative marking" sub="Deduct on wrong answers" on={neg} onToggle={() => setNeg((v) => !v)} />
            {neg && <div className="flex items-center gap-2.5 pb-2.5"><span className="text-[11.5px] text-muted-foreground">Deduct per wrong</span><input value={negVal} onChange={(e) => setNegVal(+e.target.value || 0)} className="h-[34px] w-[60px] rounded-md border-[1.5px] border-input bg-background text-center font-mono text-[13px]" /><span className="text-[11.5px] text-muted-foreground">marks</span></div>}
            <Toggle label="Shuffle questions" on={shuffleQ} onToggle={() => setShuffleQ((v) => !v)} />
            <Toggle label="Shuffle options" on={shuffleOpt} onToggle={() => setShuffleOpt((v) => !v)} />
            <div className="flex items-center justify-between gap-2.5 border-t border-border py-2.5"><span className="text-[12.5px] font-semibold text-foreground">Attempts allowed</span><input value={attempts} onChange={(e) => setAttempts(+e.target.value || 1)} className="h-[34px] w-[56px] rounded-md border-[1.5px] border-input bg-background text-center font-mono text-[13px]" /></div>
          </div>
          <button onClick={publish} disabled={publishMut.isPending} className="mt-4 flex h-[46px] w-full items-center justify-center gap-2 rounded-[11px] bg-primary text-sm font-semibold text-primary-foreground shadow-sm disabled:opacity-60">{publishMut.isPending && <Loader2 size={15} className="animate-spin" />} Publish assessment</button>
        </div>
      </div>
    </>
  );
}

function Toggle({ label, sub, on, onToggle }: { label: string; sub?: string; on: boolean; onToggle: () => void }) {
  return (
    <div className="flex items-center justify-between gap-2.5 border-t border-border py-2.5">
      <div><div className="text-[12.5px] font-semibold text-foreground">{label}</div>{sub && <div className="text-[11px] text-muted-foreground">{sub}</div>}</div>
      <button onClick={onToggle} className={cn("relative h-6 w-11 rounded-full transition-colors", on ? "bg-primary" : "bg-muted")}>
        <span className={cn("absolute top-0.5 h-5 w-5 rounded-full bg-white transition-all", on ? "left-[22px]" : "left-0.5")} />
      </button>
    </div>
  );
}

/* Per-family question editor — options + answer key + family-specific config. */
function QEditor({ secId, q, patchQ }: { secId: string; q: Q; patchQ: (secId: string, qId: string, p: Partial<Q>) => void }) {
  const set = (p: Partial<Q>) => patchQ(secId, q.id, p);
  const key = q.type.key;
  const fieldCls = "h-9 w-full rounded-[9px] border-[1.5px] border-input bg-card px-3 text-[13px] text-foreground outline-none focus:border-primary";
  const noteCls = "mt-2 text-[11.5px] text-muted-foreground";

  if (key === "mcq" || key === "msq" || key === "tf") {
    const multi = key === "msq";
    const opts = q.options ?? [];
    const isCorrect = (i: number) => multi ? (q.correctMulti ?? []).includes(i) : q.correct === i;
    const toggleCorrect = (i: number) => {
      if (multi) {
        const cur = new Set(q.correctMulti ?? []);
        cur.has(i) ? cur.delete(i) : cur.add(i);
        set({ correctMulti: [...cur].sort((a, b) => a - b) });
      } else set({ correct: i });
    };
    const setOpt = (i: number, val: string) => set({ options: opts.map((o, j) => (j === i ? val : o)) });
    const addOpt = () => set({ options: [...opts, ""] });
    const delOpt = (i: number) => {
      const next = opts.filter((_, j) => j !== i);
      const patch: Partial<Q> = { options: next };
      if (multi) patch.correctMulti = (q.correctMulti ?? []).filter((c) => c !== i).map((c) => (c > i ? c - 1 : c));
      else if (typeof q.correct === "number") patch.correct = q.correct === i ? undefined : q.correct > i ? q.correct - 1 : q.correct;
      set(patch);
    };
    return (
      <div className="mt-2.5 rounded-[9px] border border-dashed border-border bg-popover/40 p-2.5">
        <div className="mb-1.5 text-[10.5px] font-bold uppercase tracking-wide text-muted-foreground">
          Options · tap the {multi ? "boxes" : "circle"} to mark {multi ? "correct answers" : "the correct answer"}
        </div>
        <div className="flex flex-col gap-1.5">
          {opts.map((o, i) => (
            <div key={i} className="flex items-center gap-2">
              <button type="button" onClick={() => toggleCorrect(i)} title="Mark correct"
                className={cn("flex h-6 w-6 flex-none items-center justify-center border-2", multi ? "rounded-[5px]" : "rounded-full", isCorrect(i) ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card")}>
                {isCorrect(i) && <span className="text-[11px] font-bold leading-none">✓</span>}
              </button>
              {key === "tf" ? (
                <span className="flex-1 px-1 text-[13px] font-semibold text-foreground">{o}</span>
              ) : (
                <input value={o} onChange={(e) => setOpt(i, e.target.value)} placeholder={`Option ${i + 1}`} className={fieldCls} />
              )}
              {key !== "tf" && opts.length > 2 && (
                <button type="button" onClick={() => delOpt(i)} className="flex h-8 w-8 flex-none items-center justify-center rounded-lg border border-border text-destructive"><Trash2 size={13} /></button>
              )}
            </div>
          ))}
        </div>
        {key !== "tf" && (
          <button type="button" onClick={addOpt} className="mt-2 flex items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 py-1 text-[11.5px] font-semibold text-primary"><Plus size={13} /> Add option</button>
        )}
      </div>
    );
  }

  if (key === "fib") {
    return (
      <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
        <label className="text-[11px] font-semibold text-foreground">Accepted answer<input value={q.answerKey ?? ""} onChange={(e) => set({ answerKey: e.target.value })} placeholder="e.g. 80" className={cn(fieldCls, "mt-1")} /></label>
        <label className="text-[11px] font-semibold text-foreground">Placeholder (optional)<input value={q.placeholder ?? ""} onChange={(e) => set({ placeholder: e.target.value })} placeholder="Your answer" className={cn(fieldCls, "mt-1")} /></label>
      </div>
    );
  }

  if (key === "short" || key === "long") {
    return (
      <div className="mt-2.5">
        <label className="text-[11px] font-semibold text-foreground">Placeholder / hint (optional)<input value={q.placeholder ?? ""} onChange={(e) => set({ placeholder: e.target.value })} placeholder="Type your answer…" className={cn(fieldCls, "mt-1")} /></label>
        <div className={noteCls}>{q.type.ev === "ai" ? "AI-evaluated" : "Manually graded"} — no answer key needed.</div>
      </div>
    );
  }

  if (key === "coding") {
    return (
      <div className="mt-2.5 flex flex-col gap-2">
        <div className="grid grid-cols-2 gap-2">
          <label className="text-[11px] font-semibold text-foreground">Language
            <select value={q.lang ?? "Python"} onChange={(e) => set({ lang: e.target.value })} className={cn(fieldCls, "mt-1")}>
              {CODE_LANGS.map((l) => <option key={l} value={l}>{l}</option>)}
            </select>
          </label>
          <label className="text-[11px] font-semibold text-foreground">Hidden tests (optional)<input value={q.tests ?? 0} onChange={(e) => set({ tests: Math.max(0, +e.target.value || 0) })} className={cn(fieldCls, "mt-1 font-mono")} /></label>
        </div>
        <label className="text-[11px] font-semibold text-foreground">Starter code (optional)<textarea value={q.starter ?? ""} onChange={(e) => set({ starter: e.target.value })} placeholder="// Write your solution here" className="mt-1 min-h-[70px] w-full resize-y rounded-[9px] border-[1.5px] border-input bg-card px-3 py-2 font-mono text-[12.5px] text-foreground outline-none focus:border-primary" /></label>
        <div className={noteCls}>Auto-scored by heuristic until a code runner is wired.</div>
      </div>
    );
  }

  if (key === "audio") {
    return (
      <label className="mt-2.5 block text-[11px] font-semibold text-foreground">Recording limit
        <select value={q.recordLimit ?? "2 min"} onChange={(e) => set({ recordLimit: e.target.value })} className={cn(fieldCls, "mt-1 max-w-[160px]")}>
          {RECORD_LIMITS.map((r) => <option key={r} value={r}>{r}</option>)}
        </select>
      </label>
    );
  }

  return null;
}

/* Preview-as-student */
function Preview({ name, sections, duration, cutoff, totals, onBack }: {
  name: string; sections: Section[]; duration: number; cutoff: number;
  totals: { marks: number; q: number }; onBack: () => void;
}) {
  const items = sections.flatMap((s) => s.questions.map((q) => ({ q, section: s.name })));
  return (
    <>
      <button onClick={onBack} className="mb-3.5 flex items-center gap-1.5 py-1 text-[13px] text-muted-foreground"><ArrowLeft size={15} /> Back to editing</button>
      <div className="mx-auto max-w-[720px]">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3.5 rounded-[var(--radius)] border border-border bg-card px-6 py-5 shadow-sm">
          <div><div className="font-serif text-xl font-semibold text-foreground">{name}</div><div className="mt-1 text-[12.5px] text-muted-foreground">{totals.q} questions · {totals.marks} marks · {duration} min · {cutoff}% cut-off</div></div>
          <span className="inline-flex items-center gap-[7px] rounded-[11px] border border-border bg-popover px-[15px] py-2.5 font-mono text-[15px] font-bold text-foreground"><Clock size={15} /> {String(duration - 1).padStart(2, "0")}:12</span>
        </div>
        <div className="flex flex-col gap-3.5">
          {items.map(({ q, section }, i) => (
            <div key={q.id} className="rounded-[14px] border border-border bg-card p-[22px] shadow-sm">
              <div className="mb-3 flex items-center justify-between gap-2.5">
                <span className="text-[10.5px] font-bold uppercase tracking-wide text-muted-foreground">Section · {section}</span>
                <span className="rounded-full bg-[hsl(var(--primary)/0.1)] px-2.5 py-0.5 text-[11px] font-semibold text-primary">{q.marks} marks</span>
              </div>
              <div className="mb-4 flex gap-2.5"><span className="flex-none font-mono text-[13px] font-bold text-primary">Q{i + 1}</span><div className="text-[15px] font-semibold leading-relaxed text-foreground">{q.text || "Untitled question"}</div></div>
              <PreviewInput q={q} />
            </div>
          ))}
          {items.length === 0 && <div className="rounded-[14px] border border-dashed border-border bg-card p-10 text-center text-[13px] text-muted-foreground">Add questions in the builder to preview the paper.</div>}
        </div>
        <button className="mt-[18px] h-[50px] w-full rounded-[12px] bg-primary text-[15px] font-semibold text-primary-foreground shadow-sm">Submit assessment</button>
        <div className="mt-2.5 text-center text-[11.5px] text-muted-foreground">Preview only — this is exactly what students see when they sit the paper.</div>
      </div>
    </>
  );
}

function PreviewInput({ q }: { q: Q }) {
  const type = q.type.key;
  if (type === "mcq" || type === "tf" || type === "msq") {
    const authored = (q.options ?? []).map((o) => o.trim()).filter((o) => o !== "");
    const opts = authored.length > 0 ? authored : type === "tf" ? ["True", "False"] : type === "msq" ? ["Option A", "Option B", "Option C"] : ["Option A", "Option B", "Option C", "Option D"];
    const box = type === "msq";
    return <div className="flex flex-col gap-2.5">{opts.map((o, i) => (
      <label key={i} className="flex cursor-pointer items-center gap-3 rounded-[11px] border border-border bg-background px-4 py-3 text-[13.5px] text-foreground"><span className={cn("h-4 w-4 border-2 border-border", box ? "rounded-[4px]" : "rounded-full")} />{o}</label>
    ))}</div>;
  }
  if (type === "coding") return <div className="rounded-[11px] border border-border bg-[hsl(150_22%_13%)] p-4 font-mono text-[12.5px] text-white/80"><div className="mb-1 text-white/50">{q.lang ?? "Code"}</div><pre className="whitespace-pre-wrap">{q.starter?.trim() || "// Write your solution here"}</pre></div>;
  if (type === "fib") return <input placeholder={q.placeholder?.trim() || "Your answer"} className="h-11 w-full rounded-[11px] border-[1.5px] border-input bg-background px-3.5 text-[13.5px] text-foreground outline-none" />;
  if (type === "audio") return <div className="rounded-[11px] border border-border bg-background px-4 py-6 text-center text-[13px] text-muted-foreground">🎙 Tap to record your audio response{q.recordLimit ? ` · up to ${q.recordLimit}` : ""}</div>;
  return <textarea placeholder={q.placeholder?.trim() || "Type your answer…"} className="min-h-[110px] w-full resize-y rounded-[11px] border-[1.5px] border-input bg-background px-3.5 py-3 text-[13.5px] text-foreground outline-none" />;
}
