import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { BookMarked, LayoutList, Pencil, Save, Search, Trash2, X } from "lucide-react";
import { promptTemplateService, type PromptCategory, type PromptTemplate } from "@/services/placereadyService";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { cn } from "@/lib/utils";

/**
 * AI interview prompt tools for the test-type form:
 *  - Structure guide (SR 15): fill role / tone / focus / follow-ups / avoid / scoring focus → a structured prompt.
 *  - Prompt library (SR 14): built-in examples + prompts saved by the tenant's TPO staff; Use, Edit, Delete.
 *  - Save to library: store the current prompt for reuse.
 */

export const PROMPT_MAX = 8000;

const CATEGORY_LABEL: Record<PromptCategory, string> = { hr: "HR", technical: "Technical", communication: "Communication", other: "Other" };
const CATEGORIES = Object.keys(CATEGORY_LABEL) as PromptCategory[];

const inputCls = "h-[38px] w-full rounded-[9px] border-[1.5px] border-input bg-background px-3 text-[13px] text-foreground outline-none";
const areaCls = "w-full resize-y rounded-[9px] border-[1.5px] border-input bg-background p-2.5 text-[12.5px] leading-relaxed text-foreground outline-none";
const fieldLabel = "text-[11px] font-semibold uppercase tracking-wide text-muted-foreground";
const toolBtn = (active: boolean) =>
  cn(
    "flex h-8 items-center gap-1.5 rounded-[8px] border px-3 text-[12px] font-semibold",
    active ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-foreground",
  );

type Structure = { role: string; tone: string; focus: string; followUps: number; avoid: string; scoring: string };
const EMPTY_STRUCTURE: Structure = { role: "", tone: "", focus: "", followUps: 1, avoid: "", scoring: "" };

/** Compose the structured prompt text (same layout as the built-in examples). */
function composeStructure(s: Structure): string {
  return [
    s.role.trim() && `ROLE: ${s.role.trim()}`,
    s.tone.trim() && `TONE: ${s.tone.trim()}`,
    s.focus.trim() && `FOCUS AREAS: ${s.focus.trim()}`,
    `FOLLOW-UPS: ${s.followUps === 0 ? "No follow-ups — move to the next question after each answer." : `Up to ${s.followUps} follow-up${s.followUps === 1 ? "" : "s"} per question when an answer is vague or interesting.`}`,
    s.avoid.trim() && `AVOID: ${s.avoid.trim()}`,
    s.scoring.trim() && `SCORING FOCUS: ${s.scoring.trim()}`,
  ]
    .filter(Boolean)
    .join("\n");
}

export function AiPromptTools({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [panel, setPanel] = useState<"none" | "guide" | "library" | "save">("none");
  const toggle = (p: typeof panel) => setPanel((cur) => (cur === p ? "none" : p));

  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => toggle("guide")} className={toolBtn(panel === "guide")}><LayoutList size={13} /> Structure guide</button>
        <button type="button" onClick={() => toggle("library")} className={toolBtn(panel === "library")}><BookMarked size={13} /> Prompt library</button>
        <button type="button" onClick={() => toggle("save")} disabled={!value.trim()} className={cn(toolBtn(panel === "save"), "disabled:opacity-40")}><Save size={13} /> Save to library</button>
      </div>
      {panel === "guide" && <StructureGuide hasPrompt={!!value.trim()} onUse={(text) => { onChange(text); setPanel("none"); toast.success("Prompt filled from the structure guide"); }} />}
      {panel === "library" && <PromptLibrary hasPrompt={!!value.trim()} onUse={(text) => { onChange(text.slice(0, PROMPT_MAX)); setPanel("none"); }} />}
      {panel === "save" && <SavePrompt body={value} onDone={() => setPanel("none")} />}
    </div>
  );
}

