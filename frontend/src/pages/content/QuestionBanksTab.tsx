import { useEffect, useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Plus, Pencil, Trash2, ArrowLeft, Upload, Download, Search, BookOpen, ChevronRight, ChevronUp, ChevronDown, Check, Copy, Sparkles, Filter, Star, ArrowUp, ArrowDown, Tag } from "lucide-react";
import {
  questionBankService,
  skillService,
  testTypeService,
  type Question,
  type Skill,
  type QuestionInput,
  type QuestionOption,
  type QuestionTypeDef,
  type QuestionBankListItem,
} from "@/services/placereadyService";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { columnRulesFor, downloadQuestionBank, downloadQuestionTemplate, parseQuestionFile, QUESTION_HEADERS, type ParsedImport } from "@/lib/questionImport";
import { CodeQuestionFields } from "@/components/pr/CodeQuestionFields";
import { codingConfigPayload, isCodeConfigComplete, meaningfulTestCases, normalizeCodingConfig, normalizeSqlConfig, sqlConfigPayload, type CodingConfig, type SqlConfig } from "@/lib/codeQuestion";
import { Pager } from "@/components/pr/Pager";

const DIFFICULTIES = ["easy", "medium", "hard", "open"];
const DIFF_FILTERS = ["all", ...DIFFICULTIES];
const BANK_PAGE_SIZE = 12;
const Q_PAGE_SIZE = 10;

const SAMPLE_CSV = [
  "Question,Question Type,Difficulty,Marks,Options,Correct,Reference / Extra,Language,Skills,Mandatory",
  "What is the time complexity of binary search?,single_choice,medium,1,O(n)|O(log n)|O(n log n)|O(1),B,,",
  "Which of these are prime numbers?,multiple_choice,easy,1,2|3|4|9,A|B,,",
  "A prime number is divisible only by 1 and itself.,true_false,easy,1,,True,,",
  "The keyword to declare a constant in JavaScript is ____.,fill_blank,easy,1,,const,,",
  "Arrange the SDLC phases in order.,ordering,medium,2,Requirements|Design|Implementation|Testing,,,",
].join("\n");

// ---------------------------------------------------------------- helpers

function humanize(key: string) {
  return key.replace(/[_-]+/g, " ").replace(/\b\w/g, (m) => m.toUpperCase());
}

function qTypeLabel(key: string, catalog: QuestionTypeDef[]) {
  const found = catalog.find((c) => c.key === key);
  return found ? found.name : humanize(key);
}

function evaluationHint(def?: QuestionTypeDef) {
  if (!def) return "";
  if (def.evaluation === "auto") return "Auto-graded from the correct option.";
  if (def.evaluation === "ai") return "Evaluated by AI against the reference answer.";
  return "Reviewed and graded manually.";
}

const RECORD_LIMITS = ["1 min", "2 min", "3 min", "5 min"];
const RATING_SCALES = [3, 5, 7, 10];
const UPLOAD_KINDS = ["file", "image", "video", "audio"];

/** Backend family for a question-type key (defaults to single). */
function familyOf(typeKey: string, catalog: QuestionTypeDef[]) {
  return catalog.find((c) => c.key === typeKey)?.family ?? "single";
}

/** Default option rows for a freshly-selected type — fixed True/False & Yes/No, else 4 blanks. */
function defaultOptionsFor(typeKey: string): QuestionOption[] {
  if (typeKey === "true_false") return [{ text: "True", is_correct: true }, { text: "False", is_correct: false }];
  if (typeKey === "yes_no") return [{ text: "Yes", is_correct: true }, { text: "No", is_correct: false }];
  return [
    { text: "", is_correct: false },
    { text: "", is_correct: false },
    { text: "", is_correct: false },
    { text: "", is_correct: false },
  ];
}

/** Minimal shape summarize() needs — satisfied by both a saved Question and a parsed QuestionInput. */
type SummarizableQuestion = {
  question_type_key: string;
  correct?: unknown;
  reference_answer?: string | null;
  options?: QuestionOption[];
};

/** A compact, human summary of a question's answer/config (list row + bulk preview). */
function summarize(q: SummarizableQuestion, catalog: QuestionTypeDef[]): string {
  const fam = familyOf(q.question_type_key, catalog);
  const c = (q.correct ?? {}) as Record<string, unknown>;
  switch (fam) {
    case "single":
    case "multi": {
      const correct = (q.options ?? []).filter((o) => o.is_correct).map((o) => o.text);
      return correct.length ? `Answer: ${correct.join(", ")}` : "No correct option marked";
    }
    case "short": {
      const ans = typeof c.answer === "string" ? c.answer : "";
      return ans ? `Answer: ${ans}` : "No answer key set";
    }
    case "long":
      return q.reference_answer ? "Reference answer / rubric provided" : "Manually graded — no rubric";
    case "match":
      return `${Array.isArray(c.pairs) ? c.pairs.length : 0} match pair(s)`;
    case "order":
      return `Sequence of ${Array.isArray(c.items) ? c.items.length : 0}`;
    case "code": {
      if (!isCodeConfigComplete("code", c)) return "No test cases — graded by faculty until added";
      const n = Array.isArray(c.test_cases) ? c.test_cases.length : 0;
      const langs = Array.isArray(c.languages) ? c.languages.length : 0;
      return `${n} test case${n === 1 ? "" : "s"} · ${langs} language${langs === 1 ? "" : "s"} · auto-graded on the web`;
    }
    case "sql":
      return isCodeConfigComplete("sql", c) ? "SQL · expected output set · auto-graded on the web" : "SQL · no schema / expected output — graded by faculty";
    case "passage":
      return typeof c.passage === "string" && c.passage ? "Reading-comprehension passage" : "Passage";
    case "rating":
      return `Rating scale 1–${typeof c.max === "number" ? c.max : 5}`;
    case "upload":
      return `Upload · ${typeof c.uploadKind === "string" ? c.uploadKind : "file"}`;
    case "record":
      return `Recording · ${typeof c.recordLimit === "string" ? c.recordLimit : "2 min"}`;
    default:
      return "";
  }
}

function relativeTime(iso: string) {
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return "—";
  const diff = Date.now() - then;
  const min = Math.round(diff / 60000);
  if (min < 1) return "just now";
  if (min < 60) return `${min}m ago`;
  const hr = Math.round(min / 60);
  if (hr < 24) return `${hr}h ago`;
  const day = Math.round(hr / 24);
  if (day < 30) return `${day}d ago`;
  const mo = Math.round(day / 30);
  if (mo < 12) return `${mo}mo ago`;
  return `${Math.round(mo / 12)}y ago`;
}

function diffPillClass(difficulty: string) {
  const base = "inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-bold capitalize";
  switch (difficulty) {
    case "easy":
      return `${base} bg-emerald-500/10 text-emerald-600`;
    case "medium":
      return `${base} bg-amber-500/10 text-amber-600`;
    case "hard":
      return `${base} bg-red-500/10 text-red-600`;
    case "open":
      return `${base} bg-primary/10 text-primary`;
    default:
      return `${base} bg-accent text-muted-foreground`;
  }
}

export default function QuestionBanksTab() {
  const [selectedBankId, setSelectedBankId] = useState<string | null>(null);
  if (selectedBankId) {
    return <BankEditor bankId={selectedBankId} onBack={() => setSelectedBankId(null)} />;
  }
  return <BankList onOpen={setSelectedBankId} />;
}

// ---------------------------------------------------------------- Bank list

