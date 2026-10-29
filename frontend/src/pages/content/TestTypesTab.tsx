import { useMemo, useRef, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Plus, Pencil, Search, Info, Upload, Trash2, FileText, X, ArrowUp, ArrowDown } from "lucide-react";
import { testTypeService, questionBankService, aiService, INTERVIEW_LANGUAGES, DEFAULT_INTERVIEW_LANGUAGES, type TestType } from "@/services/placereadyService";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { AiPromptTools, PROMPT_MAX } from "./AiPromptTools";
import { cn } from "@/lib/utils";

type Evaluation = "auto" | "ai" | "manual";
interface FormState {
  id?: string;
  name: string;
  label: string;
  description: string;
  evaluation: Evaluation;
  is_standard: boolean;
  aiPrompt: string;
  aiModel: string;
  /** AI source banks, in the order the interviewer uses them. */
  aiBankIds: string[];
  /** AI only — interview languages the student may pick (Batch F). */
  aiLanguages: string[];
}
const EMPTY: FormState = { name: "", label: "", description: "", evaluation: "auto", is_standard: false, aiPrompt: "", aiModel: "", aiBankIds: [], aiLanguages: DEFAULT_INTERVIEW_LANGUAGES };

const EVALUATION_OPTIONS: { value: Evaluation; label: string }[] = [
  { value: "auto", label: "Auto-graded" },
  { value: "ai", label: "AI-based" },
  { value: "manual", label: "Manual (e.g. GD)" },
];

const inputCls = "h-[42px] w-full rounded-[10px] border-[1.5px] border-input bg-background px-3 text-[13.5px] text-foreground outline-none";
const fieldLabel = "text-[11px] font-semibold uppercase tracking-wide text-muted-foreground";

/** Ordered AI source banks of a test type (legacy single bank → one-element list). */
function sourceBankIds(t: TestType): string[] {
  if (t.ai_source_bank_ids?.length) return t.ai_source_bank_ids;
  return t.ai_source_bank_id ? [t.ai_source_bank_id] : [];
}