function StructureGuide({ hasPrompt, onUse }: { hasPrompt: boolean; onUse: (text: string) => void }) {
  const [s, setS] = useState<Structure>(EMPTY_STRUCTURE);
  const set = (p: Partial<Structure>) => setS((cur) => ({ ...cur, ...p }));
  const preview = composeStructure(s);
  const ready = !!(s.role.trim() && s.focus.trim());
  const field = (key: keyof Omit<Structure, "followUps">, label: string, placeholder: string, rows = 2) => (
    <label className="flex flex-col gap-1"><span className={fieldLabel}>{label}</span>
      <textarea rows={rows} value={s[key]} onChange={(e) => set({ [key]: e.target.value })} placeholder={placeholder} className={areaCls} />
    </label>
  );
  return (
    <div className="flex flex-col gap-3 rounded-[12px] border border-border bg-card p-4">
      <div className="text-[12px] text-muted-foreground">
        Describe how the interviewer should behave. The system always adds its own rules around this (stay on topic, no answers revealed,
        the drive JD, the candidate's resume and any mandatory questions) — so focus on the interview itself.
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {field("role", "Interviewer role / persona *", "e.g. A senior engineer screening for an entry-level developer role")}
        {field("tone", "Tone", "e.g. Calm, precise and encouraging")}
        {field("focus", "Focus areas *", "e.g. OOP, DBMS basics, one project from the resume, a short problem-solving scenario", 3)}
        {field("avoid", "What to avoid", "e.g. Long code dictation, trick questions, personal questions", 3)}
        {field("scoring", "Scoring focus", "e.g. Correct concepts, reasoning out loud, honesty about gaps")}
        <label className="flex flex-col gap-1"><span className={fieldLabel}>Follow-ups per question</span>
          <select value={s.followUps} onChange={(e) => set({ followUps: +e.target.value })} className={inputCls}>
            {[0, 1, 2, 3].map((n) => <option key={n} value={n}>{n === 0 ? "None" : n}</option>)}
          </select>
        </label>
      </div>
      <div>
        <div className={cn(fieldLabel, "mb-1")}>Preview</div>
        <pre className="max-h-[180px] overflow-auto whitespace-pre-wrap rounded-[9px] border border-border bg-background p-2.5 font-sans text-[12px] leading-relaxed text-foreground">{preview}</pre>
      </div>
      <div className="flex items-center gap-2.5">
        <button type="button" disabled={!ready} onClick={() => onUse(preview)}
          className="h-9 rounded-[9px] bg-primary px-4 text-[12.5px] font-semibold text-primary-foreground disabled:opacity-40">
          {hasPrompt ? "Replace prompt" : "Use as prompt"}
        </button>
        {!ready && <span className="text-[11px] text-muted-foreground">Fill the role and the focus areas.</span>}
        {ready && hasPrompt && <span className="text-[11px] text-muted-foreground">This replaces the current prompt text.</span>}
      </div>
    </div>
  );
}

function PromptLibrary({ hasPrompt, onUse }: { hasPrompt: boolean; onUse: (text: string) => void }) {
  const qc = useQueryClient();
  const { data: prompts = [], isLoading } = useQuery({ queryKey: ["pr", "prompt-templates"], queryFn: () => promptTemplateService.list() });
  const [search, setSearch] = useState("");
  const [cat, setCat] = useState<PromptCategory | "all">("all");
  const [editing, setEditing] = useState<PromptTemplate | null>(null);
  const [toDelete, setToDelete] = useState<PromptTemplate | null>(null);

  const refresh = () => qc.invalidateQueries({ queryKey: ["pr", "prompt-templates"] });
  const updateMut = useMutation({
    mutationFn: (p: PromptTemplate) => promptTemplateService.update(p.id, { name: p.name.trim(), category: p.category, body: p.body.trim() }),
    onSuccess: () => { toast.success("Prompt updated"); setEditing(null); refresh(); },
    onError: (e: Error) => toast.error(e.message),
  });
  const deleteMut = useMutation({
    mutationFn: (id: string) => promptTemplateService.remove(id),
    onSuccess: () => { toast.success("Prompt deleted"); setToDelete(null); refresh(); },
    onError: (e: Error) => { toast.error(e.message); setToDelete(null); },
  });

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return prompts.filter((p) => (cat === "all" || p.category === cat) && (!q || `${p.name} ${p.body}`.toLowerCase().includes(q)));
  }, [prompts, search, cat]);

  return (
    <div className="flex flex-col gap-3 rounded-[12px] border border-border bg-card p-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[180px] flex-1">
          <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search prompts…" className={cn(inputCls, "pl-8")} />
        </div>
        {(["all", ...CATEGORIES] as const).map((c) => (
          <button key={c} type="button" onClick={() => setCat(c)}
            className={cn("rounded-full px-3 py-1 text-[11.5px] font-semibold", cat === c ? "bg-primary text-primary-foreground" : "border border-border bg-card text-foreground")}>
            {c === "all" ? "All" : CATEGORY_LABEL[c]}
          </button>
        ))}
      </div>
      {isLoading ? (
        <div className="py-4 text-center text-[12.5px] text-muted-foreground">Loading prompts…</div>
      ) : shown.length === 0 ? (
        <div className="py-4 text-center text-[12.5px] text-muted-foreground">No prompts match.</div>
      ) : (
        <div className="flex max-h-[420px] flex-col gap-2 overflow-y-auto">
          {shown.map((p) =>
            editing?.id === p.id ? (
              <div key={p.id} className="flex flex-col gap-2 rounded-[10px] border border-primary/50 bg-background p-3">
                <div className="flex flex-wrap gap-2">
                  <input value={editing.name} maxLength={120} onChange={(e) => setEditing({ ...editing, name: e.target.value })} className={cn(inputCls, "flex-1")} />
                  <select value={editing.category} onChange={(e) => setEditing({ ...editing, category: e.target.value as PromptCategory })} className={cn(inputCls, "w-[160px]")}>
                    {CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_LABEL[c]}</option>)}
                  </select>
                </div>
                <textarea rows={6} maxLength={PROMPT_MAX} value={editing.body} onChange={(e) => setEditing({ ...editing, body: e.target.value })} className={areaCls} />
                <div className="flex gap-2">
                  <button type="button" disabled={!editing.name.trim() || !editing.body.trim() || updateMut.isPending} onClick={() => updateMut.mutate(editing)}
                    className="h-8 rounded-[8px] bg-primary px-3.5 text-[12px] font-semibold text-primary-foreground disabled:opacity-40">Save</button>
                  <button type="button" onClick={() => setEditing(null)} className="h-8 rounded-[8px] border border-border px-3.5 text-[12px] font-semibold text-foreground">Cancel</button>
                </div>
              </div>
            ) : (
              <div key={p.id} className="rounded-[10px] border border-border bg-background p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[13px] font-semibold text-foreground">{p.name}</span>
                  <span className="rounded-full bg-accent px-2 py-0.5 text-[10.5px] font-bold text-muted-foreground">{CATEGORY_LABEL[p.category] ?? p.category}</span>
                  <span className="text-[11px] text-muted-foreground">{p.is_builtin ? "Built-in example" : `Saved by ${p.created_by_name ?? "staff"}`}</span>
                  <span className="ml-auto flex items-center gap-1.5">
                    <button type="button" onClick={() => onUse(p.body)} className="h-7 rounded-[7px] bg-primary px-3 text-[11.5px] font-semibold text-primary-foreground">
                      {hasPrompt ? "Replace prompt" : "Use"}
                    </button>
                    {p.can_manage && (
                      <>
                        <button type="button" title="Edit" onClick={() => setEditing(p)} className="flex h-7 w-7 items-center justify-center rounded-[7px] border border-border text-foreground"><Pencil size={12} /></button>
                        <button type="button" title="Delete" onClick={() => setToDelete(p)} className="flex h-7 w-7 items-center justify-center rounded-[7px] border border-border text-destructive"><Trash2 size={12} /></button>
                      </>
                    )}
                  </span>
                </div>
                <div className="mt-1.5 line-clamp-3 whitespace-pre-line text-[12px] leading-relaxed text-muted-foreground">{p.body}</div>
              </div>
            ),
          )}
        </div>
      )}
      <ConfirmDialog
        open={!!toDelete}
        onOpenChange={(o) => !o && setToDelete(null)}
        title={`Delete "${toDelete?.name}"?`}
        description="It is removed from the library for everyone. Test types already using its text keep their prompt."
        confirmLabel="Delete"
        loading={deleteMut.isPending}
        onConfirm={() => toDelete && deleteMut.mutate(toDelete.id)}
      />
    </div>
  );
}