function BankList({ onOpen }: { onOpen: (id: string) => void }) {
  const qc = useQueryClient();
  const [search, setSearch] = useState("");
  const [testTypeFilter, setTestTypeFilter] = useState<string>("all");
  const [sort, setSort] = useState<string>("updated");
  const [page, setPage] = useState(1);
  const [bankPageSize, setBankPageSize] = useState(BANK_PAGE_SIZE);
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState("");
  const [testTypeId, setTestTypeId] = useState("");

  const { data: testTypes = [] } = useQuery({ queryKey: ["pr", "test-types"], queryFn: () => testTypeService.list() });
  const { data: banks = [], isLoading } = useQuery({
    queryKey: ["pr", "banks", { search, testTypeFilter }],
    queryFn: () =>
      questionBankService.listBanks({
        search: search || undefined,
        test_type_id: testTypeFilter === "all" ? undefined : testTypeFilter,
      }),
  });

  const invalidate = () => qc.invalidateQueries({ queryKey: ["pr", "banks"] });

  const createMutation = useMutation({
    mutationFn: () => questionBankService.createBank({ name: name.trim(), test_type_id: testTypeId }),
    onSuccess: (bank) => {
      toast.success("Question bank created");
      setCreateOpen(false);
      setName("");
      setTestTypeId("");
      invalidate();
      onOpen(bank.id);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const sorted = useMemo(() => {
    const arr = [...banks];
    if (sort === "name") arr.sort((a, b) => a.name.localeCompare(b.name));
    else if (sort === "questions") arr.sort((a, b) => b.questions_count - a.questions_count);
    else arr.sort((a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime());
    return arr;
  }, [banks, sort]);

  useEffect(() => setPage(1), [search, testTypeFilter, sort]);

  const total = sorted.length;
  const totalPages = Math.max(1, Math.ceil(total / bankPageSize));
  const currentPage = Math.min(page, totalPages);
  const pageRows = sorted.slice((currentPage - 1) * bankPageSize, currentPage * bankPageSize);

  const isFiltered = search !== "" || testTypeFilter !== "all" || sort !== "updated";
  const clear = () => {
    setSearch("");
    setTestTypeFilter("all");
    setSort("updated");
  };

  const selectStyle =
    "h-10 min-w-[160px] rounded-[11px] border-[1.5px] border-input bg-card text-[13px] text-foreground";

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-end gap-3">
        <Button onClick={() => setCreateOpen(true)} className="h-[42px] rounded-[11px]">
          <Plus size={16} /> New bank
        </Button>
      </div>

      <div className="mb-3.5 flex flex-wrap items-center gap-2.5">
        <div className="relative max-w-[380px] flex-1 basis-[240px]">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search bank name, type or tag…"
            className="h-10 w-full rounded-[11px] border-[1.5px] border-input bg-card pl-9 pr-3.5 text-[13px] text-foreground outline-none"
          />
        </div>
        <Select value={testTypeFilter} onValueChange={setTestTypeFilter}>
          <SelectTrigger className={selectStyle}>
            <SelectValue placeholder="All test types" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All test types</SelectItem>
            {testTypes.map((t) => (
              <SelectItem key={t.id} value={t.id}>
                {t.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={sort} onValueChange={setSort}>
          <SelectTrigger className={selectStyle}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="updated">Recently updated</SelectItem>
            <SelectItem value="name">Name A–Z</SelectItem>
            <SelectItem value="questions">Most questions</SelectItem>
          </SelectContent>
        </Select>
        {isFiltered && (
          <button
            onClick={clear}
            className="whitespace-nowrap text-[12.5px] font-semibold text-primary"
          >
            Clear
          </button>
        )}
        <span className="ml-auto text-xs text-muted-foreground">
          {total} {total === 1 ? "bank" : "banks"}
        </span>
      </div>

      {createOpen && (
        <div className="mb-4 flex flex-col gap-4 rounded-[14px] border-[1.5px] border-primary/40 bg-card p-5">
          <div className="text-[13px] font-bold text-foreground">New question bank</div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Bank name</span>
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Aptitude — Set A" className="h-[42px]" />
            </div>
            <div className="flex flex-col gap-1.5">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Test type</span>
              <Select value={testTypeId} onValueChange={setTestTypeId}>
                <SelectTrigger className="h-[42px]">
                  <SelectValue placeholder="Select a test type" />
                </SelectTrigger>
                <SelectContent>
                  {testTypes.map((t) => (
                    <SelectItem key={t.id} value={t.id}>
                      {t.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="flex gap-2.5">
            <Button onClick={() => createMutation.mutate()} disabled={!name.trim() || !testTypeId || createMutation.isPending}>
              {createMutation.isPending ? "Creating…" : "Create bank"}
            </Button>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
          </div>
        </div>
      )}

      {isLoading ? (
        <div className="rounded-[14px] border border-border bg-card p-8 text-center text-[13px] text-muted-foreground">
          Loading…
        </div>
      ) : total === 0 ? (
        <div className="rounded-[14px] border-[1.5px] border-dashed border-border bg-card p-8 text-center text-[13px] text-muted-foreground">
          No question banks match this search or filter.
        </div>
      ) : (
        <>
          <div className="overflow-x-auto rounded-[14px] border border-border bg-card">
            <div className="min-w-[560px]">
              <div className="grid grid-cols-[minmax(200px,1fr)_130px_80px_100px_16px] items-center gap-x-3.5 border-b border-border bg-popover px-[18px] py-2.5">
                <span className="text-[10.5px] font-bold uppercase tracking-[0.05em] text-muted-foreground">Bank</span>
                <span className="text-[10.5px] font-bold uppercase tracking-[0.05em] text-muted-foreground">Test type</span>
                <span className="text-right text-[10.5px] font-bold uppercase tracking-[0.05em] text-muted-foreground">Questions</span>
                <span className="text-[10.5px] font-bold uppercase tracking-[0.05em] text-muted-foreground">Updated</span>
                <span />
              </div>
              {pageRows.map((b) => (
                <button
                  key={b.id}
                  onClick={() => onOpen(b.id)}
                  className="grid w-full grid-cols-[minmax(200px,1fr)_130px_80px_100px_16px] items-center gap-x-3.5 border-b border-border bg-transparent px-[18px] py-3.5 text-left transition-colors last:border-b-0 hover:bg-accent"
                >
                  <span className="flex min-w-0 items-center gap-3">
                    <span className="flex h-[34px] w-[34px] flex-none items-center justify-center rounded-[9px] bg-accent text-primary">
                      <BookOpen size={17} />
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-[13.5px] font-semibold text-foreground">{b.name}</span>
                      <span className="mt-0.5 block truncate text-[11.5px] leading-snug text-muted-foreground">
                        {b.tags.length ? b.tags.join(" · ") : "No tags yet"}
                      </span>
                    </span>
                  </span>
                  <span className="min-w-0">
                    <span className="inline-flex max-w-full items-center truncate rounded-full border border-primary/35 bg-primary/[0.08] px-2.5 py-1 text-[11px] font-semibold text-primary">
                      {b.test_type.label}
                    </span>
                  </span>
                  <span className="text-right font-mono text-[13px] font-bold text-foreground">{b.questions_count}</span>
                  <span className="text-xs text-muted-foreground">{relativeTime(b.updated_at)}</span>
                  <span className="flex justify-end text-muted-foreground">
                    <ChevronRight size={16} />
                  </span>
                </button>
              ))}
            </div>
          </div>
          <Pager page={currentPage} total={total} pageSize={bankPageSize} onPage={setPage} onPageSize={(n) => { setBankPageSize(n); setPage(1); }} pageSizeOptions={[12, 24, 48, 96]} noun="banks" />
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- Bank editor

// ---------------------------------------------------------------- Question type multi-select

type TypeOption = { key: string; label: string; count?: number };

/** The question types present in a list of questions, with counts (most common first). */
function typeOptionsFor(questions: Pick<Question, "question_type_key">[], catalog: QuestionTypeDef[]): TypeOption[] {
  const counts = new Map<string, number>();
  questions.forEach((q) => counts.set(q.question_type_key, (counts.get(q.question_type_key) ?? 0) + 1));
  return [...counts.entries()]
    .map(([key, count]) => ({ key, label: qTypeLabel(key, catalog), count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

/** Multi-select filter / picker (question types by default) — empty selection = all. */
function TypeMultiSelect({
  options,
  value,
  onChange,
  heading = "Question type",
  allLabel = "All question types",
  noun = "question types",
  emptyText = "No questions yet.",
  icon = <Filter size={14} />,
}: {
  options: TypeOption[];
  value: Set<string>;
  onChange: (v: Set<string>) => void;
  heading?: string;
  allLabel?: string;
  noun?: string;
  emptyText?: string;
  icon?: React.ReactNode;
}) {
  const label =
    value.size === 0 ? allLabel : value.size === 1 ? options.find((o) => value.has(o.key))?.label ?? `1 ${noun}` : `${value.size} ${noun}`;
  const toggle = (key: string) => {
    const next = new Set(value);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    onChange(next);
  };
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          className={`flex h-10 items-center gap-2 rounded-[11px] border-[1.5px] px-3.5 text-[13px] font-semibold ${
            value.size ? "border-primary text-primary" : "border-input bg-card text-foreground"
          }`}
        >
          {icon} {label} <ChevronDown size={14} />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-[360px] w-64 overflow-y-auto">
        <DropdownMenuLabel>{heading}</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {options.map((o) => (
          <DropdownMenuCheckboxItem key={o.key} checked={value.has(o.key)} onSelect={(e) => e.preventDefault()} onCheckedChange={() => toggle(o.key)}>
            <span className="flex-1">{o.label}</span>
            {o.count !== undefined && <span className="ml-2 font-mono text-[11px] text-muted-foreground">{o.count}</span>}
          </DropdownMenuCheckboxItem>
        ))}
        {options.length === 0 && <div className="px-2 py-1.5 text-[12px] text-muted-foreground">{emptyText}</div>}
        {value.size > 0 && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => onChange(new Set())}>Clear selection</DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function BankEditor({ bankId, onBack }: { bankId: string; onBack: () => void }) {
  const qc = useQueryClient();
  const { data: bank, isLoading } = useQuery({
    queryKey: ["pr", "bank", bankId],
    queryFn: () => questionBankService.getBank(bankId),
  });
  const { data: catalog = [] } = useQuery({ queryKey: ["pr", "question-types"], queryFn: () => questionBankService.questionTypes() });
  const { data: testTypes = [] } = useQuery({ queryKey: ["pr", "test-types"], queryFn: () => testTypeService.list() });
  const { data: skills = [] } = useQuery({ queryKey: ["pr", "skills"], queryFn: () => skillService.list() });

  const [draft, setDraft] = useState<{ open: boolean; editing?: Question }>({ open: false });
  const [bulkOpen, setBulkOpen] = useState(false);
  const [toDelete, setToDelete] = useState<Question | null>(null);
  const [nameDraft, setNameDraft] = useState("");
  const [qSearch, setQSearch] = useState("");
  const [diffFilter, setDiffFilter] = useState("all");
  const [typeFilter, setTypeFilter] = useState<Set<string>>(new Set());
  const [skillFilter, setSkillFilter] = useState<Set<string>>(new Set());
  const [mandatoryOnly, setMandatoryOnly] = useState(false);
  const [copyOpen, setCopyOpen] = useState(false);
  const [qPage, setQPage] = useState(1);
  const [qPageSize, setQPageSize] = useState(Q_PAGE_SIZE);

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ["pr", "bank", bankId] });
    qc.invalidateQueries({ queryKey: ["pr", "banks"] });
  };

  useEffect(() => {
    if (bank) setNameDraft(bank.name);
  }, [bank]);

  useEffect(() => setQPage(1), [qSearch, diffFilter, typeFilter, skillFilter, mandatoryOnly]);

  const updateBank = useMutation({
    mutationFn: (body: { name?: string; test_type_id?: string }) => questionBankService.updateBank(bankId, body),
    onSuccess: () => {
      toast.success("Bank updated");
      invalidate();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const reorderMandatory = useMutation({
    mutationFn: (ids: string[]) => questionBankService.reorderMandatory(bankId, ids),
    onSuccess: () => invalidate(),
    onError: (e: Error) => toast.error(e.message),
  });

  const deleteQuestion = useMutation({
    mutationFn: (id: string) => questionBankService.deleteQuestion(id),
    onSuccess: () => {
      toast.success("Question deleted");
      setToDelete(null);
      invalidate();
    },
    onError: (e: Error) => {
      toast.error(e.message);
      setToDelete(null);
    },
  });

  const filteredQuestions = useMemo(() => {
    const list = bank?.questions ?? [];
    const s = qSearch.trim().toLowerCase();
    return list.filter((q) => {
      if (diffFilter !== "all" && q.difficulty !== diffFilter) return false;
      if (typeFilter.size > 0 && !typeFilter.has(q.question_type_key)) return false;
      if (skillFilter.size > 0 && !(q.skill_ids ?? []).some((id) => skillFilter.has(id))) return false;
      if (mandatoryOnly && q.mandatory_order == null) return false;
      if (s && !q.text.toLowerCase().includes(s) && !qTypeLabel(q.question_type_key, catalog).toLowerCase().includes(s))
        return false;
      return true;
    });
  }, [bank, qSearch, diffFilter, typeFilter, skillFilter, mandatoryOnly, catalog]);
  const typeOptions = useMemo(() => typeOptionsFor(bank?.questions ?? [], catalog), [bank, catalog]);
  const skillNameById = useMemo(() => new Map(skills.map((sk) => [sk.id, sk.name])), [skills]);
  // Skills used in this bank, with counts (most common first).
  const skillOptions = useMemo(() => {
    const counts = new Map<string, number>();
    (bank?.questions ?? []).forEach((q) => (q.skill_ids ?? []).forEach((id) => counts.set(id, (counts.get(id) ?? 0) + 1)));
    return [...counts.entries()]
      .map(([key, count]) => ({ key, label: skillNameById.get(key) ?? "Unknown skill", count }))
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
  }, [bank, skillNameById]);
  // The bank's mandatory questions in their order (SR 29/30).
  const mandatoryList = useMemo(
    () => (bank?.questions ?? []).filter((q) => q.mandatory_order != null).sort((a, b) => a.mandatory_order! - b.mandatory_order!),
    [bank],
  );
  const moveMandatory = (idx: number, dir: -1 | 1) => {
    const ids = mandatoryList.map((q) => q.id);
    const j = idx + dir;
    if (j < 0 || j >= ids.length) return;
    [ids[idx], ids[j]] = [ids[j], ids[idx]];
    reorderMandatory.mutate(ids);
  };

  const qTotalPages = Math.max(1, Math.ceil(filteredQuestions.length / qPageSize));
  const qCurrentPage = Math.min(qPage, qTotalPages);
  const qPageRows = filteredQuestions.slice((qCurrentPage - 1) * qPageSize, qCurrentPage * qPageSize);

  if (isLoading || !bank) return <p className="text-muted-foreground">Loading…</p>;

  const commitRename = () => {
    const next = nameDraft.trim();
    if (next && next !== bank.name) updateBank.mutate({ name: next });
    else setNameDraft(bank.name);
  };

  const bothPanelsClosed = !draft.open && !bulkOpen && !copyOpen;

  const diffBtn = (active: boolean) =>
    `h-9 rounded-[9px] border px-3.5 text-[12.5px] font-semibold capitalize ${
      active ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-foreground"
    }`;

  return (
    <div>
      <button
        onClick={onBack}
        className="mb-4 flex items-center gap-1.5 py-1 text-[13px] text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft size={15} /> All banks
      </button>

      {/* Editable header card */}
      <div className="mb-[18px] rounded-[var(--radius)] border border-border bg-card p-[22px] shadow-sm">
        <div className="flex flex-wrap items-center gap-3.5">
          <div className="min-w-[220px] flex-1">
            <label className="text-[11px] font-semibold uppercase tracking-[0.05em] text-muted-foreground">Bank name</label>
            <input
              value={nameDraft}
              onChange={(e) => setNameDraft(e.target.value)}
              onBlur={commitRename}
              onKeyDown={(e) => {
                if (e.key === "Enter") e.currentTarget.blur();
              }}
              className="mt-1.5 h-11 w-full rounded-[11px] border-[1.5px] border-input bg-background px-3.5 text-[15px] font-semibold text-foreground outline-none"
            />
          </div>
          <div>
            <label className="text-[11px] font-semibold uppercase tracking-[0.05em] text-muted-foreground">Type</label>
            <Select value={bank.test_type.id} onValueChange={(v) => updateBank.mutate({ test_type_id: v })}>
              <SelectTrigger className="mt-1.5 h-11 min-w-[180px] rounded-[11px] border-[1.5px] border-input bg-background text-[13.5px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {testTypes.map((t) => (
                  <SelectItem key={t.id} value={t.id}>
                    {t.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="self-end text-[12.5px] text-muted-foreground">
            <strong className="text-[16px] text-foreground">{bank.questions.length}</strong> questions
          </div>
          <button
            onClick={() => downloadQuestionBank(bank.name, bank.questions, catalog, skills).catch(() => toast.error("Could not build the download."))}
            disabled={bank.questions.length === 0}
            title="Download every question in the import format — edit it and re-import"
            className="flex h-11 items-center gap-1.5 self-end rounded-[11px] border border-border bg-card px-3.5 text-[12.5px] font-semibold text-foreground disabled:opacity-40"
          >
            <Download size={15} /> Download
          </button>
        </div>
      </div>

      {/* Mandatory questions, in the order tests ask them (SR 29/30) */}
      {mandatoryList.length > 0 && (
        <div className="mb-[18px] rounded-[var(--radius)] border border-border bg-card p-4 shadow-sm">
          <div className="mb-2.5 flex flex-wrap items-center gap-2">
            <Star size={15} className="text-primary" />
            <span className="text-[13px] font-bold text-foreground">Mandatory questions ({mandatoryList.length})</span>
            <span className="text-[12px] text-muted-foreground">Always included in tests from this bank, asked first in this order. Use the arrows to reorder.</span>
          </div>
          <div className="flex max-h-[260px] flex-col gap-1.5 overflow-y-auto">
            {mandatoryList.map((q, i) => (
              <div key={q.id} className="flex items-center gap-2.5 rounded-[9px] border border-border bg-background px-3 py-2">
                <span className="w-7 flex-none font-mono text-[12px] font-bold text-primary">#{i + 1}</span>
                <span className="min-w-0 flex-1 truncate text-[13px] text-foreground">{q.text}</span>
                <span className={diffPillClass(q.difficulty)}>{q.difficulty}</span>
                <button onClick={() => moveMandatory(i, -1)} disabled={i === 0 || reorderMandatory.isPending} title="Move up"
                  className="flex h-7 w-7 items-center justify-center rounded-md border border-border text-foreground disabled:opacity-30"><ArrowUp size={13} /></button>
                <button onClick={() => moveMandatory(i, 1)} disabled={i === mandatoryList.length - 1 || reorderMandatory.isPending} title="Move down"
                  className="flex h-7 w-7 items-center justify-center rounded-md border border-border text-foreground disabled:opacity-30"><ArrowDown size={13} /></button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Question filters + list */}
      {bank.questions.length > 0 && (
        <>
          <div className="mb-3.5 flex flex-wrap items-center gap-3">
            <div className="relative min-w-[220px] max-w-[380px] flex-1">
              <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <input
                value={qSearch}
                onChange={(e) => setQSearch(e.target.value)}
                placeholder="Search questions, question type…"
                className="h-10 w-full rounded-[11px] border-[1.5px] border-input bg-card pl-9 pr-3.5 text-[13px] text-foreground outline-none"
              />
            </div>
            <TypeMultiSelect options={typeOptions} value={typeFilter} onChange={setTypeFilter} />
            {skillOptions.length > 0 && (
              <TypeMultiSelect options={skillOptions} value={skillFilter} onChange={setSkillFilter}
                heading="Skill" allLabel="All skills" noun="skills" icon={<Tag size={14} />} />
            )}
            {mandatoryList.length > 0 && (
              <button onClick={() => setMandatoryOnly((v) => !v)}
                className={`flex h-10 items-center gap-1.5 rounded-[11px] border-[1.5px] px-3.5 text-[13px] font-semibold ${
                  mandatoryOnly ? "border-primary text-primary" : "border-input bg-card text-foreground"
                }`}>
                <Star size={14} /> Mandatory only
              </button>
            )}
            <div className="flex flex-wrap gap-2.5">
              {DIFF_FILTERS.map((d) => (
                <button key={d} onClick={() => setDiffFilter(d)} className={diffBtn(diffFilter === d)}>
                  {d === "all" ? "All" : d}
                </button>
              ))}
            </div>
          </div>

          {filteredQuestions.length === 0 ? (
            <div className="mb-3.5 rounded-[13px] border border-dashed border-border bg-card p-[26px] text-center text-[13px] text-muted-foreground">
              No questions match this search or these filters.
            </div>
          ) : (
            <div className="mb-4 flex flex-col gap-2.5">
              {qPageRows.map((q) => {
                const globalIdx = bank.questions.findIndex((x) => x.id === q.id);
                const hasOpts = q.options && q.options.length > 0;
                return (
                  <div key={q.id} className="rounded-[13px] border border-border bg-card p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex-1">
                        <div className="mb-2 flex flex-wrap items-center gap-2.5">
                          <span className="font-mono text-[12px] font-bold text-muted-foreground">Q{globalIdx + 1}</span>
                          <span className={diffPillClass(q.difficulty)}>{q.difficulty}</span>
                          <span className="inline-flex items-center rounded-full bg-accent px-2 py-0.5 text-[10px] font-bold text-muted-foreground">
                            {qTypeLabel(q.question_type_key, catalog)}
                          </span>
                          <span className="inline-flex items-center rounded-full border border-primary/35 bg-primary/[0.08] px-2 py-0.5 text-[10px] font-bold text-primary">
                            {bank.test_type.label}
                          </span>
                          {(() => {
                            const fam = familyOf(q.question_type_key, catalog);
                            if (fam !== "code" && fam !== "sql") return null;
                            return isCodeConfigComplete(fam, q.correct) ? (
                              <span className="inline-flex items-center rounded-full border border-border bg-card px-2 py-0.5 text-[10px] font-bold text-muted-foreground" title="Coding / SQL questions are taken in the student web app">Web only</span>
                            ) : (
                              <span className="inline-flex items-center rounded-full border border-[hsl(var(--chart-3))]/50 bg-[hsl(var(--chart-3))]/[0.1] px-2 py-0.5 text-[10px] font-bold text-[hsl(var(--chart-3))]" title="Open the question and add test cases (or a schema + expected output) so the code runner can grade it">Needs test cases</span>
                            );
                          })()}
                          {q.mandatory_order != null && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-primary px-2 py-0.5 text-[10px] font-bold text-primary-foreground">
                              <Star size={10} /> Mandatory #{mandatoryList.findIndex((m) => m.id === q.id) + 1}
                            </span>
                          )}
                          {(q.skill_ids ?? []).map((id) => (
                            <span key={id} className="inline-flex items-center gap-1 rounded-full border border-border bg-background px-2 py-0.5 text-[10px] font-semibold text-foreground">
                              <Tag size={10} /> {skillNameById.get(id) ?? "Unknown skill"}
                            </span>
                          ))}
                        </div>
                        <div className="text-[13.5px] leading-[1.45] text-foreground">{q.text}</div>
                        {hasOpts ? (
                          <div className="mt-2.5 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                            {q.options.map((o, oi) => (
                              <span
                                key={oi}
                                className={`inline-flex items-center gap-1.5 rounded-[8px] px-2.5 py-1.5 text-[12.5px] ${
                                  o.is_correct
                                    ? "border border-primary/40 bg-primary/[0.08] font-semibold text-primary"
                                    : "border border-border bg-background text-muted-foreground"
                                }`}
                              >
                                {o.is_correct && <Check size={12} className="flex-none" />}
                                <span className="truncate">{o.text}</span>
                              </span>
                            ))}
                          </div>
                        ) : (
                          summarize(q, catalog) && (
                            <div className="mt-2 text-[12px] text-muted-foreground">{summarize(q, catalog)}</div>
                          )
                        )}
                      </div>
                      <div className="flex gap-1.5">
                        <button
                          onClick={() => {
                            setBulkOpen(false);
                            setDraft({ open: true, editing: q });
                          }}
                          className="flex h-[34px] w-[34px] items-center justify-center rounded-[9px] border border-border bg-card text-foreground hover:bg-accent"
                        >
                          <Pencil size={15} />
                        </button>
                        <button
                          onClick={() => setToDelete(q)}
                          className="flex h-[34px] w-[34px] items-center justify-center rounded-[9px] border border-border bg-card text-destructive hover:bg-accent"
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
              <Pager page={qCurrentPage} total={filteredQuestions.length} pageSize={qPageSize} onPage={setQPage} onPageSize={(n) => { setQPageSize(n); setQPage(1); }} noun="questions" />
            </div>
          )}
        </>
      )}

      {/* Inline draft panel */}
      {draft.open && (
        <QuestionDraftPanel
          key={draft.editing?.id ?? "new"}
          bankId={bankId}
          catalog={catalog}
          testTypes={testTypes}
          bankTestTypeId={bank.test_type.id}
          skills={skills}
          editing={draft.editing}
          onClose={() => setDraft({ open: false })}
          onSaved={() => {
            setDraft({ open: false });
            invalidate();
          }}
        />
      )}

      {/* Inline bulk upload panel */}
      {bulkOpen && (
        <BulkUploadPanel
          bankId={bankId}
          catalog={catalog}
          bankTestTypeLabel={bank.test_type.label}
          skills={skills}
          onClose={() => setBulkOpen(false)}
          onDone={() => {
            setBulkOpen(false);
            invalidate();
          }}
        />
      )}

      {/* Inline copy-from-bank panel */}
      {copyOpen && (
        <CopyFromBankPanel
          bankId={bankId}
          catalog={catalog}
          onClose={() => setCopyOpen(false)}
          onDone={() => {
            setCopyOpen(false);
            invalidate();
          }}
        />
      )}

      {/* CTA tiles */}
      {bothPanelsClosed && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <button
            onClick={() => setDraft({ open: true })}
            className="flex h-12 items-center justify-center gap-2 rounded-[12px] border-[1.5px] border-dashed border-border bg-card px-5 text-[13.5px] font-semibold text-primary hover:bg-accent"
          >
            <Plus size={16} /> Add a question
          </button>
          <button
            onClick={() => setBulkOpen(true)}
            className="flex h-12 items-center justify-center gap-2 rounded-[12px] border-[1.5px] border-dashed border-border bg-card px-5 text-[13.5px] font-semibold text-primary hover:bg-accent"
          >
            <Upload size={16} /> Bulk upload
          </button>
          <button
            onClick={() => setCopyOpen(true)}
            className="flex h-12 items-center justify-center gap-2 rounded-[12px] border-[1.5px] border-dashed border-border bg-card px-5 text-[13.5px] font-semibold text-primary hover:bg-accent"
          >
            <Copy size={16} /> Add from existing bank
          </button>
        </div>
      )}

      <ConfirmDialog
        open={!!toDelete}
        onOpenChange={(o) => !o && setToDelete(null)}
        title="Delete this question?"
        confirmLabel="Delete"
        loading={deleteQuestion.isPending}
        onConfirm={() => toDelete && deleteQuestion.mutate(toDelete.id)}
      />
    </div>
  );
}

// ---------------------------------------------------------------- Inline question draft

function QuestionDraftPanel({
  bankId,
  catalog,
  testTypes,
  bankTestTypeId,
  skills,
  editing,
  onClose,
  onSaved,
}: {
  bankId: string;
  catalog: QuestionTypeDef[];
  testTypes: { id: string; label: string }[];
  bankTestTypeId: string;
  skills: Skill[];
  editing?: Question;
  onClose: () => void;
  onSaved: () => void;
}) {
  const initialType = editing?.question_type_key ?? catalog[0]?.key ?? "single_choice";
  const c0 = (editing?.correct ?? {}) as Record<string, unknown>;
  const asStr = (v: unknown, d = "") => (typeof v === "string" ? v : d);
  const asNum = (v: unknown, d = 0) => (typeof v === "number" ? v : d);
  const asStrArr = (v: unknown) => (Array.isArray(v) ? v.map((x) => String(x)) : []);

  const [text, setText] = useState(editing?.text ?? "");
  const [typeKey, setTypeKey] = useState(initialType);
  const [difficulty, setDifficulty] = useState(editing?.difficulty ?? "medium");
  const [marks, setMarks] = useState(editing?.marks ?? 1);
  const [referenceAnswer, setReferenceAnswer] = useState(editing?.reference_answer ?? "");
  const [skillIds, setSkillIds] = useState<Set<string>>(new Set(editing?.skill_ids ?? []));
  const [mandatory, setMandatory] = useState(editing?.mandatory_order != null);
  // Active skills, plus any inactive ones this question is already tagged with (so they stay visible).
  const skillPickerOptions = skills
    .filter((sk) => sk.is_active || skillIds.has(sk.id))
    .map((sk) => ({ key: sk.id, label: sk.is_active ? sk.name : `${sk.name} (inactive)` }));
  // choice
  const [options, setOptions] = useState<QuestionOption[]>(
    editing?.options?.length ? editing.options : defaultOptionsFor(initialType),
  );
  // short (answer key)
  const [answer, setAnswer] = useState(asStr(c0.answer));
  const [alternates, setAlternates] = useState(asStrArr(c0.alternates).join(", "));
  // match (left↔right pairs)
  const [pairs, setPairs] = useState<{ left: string; right: string }[]>(
    Array.isArray(c0.pairs) && c0.pairs.length
      ? (c0.pairs as unknown[]).map((p) => {
          const o = (p ?? {}) as Record<string, unknown>;
          return { left: asStr(o.left), right: asStr(o.right) };
        })
      : [{ left: "", right: "" }, { left: "", right: "" }],
  );
  // order (correct sequence)
  const [orderItems, setOrderItems] = useState<string[]>(
    Array.isArray(c0.items) && c0.items.length ? asStrArr(c0.items) : ["", ""],
  );
  // code / sql (SR 17 — runner config; legacy {lang, starter, tests} rows are upgraded on open)
  const [coding, setCoding] = useState<CodingConfig>(() => normalizeCodingConfig(c0));
  const [sqlCfg, setSqlCfg] = useState<SqlConfig>(() => normalizeSqlConfig(c0));
  // passage
  const [passage, setPassage] = useState(asStr(c0.passage));
  const [sub, setSub] = useState(asStr(c0.sub));
  const [subOptions, setSubOptions] = useState<string[]>(
    Array.isArray(c0.subOptions) && c0.subOptions.length ? asStrArr(c0.subOptions) : ["", "", "", ""],
  );
  const [subCorrect, setSubCorrect] = useState(asNum(c0.subCorrect));
  // rating
  const [ratingMax, setRatingMax] = useState(asNum(c0.max, 5));
  const [lowLabel, setLowLabel] = useState(asStr(c0.lowLabel));
  const [highLabel, setHighLabel] = useState(asStr(c0.highLabel));
  // upload
  const [uploadKind, setUploadKind] = useState(asStr(c0.uploadKind, "file"));
  // record
  const [recordLimit, setRecordLimit] = useState(asStr(c0.recordLimit, "2 min"));

  const def = useMemo(() => catalog.find((c) => c.key === typeKey), [catalog, typeKey]);
  const family = def?.family ?? "single";
  const isChoice = family === "single" || family === "multi";
  const fixedChoice = typeKey === "true_false" || typeKey === "yes_no";

  const grouped = useMemo(() => {
    const map = new Map<string, QuestionTypeDef[]>();
    for (const c of catalog) {
      const list = map.get(c.category) ?? [];
      list.push(c);
      map.set(c.category, list);
    }
    return Array.from(map.entries());
  }, [catalog]);

  // Switching type resets family-specific inputs so stale data never leaks across types.
  function changeType(next: string) {
    setTypeKey(next);
    setOptions(defaultOptionsFor(next));
    setAnswer("");
    setAlternates("");
    setPairs([{ left: "", right: "" }, { left: "", right: "" }]);
    setOrderItems(["", ""]);
    setCoding(normalizeCodingConfig(null));
    setSqlCfg(normalizeSqlConfig(null));
    setPassage("");
    setSub("");
    setSubOptions(["", "", "", ""]);
    setSubCorrect(0);
    setRatingMax(5);
    setLowLabel("");
    setHighLabel("");
    setUploadKind(next === "image_upload" ? "image" : "file");
    setRecordLimit("2 min");
    setReferenceAnswer("");
  }

  /** Assemble the per-family save payload. Choice families use `options[].is_correct`; every other
   *  family stores its answer key / render config in the generic `correct` JSON bag. */
  function buildBody(): QuestionInput {
    const base = { text: text.trim(), question_type_key: typeKey, difficulty, marks };
    const trimmedOpts = options
      .map((o) => ({ text: o.text.trim(), is_correct: !!o.is_correct }))
      .filter((o) => o.text);
    switch (family) {
      case "single":
      case "multi":
        return { ...base, options: trimmedOpts, correct: null, reference_answer: null };
      case "short": {
        const alt = alternates.split(",").map((s) => s.trim()).filter(Boolean);
        return { ...base, options: [], reference_answer: null, correct: { answer: answer.trim(), ...(alt.length ? { alternates: alt } : {}) } };
      }
      case "long":
        return { ...base, options: [], correct: null, reference_answer: referenceAnswer.trim() || null };
      case "match": {
        const pp = pairs.map((p) => ({ left: p.left.trim(), right: p.right.trim() })).filter((p) => p.left && p.right);
        return { ...base, options: [], reference_answer: null, correct: { pairs: pp } };
      }
      case "order":
        return { ...base, options: [], reference_answer: null, correct: { items: orderItems.map((s) => s.trim()).filter(Boolean) } };
      case "code":
        // The reference solution stays in reference_answer (never sent to students); the runner config in `correct`.
        return { ...base, options: [], reference_answer: referenceAnswer.trim() || null, correct: codingConfigPayload(coding) };
      case "sql":
        return { ...base, options: [], reference_answer: null, correct: sqlConfigPayload(sqlCfg) };
      case "passage": {
        const raw = subOptions.map((s) => s.trim());
        const keptIdx = raw.map((s, i) => (s ? i : -1)).filter((i) => i >= 0);
        return { ...base, options: [], reference_answer: null, correct: { passage: passage.trim(), sub: sub.trim(), subOptions: raw.filter(Boolean), subCorrect: Math.max(0, keptIdx.indexOf(subCorrect)) } };
      }
      case "rating":
        return { ...base, options: [], reference_answer: null, correct: { max: ratingMax, ...(lowLabel.trim() ? { lowLabel: lowLabel.trim() } : {}), ...(highLabel.trim() ? { highLabel: highLabel.trim() } : {}) } };
      case "upload":
        return { ...base, options: [], correct: { uploadKind }, reference_answer: referenceAnswer.trim() || null };
      case "record":
        return { ...base, options: [], reference_answer: null, correct: { recordLimit } };
      default:
        return { ...base, options: [], correct: null, reference_answer: referenceAnswer.trim() || null };
    }
  }

  /** First blocking issue that would make a question unusable — a human message, or null. */
  function problem(): string | null {
    if (!text.trim()) return "Enter the question text.";
    const nonEmpty = options.filter((o) => o.text.trim());
    if (family === "single" || family === "multi") {
      if (nonEmpty.length < 2) return "Add at least 2 options.";
      if (!nonEmpty.some((o) => o.is_correct)) return `Mark the correct ${family === "multi" ? "option(s)." : "option."}`;
    } else if (family === "short") {
      if (!answer.trim()) return "Enter the accepted answer.";
    } else if (family === "match") {
      if (pairs.filter((p) => p.left.trim() && p.right.trim()).length < 1) return "Add at least one complete match pair.";
    } else if (family === "order") {
      if (orderItems.filter((s) => s.trim()).length < 2) return "Add at least 2 items to sequence.";
    } else if (family === "passage") {
      if (!passage.trim()) return "Add the passage text.";
      if (subOptions.filter((s) => s.trim()).length < 2) return "Add at least 2 sub-question options.";
    } else if (family === "code") {
      if (!coding.languages.length) return "Pick at least one language.";
      const cases = meaningfulTestCases(coding);
      if (!cases.length) return "Add at least one test case with an expected output.";
      if (cases.some((t) => !t.expected_output.trim())) return "Every test case needs an expected output — paste a reference solution and use \"Run → fill expected outputs\".";
    } else if (family === "sql") {
      if (!sqlCfg.schema_sql.trim()) return "Add the schema (CREATE / INSERT statements).";
      if (!sqlCfg.reference_query.trim() && !(sqlCfg.expected_output ?? "").trim()) return "Add a reference query or the expected output.";
    }
    return null;
  }

  const save = useMutation({
    mutationFn: () => {
      const body = { ...buildBody(), skill_ids: [...skillIds], mandatory };
      return editing ? questionBankService.updateQuestion(editing.id, body) : questionBankService.addQuestion(bankId, body);
    },
    onSuccess: () => {
      toast.success(editing ? "Question updated" : "Question added");
      onSaved();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  function handleSave() {
    const p = problem();
    if (p) {
      toast.error(p);
      return;
    }
    save.mutate();
  }

  function pickCorrect(idx: number) {
    setOptions((prev) =>
      prev.map((o, i) => {
        if (family === "single") return { ...o, is_correct: i === idx };
        return i === idx ? { ...o, is_correct: !o.is_correct } : o;
      }),
    );
  }

  const fieldSelect =
    "mt-1.5 block h-11 w-full max-w-[460px] rounded-[11px] border-[1.5px] border-input bg-background text-[13.5px]";
  const label = "text-[11px] font-semibold uppercase tracking-[0.05em] text-muted-foreground";
  const miniInput = "h-[42px] w-full rounded-[11px] border-[1.5px] border-input bg-background px-3.5 text-[13.5px] text-foreground outline-none focus:border-primary";

  /** The type-specific answer/config editor. */
  function renderEditor() {
    if (isChoice) {
      const multi = family === "multi";
      return (
        <div>
          <div className="mb-2.5 text-[12px] font-semibold text-foreground">
            Options{" "}
            <span className="font-medium text-muted-foreground">
              · tap the {multi ? "boxes to mark every correct answer" : "circle to mark the correct answer"}
            </span>
          </div>
          <div className="flex flex-col gap-2.5">
            {options.map((o, i) => (
              <div key={i} className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => pickCorrect(i)}
                  className={`flex h-[22px] w-[22px] flex-none items-center justify-center border-2 ${multi ? "rounded-[6px]" : "rounded-full"} ${o.is_correct ? "border-primary bg-primary" : "border-input bg-background"}`}
                >
                  {o.is_correct && (multi ? <Check size={13} className="text-white" /> : <span className="h-2 w-2 rounded-full bg-white" />)}
                </button>
                {fixedChoice ? (
                  <span className="flex-1 px-1 text-[13.5px] font-semibold text-foreground">{o.text}</span>
                ) : (
                  <Input
                    value={o.text}
                    onChange={(e) => setOptions((prev) => prev.map((x, xi) => (xi === i ? { ...x, text: e.target.value } : x)))}
                    placeholder={`Option ${i + 1}`}
                    className="h-[42px] flex-1"
                  />
                )}
                {!fixedChoice && options.length > 2 && (
                  <button
                    type="button"
                    onClick={() => setOptions((prev) => prev.filter((_, xi) => xi !== i))}
                    className="flex h-[34px] w-[34px] flex-none items-center justify-center rounded-[9px] border border-border bg-card text-destructive hover:bg-accent"
                  >
                    <Trash2 size={15} />
                  </button>
                )}
              </div>
            ))}
          </div>
          {!fixedChoice && options.length < 6 && (
            <Button variant="outline" size="sm" className="mt-2.5" onClick={() => setOptions((prev) => [...prev, { text: "", is_correct: false }])}>
              <Plus size={14} /> Add option
            </Button>
          )}
        </div>
      );
    }

    if (family === "short") {
      const numeric = typeKey === "numerical" || typeKey === "integer";
      return (
        <div className="flex flex-col gap-3">
          <div>
            <label className={label}>Accepted answer</label>
            <input
              value={answer}
              onChange={(e) => setAnswer(e.target.value)}
              inputMode={numeric ? "numeric" : "text"}
              placeholder={numeric ? "e.g. 42" : "e.g. const"}
              className={`${miniInput} mt-1.5 max-w-[460px]`}
            />
          </div>
          <div>
            <label className={label}>Also accept (comma-separated, optional)</label>
            <input
              value={alternates}
              onChange={(e) => setAlternates(e.target.value)}
              placeholder="forty-two, 42.0"
              className={`${miniInput} mt-1.5 max-w-[460px]`}
            />
          </div>
        </div>
      );
    }

    if (family === "long") {
      return (
        <div>
          <label className={label}>Reference answer / rubric (optional)</label>
          <textarea
            value={referenceAnswer}
            onChange={(e) => setReferenceAnswer(e.target.value)}
            placeholder="Model answer or grading rubric…"
            className="mt-1.5 min-h-[90px] w-full rounded-[11px] border-[1.5px] border-input bg-background p-3 text-[13.5px] leading-[1.5] text-foreground outline-none"
          />
        </div>
      );
    }

    if (family === "match") {
      return (
        <div>
          <div className="mb-2.5 text-[12px] font-semibold text-foreground">
            Match pairs <span className="font-medium text-muted-foreground">· left item ↔ its correct right item</span>
          </div>
          <div className="flex flex-col gap-2.5">
            {pairs.map((p, i) => (
              <div key={i} className="flex items-center gap-2.5">
                <Input value={p.left} onChange={(e) => setPairs((prev) => prev.map((x, xi) => (xi === i ? { ...x, left: e.target.value } : x)))} placeholder={`Left ${i + 1}`} className="h-[42px] flex-1" />
                <span className="flex-none text-muted-foreground">↔</span>
                <Input value={p.right} onChange={(e) => setPairs((prev) => prev.map((x, xi) => (xi === i ? { ...x, right: e.target.value } : x)))} placeholder={`Right ${i + 1}`} className="h-[42px] flex-1" />
                {pairs.length > 1 && (
                  <button type="button" onClick={() => setPairs((prev) => prev.filter((_, xi) => xi !== i))} className="flex h-[34px] w-[34px] flex-none items-center justify-center rounded-[9px] border border-border bg-card text-destructive hover:bg-accent">
                    <Trash2 size={15} />
                  </button>
                )}
              </div>
            ))}
          </div>
          {pairs.length < 8 && (
            <Button variant="outline" size="sm" className="mt-2.5" onClick={() => setPairs((prev) => [...prev, { left: "", right: "" }])}>
              <Plus size={14} /> Add pair
            </Button>
          )}
        </div>
      );
    }

    if (family === "order") {
      const move = (idx: number, dir: -1 | 1) =>
        setOrderItems((prev) => {
          const j = idx + dir;
          if (j < 0 || j >= prev.length) return prev;
          const next = [...prev];
          [next[idx], next[j]] = [next[j], next[idx]];
          return next;
        });
      return (
        <div>
          <div className="mb-2.5 text-[12px] font-semibold text-foreground">
            Items <span className="font-medium text-muted-foreground">· enter them in the correct order</span>
          </div>
          <div className="flex flex-col gap-2.5">
            {orderItems.map((it, i) => (
              <div key={i} className="flex items-center gap-2.5">
                <span className="flex h-[22px] w-[22px] flex-none items-center justify-center rounded-full bg-accent font-mono text-[11px] font-bold text-muted-foreground">{i + 1}</span>
                <Input value={it} onChange={(e) => setOrderItems((prev) => prev.map((x, xi) => (xi === i ? e.target.value : x)))} placeholder={`Step ${i + 1}`} className="h-[42px] flex-1" />
                <button type="button" onClick={() => move(i, -1)} className="flex h-[34px] w-[34px] flex-none items-center justify-center rounded-[9px] border border-border bg-card text-foreground hover:bg-accent"><ChevronUp size={15} /></button>
                <button type="button" onClick={() => move(i, 1)} className="flex h-[34px] w-[34px] flex-none items-center justify-center rounded-[9px] border border-border bg-card text-foreground hover:bg-accent"><ChevronDown size={15} /></button>
                {orderItems.length > 2 && (
                  <button type="button" onClick={() => setOrderItems((prev) => prev.filter((_, xi) => xi !== i))} className="flex h-[34px] w-[34px] flex-none items-center justify-center rounded-[9px] border border-border bg-card text-destructive hover:bg-accent"><Trash2 size={15} /></button>
                )}
              </div>
            ))}
          </div>
          {orderItems.length < 8 && (
            <Button variant="outline" size="sm" className="mt-2.5" onClick={() => setOrderItems((prev) => [...prev, ""])}>
              <Plus size={14} /> Add item
            </Button>
          )}
        </div>
      );
    }

    if (family === "code" || family === "sql") {
      return (
        <CodeQuestionFields
          family={family}
          coding={coding}
          sql={sqlCfg}
          onCoding={setCoding}
          onSql={setSqlCfg}
          referenceSolution={referenceAnswer}
          onReferenceSolution={setReferenceAnswer}
        />
      );
    }

    if (family === "passage") {
      const pickSub = (i: number) => setSubCorrect(i);
      return (
        <div className="flex flex-col gap-3">
          <div>
            <label className={label}>Passage</label>
            <textarea value={passage} onChange={(e) => setPassage(e.target.value)} placeholder="Paste the reading passage…" className="mt-1.5 min-h-[110px] w-full rounded-[11px] border-[1.5px] border-input bg-background p-3 text-[13px] leading-[1.6] text-foreground outline-none" />
          </div>
          <div>
            <label className={label}>Sub-question</label>
            <input value={sub} onChange={(e) => setSub(e.target.value)} placeholder="Question about the passage…" className={`${miniInput} mt-1.5`} />
          </div>
          <div>
            <div className="mb-2 text-[12px] font-semibold text-foreground">Sub-question options <span className="font-medium text-muted-foreground">· tap the circle to mark the correct one</span></div>
            <div className="flex flex-col gap-2.5">
              {subOptions.map((o, i) => (
                <div key={i} className="flex items-center gap-2.5">
                  <button type="button" onClick={() => pickSub(i)} className={`flex h-[22px] w-[22px] flex-none items-center justify-center rounded-full border-2 ${subCorrect === i ? "border-primary bg-primary" : "border-input bg-background"}`}>
                    {subCorrect === i && <span className="h-2 w-2 rounded-full bg-white" />}
                  </button>
                  <Input value={o} onChange={(e) => setSubOptions((prev) => prev.map((x, xi) => (xi === i ? e.target.value : x)))} placeholder={`Option ${i + 1}`} className="h-[42px] flex-1" />
                  {subOptions.length > 2 && (
                    <button type="button" onClick={() => setSubOptions((prev) => prev.filter((_, xi) => xi !== i))} className="flex h-[34px] w-[34px] flex-none items-center justify-center rounded-[9px] border border-border bg-card text-destructive hover:bg-accent"><Trash2 size={15} /></button>
                  )}
                </div>
              ))}
            </div>
            {subOptions.length < 6 && (
              <Button variant="outline" size="sm" className="mt-2.5" onClick={() => setSubOptions((prev) => [...prev, ""])}>
                <Plus size={14} /> Add option
              </Button>
            )}
          </div>
        </div>
      );
    }

    if (family === "rating") {
      return (
        <div className="flex flex-col gap-3">
          <div>
            <label className={label}>Scale</label>
            <div className="mt-1.5 flex flex-wrap gap-2.5">
              {RATING_SCALES.map((n) => (
                <button key={n} type="button" onClick={() => setRatingMax(n)} className={`h-9 rounded-[9px] border px-3.5 text-[12.5px] font-semibold ${ratingMax === n ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-foreground"}`}>
                  1–{n}
                </button>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={label}>Low label (optional)</label>
              <input value={lowLabel} onChange={(e) => setLowLabel(e.target.value)} placeholder="Strongly disagree" className={`${miniInput} mt-1.5`} />
            </div>
            <div>
              <label className={label}>High label (optional)</label>
              <input value={highLabel} onChange={(e) => setHighLabel(e.target.value)} placeholder="Strongly agree" className={`${miniInput} mt-1.5`} />
            </div>
          </div>
        </div>
      );
    }

    if (family === "upload") {
      return (
        <div className="flex flex-col gap-3">
          <div>
            <label className={label}>Accepted upload</label>
            <select value={uploadKind} onChange={(e) => setUploadKind(e.target.value)} className={`${miniInput} mt-1.5 max-w-[200px]`}>
              {UPLOAD_KINDS.map((k) => <option key={k} value={k}>{humanize(k)}</option>)}
            </select>
          </div>
          <div>
            <label className={label}>Instructions to the student (optional)</label>
            <textarea value={referenceAnswer} onChange={(e) => setReferenceAnswer(e.target.value)} placeholder="What to upload and how it will be assessed…" className="mt-1.5 min-h-[70px] w-full rounded-[11px] border-[1.5px] border-input bg-background p-3 text-[13.5px] leading-[1.5] text-foreground outline-none" />
          </div>
          <div className="text-[11.5px] text-muted-foreground">Reviewed and graded manually.</div>
        </div>
      );
    }

    if (family === "record") {
      return (
        <div>
          <label className={label}>Recording limit</label>
          <select value={recordLimit} onChange={(e) => setRecordLimit(e.target.value)} className={`${miniInput} mt-1.5 max-w-[200px]`}>
            {RECORD_LIMITS.map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
          <div className="mt-1.5 text-[11.5px] text-muted-foreground">Evaluated by AI against the reference answer.</div>
        </div>
      );
    }

    return null;
  }

  return (
    <div className="flex flex-col gap-4 rounded-[14px] border-[1.5px] border-primary/40 bg-card p-5">
      <div className="text-[13px] font-bold text-foreground">{editing ? "Edit question" : "Question"}</div>

      <div>
        <label className={label}>Question type</label>
        <Select value={typeKey} onValueChange={changeType}>
          <SelectTrigger className={fieldSelect}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent className="max-h-72">
            {grouped.map(([cat, items]) => (
              <SelectGroup key={cat}>
                <SelectLabel>{humanize(cat)}</SelectLabel>
                {items.map((c) => (
                  <SelectItem key={c.key} value={c.key}>
                    {c.name}
                  </SelectItem>
                ))}
              </SelectGroup>
            ))}
          </SelectContent>
        </Select>
        <div className="mt-1.5 text-[11.5px] text-muted-foreground">{evaluationHint(def)}</div>
      </div>

      <div>
        <label className={label}>Test type</label>
        <Select value={bankTestTypeId} disabled>
          <SelectTrigger className={fieldSelect}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {testTypes.map((t) => (
              <SelectItem key={t.id} value={t.id}>
                {t.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <div className="mt-1.5 text-[11.5px] text-muted-foreground">
          Which test this question belongs to — inherited from the bank's test type.
        </div>
      </div>

      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="Type the question…"
        className="min-h-[70px] w-full rounded-[11px] border-[1.5px] border-input bg-background p-3 text-[13.5px] leading-[1.5] text-foreground outline-none"
      />

      {renderEditor()}

      <div className="flex flex-wrap items-end gap-6">
        <div>
          <div className="mb-2.5 text-[12px] font-semibold text-foreground">Difficulty</div>
          <div className="flex flex-wrap gap-2.5">
            {DIFFICULTIES.map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setDifficulty(d)}
                className={`h-9 rounded-[9px] border px-3.5 text-[12.5px] font-semibold capitalize ${
                  difficulty === d ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-foreground"
                }`}
              >
                {d}
              </button>
            ))}
          </div>
        </div>
        <div>
          <div className="mb-2.5 text-[12px] font-semibold text-foreground">Marks</div>
          <input
            value={marks}
            onChange={(e) => setMarks(Math.max(0, +e.target.value || 0))}
            className="h-9 w-[70px] rounded-[9px] border-[1.5px] border-input bg-background text-center font-mono text-[13px] text-foreground outline-none focus:border-primary"
          />
        </div>
        <div>
          <div className="mb-2.5 text-[12px] font-semibold text-foreground">Skills</div>
          <TypeMultiSelect options={skillPickerOptions} value={skillIds} onChange={setSkillIds}
            heading="Skill" allLabel="No skills" noun="skills" icon={<Tag size={14} />}
            emptyText="No skills yet — add them in the Skills tab." />
        </div>
        <div>
          <div className="mb-2.5 text-[12px] font-semibold text-foreground">Mandatory</div>
          <button type="button" onClick={() => setMandatory((v) => !v)} className="flex h-10 items-center gap-2.5 text-[12px] text-muted-foreground">
            <span className={`relative h-5 w-9 rounded-full transition-colors ${mandatory ? "bg-primary" : "bg-muted"}`}>
              <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white transition-all ${mandatory ? "left-[18px]" : "left-0.5"}`} />
            </span>
            {mandatory ? "Always included, asked first" : "Picked at random"}
          </button>
        </div>
      </div>

      <div className="flex gap-2.5">
        <Button
          className="h-11 rounded-[11px] px-[22px]"
          onClick={handleSave}
          disabled={!text.trim() || save.isPending}
        >
          {save.isPending ? "Saving…" : "Save question"}
        </Button>
        <Button variant="outline" className="h-11 rounded-[11px]" onClick={onClose}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Copy questions from another bank (SR 33)

function CopyFromBankPanel({
  bankId,
  catalog,
  onClose,
  onDone,
}: {
  bankId: string;
  catalog: QuestionTypeDef[];
  onClose: () => void;
  onDone: () => void;
}) {
  const [sourceId, setSourceId] = useState("");
  const [search, setSearch] = useState("");
  const [diff, setDiff] = useState("all");
  const [types, setTypes] = useState<Set<string>>(new Set());
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(Q_PAGE_SIZE);

  const banksQ = useQuery({ queryKey: ["pr", "banks", "all"], queryFn: () => questionBankService.listBanks() });
  const banks: QuestionBankListItem[] = (banksQ.data ?? []).filter((b) => b.id !== bankId && b.questions_count > 0);
  const sourceQ = useQuery({
    queryKey: ["pr", "bank", sourceId],
    queryFn: () => questionBankService.getBank(sourceId),
    enabled: !!sourceId,
  });
  const sourceQuestions = sourceQ.data?.questions ?? [];

  useEffect(() => {
    setPicked(new Set());
    setTypes(new Set());
    setDiff("all");
    setSearch("");
  }, [sourceId]);
  useEffect(() => setPage(1), [search, diff, types, sourceId]);

  const shown = useMemo(() => {
    const term = search.trim().toLowerCase();
    return sourceQuestions.filter(
      (q) =>
        (diff === "all" || q.difficulty === diff) &&
        (types.size === 0 || types.has(q.question_type_key)) &&
        (!term || q.text.toLowerCase().includes(term)),
    );
  }, [sourceQuestions, search, diff, types]);
  const typeOptions = useMemo(() => typeOptionsFor(sourceQuestions, catalog), [sourceQuestions, catalog]);
  const pageRows = shown.slice((page - 1) * pageSize, page * pageSize);
  const allShownPicked = shown.length > 0 && shown.every((q) => picked.has(q.id));

  const toggle = (id: string) =>
    setPicked((prev) => {
      const n = new Set(prev);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const toggleShown = () =>
    setPicked((prev) => {
      const n = new Set(prev);
      if (allShownPicked) shown.forEach((q) => n.delete(q.id));
      else shown.forEach((q) => n.add(q.id));
      return n;
    });

  const copyMut = useMutation({
    mutationFn: () => questionBankService.copyQuestions(bankId, [...picked]),
    onSuccess: (res) => {
      toast.success(`Added ${res.created} question${res.created === 1 ? "" : "s"} to this bank`);
      onDone();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <div className="flex flex-col gap-4 rounded-[14px] border-[1.5px] border-primary/40 bg-card p-5">
      <div>
        <div className="text-[13px] font-bold text-foreground">Add questions from an existing bank</div>
        <div className="mt-1 text-[12px] leading-[1.5] text-muted-foreground">
          Pick a bank, filter, and tick the questions to copy into this one. Copies are independent — editing them never changes the original bank. Use this to build a subset bank.
        </div>
      </div>

      <Select value={sourceId} onValueChange={setSourceId}>
        <SelectTrigger className="h-10 max-w-[520px] rounded-[11px] border-[1.5px] border-input bg-background text-[13px]">
          <SelectValue placeholder={banksQ.isLoading ? "Loading banks…" : "Choose a bank to copy from…"} />
        </SelectTrigger>
        <SelectContent>
          {banks.map((b) => (
            <SelectItem key={b.id} value={b.id}>
              {b.name} · {b.test_type.label} · {b.questions_count} q{b.tags.length ? ` · ${b.tags.join(", ")}` : ""}
            </SelectItem>
          ))}
          {!banksQ.isLoading && banks.length === 0 && <div className="px-2 py-1.5 text-[12px] text-muted-foreground">No other banks with questions.</div>}
        </SelectContent>
      </Select>

      {sourceId && (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative min-w-[200px] max-w-[320px] flex-1">
              <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search questions…"
                className="h-10 w-full rounded-[11px] border-[1.5px] border-input bg-background pl-9 pr-3.5 text-[13px] text-foreground outline-none"
              />
            </div>
            <TypeMultiSelect options={typeOptions} value={types} onChange={setTypes} />
            <select value={diff} onChange={(e) => setDiff(e.target.value)} className="h-10 rounded-[11px] border-[1.5px] border-input bg-background px-3 text-[13px] capitalize text-foreground">
              {DIFF_FILTERS.map((d) => (
                <option key={d} value={d}>
                  {d === "all" ? "All difficulties" : d}
                </option>
              ))}
            </select>
            <button onClick={toggleShown} disabled={shown.length === 0} className="h-10 rounded-[11px] border border-dashed border-border px-3.5 text-[12.5px] font-semibold text-muted-foreground disabled:opacity-40">
              {allShownPicked ? "Clear shown" : `Select all ${shown.length} shown`}
            </button>
          </div>

          {sourceQ.isLoading ? (
            <div className="text-[13px] text-muted-foreground">Loading questions…</div>
          ) : shown.length === 0 ? (
            <div className="rounded-[12px] border border-dashed border-border p-6 text-center text-[13px] text-muted-foreground">No questions match these filters.</div>
          ) : (
            <div className="flex flex-col gap-2">
              {pageRows.map((q) => {
                const on = picked.has(q.id);
                return (
                  <button
                    key={q.id}
                    onClick={() => toggle(q.id)}
                    className={`flex items-start gap-3 rounded-[11px] border-[1.5px] p-3 text-left ${on ? "border-primary bg-primary/5" : "border-border bg-background"}`}
                  >
                    <span className={`mt-0.5 flex h-5 w-5 flex-none items-center justify-center rounded-[6px] border-[1.5px] ${on ? "border-primary bg-primary text-primary-foreground" : "border-input"}`}>
                      {on && <Check size={13} />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[13px] font-medium text-foreground">{q.text}</span>
                      <span className="mt-1 flex flex-wrap gap-2 text-[11px] text-muted-foreground">
                        <span>{qTypeLabel(q.question_type_key, catalog)}</span>
                        <span className={`rounded-full px-2 py-px text-[10.5px] font-semibold capitalize ${diffPillClass(q.difficulty)}`}>{q.difficulty}</span>
                        <span>{q.marks} mark{q.marks === 1 ? "" : "s"}</span>
                      </span>
                    </span>
                  </button>
                );
              })}
              <Pager page={page} total={shown.length} pageSize={pageSize} onPage={setPage} onPageSize={(n) => { setPageSize(n); setPage(1); }} noun="questions" />
            </div>
          )}
        </>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={() => copyMut.mutate()} disabled={picked.size === 0 || copyMut.isPending}>
          {copyMut.isPending ? "Adding…" : `Add ${picked.size} question${picked.size === 1 ? "" : "s"}`}
        </Button>
        <Button variant="outline" onClick={onClose}>
          Cancel
        </Button>
        {picked.size > 0 && <span className="text-[12px] text-muted-foreground">{picked.size} selected across filters</span>}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- AI prompt guide (SR 3)

type PromptDifficulty = "mix" | "easy" | "medium" | "hard";

const PROMPT_EXAMPLES: { label: string; topic: string; audience: string; types: string[]; difficulty: PromptDifficulty; count: number }[] = [
  {
    label: "Aptitude MCQs",
    topic: "Quantitative aptitude — percentages, ratios, profit & loss, time & work",
    audience: "final-year engineering students preparing for campus placements",
    types: ["single_choice", "numerical"],
    difficulty: "mix",
    count: 15,
  },
  {
    label: "Technical (mixed types)",
    topic: "Data structures and algorithms — arrays, linked lists, stacks, trees, sorting",
    audience: "final-year B.Tech CSE students",
    types: ["single_choice", "multiple_choice", "true_false", "fill_blank", "coding"],
    difficulty: "mix",
    count: 15,
  },
  {
    label: "Communication / HR",
    topic: "Workplace communication, teamwork and HR situational questions",
    audience: "students attending their first job interviews",
    types: ["long_answer", "single_choice", "likert"],
    difficulty: "medium",
    count: 10,
  },
];

const DIFFICULTY_TEXT: Record<PromptDifficulty, string> = {
  mix: "a mix of difficulties — about 40% easy, 40% medium and 20% hard —",
  easy: "easy",
  medium: "medium-difficulty",
  hard: "hard",
};

/** Build a copy-ready prompt that makes any AI reply in the exact bulk-import CSV format. */
function buildQuestionPrompt(
  opts: { topic: string; audience: string; types: string[]; difficulty: PromptDifficulty; count: number },
  catalog: QuestionTypeDef[],
  skillNames: string[] = [],
): string {
  const typeLines = opts.types.map((key) => {
    const name = catalog.find((t) => t.key === key)?.name ?? key;
    const rules = columnRulesFor(key);
    const cols = ["Options", "Correct", "Reference / Extra", "Language"];
    const detail = rules
      ? cols.map((c, i) => `${c}: ${!rules[i] || rules[i] === "—" ? "leave empty" : rules[i]}`).join("; ")
      : "Options/Correct as for a normal question";
    return `- ${key} (${name}) → ${detail}`;
  });
  return [
    "You are an expert question setter for campus placement assessments.",
    `Create ${opts.count} ${DIFFICULTY_TEXT[opts.difficulty]} questions on: "${opts.topic.trim() || "<your topic>"}".`,
    opts.audience.trim() ? `The candidates are ${opts.audience.trim()}.` : "",
    `Use these question types (spread the questions across them): ${opts.types.join(", ")}.`,
    "",
    "OUTPUT FORMAT — follow exactly:",
    "- Reply with ONLY CSV text. No explanation, no markdown, no code fences.",
    `- The first line must be exactly this header: ${QUESTION_HEADERS.join(",")}`,
    "- One question per line. Wrap EVERY field in double quotes; write a double quote inside a field as two double quotes.",
    "- Never put a line break inside a field (write starter code on one line, using \\n for new lines if needed).",
    "- Question Type must be one of the exact keys listed below (e.g. single_choice).",
    "- Difficulty must be exactly easy, medium, hard or open.",
    "- Marks is a whole number (1 for objective questions, 2–5 for descriptive or coding).",
    "- Inside one field, separate multiple values with a vertical bar | — never with commas.",
    "- Leave a field as \"\" when it does not apply to that type.",
    skillNames.length
      ? `- Skills: tag each question with 1–2 of these exact skill names, separated by |: ${skillNames.join(", ")}. Never invent other skill names.`
      : "- Leave Skills empty.",
    "- Leave Mandatory empty.",
    "",
    "COLUMNS FOR EACH QUESTION TYPE:",
    ...typeLines,
    "",
    "QUALITY RULES:",
    "- Exactly one unambiguous correct answer for single-answer questions; mark all correct options for multiple-answer questions.",
    "- Plausible distractors of similar length and style; never use 'All of the above' or 'None of the above'.",
    "- The difficulty label must honestly match the question.",
    "- No duplicate or near-duplicate questions; vary the sub-topics.",
    "- Questions must be self-contained (no images, tables or external links).",
    "- For numerical / integer answers, put only the number in Correct (no units).",
    "- Keep the language clear, correct Indian-English suitable for the candidates.",
  ]
    .filter((l, i, arr) => !(l === "" && arr[i - 1] === ""))
    .join("\n");
}

function AiPromptGuide({ catalog, skillNames }: { catalog: QuestionTypeDef[]; skillNames: string[] }) {
  const [open, setOpen] = useState(false);
  const [topic, setTopic] = useState("");
  const [audience, setAudience] = useState("");
  const [types, setTypes] = useState<Set<string>>(new Set(["single_choice"]));
  const [difficulty, setDifficulty] = useState<PromptDifficulty>("mix");
  const [count, setCount] = useState(10);

  const allTypes: TypeOption[] = useMemo(() => catalog.map((t) => ({ key: t.key, label: t.name })), [catalog]);
  const prompt = useMemo(
    () => buildQuestionPrompt({ topic, audience, types: [...types], difficulty, count }, catalog, skillNames),
    [topic, audience, types, difficulty, count, catalog, skillNames],
  );
  const loadExample = (ex: (typeof PROMPT_EXAMPLES)[number]) => {
    setTopic(ex.topic);
    setAudience(ex.audience);
    setTypes(new Set(ex.types));
    setDifficulty(ex.difficulty);
    setCount(ex.count);
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(prompt);
      toast.success("Prompt copied — paste it into ChatGPT, Claude or Gemini");
    } catch {
      toast.error("Could not copy — select the text and copy it manually.");
    }
  };

  if (!open) {
    return (
      <button onClick={() => setOpen(true)} className="flex items-center gap-2 self-start text-[12.5px] font-semibold text-primary hover:underline">
        <Sparkles size={14} /> Generate questions with AI — prompt guide
      </button>
    );
  }
  return (
    <div className="flex flex-col gap-3 rounded-[12px] border border-border bg-accent p-4">
      <div className="flex flex-wrap items-center gap-2">
        <Sparkles size={15} className="text-primary" />
        <span className="text-[13px] font-bold text-foreground">Generate questions with AI</span>
        <button onClick={() => setOpen(false)} className="ml-auto text-[12px] font-semibold text-muted-foreground">
          Hide
        </button>
      </div>
      <div className="text-[12px] leading-[1.5] text-muted-foreground">
        1. Fill in the topic and pick the question types. 2. Copy the prompt into any AI assistant. 3. Paste its CSV reply into the box below — every row is checked before import.
      </div>
      <div className="flex flex-wrap gap-2">
        <span className="text-[11.5px] font-semibold text-muted-foreground">Examples:</span>
        {PROMPT_EXAMPLES.map((ex) => (
          <button key={ex.label} onClick={() => loadExample(ex)} className="rounded-full border border-border bg-card px-3 py-1 text-[11.5px] font-semibold text-foreground hover:border-primary">
            {ex.label}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
        <Input value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="Topic / subject, e.g. Percentages and ratios" />
        <Input value={audience} onChange={(e) => setAudience(e.target.value)} placeholder="Audience (optional), e.g. final-year B.Tech CSE" />
      </div>
      <div className="flex flex-wrap items-center gap-2.5">
        <TypeMultiSelect options={allTypes} value={types} onChange={(v) => setTypes(v.size ? v : new Set(["single_choice"]))} />
        <select value={difficulty} onChange={(e) => setDifficulty(e.target.value as PromptDifficulty)} className="h-10 rounded-[11px] border-[1.5px] border-input bg-background px-3 text-[13px] text-foreground">
          <option value="mix">Mixed difficulty</option>
          <option value="easy">Easy</option>
          <option value="medium">Medium</option>
          <option value="hard">Hard</option>
        </select>
        <span className="flex items-center gap-1.5 text-[12.5px] text-muted-foreground">
          Questions
          <input type="number" min={1} max={100} value={count} onChange={(e) => setCount(Math.max(1, Math.min(100, Math.floor(Number(e.target.value)) || 1)))} className="h-10 w-20 rounded-[11px] border-[1.5px] border-input bg-background text-center font-mono text-[13px] text-foreground" />
        </span>
      </div>
      <textarea readOnly value={prompt} className="min-h-[220px] w-full rounded-[11px] border-[1.5px] border-input bg-background p-3 font-mono text-[11.5px] leading-[1.55] text-foreground outline-none" />
      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={copy}>
          <Copy size={14} className="mr-1.5" /> Copy prompt
        </Button>
        <span className="text-[11.5px] text-muted-foreground">Tip: ask for 10–25 questions at a time for the best quality, then repeat for more.</span>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Inline bulk upload

function BulkUploadPanel({
  bankId,
  catalog,
  bankTestTypeLabel,
  skills,
  onClose,
  onDone,
}: {
  bankId: string;
  catalog: QuestionTypeDef[];
  bankTestTypeLabel: string;
  skills: Skill[];
  onClose: () => void;
  onDone: () => void;
}) {
  const [text, setText] = useState("");
  const [fileName, setFileName] = useState<string | null>(null);
  const [parsed, setParsed] = useState<ParsedImport | null>(null);
  const activeSkillNames = useMemo(() => skills.filter((sk) => sk.is_active).map((sk) => sk.name), [skills]);

  const importMutation = useMutation({
    mutationFn: () => questionBankService.bulkImport(bankId, parsed!.questions),
    onSuccess: (res) => {
      toast.success(`Imported ${res.created} question(s)`);
      onDone();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  // Reactively parse pasted CSV rows (reusing the shared parser via a synthesized File).
  useEffect(() => {
    if (fileName) return;
    const t = text.trim();
    if (!t) {
      setParsed(null);
      return;
    }
    let cancelled = false;
    const id = setTimeout(async () => {
      try {
        const blob = new File([t], "paste.csv", { type: "text/csv" });
        const res = await parseQuestionFile(blob, catalog, skills);
        if (!cancelled) setParsed(res);
      } catch {
        if (!cancelled) setParsed({ questions: [], errors: ["Could not parse the pasted rows."] });
      }
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(id);
    };
  }, [text, fileName, catalog, skills]);

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileName(file.name);
    try {
      setParsed(await parseQuestionFile(file, catalog, skills));
    } catch {
      toast.error("Could not read that file.");
      setParsed({ questions: [], errors: ["Could not read that file."] });
    } finally {
      e.target.value = "";
    }
  }

  function clearFile() {
    setFileName(null);
    setParsed(null);
  }

  const validCount = parsed?.questions.length ?? 0;
  const errors = parsed?.errors ?? [];
  const preview = (parsed?.questions ?? []).slice(0, 3);
  const more = validCount > 3 ? `+ ${validCount - 3} more row(s)` : "";

  return (
    <div className="flex flex-col gap-4 rounded-[14px] border-[1.5px] border-primary/40 bg-card p-5">
      <div>
        <div className="text-[13px] font-bold text-foreground">Bulk upload questions</div>
        <div className="mt-1 text-[12px] leading-[1.5] text-muted-foreground">
          Upload a spreadsheet, or paste CSV rows one question per line:{" "}
          <span className="font-mono text-foreground">
            Question, Question Type, Difficulty, Marks, Options, Correct, Reference / Extra, Language, Skills, Mandatory
          </span>
          . Separate multiple values with a vertical bar <span className="font-mono text-foreground">|</span>. Every
          question type is supported — <button onClick={() => downloadQuestionTemplate(catalog)} className="font-semibold text-primary underline-offset-2 hover:underline">download the template</button> for a filled
          example per type plus a Guide sheet explaining each column. Imported questions are added to this bank
          ({bankTestTypeLabel}).
        </div>
      </div>

      {/* Upload zone */}
      <div className="flex flex-wrap items-center gap-3.5 rounded-[12px] border-[1.5px] border-dashed border-border bg-accent px-[18px] py-4">
        <span className="flex h-[42px] w-[42px] flex-none items-center justify-center rounded-[11px] bg-card text-primary">
          <Upload size={18} />
        </span>
        <div className="min-w-[180px] flex-1">
          <div className="text-[13px] font-semibold text-foreground">Upload a spreadsheet</div>
          {fileName ? (
            <div className="mt-0.5 text-[11.5px] font-semibold text-primary">{fileName}</div>
          ) : (
            <div className="mt-0.5 text-[11.5px] text-muted-foreground">.xlsx or .csv · first sheet, one question per row</div>
          )}
        </div>
        <label className="inline-flex h-[38px] flex-none cursor-pointer items-center rounded-[9px] bg-primary px-4 text-[12.5px] font-semibold text-primary-foreground">
          Choose file
          <input onChange={onFile} type="file" accept=".xlsx,.xls,.csv" className="hidden" />
        </label>
        <button
          onClick={() => downloadQuestionTemplate(catalog)}
          className="h-[38px] flex-none rounded-[9px] border border-border bg-card px-3.5 text-[12.5px] font-semibold text-foreground"
        >
          <span className="inline-flex items-center gap-1.5">
            <Download size={14} /> Download template
          </span>
        </button>
        {fileName && (
          <button
            onClick={clearFile}
            className="h-[38px] flex-none rounded-[9px] border border-border bg-transparent px-3.5 text-[12.5px] font-semibold text-destructive"
          >
            Remove
          </button>
        )}
      </div>

      {/* Paste area (hidden once a file is chosen) */}
      {!fileName && (
        <>
          <AiPromptGuide catalog={catalog} skillNames={activeSkillNames} />
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Question, Question Type, Difficulty, Marks, Options, Correct, Reference / Extra, Language, Skills, Mandatory"
            className="min-h-[150px] w-full rounded-[11px] border-[1.5px] border-input bg-background p-3 font-mono text-[12.5px] leading-[1.6] text-foreground outline-none"
          />
          <div className="flex flex-wrap items-center gap-3">
            <button
              onClick={() => setText(SAMPLE_CSV)}
              className="h-9 rounded-[9px] border border-border bg-transparent px-3.5 text-[12.5px] font-semibold text-primary"
            >
              Load sample rows
            </button>
          </div>
        </>
      )}

      <div className="text-[12px] text-muted-foreground">
        <strong className="text-foreground">{validCount}</strong> valid rows detected
      </div>

      {errors.length > 0 && (
        <div className="flex flex-col gap-1.5 rounded-[11px] border border-destructive/30 bg-destructive/[0.08] px-3.5 py-3">
          {errors.map((err, i) => (
            <span key={i} className="text-[12px] text-destructive">
              {err}
            </span>
          ))}
        </div>
      )}

      {preview.length > 0 && (
        <div className="rounded-[12px] border border-border bg-accent p-3.5">
          <div className="mb-2.5 text-[10.5px] font-bold uppercase tracking-[0.05em] text-muted-foreground">Preview</div>
          <div className="flex flex-col gap-2.5">
            {preview.map((p, i) => (
              <div key={i}>
                <div className="text-[12.5px] font-semibold leading-[1.4] text-foreground">
                  <span className="mr-1.5 font-mono text-muted-foreground">{i + 1}</span>
                  {p.text}
                </div>
                <div className="mt-0.5 text-[11.5px] text-muted-foreground">
                  {summarize(p, catalog) || "—"} · {p.difficulty} · {qTypeLabel(p.question_type_key, catalog)} · {bankTestTypeLabel}
                </div>
              </div>
            ))}
          </div>
          {more && <div className="mt-2.5 text-[11.5px] text-muted-foreground">{more}</div>}
        </div>
      )}

      <div className="flex gap-2.5">
        <Button
          className="h-11 rounded-[11px] px-[22px]"
          onClick={() => importMutation.mutate()}
          disabled={validCount === 0 || importMutation.isPending}
        >
          {importMutation.isPending ? "Importing…" : `Import ${validCount}`}
        </Button>
        <Button variant="outline" className="h-11 rounded-[11px]" onClick={onClose}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