function fmtSize(bytes: number) {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export default function TestTypesTab() {
  const qc = useQueryClient();
  const { data: testTypes = [], isLoading } = useQuery({ queryKey: ["pr", "test-types"], queryFn: () => testTypeService.list() });
  const { data: aiModels = [] } = useQuery({ queryKey: ["pr", "ai-models"], queryFn: () => aiService.models() });
  const { data: banks = [] } = useQuery({ queryKey: ["pr", "banks", "all"], queryFn: () => questionBankService.listBanks() });

  const [draft, setDraft] = useState<FormState | null>(null);
  // PDFs picked while creating a NEW test type — uploaded right after the create succeeds
  // (the docs endpoint needs the test type id).
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | "standard" | "custom" | "ai">("all");
  const [toDelete, setToDelete] = useState<TestType | null>(null);

  const invalidate = () => qc.invalidateQueries({ queryKey: ["pr", "test-types"] });
  // Live docs for the test type being edited (list data stays fresh through invalidate).
  const draftDocs = draft?.id ? testTypes.find((t) => t.id === draft.id)?.docs ?? [] : [];

  const saveMutation = useMutation({
    mutationFn: async (f: FormState) => {
      const body = {
        name: f.name.trim(),
        label: f.label.trim(),
        description: f.description.trim() || null,
        evaluation: f.evaluation,
        is_ai: f.evaluation === "ai",
        ...(f.evaluation === "ai"
          ? {
              ai_prompt: f.aiPrompt.trim() || null,
              ai_model: f.aiModel || null,
              ai_source_bank_ids: f.aiBankIds,
              ai_languages: f.aiLanguages.length ? f.aiLanguages : DEFAULT_INTERVIEW_LANGUAGES,
            }
          : {}),
      };
      const saved = f.id ? await testTypeService.update(f.id, body) : await testTypeService.create(body);
      // New test type: flush any PDFs picked before the id existed.
      for (const file of pendingFiles) {
        try {
          await testTypeService.uploadDoc(saved.id, file);
        } catch (e) {
          toast.error(`"${file.name}": ${e instanceof Error ? e.message : "upload failed"}`);
        }
      }
      return saved;
    },
    onSuccess: () => {
      toast.success(draft?.id ? "Test type updated" : "Test type created");
      setDraft(null);
      setPendingFiles([]);
      invalidate();
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const activeMutation = useMutation({
    mutationFn: ({ id, is_active }: { id: string; is_active: boolean }) => testTypeService.setActive(id, is_active),
    onSuccess: invalidate,
    onError: (e: Error) => toast.error(e.message),
  });
  const deleteMutation = useMutation({
    mutationFn: (id: string) => testTypeService.remove(id),
    onSuccess: () => { toast.success("Test type deleted"); setToDelete(null); invalidate(); },
    onError: (e: Error) => { toast.error(e.message); setToDelete(null); },
  });
  const uploadDocMutation = useMutation({
    mutationFn: ({ id, file }: { id: string; file: File }) => testTypeService.uploadDoc(id, file),
    onSuccess: () => { toast.success("PDF attached"); invalidate(); },
    onError: (e: Error) => toast.error(e.message),
  });
  const removeDocMutation = useMutation({
    mutationFn: ({ id, docId }: { id: string; docId: string }) => testTypeService.removeDoc(id, docId),
    onSuccess: invalidate,
    onError: (e: Error) => toast.error(e.message),
  });

  const onFilesPicked = (files: FileList | null) => {
    if (!files?.length || !draft) return;
    for (const file of Array.from(files)) {
      if (file.type !== "application/pdf") { toast.error(`"${file.name}" is not a PDF`); continue; }
      if (draft.id) uploadDocMutation.mutate({ id: draft.id, file });
      else setPendingFiles((p) => [...p, file]);
    }
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const filtered = useMemo(() => testTypes.filter((t) => {
    const q = query.trim().toLowerCase();
    if (q && !`${t.name} ${t.label}`.toLowerCase().includes(q)) return false;
    if (filter === "standard") return t.is_standard;
    if (filter === "custom") return !t.is_standard;
    if (filter === "ai") return t.is_ai;
    return true;
  }), [testTypes, query, filter]);

  const bankOptions = draft ? banks : [];

  return (
    <div>
      <div className="mb-4 flex items-center justify-end">
        <button onClick={() => { setDraft(EMPTY); setPendingFiles([]); }} className="flex h-[42px] items-center gap-[7px] rounded-[11px] bg-primary px-[18px] text-[13.5px] font-semibold text-primary-foreground shadow-sm">
          <Plus size={16} /> New test type
        </button>
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="relative min-w-[240px] max-w-[420px] flex-1">
          <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search test types…" className="h-10 w-full rounded-[11px] border-[1.5px] border-input bg-card pl-[38px] pr-3.5 text-[13px] text-foreground outline-none" />
        </div>
        <div className="flex flex-wrap gap-2">
          {([["all", "All"], ["standard", "Standard"], ["custom", "Custom"], ["ai", "AI-based"]] as const).map(([k, l]) => (
            <button key={k} onClick={() => setFilter(k)} className={cn("rounded-full px-3.5 py-1.5 text-xs font-semibold", filter === k ? "bg-primary text-primary-foreground" : "border border-border bg-card text-foreground")}>{l}</button>
          ))}
        </div>
        <span className="text-xs text-muted-foreground">{filtered.length} of {testTypes.length}</span>
      </div>

      {/* Inline draft form */}
      {draft && (
        <div className="mb-[18px] flex flex-col gap-4 rounded-[14px] border-[1.5px] border-[hsl(var(--primary)/0.4)] bg-card p-5">
          <div className="text-[13px] font-bold text-foreground">{draft.id ? "Edit test type" : "New test type"}</div>
          <div>
            <div className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Evaluation mode</div>
            <div className="flex flex-wrap gap-2.5">
              {EVALUATION_OPTIONS.map((opt) => (
                <button key={opt.value} onClick={() => setDraft({ ...draft, evaluation: opt.value })} className={cn("h-9 rounded-[9px] border px-4 text-[12.5px] font-semibold", draft.evaluation === opt.value ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-foreground")}>{opt.label}</button>
              ))}
            </div>
            <div className="mt-1.5 text-[11px] text-muted-foreground">Decides how a drive module using this type is run: auto-graded tests, an AI voice interview, or manual scoring (e.g. Group Discussion).</div>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5"><span className={fieldLabel}>Test type name</span>
              <input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="e.g. Coding Test" className={inputCls} /></label>
            <label className="flex flex-col gap-1.5"><span className={fieldLabel}>Display label in drive test</span>
              <input value={draft.label} onChange={(e) => setDraft({ ...draft, label: e.target.value })} placeholder="e.g. Coding" className={inputCls} /></label>
          </div>
          <label className="flex flex-col gap-1.5"><span className={fieldLabel}>Description</span>
            <input value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} placeholder="What this test covers" className={inputCls} /></label>

          {draft.evaluation === "ai" && (
            <div className="flex flex-col gap-4 rounded-[13px] border border-border bg-accent p-[18px]">
              <div className="text-xs font-bold text-foreground">AI configuration</div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <label className="flex flex-col gap-1.5"><span className={fieldLabel}>AI model</span>
                  <select value={draft.aiModel} onChange={(e) => setDraft({ ...draft, aiModel: e.target.value })} className={inputCls}>
                    <option value="">Default (GPT-4o mini)</option>
                    {aiModels.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
                  </select>
                  <span className="text-[11px] text-muted-foreground">Runs the live interview and the scoring.</span>
                </label>
                <div className="flex flex-col gap-1.5"><span className={fieldLabel}>Question banks (optional)</span>
                  {draft.aiBankIds.map((id, i) => (
                    <div key={id} className="flex items-center gap-1.5">
                      <span className="w-5 font-mono text-[11px] font-bold text-muted-foreground">{i + 1}.</span>
                      <span className="min-w-0 flex-1 truncate rounded-[9px] border border-border bg-background px-2.5 py-1.5 text-[13px] text-foreground">
                        {bankOptions.find((b) => b.id === id)?.name ?? banks.find((b) => b.id === id)?.name ?? "Unknown bank"}
                      </span>
                      <button type="button" disabled={i === 0} title="Move up"
                        onClick={() => { const ids = [...draft.aiBankIds]; [ids[i - 1], ids[i]] = [ids[i], ids[i - 1]]; setDraft({ ...draft, aiBankIds: ids }); }}
                        className="flex h-8 w-8 items-center justify-center rounded-md border border-border text-foreground disabled:opacity-30"><ArrowUp size={13} /></button>
                      <button type="button" disabled={i === draft.aiBankIds.length - 1} title="Move down"
                        onClick={() => { const ids = [...draft.aiBankIds]; [ids[i + 1], ids[i]] = [ids[i], ids[i + 1]]; setDraft({ ...draft, aiBankIds: ids }); }}
                        className="flex h-8 w-8 items-center justify-center rounded-md border border-border text-foreground disabled:opacity-30"><ArrowDown size={13} /></button>
                      <button type="button" title="Remove" onClick={() => setDraft({ ...draft, aiBankIds: draft.aiBankIds.filter((x) => x !== id) })}
                        className="flex h-8 w-8 items-center justify-center rounded-md border border-border text-destructive"><X size={13} /></button>
                    </div>
                  ))}
                  {draft.aiBankIds.length < 10 && (
                    <select value="" onChange={(e) => e.target.value && setDraft({ ...draft, aiBankIds: [...draft.aiBankIds, e.target.value] })} className={inputCls}>
                      <option value="">{draft.aiBankIds.length ? "+ Add another bank" : "None — AI asks from the prompt/PDFs"}</option>
                      {bankOptions.filter((b) => !draft.aiBankIds.includes(b.id)).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                    </select>
                  )}
                  <span className="text-[11px] text-muted-foreground">The interviewer draws its questions from these banks, in this order.</span>
                </div>
              </div>
              <div className="flex flex-col gap-1.5"><span className={fieldLabel}>Interview languages</span>
                <div className="flex flex-wrap gap-2">
                  {INTERVIEW_LANGUAGES.map((l) => {
                    const on = draft.aiLanguages.includes(l.code);
                    return (
                      <label key={l.code} className={cn("flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 text-[12.5px] font-semibold", on ? "border-primary bg-primary/10 text-primary" : "border-border bg-card text-foreground")}>
                        <input type="checkbox" className="accent-primary" checked={on}
                          onChange={(e) => setDraft({ ...draft, aiLanguages: e.target.checked ? [...draft.aiLanguages, l.code] : draft.aiLanguages.filter((c) => c !== l.code) })} />
                        {l.label}
                      </label>
                    );
                  })}
                </div>
                <span className="text-[11px] text-muted-foreground">The student picks one of these before joining; the AI interviewer speaks and listens in that language (Indian-accent voice). The first ticked language is the default.{draft.aiLanguages.length === 0 && " At least one is required — English, Hindi and Gujarati will be used."}</span>
              </div>
              <div className="flex flex-col gap-1.5"><span className={fieldLabel}>Prompt</span>
                <AiPromptTools value={draft.aiPrompt} onChange={(aiPrompt) => setDraft({ ...draft, aiPrompt })} />
                <textarea value={draft.aiPrompt} maxLength={PROMPT_MAX} onChange={(e) => setDraft({ ...draft, aiPrompt: e.target.value })} placeholder="Tell the AI what this interview should cover — role, topics, depth, what a strong answer looks like… or start from the Structure guide / Prompt library above." className="min-h-[120px] w-full resize-y rounded-[11px] border-[1.5px] border-input bg-card p-3 text-[13px] leading-relaxed text-foreground outline-none" />
                <span className="flex flex-wrap gap-x-3 text-[11px] text-muted-foreground">
                  <span className="flex-1">Inserted into a fixed interviewer frame together with the drive JD, the candidate's resume and any mandatory bank questions — the AI only conducts the interview and scores it; it never drifts off-topic or reveals answers.</span>
                  <span className="font-mono">{draft.aiPrompt.length}/{PROMPT_MAX}</span>
                </span>
              </div>
              <div className="flex flex-col gap-2.5">
                <span className={fieldLabel}>Reference PDFs</span>
                <input ref={fileInputRef} type="file" accept="application/pdf" multiple className="hidden" onChange={(e) => onFilesPicked(e.target.files)} />
                <div className="flex flex-wrap items-center gap-3 rounded-[12px] border-[1.5px] border-dashed border-border bg-card px-4 py-3.5">
                  <span className="flex h-[38px] w-[38px] flex-none items-center justify-center rounded-[10px] bg-accent text-primary"><Upload size={18} /></span>
                  <span className="min-w-[160px] flex-1 text-[11.5px] text-muted-foreground">Syllabus, JD or competency framework — the AI grounds its questions in these. PDF only, max 20 MB, up to 5 files.</span>
                  <button onClick={() => fileInputRef.current?.click()} disabled={uploadDocMutation.isPending} className="h-9 rounded-[9px] bg-primary px-[15px] text-[12.5px] font-semibold text-primary-foreground disabled:opacity-60">
                    {uploadDocMutation.isPending ? "Uploading…" : "Attach PDFs"}
                  </button>
                </div>
                {(draftDocs.length > 0 || pendingFiles.length > 0) && (
                  <div className="flex flex-wrap gap-2">
                    {draftDocs.map((d) => (
                      <span key={d.id} className="flex items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1.5 text-[12px] text-foreground">
                        <FileText size={13} className="text-primary" /> {d.name}
                        <span className="text-muted-foreground">· {fmtSize(d.size_bytes)}</span>
                        <button onClick={() => draft.id && removeDocMutation.mutate({ id: draft.id, docId: d.id })} className="ml-0.5 text-muted-foreground hover:text-destructive"><X size={13} /></button>
                      </span>
                    ))}
                    {pendingFiles.map((f, i) => (
                      <span key={`${f.name}-${i}`} className="flex items-center gap-1.5 rounded-full border border-dashed border-border bg-card px-3 py-1.5 text-[12px] text-foreground">
                        <FileText size={13} className="text-primary" /> {f.name}
                        <span className="text-muted-foreground">· uploads on save</span>
                        <button onClick={() => setPendingFiles((p) => p.filter((_, j) => j !== i))} className="ml-0.5 text-muted-foreground hover:text-destructive"><X size={13} /></button>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
          {draft.is_standard && (
            <div className="flex items-center gap-2.5 text-[12.5px] text-muted-foreground"><Info size={14} /> Standard type — the name is used across drives, so rename carefully.</div>
          )}
          <div className="flex gap-2.5">
            <button onClick={() => saveMutation.mutate(draft)} disabled={!draft.name.trim() || !draft.label.trim() || saveMutation.isPending} className={cn("h-11 rounded-[11px] px-[22px] text-[13.5px] font-semibold", draft.name.trim() && draft.label.trim() ? "bg-primary text-primary-foreground" : "cursor-not-allowed bg-muted text-muted-foreground")}>{saveMutation.isPending ? "Saving…" : "Save test type"}</button>
            <button onClick={() => { setDraft(null); setPendingFiles([]); }} className="h-11 rounded-[11px] border border-border px-[18px] text-[13.5px] font-semibold text-foreground">Cancel</button>
          </div>
        </div>
      )}

      {/* List — card rows */}
      {isLoading ? (
        <div className="rounded-[13px] border border-border bg-card p-10 text-center text-[13px] text-muted-foreground">Loading…</div>
      ) : filtered.length === 0 ? (
        <div className="rounded-[13px] border border-dashed border-border bg-card p-7 text-center text-[13px] text-muted-foreground">No test types match that search or filter.</div>
      ) : (
        <div className="flex flex-col gap-2.5">
          {filtered.map((t) => (
            <div key={t.id} className="flex items-center gap-3.5 rounded-[13px] border border-border bg-card p-4">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="text-sm font-semibold text-foreground">{t.name}</span>
                  <span className={cn("rounded-full px-2.5 py-[3px] text-[10px] font-bold uppercase tracking-wide", t.is_standard ? "border border-border text-muted-foreground" : "bg-accent text-accent-foreground")}>{t.is_standard ? "Standard" : "Custom"}</span>
                  {t.evaluation === "ai" && <span className="rounded-full border border-[hsl(var(--primary)/0.35)] bg-[hsl(var(--primary)/0.09)] px-2.5 py-[3px] text-[10px] font-bold uppercase tracking-wide text-primary">AI-based</span>}
                  {t.evaluation === "manual" && <span className="rounded-full border border-[hsl(var(--secondary)/0.4)] bg-[hsl(var(--secondary)/0.12)] px-2.5 py-[3px] text-[10px] font-bold uppercase tracking-wide text-secondary">Manual</span>}
                  <span className="font-mono text-[11px] text-muted-foreground">shown as "{t.label}"</span>
                </div>
                {t.description && <div className="mt-1.5 text-xs text-muted-foreground">{t.description}</div>}
                {t.evaluation === "ai" && (t.ai_model || sourceBankIds(t).length > 0 || t.docs.length > 0 || t.ai_prompt) && (
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
                    <span>Model: <span className="font-semibold text-foreground">{aiModels.find((m) => m.id === t.ai_model)?.label ?? t.ai_model ?? "Default (GPT-4o mini)"}</span></span>
                    {sourceBankIds(t).length > 0 && (
                      <span>{sourceBankIds(t).length > 1 ? "Banks" : "Bank"}: <span className="font-semibold text-foreground">{sourceBankIds(t).map((id) => banks.find((b) => b.id === id)?.name ?? "—").join(" → ")}</span></span>
                    )}
                    {t.docs.length > 0 && <span>{t.docs.length} PDF{t.docs.length === 1 ? "" : "s"}</span>}
                    {t.ai_prompt && <span>Prompt set</span>}
                  </div>
                )}
              </div>
              <span className="flex-none text-[11.5px] text-muted-foreground">{t.banks_count} bank{t.banks_count === 1 ? "" : "s"}</span>
              <span className={cn("flex-none rounded-full px-2.5 py-[3px] text-[10.5px] font-semibold", t.is_active ? "bg-[hsl(var(--primary)/0.12)] text-primary" : "bg-[hsl(var(--muted)/0.4)] text-muted-foreground")}>{t.is_active ? "Active" : "Inactive"}</span>
              <button onClick={() => activeMutation.mutate({ id: t.id, is_active: !t.is_active })} className={cn("relative h-6 w-11 flex-none rounded-full transition-colors", t.is_active ? "bg-primary" : "bg-muted")}>
                <span className={cn("absolute top-0.5 h-5 w-5 rounded-full bg-white transition-all", t.is_active ? "left-[22px]" : "left-0.5")} />
              </button>
              <button onClick={() => { setDraft({ id: t.id, name: t.name, label: t.label, description: t.description ?? "", evaluation: t.evaluation, is_standard: t.is_standard, aiPrompt: t.ai_prompt ?? "", aiModel: t.ai_model ?? "", aiBankIds: sourceBankIds(t), aiLanguages: t.ai_languages?.length ? t.ai_languages : DEFAULT_INTERVIEW_LANGUAGES }); setPendingFiles([]); }} className="flex h-[34px] w-[34px] flex-none items-center justify-center rounded-[9px] border border-border bg-card text-foreground">
                <Pencil size={15} />
              </button>
              {!t.is_standard && (
                <button onClick={() => setToDelete(t)} className="flex h-[34px] w-[34px] flex-none items-center justify-center rounded-[9px] border border-border bg-card text-destructive">
                  <Trash2 size={15} />
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      <ConfirmDialog
        open={!!toDelete}
        onOpenChange={(o) => !o && setToDelete(null)}
        title={`Delete "${toDelete?.name}"?`}
        description="This cannot be undone. Test types used by a question bank cannot be deleted."
        confirmLabel="Delete"
        loading={deleteMutation.isPending}
        onConfirm={() => toDelete && deleteMutation.mutate(toDelete.id)}
      />
    </div>
  );
}