function SavePrompt({ body, onDone }: { body: string; onDone: () => void }) {
  const qc = useQueryClient();
  const [name, setName] = useState("");
  const [category, setCategory] = useState<PromptCategory>("other");
  const saveMut = useMutation({
    mutationFn: () => promptTemplateService.create({ name: name.trim(), category, body: body.trim() }),
    onSuccess: () => {
      toast.success("Saved to the prompt library");
      qc.invalidateQueries({ queryKey: ["pr", "prompt-templates"] });
      onDone();
    },
    onError: (e: Error) => toast.error(e.message),
  });
  return (
    <div className="flex flex-wrap items-end gap-2.5 rounded-[12px] border border-border bg-card p-4">
      <label className="flex min-w-[220px] flex-1 flex-col gap-1"><span className={fieldLabel}>Name</span>
        <input autoFocus value={name} maxLength={120} onChange={(e) => setName(e.target.value)} placeholder="e.g. Technical — Java backend" className={inputCls} />
      </label>
      <label className="flex w-[170px] flex-col gap-1"><span className={fieldLabel}>Category</span>
        <select value={category} onChange={(e) => setCategory(e.target.value as PromptCategory)} className={inputCls}>
          {CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_LABEL[c]}</option>)}
        </select>
      </label>
      <button type="button" disabled={!name.trim() || saveMut.isPending} onClick={() => saveMut.mutate()}
        className="h-[38px] rounded-[9px] bg-primary px-4 text-[12.5px] font-semibold text-primary-foreground disabled:opacity-40">
        {saveMut.isPending ? "Saving…" : "Save"}
      </button>
      <button type="button" onClick={onDone} title="Close" className="flex h-[38px] w-[38px] items-center justify-center rounded-[9px] border border-border text-muted-foreground"><X size={14} /></button>
      <div className="w-full text-[11px] text-muted-foreground">Saved prompts are shared with all TPO staff. Only you or the TPO Head can edit or delete it.</div>
    </div>
  );
}
