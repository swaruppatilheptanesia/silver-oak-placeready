import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useMutation, useQueryClient, keepPreviousData } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import {
  Search, Plus, ArrowLeft, ArrowRight, Check, Pencil, ChevronUp, ChevronDown,
  Clock, Users, Send, Target, Copy, X, Play, Sparkles, FileText, Loader2, ChevronRight, Trash2, Lock,
  AlertTriangle, Database, ShieldAlert,
} from "lucide-react";
import { PageContainer } from "@/components/pr/kit";
import { ProctorViolations } from "@/components/pr/ProctorViolations";
import { Pager, useDebouncedValue, usePagination } from "@/components/pr/Pager";
import { JD_FIELD_DEFS, SAMPLE_JD_TEXT, type JdConfidence } from "@/mock/drivesFixtures";
import {
  driveService, souSharedService, questionBankService, videoService, testTypeService, interviewService, mockService,
  type DriveModule, type DriveModuleKind, type MockInterview,
  type JdFields, type MatrixRow, type MatrixBucket, type EligAction, type EligBucket,
  type GradingRow, type GradingModule, type BuilderModulePayload, type SouStudent,
  type InterviewSessionRow, type InterviewSessionDetail, interviewLanguageLabel, type UnlockMode, type ScoreRule, type StudentAttempts, type SupplyIssue,
  assessmentService, type CodeAnswer,
} from "@/services/placereadyService";
import { useAuth } from "@/contexts/AuthContext";
import { canApproveAiRounds } from "@/lib/consoleNav";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

const RECENCY = "Live · PlaceReady service";
/** Rows per page on the drive-detail lists (Students, Eligibility, Grading, AI Interviews). */
const PAGE_SIZE = 20;

/** Empty JD field set (strict shape matching the service `JdFields`). */
const EMPTY_JD: JdFields = { company: "", role: "", skills: "", eligibility: "", ctc: "", location: "", competencies: "" };

/** Format an ISO date to a compact local string, or a dash. */
function fmtDate(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleDateString(undefined, { day: "2-digit", month: "short", year: "numeric" });
}

function statusPill(status: string) {
  const map: Record<string, string> = {
    Published: "bg-[hsl(var(--primary)/0.12)] text-primary",
    "Registration open": "bg-[hsl(var(--chart-3)/0.18)] text-[hsl(var(--chart-3))]",
    Draft: "bg-[hsl(var(--muted)/0.4)] text-muted-foreground",
    Closed: "bg-[hsl(var(--secondary)/0.12)] text-secondary",
  };
  return map[status] ?? "bg-[hsl(var(--muted)/0.4)] text-muted-foreground";
}
const typeBadge = (t: string) =>
  t === "Graded" ? "bg-[hsl(var(--primary)/0.12)] text-primary" : "bg-[hsl(var(--chart-3)/0.18)] text-[hsl(var(--chart-3))]";

const inputCls = "h-[42px] rounded-[10px] border-[1.5px] border-input bg-background px-3 text-[13.5px] text-foreground outline-none";
const selectCls = "h-10 min-w-[150px] rounded-[11px] border-[1.5px] border-input bg-card px-2.5 text-[13px] text-foreground outline-none";

/** Pill-shaped filter chip (matches prototype `chip`). */
const chipCls = (on: boolean) =>
  cn(
    "rounded-full border-[1.5px] px-[13px] py-2 text-[12.5px] font-semibold",
    on ? "border-primary bg-[hsl(var(--primary)/0.08)] text-primary" : "border-border bg-card text-foreground",
  );

const confPillCls = (c: JdConfidence) =>
  c === "High"
    ? "bg-[hsl(var(--primary)/0.12)] text-primary"
    : c === "Medium"
      ? "bg-[hsl(var(--chart-3)/0.18)] text-[hsl(var(--chart-3))]"
      : "bg-[hsl(var(--muted)/0.4)] text-muted-foreground";

/** Matrix cell state → chip / dot styling. */
const cellChip = (s: string) =>
  s === "passed" ? "bg-[hsl(var(--primary)/0.14)] text-primary"
    : s === "active" ? "bg-[hsl(var(--chart-3)/0.18)] text-[hsl(var(--chart-3))]"
      : s === "dropped" ? "bg-[hsl(var(--destructive)/0.1)] text-destructive"
        : "bg-[hsl(var(--muted)/0.35)] text-muted-foreground";
const cellDot = (s: string) =>
  s === "passed" ? "bg-primary" : s === "active" ? "bg-[hsl(var(--chart-3))]" : s === "dropped" ? "bg-destructive" : "bg-muted-foreground/40";
const bucketPill = (b: MatrixBucket) =>
  b === "cleared" ? "bg-[hsl(var(--primary)/0.14)] text-primary"
    : b === "inprogress" ? "bg-[hsl(var(--chart-3)/0.18)] text-[hsl(var(--chart-3))]"
      : b === "dropped" ? "bg-[hsl(var(--destructive)/0.1)] text-destructive"
        : "bg-[hsl(var(--muted)/0.4)] text-muted-foreground";

type View =
  | { mode: "list" }
  | { mode: "build"; baseId?: string }
  | { mode: "detail"; id: string }
  | { mode: "gd"; id: string };

export default function DrivesPage() {
  const [view, setView] = useState<View>({ mode: "list" });
  const [savedBanner, setSavedBanner] = useState<{ name: string; status: string } | null>(null);
  // Notification deep link (Batch J): /drives?drive=<id>&tab=<grading|interviews|…> opens that drive's tab.
  const [searchParams, setSearchParams] = useSearchParams();
  const [initialTab, setInitialTab] = useState<DetailTab | undefined>();
  useEffect(() => {
    const driveId = searchParams.get("drive");
    if (!driveId) return;
    const tab = searchParams.get("tab");
    setInitialTab(DETAIL_TABS.includes(tab as DetailTab) ? (tab as DetailTab) : undefined);
    setView({ mode: "detail", id: driveId });
    setSearchParams({}, { replace: true });
  }, [searchParams, setSearchParams]);

  if (view.mode === "build")
    return <DriveBuilder baseId={view.baseId} onExit={() => setView({ mode: "list" })} onDone={(name, status) => { setSavedBanner({ name, status }); setView({ mode: "list" }); }} />;
  if (view.mode === "detail")
    return <DriveDetail key={`${view.id}:${initialTab ?? ""}`} id={view.id} initialTab={initialTab} onBack={() => setView({ mode: "list" })} onEdit={(id) => setView({ mode: "build", baseId: id })} onGd={(id) => setView({ mode: "gd", id })} onDone={(name, status) => { setSavedBanner({ name, status }); setView({ mode: "list" }); }} />;
  if (view.mode === "gd")
    return <GdRubric id={view.id} onBack={() => setView({ mode: "list" })} />;

  return <DriveList savedBanner={savedBanner} onNew={() => setView({ mode: "build" })} onOpen={(id) => setView({ mode: "detail", id })} onEdit={(id) => setView({ mode: "build", baseId: id })} />;
}

/* ------------------------- LIST ------------------------- */

function DriveList({ savedBanner, onNew, onOpen, onEdit }: {
  savedBanner: { name: string; status: string } | null;
  onNew: () => void;
  onOpen: (id: string) => void; onEdit: (id: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [type, setType] = useState("all");
  const [status, setStatus] = useState("all");
  const search = useDebouncedValue(query.trim());
  const { page, setPage, pageSize, setPageSize } = usePagination(20, [search, type, status]);

  const drivesQuery = useQuery({
    queryKey: ["pr", "drives", { search, type, status, page, pageSize }],
    queryFn: () => driveService.list({
      search: search || undefined,
      type: type === "all" ? undefined : type,
      status: status === "all" ? undefined : status,
      page,
      limit: pageSize,
    }),
    placeholderData: keepPreviousData,
  });
  const totalDrives = drivesQuery.data?.pagination?.total ?? 0;
  // Default view shows every status (incl. Draft/Closed so just-saved drafts are visible); the status
  // dropdown narrows to one status.
  const drives = (drivesQuery.data?.data ?? []).filter((d) => (status === "all" ? true : d.status === status));
  const isFiltered = !!query || type !== "all" || status !== "all";

  return (
    <PageContainer className="max-w-[1200px] pb-14">
      <div className="mb-[22px]">
        <h1 className="font-serif text-[27px] font-semibold leading-tight text-foreground">Drives</h1>
        <p className="mt-[7px] max-w-[600px] text-sm leading-relaxed text-muted-foreground">
          Manage recruitment drives, stages, gates, and graded vs. practice flags.
        </p>
      </div>

      {savedBanner && (
        <div className="mb-[18px] flex items-center gap-[11px] rounded-[12px] border border-[hsl(var(--primary)/0.3)] bg-[hsl(var(--primary)/0.08)] px-4 py-[13px]">
          <Check size={16} className="text-primary" />
          <span className="text-[13px] text-foreground"><strong>{savedBanner.name}</strong> — {savedBanner.status}</span>
        </div>
      )}

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <span className="text-sm font-bold text-foreground">Recruitment drives</span>
        <button onClick={onNew} className="flex h-[42px] items-center gap-[7px] rounded-[11px] bg-primary px-[18px] text-[13.5px] font-semibold text-primary-foreground shadow-sm">
          <Plus size={16} /> New drive
        </button>
      </div>

      <div className="mb-3.5 flex flex-wrap items-center gap-2.5">
        <div className="relative min-w-[240px] max-w-[380px] flex-1">
          <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search drive or company…"
            className="h-10 w-full rounded-[11px] border-[1.5px] border-input bg-card pl-[38px] pr-3.5 text-[13px] text-foreground outline-none" />
        </div>
        <select value={type} onChange={(e) => setType(e.target.value)} className={selectCls}>
          <option value="all">All types</option><option value="Graded">Graded</option><option value="Practice">Practice</option>
        </select>
        <select value={status} onChange={(e) => setStatus(e.target.value)} className={selectCls}>
          <option value="all">All statuses</option><option>Draft</option><option>Published</option><option>Registration open</option><option>Closed</option>
        </select>
        {isFiltered && <button onClick={() => { setQuery(""); setType("all"); setStatus("all"); }} className="text-[12.5px] font-semibold text-primary">Clear</button>}
        <span className="ml-auto text-xs text-muted-foreground">{drivesQuery.isLoading ? "Loading…" : `${totalDrives} drive${totalDrives === 1 ? "" : "s"}`}</span>
      </div>

      {drivesQuery.isError && (
        <div className="rounded-[14px] border border-destructive/30 bg-destructive/5 p-6 text-center text-[13px] text-destructive">Unable to load drives. Is the PlaceReady service running?</div>
      )}
      {!drivesQuery.isLoading && !drivesQuery.isError && drives.length === 0 && (
        <div className="rounded-[14px] border border-dashed border-border bg-card p-8 text-center text-[13px] text-muted-foreground">No drives match this search or filter.</div>
      )}

      <div className="flex flex-col gap-3">
        {drives.map((d) => (
          <div key={d.id} onClick={() => onOpen(d.id)} className="hover-lift cursor-pointer rounded-[14px] border border-border bg-card p-[18px]">
            <div className="flex flex-wrap items-start justify-between gap-3.5">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="text-[14.5px] font-semibold text-foreground">{d.name}</span>
                  <span className={cn("rounded-full px-2.5 py-[3px] text-[11px] font-semibold", typeBadge(d.type))}>{d.type}</span>
                  <span className={cn("rounded-full px-2.5 py-[3px] text-[11px] font-semibold", statusPill(d.status))}>{d.status}</span>
                </div>
                <div className="mt-2 text-xs text-muted-foreground">{d.stages.length ? d.stages.join(" • ") : "No modules yet"}</div>
                <div className="mt-2.5 flex flex-wrap gap-[18px] text-[11.5px] text-muted-foreground">
                  <span><strong className="text-foreground">{d.registered}</strong> registered · {d.eligible_count} eligible</span>
                  <span>{Object.keys(d.gates).length ? `Gate: ${Object.entries(d.gates).map(([k, v]) => `${k} ≥ ${v}%`).join(", ")}` : "No gates"}</span>
                  <span>Window closes {fmtDate(d.close_date)}</span>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2" onClick={(e) => e.stopPropagation()}>
                <button onClick={() => onEdit(d.id)} className="flex h-[38px] items-center gap-1.5 rounded-[10px] border border-border bg-card px-3.5 text-[12.5px] font-semibold text-foreground"><Pencil size={13} /> Edit</button>
              </div>
            </div>
          </div>
        ))}
      </div>
      <Pager page={page} total={totalDrives} pageSize={pageSize} onPage={setPage} onPageSize={setPageSize} noun="drives" />
    </PageContainer>
  );
}

/* ------------------------- BUILDER (4 steps) ------------------------- */

interface BuilderModule {
  key: string;
  kind: DriveModuleKind;
  on: boolean;
  gate: boolean;
  threshold: number;
  timeMin: number;
  /** Auto only — banks the paper draws from, each with its own question count, in section order (SR 31/32). */
  sources: { bankId: string; numQ: number }[];
  attempts: number;
  mix: { easy: number; medium: number; hard: number };
  autoOnly: boolean;
  /** auto = opens when earlier gates are cleared; manual = admin unlocks per student. AI is always manual. */
  unlockMode: UnlockMode;
  scoreRule: ScoreRule;
  /** Auto only — SR 39 proctoring: auto-submit after N app switches (0 = warn + log only). */
  maxViolations: number;
  /** The source test type (master) id — UI-only, for scoping the bank picker + preventing duplicates. */
  testTypeId?: string;
  /** SR 54 — mock stages: the TPO Communication Practice test they run. */
  mockInterviewId?: string;
}

/** SR 54 — the kind badge shown on builder / detail module rows. */
const KIND_LABEL: Record<DriveModuleKind, string> = { auto: "Auto", ai: "AI", manual: "Manual", mock: "Communication" };

/**
 * SR 54 — a communication stage scores into the Communication readiness pillar, which is decided by the
 * stage name, so the test name gets a "Communication · " prefix when it doesn't already say so
 * (mirrors the server's mockStageKey).
 */
function mockStageKey(name: string): string {
  const n = name.trim();
  return /hr|communication|voice|english|interview|speaking/i.test(n) ? n : `Communication · ${n}`.slice(0, 60).trim();
}

const DIFF_LEVELS = [
  { key: "easy" as const, label: "Easy", color: "hsl(var(--primary))" },
  { key: "medium" as const, label: "Medium", color: "hsl(var(--chart-3))" },
  { key: "hard" as const, label: "Hard", color: "hsl(var(--destructive))" },
];

const smallSelectCls = "h-8 rounded-md border-[1.5px] border-input bg-background px-2 text-xs";

/** Total questions of an auto module = sum over its banks. */
const totalQuestions = (m: Pick<BuilderModule, "sources">) => m.sources.reduce((n, s) => n + (s.numQ > 0 ? s.numQ : 0), 0);
const MAX_MODULE_BANKS = 10;

/**
 * The banks an auto module draws from (SR 31/32): one row per bank with its own question count, in the
 * order the test presents them, plus what those banks can't supply (SR 12).
 */
function ModuleBankSources({
  module: m,
  banks,
  issues,
  onChange,
}: {
  module: BuilderModule;
  banks: { id: string; name: string; questions_count: number; code_count?: number; test_type: { id: string; label: string } }[];
  issues: SupplyIssue[];
  onChange: (sources: BuilderModule["sources"]) => void;
}) {
  const rows = m.sources;
  const set = (i: number, p: Partial<BuilderModule["sources"][number]>) => onChange(rows.map((r, j) => (j === i ? { ...r, ...p } : r)));
  const move = (i: number, dir: -1 | 1) => {
    const next = [...rows];
    [next[i], next[i + dir]] = [next[i + dir], next[i]];
    onChange(next);
  };
  // The module's own test-type banks first, then every other bank (a module can mix, e.g. Aptitude + Technical).
  const own = m.testTypeId ? banks.filter((b) => b.test_type.id === m.testTypeId) : banks;
  const other = m.testTypeId ? banks.filter((b) => b.test_type.id !== m.testTypeId) : [];
  const options = (current: string) => {
    const taken = new Set(rows.map((r) => r.bankId).filter((id) => id && id !== current));
    const opt = (b: (typeof banks)[number]) => !taken.has(b.id) && <option key={b.id} value={b.id}>{b.name} ({b.questions_count}{b.code_count ? `, ${b.code_count} coding · web only` : ""})</option>;
    return (
      <>
        <option value="">Select a bank</option>
        {other.length > 0 ? <optgroup label={`${m.key} banks`}>{own.map(opt)}</optgroup> : own.map(opt)}
        {other.length > 0 && <optgroup label="Other banks">{other.map(opt)}</optgroup>}
      </>
    );
  };
  const total = totalQuestions(m);

  return (
    <div className="mt-[11px] border-t border-dashed border-border pt-[11px]">
      <div className="mb-2 flex flex-wrap items-center gap-2 text-[11.5px] font-semibold text-muted-foreground">
        <Database size={13} /> Question banks
        <span className="font-normal">· asked bank by bank in this order; each bank's mandatory questions come first</span>
        <span className="ml-auto font-mono text-[11px] text-foreground">{total} question{total === 1 ? "" : "s"} total</span>
      </div>
      <div className="flex flex-col gap-1.5">
        {rows.map((r, i) => (
          <div key={i} className="flex flex-wrap items-center gap-2 text-[11.5px] text-muted-foreground">
            <span className="w-5 font-mono text-[11px] font-bold">{i + 1}.</span>
            <select value={r.bankId} onChange={(e) => set(i, { bankId: e.target.value })} className={cn(smallSelectCls, "min-w-[200px] max-w-[280px]")}>
              {options(r.bankId)}
            </select>
            <span className="flex items-center gap-1.5">Questions
              <input value={r.numQ || ""} onChange={(e) => set(i, { numQ: Math.max(0, Math.floor(+e.target.value || 0)) })} placeholder="0"
                className="h-8 w-14 rounded-md border-[1.5px] border-input bg-background text-center font-mono text-xs" />
            </span>
            <button onClick={() => move(i, -1)} disabled={i === 0} title="Move up" className="text-muted-foreground disabled:opacity-30"><ChevronUp size={14} /></button>
            <button onClick={() => move(i, 1)} disabled={i === rows.length - 1} title="Move down" className="text-muted-foreground disabled:opacity-30"><ChevronDown size={14} /></button>
            <button onClick={() => onChange(rows.filter((_, j) => j !== i))} title="Remove bank" className="text-muted-foreground hover:text-destructive"><X size={14} /></button>
          </div>
        ))}
        {rows.length < MAX_MODULE_BANKS && (
          <button onClick={() => onChange([...rows, { bankId: "", numQ: 10 }])}
            className="flex w-fit items-center gap-1 rounded-md border border-dashed border-border px-2.5 py-1 text-[11px] font-semibold text-primary">
            <Plus size={12} /> Add bank
          </button>
        )}
      </div>
      {issues.length > 0 && (
        <div className="mt-2 rounded-[9px] border border-destructive/40 bg-destructive/[0.06] px-3 py-2 text-[11.5px] text-foreground">
          <div className="mb-0.5 flex items-center gap-1.5 font-semibold text-destructive"><AlertTriangle size={13} /> Not enough questions</div>
          {issues.map((iss, n) => (
            <div key={n}>{iss.bank_name ? <span className="font-semibold">{iss.bank_name}: </span> : null}{iss.message}</div>
          ))}
        </div>
      )}
    </div>
  );
}

/** "Resume used: … · JD used · 2 mandatory" — what the AI interviewer had in context for a session. */
function interviewContextLabel(c: InterviewSessionDetail["config"]): string {
  const r = c.resume;
  const resume = !r || r.source === "none"
    ? `Resume: none${r?.reason ? ` (${r.reason})` : ""}`
    : `Resume used: ${r.name ?? "resume"} (${r.source === "application" ? "from application" : "default resume"})${r.chars === 0 ? " — unreadable" : ""}`;
  return [resume, c.jd_used ? "JD used" : "No JD", c.mandatory_count ? `${c.mandatory_count} mandatory` : ""].filter(Boolean).join(" · ");
}

/** How the stage score is derived from a student's attempts (SR 9). */
function ScoreRuleSelect({ value, onChange }: { value: ScoreRule; onChange: (v: ScoreRule) => void }) {
  return (
    <span className="flex items-center gap-1.5" title="Which attempt's score counts for the stage when a student takes it more than once.">Score
      <select value={value} onChange={(e) => onChange(e.target.value as ScoreRule)} className={smallSelectCls}>
        <option value="highest">Highest</option>
        <option value="average">Average</option>
        <option value="latest">Latest</option>
      </select>
    </span>
  );
}

/** Whether the stage opens on its own (after earlier gates) or waits for an admin unlock per student. */
function UnlockModeSelect({ value, onChange }: { value: UnlockMode; onChange: (v: UnlockMode) => void }) {
  return (
    <span className="flex items-center gap-1.5" title="Manual: the stage stays locked for each student until an admin unlocks it from the Students tab.">Unlock
      <select value={value} onChange={(e) => onChange(e.target.value as UnlockMode)} className={smallSelectCls}>
        <option value="auto">Automatic</option>
        <option value="manual">Manual</option>
      </select>
    </span>
  );
}

/** Old drives saved before the attempts cap stored 99 = unlimited; they keep that until the admin types a number. */
const LEGACY_UNLIMITED_ATTEMPTS = 99;
const MAX_ATTEMPTS = 98;

/** Integer attempts input (1–98). 0 = cleared field — blocked at save. A legacy 99 shows as "Unlimited (old drive)". */
function AttemptsInput({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  const legacy = value === LEGACY_UNLIMITED_ATTEMPTS;
  return (
    <input
      type="number"
      min={1}
      max={MAX_ATTEMPTS}
      value={legacy || value === 0 ? "" : value}
      placeholder={legacy ? "Unlimited (old drive)" : "1"}
      onChange={(e) => {
        const n = Math.floor(Number(e.target.value));
        onChange(e.target.value === "" || !Number.isFinite(n) ? 0 : Math.min(MAX_ATTEMPTS, Math.max(0, n)));
      }}
      className={cn("h-8 rounded-md border-[1.5px] border-input bg-background text-center font-mono text-xs", legacy ? "w-40" : "w-16")}
    />
  );
}

/** SR 39 proctoring default — matches the backend column default. */
const DEFAULT_MAX_VIOLATIONS = 3;

/** Proctoring limit (0–20): the test auto-submits after this many app switches; 0 = warn + log only. */
function MaxViolationsInput({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  return (
    <span className="flex items-center gap-1.5" title="Copy-paste is always blocked in tests. Each time the student leaves the app it is logged and they're warned; at this count the test submits automatically. 0 = warn and log only.">
      <ShieldAlert size={13} /> Max app switches
      <input
        type="number"
        min={0}
        max={20}
        value={value}
        onChange={(e) => {
          const n = Math.floor(Number(e.target.value));
          onChange(e.target.value === "" || !Number.isFinite(n) ? 0 : Math.min(20, Math.max(0, n)));
        }}
        className="h-8 w-14 rounded-md border-[1.5px] border-input bg-background text-center font-mono text-xs"
      />
    </span>
  );
}

type VideoDurationBucket = "any" | "short" | "medium" | "long";

/** "12:30" / "1:02:00" / "15" (minutes) → minutes; null when unparseable. */
function durationMinutes(raw: string | null): number | null {
  if (!raw) return null;
  const parts = raw.trim().split(":").map(Number);
  if (!parts.length || parts.some((n) => !Number.isFinite(n))) return null;
  if (parts.length === 1) return parts[0];
  if (parts.length === 2) return parts[0] + parts[1] / 60;
  return parts[0] * 60 + parts[1] + parts[2] / 60;
}

function matchesDurationBucket(raw: string | null, bucket: VideoDurationBucket): boolean {
  if (bucket === "any") return true;
  const min = durationMinutes(raw);
  if (min == null) return false;
  if (bucket === "short") return min < 5;
  if (bucket === "medium") return min >= 5 && min <= 15;
  return min > 15;
}

const SCORE_RULE_LABEL: Record<ScoreRule, string> = { highest: "Highest", average: "Average", latest: "Latest" };

type MixPreset = "easy" | "medium" | "hard" | "mix";
const DEFAULT_MIX = { easy: 40, medium: 40, hard: 20 };
const MIX_PRESETS: { key: MixPreset; label: string }[] = [
  { key: "easy", label: "Easy" },
  { key: "medium", label: "Medium" },
  { key: "hard", label: "Hard" },
  { key: "mix", label: "Mix" },
];

/** Single-difficulty presets are an exact 100/0/0-style mix; anything else is a custom Mix. */
function mixPreset(mix: BuilderModule["mix"]): MixPreset {
  if (mix.easy === 100 && mix.medium === 0 && mix.hard === 0) return "easy";
  if (mix.easy === 0 && mix.medium === 100 && mix.hard === 0) return "medium";
  if (mix.easy === 0 && mix.medium === 0 && mix.hard === 100) return "hard";
  return "mix";
}

function presetMix(preset: MixPreset): BuilderModule["mix"] {
  if (preset === "easy") return { easy: 100, medium: 0, hard: 0 };
  if (preset === "medium") return { easy: 0, medium: 100, hard: 0 };
  if (preset === "hard") return { easy: 0, medium: 0, hard: 100 };
  return { ...DEFAULT_MIX };
}

const AUDIENCE_FLOW_STEPS = ["Campus drive", "Fetch students", "Review list", "Include / exclude", "Confirm & assign"];

type JdStep = "idle" | "paste" | "extracting" | "review" | "manual";

/** Map a persisted module → the builder's editable module shape (edit prefill). */
function toBuilderModule(m: DriveModule): BuilderModule {
  return {
    key: m.key, kind: m.kind, on: m.enabled, gate: m.is_gate, threshold: m.gate_threshold,
    timeMin: m.time_min ?? (m.kind === "auto" ? 30 : 15),
    sources: m.kind !== "auto"
      ? []
      : m.bank_sources?.length
        ? m.bank_sources.map((b) => ({ bankId: b.bank_id, numQ: b.num_questions }))
        : m.bank_id ? [{ bankId: m.bank_id, numQ: m.num_questions ?? 20 }] : [],
    attempts: m.attempts ?? 1,
    mix: { easy: m.mix_easy ?? 40, medium: m.mix_medium ?? 40, hard: m.mix_hard ?? 20 },
    autoOnly: m.auto_only,
    unlockMode: m.kind === "ai" ? "manual" : m.unlock_mode ?? "auto",
    scoreRule: m.score_rule ?? "highest",
    maxViolations: m.max_violations ?? DEFAULT_MAX_VIOLATIONS,
    testTypeId: m.test_type_id ?? undefined,
    mockInterviewId: m.mock_interview_id ?? undefined,
  };
}

function DriveBuilder({ baseId, onExit, onDone }: { baseId?: string; onExit: () => void; onDone: (name: string, status: string) => void }) {
  const qc = useQueryClient();
  const isEdit = !!baseId;

  // load the existing drive detail when editing (to prefill)
  const detailQuery = useQuery({
    queryKey: ["pr", "drive", baseId],
    queryFn: () => driveService.get(baseId!),
    enabled: isEdit,
  });
  // live campus drives (SOU events) + audience students + banks + video library
  // SR 45: the campus-drive list can be narrowed to one SOU posting type / program.
  const [postingTypeId, setPostingTypeId] = useState("");
  const postingTypesQuery = useQuery({ queryKey: ["sou", "posting-types"], queryFn: () => souSharedService.listPostingTypes(), staleTime: 5 * 60_000 });
  const eventsQuery = useQuery({
    queryKey: ["sou", "events", { postingTypeId }],
    queryFn: () => souSharedService.listEvents({ limit: 100, posting_type_master_id: postingTypeId || undefined }),
    placeholderData: (prev) => prev,
  });
  const banksQuery = useQuery({ queryKey: ["pr", "banks"], queryFn: () => questionBankService.listBanks() });
  // Modules are sourced from the Test-Type master (active types only).
  const testTypesQuery = useQuery({ queryKey: ["pr", "test-types", "active"], queryFn: () => testTypeService.list({ active: "true" }) });
  // SR 54 — TPO Communication Practice tests that can become a stage of this drive.
  const commTestsQuery = useQuery({ queryKey: ["pr", "mock-interviews", "communication"], queryFn: () => mockService.listInterviews("communication") });

  const [step, setStep] = useState(1);
  const [souEventId, setSouEventId] = useState("");
  const [name, setName] = useState("");
  const [company, setCompany] = useState("");
  const [graded, setGraded] = useState(true);
  const [cgpaMin, setCgpaMin] = useState(0);
  const [eligibleLabel, setEligibleLabel] = useState("");
  const [threshold, setThreshold] = useState(60);

  // audience: selected SOU student ids
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirmed, setConfirmed] = useState(false);
  const [audQuery, setAudQuery] = useState("");
  // Audience pool = the students ENROLLED to the selected SOU campus drive (not the global roster).
  // Loads only once a campus drive is picked; the small set is filtered client-side by the search box.
  const audStudentsQuery = useQuery({
    queryKey: ["sou", "event-students", souEventId],
    queryFn: () => souSharedService.listEventStudents(souEventId),
    enabled: !!souEventId,
  });
  const audStudents = useMemo(() => {
    const all = audStudentsQuery.data?.data ?? [];
    const t = audQuery.trim().toLowerCase();
    if (!t) return all;
    return all.filter((s) => s.full_name?.toLowerCase().includes(t) || s.enrollment_number?.toLowerCase().includes(t));
  }, [audStudentsQuery.data, audQuery]);
  const selectedStudents = useMemo(() => {
    // stable display list of everything currently selected (from the full loaded set, pre-filter)
    const all = audStudentsQuery.data?.data ?? [];
    const byId = new Map(all.map((s) => [s.student_id, s] as const));
    return [...selected].map((id) => byId.get(id)).filter((s): s is SouStudent => !!s);
  }, [selected, audStudentsQuery.data]);

  // When a fresh campus drive's enrolled students load, pre-select all of them (they are the drive's
  // cohort). Runs once per event pick; never on edit-prefill (edit doesn't re-send the audience).
  const seededEventRef = useRef<string | null>(null);
  useEffect(() => {
    if (isEdit) return;
    if (!souEventId) { seededEventRef.current = null; return; }
    if (seededEventRef.current === souEventId) return;
    const list = audStudentsQuery.data?.data;
    if (!list) return; // wait for the event's students to load
    seededEventRef.current = souEventId;
    setSelected(new Set(list.map((s) => s.student_id)));
    setConfirmed(false);
  }, [souEventId, audStudentsQuery.data, isEdit]);

  // JD authoring
  const [jdStep, setJdStep] = useState<JdStep>("idle");
  const [jdText, setJdText] = useState("");
  const [jdFields, setJdFields] = useState<JdFields | null>(null);
  const [jdConf, setJdConf] = useState<Record<string, JdConfidence>>({});

  const [overallOn, setOverallOn] = useState(true);
  const [overallMin, setOverallMin] = useState(120);
  const [mods, setMods] = useState<BuilderModule[]>([]);

  // Video picker (live library)
  const [pickedVideos, setPickedVideos] = useState<Set<string>>(new Set());
  const [vpQuery, setVpQuery] = useState("");
  const [vpCategory, setVpCategory] = useState("");
  const [vpSubCategory, setVpSubCategory] = useState("");
  // SR 46: company filter, pre-selected from the drive's company when the library has a matching company.
  const [vpCompany, setVpCompany] = useState("");
  const vpCompanyTouched = useRef(false);
  const [vpDuration, setVpDuration] = useState<VideoDurationBucket>("any");
  const [vpSort, setVpSort] = useState<"newest" | "title">("newest");
  const videoCategoriesQuery = useQuery({ queryKey: ["pr", "video-categories"], queryFn: () => videoService.listCategories() });
  const videoCategories = videoCategoriesQuery.data ?? [];
  const vpSubCategories = videoCategories.find((c) => c.id === vpCategory)?.subcategories ?? [];
  const videoCompaniesQuery = useQuery({ queryKey: ["pr", "video-companies"], queryFn: () => videoService.listCompanies() });
  const videoCompanies = videoCompaniesQuery.data ?? [];
  useEffect(() => {
    if (vpCompanyTouched.current) return;
    const key = company.trim().toLowerCase();
    const match = key ? videoCompanies.find((c) => c.name.trim().toLowerCase() === key) : undefined;
    setVpCompany(match?.id ?? "");
  }, [company, videoCompanies]);
  const videosQuery = useQuery({
    queryKey: ["pr", "videos", { vpQuery, vpCategory, vpSubCategory, vpCompany }],
    queryFn: () =>
      videoService.listVideos({
        search: vpQuery.trim() || undefined,
        category_id: vpCategory || undefined,
        sub_category_id: vpSubCategory || undefined,
        company_id: vpCompany || undefined,
      }),
  });
  // Duration bucket + sort are client-side (duration is a free "mm:ss" string on the video).
  const videoLib = useMemo(() => {
    const rows = (videosQuery.data ?? []).filter((v) => matchesDurationBucket(v.duration, vpDuration));
    return [...rows].sort((a, b) => (vpSort === "title" ? a.title.localeCompare(b.title) : b.created_at.localeCompare(a.created_at)));
  }, [videosQuery.data, vpDuration, vpSort]);
  const vpFiltered = !!(vpQuery.trim() || vpCategory || vpSubCategory || vpCompany || vpDuration !== "any");

  // seed state from the loaded drive (edit)
  useEffect(() => {
    const d = detailQuery.data;
    if (!d) return;
    setName(d.name);
    setCompany(d.company);
    setGraded(d.type === "Graded");
    setCgpaMin(d.cgpa_min);
    setEligibleLabel(d.eligible);
    setThreshold(d.threshold || 60);
    setSouEventId(d.sou_event_id ?? "");
    setOverallOn(d.overall_time_on);
    setOverallMin(d.overall_time_min ?? 120);
    setJdFields(d.jd);
    setJdStep(d.jd_attached ? "review" : "idle");
    setPickedVideos(new Set(d.video_ids));
    if (d.modules.length) setMods(d.modules.map(toBuilderModule));
    setConfirmed(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detailQuery.data]);

  const move = (idx: number, dir: -1 | 1) => setMods((prev) => {
    const next = [...prev]; const j = idx + dir;
    if (j < 0 || j >= next.length) return prev;
    [next[idx], next[j]] = [next[j], next[idx]]; return next;
  });
  const patch = (idx: number, p: Partial<BuilderModule>) => setMods((prev) => prev.map((m, i) => (i === idx ? { ...m, ...p } : m)));
  const removeModule = (idx: number) => setMods((prev) => prev.filter((_, i) => i !== idx));

  // Test types from the master not yet added to this drive (dedupe by key = label).
  const testTypes = testTypesQuery.data ?? [];
  const availableTestTypes = testTypes.filter((t) => !mods.some((m) => m.key === t.label));
  // Add a module from a master test type: kind comes from the type's evaluation; auto modules default
  // their bank to the first bank of that same test type (if any).
  const addModule = (testTypeId: string) => {
    const tt = testTypes.find((t) => t.id === testTypeId);
    if (!tt || mods.some((m) => m.key === tt.label)) return;
    const kind = tt.evaluation;
    const firstBank = (banksQuery.data ?? []).find((b) => b.test_type.id === tt.id);
    setMods((prev) => [
      ...prev,
      {
        key: tt.label,
        kind,
        on: true,
        gate: false,
        threshold: 60,
        timeMin: kind === "auto" ? 30 : 15,
        sources: kind === "auto" && firstBank ? [{ bankId: firstBank.id, numQ: 20 }] : [],
        attempts: 1,
        mix: { ...DEFAULT_MIX },
        // ON by default — matches the backend default (auto_only: true); OFF adds written questions routed to Grading.
        autoOnly: true,
        unlockMode: kind === "ai" ? "manual" : "auto",
        scoreRule: "highest",
        maxViolations: DEFAULT_MAX_VIOLATIONS,
        testTypeId: tt.id,
      },
    ]);
  };

  // SR 54 — communication tests not closed, not a stage of another drive, not already added here.
  const [addingMock, setAddingMock] = useState(false);
  const commTests: MockInterview[] = commTestsQuery.data ?? [];
  const availableCommTests = commTests.filter(
    (t) => t.status !== "Closed" && (!t.drive || t.drive.id === baseId) && !mods.some((m) => m.mockInterviewId === t.id),
  );
  const addMockModule = (testId: string) => {
    const t = commTests.find((x) => x.id === testId);
    if (!t) return;
    const key = mockStageKey(t.name);
    if (mods.some((m) => m.key === key)) { toast.error(`A module named "${key}" is already in this drive.`); return; }
    setAddingMock(false);
    setMods((prev) => [
      ...prev,
      {
        key, kind: "mock", on: true, gate: false, threshold: 60, timeMin: 0, sources: [], attempts: 1,
        mix: { ...DEFAULT_MIX }, autoOnly: true, unlockMode: "auto", scoreRule: "highest",
        maxViolations: DEFAULT_MAX_VIOLATIONS, mockInterviewId: t.id,
      },
    ]);
  };

  const activeMods = mods.filter((m) => m.on);

  // Live paper-supply check (SR 12): what the selected banks can't supply. Draft saves only warn;
  // publishing is blocked (also enforced server-side).
  const supplyInput: BuilderModulePayload[] = activeMods
    .filter((m) => m.kind === "auto")
    .map((m) => ({
      key: m.key,
      kind: "auto",
      enabled: true,
      auto_only: m.autoOnly,
      mix: m.mix,
      bank_sources: m.sources.filter((src) => src.bankId).map((src) => ({ bank_id: src.bankId, num_questions: Math.max(1, src.numQ) })),
    }));
  const supplyKey = useDebouncedValue(JSON.stringify(supplyInput), 400);
  const supplyQuery = useQuery({
    queryKey: ["pr", "drive-supply", supplyKey],
    queryFn: () => driveService.checkSupply(JSON.parse(supplyKey) as BuilderModulePayload[]),
    enabled: supplyInput.length > 0,
    placeholderData: keepPreviousData,
  });
  const supplyIssues: SupplyIssue[] = supplyInput.length ? supplyQuery.data ?? [] : [];
  const indivTotal = activeMods.reduce((a, m) => a + (m.kind === "manual" || m.kind === "mock" ? 0 : m.timeMin), 0);

  // JD extraction (real, via the PlaceReady service). Runs when jdStep flips to "extracting".
  const extractMut = useMutation({
    mutationFn: (body: { text?: string; sou_event_id?: string }) => driveService.extractJd(body),
    onSuccess: (res) => {
      setJdFields((prev) => ({ ...(prev ?? EMPTY_JD), ...res.fields, company: res.fields.company || company || (prev?.company ?? "") }));
      setJdConf(res.confidence);
      setJdStep("review");
    },
    onError: (e) => { toast.error(e instanceof Error ? e.message : "JD extraction failed"); setJdStep("paste"); },
  });
  useEffect(() => {
    if (jdStep !== "extracting") return;
    extractMut.mutate(souEventId ? { sou_event_id: souEventId } : { text: jdText });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jdStep]);

  const jdAttached = !!jdFields;
  const includedCount = selected.size;
  const basicsReady = !!name.trim() && jdAttached && activeMods.length > 0 && (isEdit || includedCount > 0);
  // A new drive can't be published while its banks can't supply the papers; editing a draft only saves.
  const supplyBlocks = !isEdit && supplyIssues.length > 0;
  const canPublish = basicsReady && !supplyBlocks;

  const toggleSelect = (id: string) => {
    setSelected((prev) => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });
    setConfirmed(false);
  };

  const steps = [
    { n: 1, label: "Details", sub: "Campus drive, JD & audience" },
    { n: 2, label: "Modules", sub: "Sequence, gates & timing" },
    { n: 3, label: "Practice videos", sub: "Recommended prep" },
    { n: 4, label: "Review", sub: "Publish or save draft" },
  ];
  const flowReached = [true, !!souEventId || includedCount > 0, includedCount > 0, includedCount > 0, confirmed];

  const startManual = () => { setJdFields({ ...EMPTY_JD, company }); setJdStep("manual"); };
  const setJdField = (k: keyof JdFields, v: string) => setJdFields((prev) => ({ ...(prev ?? EMPTY_JD), [k]: v } as JdFields));

  const onSelectEvent = (id: string) => {
    setSouEventId(id);
    // Reset the audience when the campus drive changes; the enrolled students of the newly selected
    // drive are loaded + pre-selected by the effect above (keyed on souEventId).
    setSelected(new Set());
    setConfirmed(false);
    setAudQuery("");
    const ev = eventsQuery.data?.data.find((e) => e.id === id);
    if (ev) {
      setCompany(ev.company?.name ?? "");
      if (!name.trim()) setName(ev.title || ev.company?.name || "");
    }
    // prefill JD from the event
    if (id) setJdStep("extracting");
  };

  // Edit: preselect the posting type of the drive's linked campus drive (once), so it stays listed.
  const postingTypePrefilled = useRef(false);
  useEffect(() => {
    if (!isEdit || postingTypePrefilled.current || !souEventId || postingTypeId) return;
    const types = postingTypesQuery.data;
    const ev = eventsQuery.data?.data.find((e) => e.id === souEventId);
    if (!types || !ev || eventsQuery.isPlaceholderData) return;
    postingTypePrefilled.current = true;
    const t = ev.posting?.type?.trim().toLowerCase();
    const match = t ? types.find((p) => p.value.trim().toLowerCase() === t) : undefined;
    if (match) setPostingTypeId(match.id);
  }, [isEdit, souEventId, postingTypeId, postingTypesQuery.data, eventsQuery.data, eventsQuery.isPlaceholderData]);

  // A posting-type change that filters out the selected campus drive clears it (and its audience).
  useEffect(() => {
    if (!postingTypeId || !souEventId || !eventsQuery.isSuccess || eventsQuery.isPlaceholderData) return;
    if (!eventsQuery.data.data.some((e) => e.id === souEventId)) onSelectEvent("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [postingTypeId, eventsQuery.data, eventsQuery.isPlaceholderData]);

  // build the create/update payload from local builder state
  const buildPayload = (publish: boolean) => {
    const modules: BuilderModulePayload[] = activeMods.map((m, i) => ({
      key: m.key,
      kind: m.kind,
      enabled: true,
      is_gate: m.gate,
      gate_threshold: m.threshold,
      num_questions: m.kind === "auto" ? totalQuestions(m) : null,
      time_min: m.kind === "manual" || m.kind === "mock" ? null : m.timeMin,
      bank_sources: m.kind === "auto" ? m.sources.filter((s) => s.bankId).map((s) => ({ bank_id: s.bankId, num_questions: s.numQ })) : [],
      // attempts are enforced server-side for auto tests AND ai interviews (99 = legacy unlimited, old drives only).
      attempts: m.kind === "manual" || m.kind === "mock" ? null : m.attempts,
      mix: m.kind === "auto" ? m.mix : null,
      // manual (GD) modules must surface in the manual-grading workspace (auto_only=false);
      // auto modules honour their toggle; ai rounds are never manually graded.
      auto_only: m.kind === "manual" ? false : m.kind === "ai" || m.kind === "mock" ? true : m.autoOnly,
      unlock_mode: m.kind === "ai" ? "manual" : m.unlockMode,
      score_rule: m.scoreRule,
      max_violations: m.kind === "auto" ? m.maxViolations : DEFAULT_MAX_VIOLATIONS,
      sort_order: i,
      test_type_id: m.testTypeId ?? null,
      mock_interview_id: m.kind === "mock" ? m.mockInterviewId ?? null : null,
    }));
    return {
      name: name.trim() || "Untitled drive",
      sou_event_id: souEventId || null,
      company,
      type: graded ? "Graded" as const : "Practice" as const,
      cgpa_min: cgpaMin,
      threshold,
      eligible: eligibleLabel,
      overall_time_on: overallOn,
      overall_time_min: overallOn ? overallMin : null,
      jd: jdFields ?? EMPTY_JD,
      jd_attached: jdAttached,
      modules,
      audience: { student_ids: [...selected], excluded_ids: [], confirmed },
      video_ids: [...pickedVideos],
      publish,
    };
  };

  const saveMut = useMutation({
    mutationFn: ({ publish }: { publish: boolean }) => {
      const noTest = publish && activeMods.find((m) => m.kind === "mock" && !m.mockInterviewId);
      if (noTest) throw new Error(`Pick a TPO Communication Practice test for "${noTest.key}".`);
      const noAttempts = activeMods.find((m) => m.kind !== "manual" && m.kind !== "mock" && m.attempts < 1);
      if (noAttempts) throw new Error(`Enter the number of attempts for "${noAttempts.key}" (1–${MAX_ATTEMPTS}).`);
      const noCount = activeMods.find((m) => m.kind === "auto" && m.sources.some((s) => s.bankId && s.numQ < 1));
      if (noCount) throw new Error(`Enter the number of questions for each bank of "${noCount.key}".`);
      const payload = buildPayload(publish);
      if (isEdit) {
        // audience/videos/publish are build-time only; update the basics + module set.
        const { audience: _a, video_ids: _v, publish: _p, ...rest } = payload;
        return driveService.update(baseId!, rest);
      }
      return driveService.create(payload);
    },
    onSuccess: (d, vars) => {
      qc.invalidateQueries({ queryKey: ["pr", "drives"] });
      qc.invalidateQueries({ queryKey: ["pr", "mock-interviews"] });
      const warnings = d.supply_warnings?.length ?? 0;
      if (warnings) toast.warning(`Saved as draft — ${warnings} question-supply issue${warnings === 1 ? "" : "s"} to fix before publishing.`);
      onDone(name.trim() || "Untitled drive", isEdit ? "Saved" : vars.publish ? "Published · students notified" : "Saved as draft");
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed to save drive"),
  });

  const banks = banksQuery.data ?? [];
  const reviewMods = activeMods.map((m) => {
    const bits: string[] = [];
    if (m.kind === "auto") { bits.push(`${totalQuestions(m)} questions${m.sources.length > 1 ? ` (${m.sources.map((src) => `${banks.find((b) => b.id === src.bankId)?.name ?? "bank"} ${src.numQ}`).join(" → ")})` : ""}`, `${m.timeMin} min`, mixPreset(m.mix) === "mix" ? `${m.mix.easy}/${m.mix.medium}/${m.mix.hard} E·M·H` : `All ${mixPreset(m.mix)}`, m.attempts >= LEGACY_UNLIMITED_ATTEMPTS ? "Unlimited attempts (old drive)" : `${m.attempts} attempt${m.attempts === 1 ? "" : "s"}`); if (m.autoOnly) bits.push("Auto-graded only"); bits.push(m.maxViolations > 0 ? `Auto-submit after ${m.maxViolations} app switch${m.maxViolations === 1 ? "" : "es"}` : "App switches logged only"); }
    else if (m.kind === "ai") bits.push(`${m.timeMin} min`, "Uses drive JD + candidate resume");
    else if (m.kind === "mock") {
      const t = commTests.find((x) => x.id === m.mockInterviewId);
      bits.push(t ? `${t.question_count} recorded answer${t.question_count === 1 ? "" : "s"} · ${Math.round(t.time_limit_sec / 60) || 1} min each` : "No test picked", "Reviewed by staff");
    }
    else bits.push("Manual scoring");
    if (m.kind !== "manual" && m.kind !== "mock") bits.push(`${SCORE_RULE_LABEL[m.scoreRule]} score counts`);
    bits.push(m.kind === "ai" || m.unlockMode === "manual" ? "Manual unlock" : "Opens automatically");
    if (m.gate) bits.push(`Gate ≥ ${m.threshold}%`);
    return { key: m.key, detail: bits.join("  ·  ") };
  });

  const events = eventsQuery.data?.data ?? [];

  return (
    <PageContainer className="max-w-[1200px] pb-14">
      <button onClick={onExit} className="mb-4 flex items-center gap-1.5 py-1 text-[13px] text-muted-foreground"><ArrowLeft size={15} /> All drives</button>

      {/* Step rail */}
      <div className="mb-[22px] flex flex-wrap items-center gap-[18px]">
        {steps.map((s) => {
          const done = s.n < step; const active = s.n === step;
          return (
            <button key={s.n} onClick={() => setStep(s.n)} className="flex items-center gap-2.5">
              <span className={cn(
                "flex h-8 w-8 flex-none items-center justify-center rounded-full text-[13px] font-bold",
                done || active ? "bg-primary text-primary-foreground" : "bg-muted/40 text-muted-foreground",
              )}>{done ? <Check size={15} /> : s.n}</span>
              <span className="text-left">
                <span className={cn("block text-[13px] font-semibold", active ? "text-foreground" : "text-muted-foreground")}>{s.label}</span>
                <span className="block text-[11px] text-muted-foreground">{s.sub}</span>
              </span>
            </button>
          );
        })}
      </div>

      <div className="rounded-[var(--radius)] border border-border bg-card p-6 shadow-sm">
        {/* STEP 1 · DETAILS */}
        {step === 1 && (
          <>
            {/* Campus drive + audience */}
            <div className="mb-6 max-w-[900px] rounded-[14px] border border-border bg-card p-5">
              <div className="text-[13px] font-bold text-foreground">Campus drive</div>
              <div className="mb-3.5 mt-1 text-xs text-muted-foreground">Link the SOU campus drive (event) this test belongs to. The company and job description are prefilled from it; you assign the eligible audience below.</div>

              <div className="mb-4 flex flex-wrap items-center gap-1.5">
                {AUDIENCE_FLOW_STEPS.map((l, i) => (
                  <span key={l} className="flex items-center gap-1.5">
                    <span className={cn("inline-flex items-center rounded-full px-3 py-1.5 text-[11.5px] font-semibold", flowReached[i] ? "bg-[hsl(var(--primary)/0.1)] text-primary" : "bg-[hsl(var(--muted)/0.3)] text-muted-foreground")}>{l}</span>
                    {i < AUDIENCE_FLOW_STEPS.length - 1 && <ChevronRight size={13} className="text-muted-foreground" />}
                  </span>
                ))}
              </div>

              <div className="grid max-w-[900px] gap-3 md:grid-cols-2">
                <label className="flex flex-col gap-1.5">
                  <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Posting Type / Program</span>
                  <select value={postingTypeId} onChange={(e) => setPostingTypeId(e.target.value)} className={cn(inputCls, "h-11 w-full")}>
                    <option value="">{postingTypesQuery.isLoading ? "Loading posting types…" : "All posting types"}</option>
                    {(postingTypesQuery.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.value.replace(/_/g, " ")}</option>)}
                  </select>
                </label>
                <label className="flex flex-col gap-1.5">
                  <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Campus drive</span>
              <select value={souEventId} onChange={(e) => onSelectEvent(e.target.value)} className={cn(inputCls, "h-11 w-full")}>
                <option value="">{eventsQuery.isLoading || eventsQuery.isPlaceholderData ? "Loading campus drives…" : events.length === 0 ? (postingTypeId ? "No campus drives for this posting type" : "No campus drives") : "Select a campus drive…"}</option>
                {events.map((c) => <option key={c.id} value={c.id}>{(c.company?.name ? `${c.company.name} · ` : "") + c.title}</option>)}
              </select>
                </label>
              </div>

              {/* Audience: searchable SOU students */}
              <div className="mt-4 border-t border-border pt-4">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                  <span className="inline-flex items-center gap-2 text-[12.5px] text-foreground">
                    <Users size={14} /> <strong>{includedCount}</strong> students assigned
                  </span>
                  <div className="flex items-center gap-3">
                    {includedCount > 0 && <button onClick={() => { setSelected(new Set()); setConfirmed(false); }} className="text-[12px] font-semibold text-primary">Clear</button>}
                    <button onClick={() => setConfirmed(true)} disabled={confirmed || includedCount === 0}
                      className={cn("flex h-8 items-center gap-1.5 rounded-[9px] px-3 text-[12px] font-semibold", confirmed ? "border border-[hsl(var(--primary)/0.3)] bg-[hsl(var(--primary)/0.08)] text-primary" : "bg-primary text-primary-foreground")}>
                      {confirmed ? <><Check size={13} /> Audience confirmed</> : "Confirm & assign"}
                    </button>
                  </div>
                </div>
                {!souEventId ? (
                  <div className="rounded-[11px] border border-dashed border-border p-6 text-center text-[12.5px] text-muted-foreground">
                    Select a campus drive above to load its enrolled students.
                  </div>
                ) : (
                  <>
                    <div className="relative mb-3 max-w-[420px]">
                      <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                      <input value={audQuery} onChange={(e) => setAudQuery(e.target.value)} placeholder="Search enrolled students by name or enrollment…"
                        className="h-10 w-full rounded-[10px] border-[1.5px] border-input bg-background pl-9 pr-3 text-[13px] text-foreground outline-none" />
                    </div>
                    <div className="grid max-h-[300px] grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-2.5 overflow-y-auto">
                      {audStudentsQuery.isLoading && <div className="col-span-full p-6 text-center text-[12.5px] text-muted-foreground">Loading enrolled students…</div>}
                      {!audStudentsQuery.isLoading && audStudents.map((st) => {
                        const on = selected.has(st.student_id);
                        return (
                          <button key={st.student_id} onClick={() => toggleSelect(st.student_id)} className={cn("flex items-center justify-between gap-3 rounded-[11px] border-[1.5px] p-[11px] px-3.5 text-left", on ? "border-[hsl(var(--primary)/0.5)] bg-[hsl(var(--primary)/0.06)]" : "border-border bg-card")}>
                            <div className="min-w-0">
                              <div className="text-[13px] font-semibold text-foreground">{st.full_name}</div>
                              <div className="text-[11px] text-muted-foreground">{st.enrollment_number} · {st.branch ?? st.department ?? "—"} · CGPA {st.academicProfile?.cgpa ?? "—"}</div>
                            </div>
                            <span className={cn("flex h-5 w-5 flex-none items-center justify-center rounded-[6px] border", on ? "border-primary bg-primary text-primary-foreground" : "border-border")}>{on && <Check size={13} />}</span>
                          </button>
                        );
                      })}
                      {!audStudentsQuery.isLoading && audStudents.length === 0 && (
                        <div className="col-span-full rounded-[11px] border border-dashed border-border p-6 text-center text-[12.5px] text-muted-foreground">
                          {audQuery.trim() ? "No enrolled students match that search." : "No students are enrolled to this campus drive in the SOU portal yet."}
                        </div>
                      )}
                    </div>
                  </>
                )}
                {selectedStudents.length < includedCount && (
                  <div className="mt-2 text-[11.5px] text-muted-foreground">{includedCount - selectedStudents.length} more selected on other searches.</div>
                )}
              </div>
            </div>

            {/* Basics */}
            <div className="mb-6 flex max-w-[620px] flex-col gap-[22px]">
              <div className="flex flex-col gap-2"><label className="text-[13px] font-semibold text-foreground">Drive name</label><input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Accenture ASE 2026" className={cn(inputCls, "h-[46px] text-[15px] font-semibold")} /></div>
              <div className="flex flex-col gap-2">
                <label className="text-[13px] font-semibold text-foreground">Company</label>
                <input value={company} onChange={(e) => setCompany(e.target.value)} placeholder="Company (prefilled from campus drive)" className={cn(inputCls, "h-11 text-sm")} />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div className="flex flex-col gap-2"><label className="text-[13px] font-semibold text-foreground">Eligibility summary</label><input value={eligibleLabel} onChange={(e) => setEligibleLabel(e.target.value)} placeholder="e.g. B.Tech CSE/IT 2026" className={cn(inputCls, "text-[13px]")} /></div>
                <div className="flex flex-col gap-2"><label className="text-[13px] font-semibold text-foreground">Minimum CGPA</label><input type="number" min={0} max={10} step={0.1} value={cgpaMin} onChange={(e) => setCgpaMin(+e.target.value || 0)} className={cn(inputCls, "text-[13px]")} /></div>
              </div>
              <div>
                <div className="mb-2.5 text-[13px] font-bold text-foreground">Graded vs practice</div>
                <div className="flex w-fit gap-1.5 rounded-[11px] bg-popover p-1">
                  {([["Graded", true], ["Practice", false]] as const).map(([l, g]) => (
                    <button key={String(l)} onClick={() => setGraded(g)} className={cn("rounded-lg px-4 py-2 text-[13px] font-semibold", graded === g ? "bg-card text-foreground shadow-sm" : "text-muted-foreground")}>{l}</button>
                  ))}
                </div>
              </div>
              {graded && (
                <div className="flex flex-col gap-2"><label className="text-[13px] font-semibold text-foreground">Final readiness threshold</label><input type="number" min={0} max={100} value={threshold} onChange={(e) => setThreshold(+e.target.value || 0)} className={cn(inputCls, "max-w-[160px] text-[13px]")} /></div>
              )}
            </div>

            {/* JD authoring */}
            <div className="max-w-[900px] rounded-[14px] border border-border bg-card p-5">
              <div className="flex flex-wrap items-center gap-2">
                <FileText size={15} className="text-primary" />
                <div className="text-[13px] font-bold text-foreground">Job description</div>
                {jdAttached && <span className="inline-flex items-center gap-1 rounded-full bg-[hsl(var(--primary)/0.12)] px-2.5 py-[3px] text-[10.5px] font-bold text-primary"><Check size={11} /> JD attached</span>}
              </div>
              <div className="mb-3.5 mt-1 text-xs text-muted-foreground">Paste the JD and let AI extract the fields, or enter them manually. Selecting a campus drive above prefills these fields.</div>

              {(jdStep === "idle" || jdStep === "paste") && (
                <div className="flex flex-col gap-3">
                  <textarea value={jdText} onChange={(e) => setJdText(e.target.value)} placeholder="Paste the full job description here…"
                    className="min-h-[130px] w-full resize-y rounded-[12px] border-[1.5px] border-input bg-background p-3.5 text-[13px] leading-relaxed text-foreground outline-none" />
                  <div className="flex flex-wrap items-center gap-3">
                    <button onClick={() => setJdStep("extracting")} disabled={!jdText.trim() && !souEventId} className={cn("flex h-11 items-center gap-2 rounded-[11px] px-5 text-[13.5px] font-semibold", jdText.trim() || souEventId ? "bg-primary text-primary-foreground" : "cursor-not-allowed bg-muted text-muted-foreground")}><Sparkles size={15} /> Extract with AI</button>
                    <button onClick={startManual} className="h-11 rounded-[11px] border border-border bg-card px-5 text-[13.5px] font-semibold text-foreground">Enter fields manually</button>
                    {!jdText.trim() && <button onClick={() => setJdText(SAMPLE_JD_TEXT)} className="text-[12.5px] font-semibold text-primary">Paste a sample JD</button>}
                  </div>
                </div>
              )}

              {jdStep === "extracting" && (
                <div className="flex flex-col items-center justify-center gap-3 rounded-[12px] border border-dashed border-border bg-background py-12 text-center">
                  <Loader2 size={26} className="animate-spin text-primary" />
                  <div className="text-[13.5px] font-semibold text-foreground">Reading the job description…</div>
                  <div className="max-w-[320px] text-[12px] text-muted-foreground">Extracting the company, role, skills, eligibility and competencies.</div>
                </div>
              )}

              {(jdStep === "review" || jdStep === "manual") && jdFields && (
                <div className="flex flex-col gap-4">
                  {jdStep === "review" && (
                    <div className="flex flex-wrap items-center gap-3 rounded-[11px] border border-[hsl(var(--primary)/0.3)] bg-[hsl(var(--primary)/0.06)] px-3.5 py-2.5">
                      <span className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-primary"><Sparkles size={14} /> Extracted with AI</span>
                      <span className="text-[12px] text-muted-foreground">Review and edit each field — confidence is shown per field.</span>
                      <button onClick={() => setJdStep("paste")} className="ml-auto text-[12px] font-semibold text-primary">Re-extract</button>
                    </div>
                  )}
                  <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                    {JD_FIELD_DEFS.map((f) => {
                      const conf = jdConf[f.key];
                      return (
                        <div key={f.key} className={cn("flex flex-col gap-1.5", (f.key === "skills" || f.key === "competencies" || f.key === "eligibility") && "sm:col-span-2")}>
                          <div className="flex items-center gap-2">
                            <label className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{f.label}</label>
                            {jdStep === "review" && conf && <span className={cn("rounded-full px-2 py-0.5 text-[9.5px] font-bold", confPillCls(conf))}>{conf}</span>}
                          </div>
                          <input value={jdFields[f.key as keyof JdFields] ?? ""} onChange={(e) => setJdField(f.key as keyof JdFields, e.target.value)}
                            placeholder={`Add ${f.label.toLowerCase()}…`}
                            className={cn(inputCls, "text-[13px]")} />
                        </div>
                      );
                    })}
                  </div>
                  <div>
                    <button onClick={() => { setJdStep("idle"); setJdFields(null); setJdConf({}); }} className="text-[12px] font-semibold text-muted-foreground underline">Clear JD</button>
                  </div>
                </div>
              )}
            </div>
          </>
        )}

        {/* STEP 2 · MODULES */}
        {step === 2 && (
          <>
            <div className="text-[13px] font-bold text-foreground">Modules &amp; sequence</div>
            <div className="mb-4 text-xs text-muted-foreground">Add modules from the test-type master, reorder them with the arrows, and set a gate so later modules unlock only once a candidate clears it. AI rounds use the drive JD and each candidate's resume (the one attached to their application, else their default).</div>

            {/* Add module — sourced from the Test-Type master (active types not already added). */}
            <div className="mb-4 flex flex-wrap items-center gap-2.5">
              <span className="text-[12.5px] font-semibold text-foreground">Add module</span>
              <select
                value=""
                onChange={(e) => { if (e.target.value) addModule(e.target.value); }}
                disabled={testTypesQuery.isLoading || availableTestTypes.length === 0}
                className="h-9 min-w-[220px] rounded-[10px] border-[1.5px] border-input bg-background px-2.5 text-[13px] text-foreground outline-none disabled:opacity-50"
              >
                <option value="">
                  {testTypesQuery.isLoading ? "Loading test types…" : availableTestTypes.length === 0 ? "All test types added" : "Select a test type…"}
                </option>
                {availableTestTypes.map((t) => (
                  <option key={t.id} value={t.id}>{t.label} · {t.evaluation === "ai" ? "AI" : t.evaluation === "manual" ? "Manual" : "Auto"}</option>
                ))}
              </select>
              <span className="text-[11.5px] text-muted-foreground">Manage the master in Content → Test Types.</span>
              <button
                onClick={() => setAddingMock((v) => !v)}
                className="h-9 rounded-[10px] border-[1.5px] border-input bg-background px-3 text-[12.5px] font-semibold text-foreground"
              >
                + TPO Communication Practice
              </button>
            </div>
            {addingMock && (
              <div className="mb-4 flex flex-wrap items-center gap-2.5 rounded-[11px] border border-border bg-accent px-3.5 py-3">
                <span className="text-[12.5px] font-semibold text-foreground">Communication test</span>
                <select
                  aria-label="Communication test"
                  value=""
                  onChange={(e) => { if (e.target.value) addMockModule(e.target.value); }}
                  disabled={commTestsQuery.isLoading || availableCommTests.length === 0}
                  className="h-9 min-w-[260px] rounded-[10px] border-[1.5px] border-input bg-background px-2.5 text-[13px] text-foreground outline-none disabled:opacity-50"
                >
                  <option value="">
                    {commTestsQuery.isLoading ? "Loading tests…" : availableCommTests.length === 0 ? "No free communication tests" : "Select a test…"}
                  </option>
                  {availableCommTests.map((t) => (
                    <option key={t.id} value={t.id}>{t.name} · {t.question_count} question{t.question_count === 1 ? "" : "s"}{t.status === "Draft" ? " · draft" : ""}</option>
                  ))}
                </select>
                <span className="text-[11.5px] text-muted-foreground">Create tests in Mock Interviews → TPO Communication Practice. A test can be a stage of one drive only.</span>
              </div>
            )}

            {mods.length === 0 && (
              <div className="mb-4 rounded-[13px] border border-dashed border-border bg-background p-6 text-center text-[12.5px] text-muted-foreground">
                No modules yet — add one from the test-type master above.
              </div>
            )}

            <div className="flex flex-col gap-2.5">
              {mods.map((m, idx) => (
                <div key={m.key} className="rounded-[13px] border border-border bg-card p-4">
                  <div className="flex items-center gap-3">
                    <div className="flex flex-col gap-[3px]">
                      <button onClick={() => move(idx, -1)} className="text-muted-foreground disabled:opacity-30" disabled={idx === 0}><ChevronUp size={14} /></button>
                      <button onClick={() => move(idx, 1)} className="text-muted-foreground disabled:opacity-30" disabled={idx === mods.length - 1}><ChevronDown size={14} /></button>
                    </div>
                    <span className="flex h-6 w-6 items-center justify-center rounded-md bg-accent font-mono text-[11px] font-bold text-accent-foreground">{idx + 1}</span>
                    <span className="flex-1 text-[13.5px] font-semibold text-foreground">{m.key}
                      <span className="ml-2 rounded-full border border-border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">{KIND_LABEL[m.kind]}</span>
                      {m.kind === "auto" && m.sources.some((src) => (banksQuery.data ?? []).find((b) => b.id === src.bankId)?.code_count) && (
                        <span className="ml-2 rounded-full border border-primary/35 bg-primary/[0.08] px-2 py-0.5 text-[10px] font-semibold text-primary" title="A selected bank has coding / SQL questions — students take this stage in the web app (SR 17)">Web only · coding</span>
                      )}
                    </span>
                    <button onClick={() => removeModule(idx)} title="Remove module" className="flex h-8 w-8 items-center justify-center rounded-[9px] border border-border bg-card text-muted-foreground hover:text-destructive"><Trash2 size={14} /></button>
                  </div>
                  {m.on && (
                    <>
                      <div className="mt-3 flex flex-wrap items-center gap-[18px] border-t border-dashed border-border pt-3 text-[11.5px] text-muted-foreground">
                        {m.kind === "auto" && (
                          <>
                            <span className="flex items-center gap-1.5"><Clock size={13} /> Time (min)<input value={m.timeMin} onChange={(e) => patch(idx, { timeMin: +e.target.value || 0 })} className="h-8 w-14 rounded-md border-[1.5px] border-input bg-background text-center font-mono text-xs" /></span>
                            <span className="flex items-center gap-1.5">Attempts
                              <AttemptsInput value={m.attempts} onChange={(attempts) => patch(idx, { attempts })} />
                            </span>
                            <ScoreRuleSelect value={m.scoreRule} onChange={(scoreRule) => patch(idx, { scoreRule })} />
                            <UnlockModeSelect value={m.unlockMode} onChange={(unlockMode) => patch(idx, { unlockMode })} />
                            <MaxViolationsInput value={m.maxViolations} onChange={(maxViolations) => patch(idx, { maxViolations })} />
                          </>
                        )}
                        {m.kind === "ai" && (() => {
                          const tt = testTypes.find((t) => t.id === m.testTypeId) ?? testTypes.find((t) => t.label === m.key);
                          const aiBanks = tt ? (tt.ai_source_bank_ids?.length ? tt.ai_source_bank_ids : tt.ai_source_bank_id ? [tt.ai_source_bank_id] : []) : [];
                          const src = aiBanks.length
                            ? aiBanks.map((id) => banks.find((b) => b.id === id)?.name ?? "bank").join(" → ")
                            : (tt?.docs?.length ?? 0) > 0
                              ? `${tt?.docs.length} PDF${tt?.docs.length === 1 ? "" : "s"}`
                              : tt?.ai_prompt
                                ? "prompt"
                                : "no source — configure in Test Type Master";
                          return (
                            <>
                              <span className="flex items-center gap-1.5"><Clock size={13} /> Time (min)<input value={m.timeMin} onChange={(e) => patch(idx, { timeMin: +e.target.value || 0 })} className="h-8 w-14 rounded-md border-[1.5px] border-input bg-background text-center font-mono text-xs" /></span>
                              <span className="flex items-center gap-1.5">Attempts
                                <AttemptsInput value={m.attempts} onChange={(attempts) => patch(idx, { attempts })} />
                              </span>
                              <ScoreRuleSelect value={m.scoreRule} onChange={(scoreRule) => patch(idx, { scoreRule })} />
                              <span className="inline-flex items-center gap-1 rounded-full bg-[hsl(var(--secondary)/0.12)] px-2 py-0.5 text-[10.5px] font-bold text-secondary" title="Every AI round stays locked for a student until the Super Admin approves it in AI Round Approvals (saves AI credits).">
                                <Lock size={11} /> Approval · Super Admin
                              </span>
                              <span className="inline-flex items-center gap-1.5">AI voice interview · {tt?.ai_model ?? "default model"} · {src}</span>
                            </>
                          );
                        })()}
                        {m.kind === "mock" && (() => {
                          const t = commTests.find((x) => x.id === m.mockInterviewId);
                          return (
                            <>
                              {t ? (
                                <span>
                                  {t.name} · {t.question_count} question{t.question_count === 1 ? "" : "s"} · {Math.round(t.time_limit_sec / 60) || 1} min each
                                  {t.status === "Draft" && <span className="ml-1.5 font-semibold text-[hsl(var(--chart-3))]">· test is a draft — publish it before publishing the drive</span>}
                                </span>
                              ) : (
                                <span className="flex items-center gap-1.5 font-semibold text-destructive">
                                  No test picked
                                  <select
                                    aria-label="Pick a communication test"
                                    value=""
                                    onChange={(e) => {
                                      const pick = commTests.find((x) => x.id === e.target.value);
                                      if (!pick) return;
                                      const key = mockStageKey(pick.name);
                                      if (key !== m.key && mods.some((o) => o.key === key)) { toast.error(`A module named "${key}" is already in this drive.`); return; }
                                      patch(idx, { mockInterviewId: pick.id, key });
                                    }}
                                    className={smallSelectCls}
                                  >
                                    <option value="">{availableCommTests.length ? "Pick a test…" : "No free tests"}</option>
                                    {availableCommTests.map((x) => <option key={x.id} value={x.id}>{x.name}{x.status === "Draft" ? " · draft" : ""}</option>)}
                                  </select>
                                </span>
                              )}
                              <span>Recorded answers · reviewed by staff (score vs the gate)</span>
                              <UnlockModeSelect value={m.unlockMode} onChange={(unlockMode) => patch(idx, { unlockMode })} />
                            </>
                          );
                        })()}
                        {m.kind === "manual" && (
                          <>
                            <span>Manual scoring via GD rubric (offline)</span>
                            <UnlockModeSelect value={m.unlockMode} onChange={(unlockMode) => patch(idx, { unlockMode })} />
                          </>
                        )}
                        <span className="ml-auto flex items-center gap-2">Unlock gate
                          <button onClick={() => patch(idx, { gate: !m.gate })} className={cn("relative h-5 w-9 rounded-full transition-colors", m.gate ? "bg-primary" : "bg-muted")}>
                            <span className={cn("absolute top-0.5 h-4 w-4 rounded-full bg-white transition-all", m.gate ? "left-[18px]" : "left-0.5")} />
                          </button>
                          {m.gate && <>≥<input value={m.threshold} onChange={(e) => patch(idx, { threshold: Math.min(100, +e.target.value || 0) })} className="h-8 w-14 rounded-md border-[1.5px] border-input bg-background text-center font-mono text-xs" />%</>}
                        </span>
                      </div>

                      {m.kind === "auto" && (
                        <ModuleBankSources
                          module={m}
                          banks={banks}
                          issues={supplyIssues.filter((i) => i.module === m.key)}
                          onChange={(sources) => patch(idx, { sources })}
                        />
                      )}

                      {m.kind === "auto" && (() => {
                        const total = m.mix.easy + m.mix.medium + m.mix.hard;
                        const off = total !== 100;
                        const preset = mixPreset(m.mix);
                        return (
                          <div className="mt-[11px] border-t border-dashed border-border pt-[11px]">
                            <div className="flex flex-wrap items-center gap-3.5">
                              <span className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-muted-foreground"><Target size={13} /> Difficulty</span>
                              <span className="inline-flex overflow-hidden rounded-md border border-border">
                                {MIX_PRESETS.map((p) => (
                                  <button key={p.key} onClick={() => { if (p.key !== preset) patch(idx, { mix: presetMix(p.key) }); }}
                                    className={cn("px-2.5 py-1 text-[11px] font-semibold", p.key === preset ? "bg-primary text-primary-foreground" : "bg-card text-muted-foreground hover:text-foreground")}>
                                    {p.label}
                                  </button>
                                ))}
                              </span>
                              {preset !== "mix" && <span className="text-[11px] text-muted-foreground">All {totalQuestions(m)} questions {preset}{m.sources.length > 1 ? " (in each bank)" : ""}</span>}
                              {preset === "mix" && DIFF_LEVELS.map((lv) => (
                                <span key={lv.key} className="inline-flex items-center gap-1.5 text-[11.5px] text-muted-foreground">
                                  <span className="h-2 w-2 rounded-full" style={{ background: lv.color }} />
                                  {lv.label}
                                  <input value={m.mix[lv.key]} onChange={(e) => patch(idx, { mix: { ...m.mix, [lv.key]: +e.target.value || 0 } })} className="h-7 w-11 rounded-md border-[1.5px] border-input bg-background text-center font-mono text-xs" />%
                                  <span className="font-mono text-[11px] text-foreground">{Math.round((totalQuestions(m) * m.mix[lv.key]) / 100)}</span>
                                </span>
                              ))}
                              {preset === "mix" && (
                                <span className="ml-auto flex items-center gap-2.5">
                                  <span className={cn("font-mono text-[11px] font-bold", off ? "text-[hsl(var(--chart-3))]" : "text-foreground")}>{off ? (total > 100 ? `Over by ${total - 100}%` : `Short by ${100 - total}%`) : `${total}%`}</span>
                                  {off && (
                                    <button onClick={() => patch(idx, { mix: { ...DEFAULT_MIX } })} className="rounded-md border border-border bg-card px-2.5 py-1 text-[11px] font-bold text-primary">Reset</button>
                                  )}
                                </span>
                              )}
                            </div>
                            <div className="mt-2.5 flex h-1.5 overflow-hidden rounded-full bg-[hsl(var(--muted)/0.35)]">
                              {DIFF_LEVELS.map((lv) => (
                                <div key={lv.key} style={{ width: `${total ? (m.mix[lv.key] / total) * 100 : 0}%`, background: lv.color }} />
                              ))}
                            </div>
                            <div className="mt-3 flex flex-wrap items-center gap-3">
                              <span className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-muted-foreground">Auto-graded questions only</span>
                              <button onClick={() => patch(idx, { autoOnly: !m.autoOnly })} className={cn("relative h-5 w-9 rounded-full transition-colors", m.autoOnly ? "bg-primary" : "bg-muted")}>
                                <span className={cn("absolute top-0.5 h-4 w-4 rounded-full bg-white transition-all", m.autoOnly ? "left-[18px]" : "left-0.5")} />
                              </button>
                              <span className="flex-1 text-[11px] text-muted-foreground">{m.autoOnly ? "Only objective questions — scored instantly, no manual review." : "Includes written answers routed for AI / faculty review."}</span>
                            </div>
                          </div>
                        );
                      })()}
                    </>
                  )}
                </div>
              ))}
            </div>

            {activeMods.length > 0 && (
              <div className="mt-5 rounded-[13px] border border-border bg-accent p-4">
                <div className="mb-2.5 text-[11px] font-bold uppercase tracking-wide text-muted-foreground">Candidate funnel preview</div>
                <div className="flex flex-wrap items-center gap-2">
                  {activeMods.map((m, i) => (
                    <span key={m.key} className="flex items-center gap-2">
                      <span className="rounded-full border border-border bg-card px-3 py-1.5 text-[12px] font-semibold text-foreground">{i + 1}. {m.key}{m.gate && <span className="ml-1.5 rounded-full bg-[hsl(var(--secondary)/0.12)] px-1.5 py-0.5 text-[10px] font-bold text-secondary">≥{m.threshold}%</span>}</span>
                      {i < activeMods.length - 1 && <ArrowRight size={14} className="text-muted-foreground" />}
                    </span>
                  ))}
                </div>
              </div>
            )}

            <div className="mt-5 rounded-[14px] border border-border bg-card p-5">
              <div className="flex flex-wrap items-center gap-3">
                <div className="min-w-[240px] flex-1">
                  <div className="text-[13px] font-bold text-foreground">Overall drive test time limit</div>
                  <div className="mt-1 text-xs text-muted-foreground">Caps the complete drive test. Individual test timers still bound each section — they do not add to this total.</div>
                </div>
                <button onClick={() => setOverallOn((v) => !v)} className={cn("relative h-6 w-11 rounded-full transition-colors", overallOn ? "bg-primary" : "bg-muted")}>
                  <span className={cn("absolute top-0.5 h-5 w-5 rounded-full bg-white transition-all", overallOn ? "left-[22px]" : "left-0.5")} />
                </button>
                {overallOn && <span className="flex items-center gap-2 text-[12.5px] text-muted-foreground"><input value={overallMin} onChange={(e) => setOverallMin(+e.target.value || 0)} className="h-[38px] w-[74px] rounded-[9px] border-[1.5px] border-input bg-background text-center font-mono text-[15px] font-bold" /> minutes</span>}
              </div>
              {overallOn && (
                <div className="mt-3.5 flex flex-wrap items-center gap-2.5 border-t border-dashed border-border pt-3.5 text-[12.5px] text-muted-foreground">
                  <span>Individual test timers total <strong className="font-mono text-foreground">{indivTotal} min</strong>.</span>
                  {indivTotal > overallMin && <span className="rounded-full bg-[hsl(var(--chart-3)/0.12)] px-3 py-1.5 text-[12.5px] font-semibold text-[hsl(var(--chart-3))]">Sections exceed the overall limit — the drive timer stops the session first.</span>}
                </div>
              )}
            </div>
          </>
        )}

        {/* STEP 3 · PRACTICE VIDEOS */}
        {step === 3 && (
          <>
            <div className="text-[13px] font-bold text-foreground">Recommend practice videos</div>
            <div className="mb-4 text-xs text-muted-foreground">Pick videos from the Training Resources Library. Students assigned to this drive see them as targeted preparation alongside the general library.</div>
            <div className="flex max-w-[820px] flex-col gap-[18px]">
              <div className="flex flex-wrap items-center gap-2.5">
                <div className="relative min-w-[220px] max-w-[340px] flex-1">
                  <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                  <input value={vpQuery} onChange={(e) => setVpQuery(e.target.value)} placeholder="Search videos…"
                    className="h-10 w-full rounded-[11px] border-[1.5px] border-input bg-card pl-[38px] pr-3 text-[13px] text-foreground outline-none" />
                </div>
                <select value={vpCategory} onChange={(e) => { setVpCategory(e.target.value); setVpSubCategory(""); }} className="h-10 rounded-[11px] border-[1.5px] border-input bg-card px-3 text-[13px] text-foreground outline-none">
                  <option value="">All categories</option>
                  {videoCategories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
                <select value={vpSubCategory} onChange={(e) => setVpSubCategory(e.target.value)} disabled={!vpCategory || vpSubCategories.length === 0} className="h-10 rounded-[11px] border-[1.5px] border-input bg-card px-3 text-[13px] text-foreground outline-none disabled:opacity-50">
                  <option value="">All sub-categories</option>
                  {vpSubCategories.map((sc) => <option key={sc.id} value={sc.id}>{sc.name}</option>)}
                </select>
                {videoCompanies.length > 0 && (
                  <select
                    aria-label="Filter videos by company"
                    value={vpCompany}
                    onChange={(e) => { vpCompanyTouched.current = true; setVpCompany(e.target.value); }}
                    className="h-10 rounded-[11px] border-[1.5px] border-input bg-card px-3 text-[13px] text-foreground outline-none"
                  >
                    <option value="">All companies</option>
                    {videoCompanies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                )}
                <select value={vpDuration} onChange={(e) => setVpDuration(e.target.value as VideoDurationBucket)} className="h-10 rounded-[11px] border-[1.5px] border-input bg-card px-3 text-[13px] text-foreground outline-none">
                  <option value="any">Any duration</option>
                  <option value="short">Under 5 min</option>
                  <option value="medium">5–15 min</option>
                  <option value="long">Over 15 min</option>
                </select>
                <select value={vpSort} onChange={(e) => setVpSort(e.target.value as "newest" | "title")} className="h-10 rounded-[11px] border-[1.5px] border-input bg-card px-3 text-[13px] text-foreground outline-none">
                  <option value="newest">Recently added</option>
                  <option value="title">Title A–Z</option>
                </select>
                <span className="text-xs text-muted-foreground">{pickedVideos.size} selected</span>
              </div>

              {videosQuery.isLoading && <div className="rounded-[12px] border border-dashed border-border p-7 text-center text-[13px] text-muted-foreground">Loading videos…</div>}
              {!videosQuery.isLoading && videoLib.length === 0 && <div className="rounded-[12px] border border-dashed border-border p-7 text-center text-[13px] text-muted-foreground">{vpFiltered ? "No videos match these filters." : "No videos in the library yet."}</div>}

              <div className="flex flex-col gap-2">
                {videoLib.map((v) => {
                  const picked = pickedVideos.has(v.id);
                  return (
                    <button key={v.id} onClick={() => setPickedVideos((prev) => { const n = new Set(prev); n.has(v.id) ? n.delete(v.id) : n.add(v.id); return n; })}
                      className={cn("flex items-center justify-between gap-3 rounded-[12px] border-[1.5px] p-3.5 text-left", picked ? "border-primary bg-[hsl(var(--primary)/0.06)]" : "border-border bg-card")}>
                      <span className="min-w-0">
                        <span className="block text-[13px] font-semibold text-foreground">{v.title}</span>
                        <span className="mt-0.5 block text-[11.5px] text-muted-foreground">{[v.company?.name, v.category?.name, v.sub_category?.name, v.source, v.duration].filter(Boolean).join(" · ")}</span>
                      </span>
                      <span className={cn("flex h-5 w-5 flex-none items-center justify-center rounded-[6px] border", picked ? "border-primary bg-primary text-primary-foreground" : "border-border")}>{picked && <Check size={13} />}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </>
        )}

        {/* STEP 4 · REVIEW */}
        {step === 4 && (
          <>
            <div className="mb-4 text-[13px] font-bold text-foreground">Review &amp; publish</div>
            <div className="flex max-w-[760px] flex-col gap-[18px]">
              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
                <div className="rounded-[12px] border border-border bg-accent p-3.5"><div className="text-[10.5px] font-bold uppercase tracking-wide text-muted-foreground">Drive</div><div className="mt-1 text-sm font-semibold text-foreground">{name || "Untitled drive"}</div><div className="mt-0.5 text-xs text-muted-foreground">{company || "—"} · {graded ? "Graded" : "Practice"}</div></div>
                <div className="rounded-[12px] border border-border bg-accent p-3.5"><div className="text-[10.5px] font-bold uppercase tracking-wide text-muted-foreground">JD</div><div className="mt-1 text-[13px] font-semibold text-foreground">{jdFields ? `${jdFields.company || "—"} — ${jdFields.role || "Role"}` : "No JD attached"}</div></div>
                <div className="rounded-[12px] border border-border bg-accent p-3.5"><div className="text-[10.5px] font-bold uppercase tracking-wide text-muted-foreground">Audience</div><div className="mt-1 text-sm font-semibold text-foreground">{includedCount} students</div><div className="mt-0.5 text-xs text-muted-foreground">{eligibleLabel || "No eligibility summary"}</div></div>
              </div>
              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-[2fr_1fr]">
                <div className="rounded-[12px] border border-border bg-accent p-3.5"><div className="text-[10.5px] font-bold uppercase tracking-wide text-muted-foreground">Timing</div><div className="mt-1 text-[13.5px] font-semibold text-foreground">{overallOn ? `${overallMin} min overall cap` : "No overall cap"}</div><div className="mt-0.5 text-xs text-muted-foreground">Sections total {indivTotal} min</div></div>
                <div className="rounded-[12px] border border-border bg-accent p-3.5"><div className="text-[10.5px] font-bold uppercase tracking-wide text-muted-foreground">Practice videos</div><div className="mt-1 text-sm font-semibold text-foreground">{pickedVideos.size} recommended</div></div>
              </div>
              {supplyIssues.length > 0 && (
                <div className="rounded-[12px] border border-destructive/40 bg-destructive/[0.06] p-3.5">
                  <div className="mb-1.5 flex items-center gap-2 text-[12.5px] font-bold text-destructive"><AlertTriangle size={14} /> Question banks can't supply these papers</div>
                  <ul className="flex flex-col gap-1 text-xs text-foreground">
                    {supplyIssues.map((i, n) => (
                      <li key={n}><span className="font-semibold">{i.module}{i.bank_name ? ` · ${i.bank_name}` : ""}</span> — {i.message}</li>
                    ))}
                  </ul>
                  <div className="mt-1.5 text-[11px] text-muted-foreground">Fix the counts / banks in Modules before publishing. You can still save as a draft.</div>
                </div>
              )}
              <div>
                <div className="mb-2.5 text-[12.5px] font-bold text-foreground">Module sequence</div>
                <div className="flex flex-col gap-2">
                  {reviewMods.map((m) => (
                    <div key={m.key} className="flex items-center gap-3 rounded-[11px] border border-border bg-card px-3.5 py-3">
                      <span className="min-w-[140px] text-[13.5px] font-semibold text-foreground">{m.key}</span>
                      <span className="text-xs text-muted-foreground">{m.detail}</span>
                    </div>
                  ))}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-3 pt-1.5">
                <button onClick={() => saveMut.mutate({ publish: true })} disabled={!canPublish || saveMut.isPending}
                  className={cn("flex h-[46px] items-center gap-2 rounded-[11px] px-6 text-sm font-semibold", canPublish && !saveMut.isPending ? "bg-primary text-primary-foreground" : "cursor-not-allowed bg-muted text-muted-foreground")}>
                  {saveMut.isPending ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />} {isEdit ? "Save changes" : "Publish drive"}
                </button>
                {!isEdit && <button onClick={() => saveMut.mutate({ publish: false })} disabled={saveMut.isPending} className="h-[46px] rounded-[11px] border border-border px-5 text-sm font-semibold text-foreground">Save as draft</button>}
                {canPublish ? <span className="text-xs text-muted-foreground">Publishing notifies eligible students to register in-app.</span>
                  : supplyBlocks && basicsReady
                    ? <span className="text-xs text-destructive">Fix the question-supply issues above to publish — or save as draft.</span>
                    : <span className="text-xs text-[hsl(var(--chart-3))]">Add a name, JD, at least one module{isEdit ? "" : " and an audience"} to publish — otherwise save as draft.</span>}
              </div>
            </div>
          </>
        )}

        {/* footer nav */}
        <div className="mt-6 flex items-center gap-3 border-t border-border pt-[18px]">
          {step > 1 && <button onClick={() => setStep((s) => s - 1)} className="flex h-11 items-center gap-1.5 rounded-[11px] border border-border bg-card px-[18px] text-[13.5px] font-semibold text-foreground"><ArrowLeft size={15} /> Back</button>}
          <div className="flex-1" />
          {step < 4 && <button onClick={() => setStep((s) => s + 1)} className="h-11 rounded-[11px] bg-primary px-[22px] text-[13.5px] font-semibold text-primary-foreground">Continue →</button>}
        </div>
      </div>
    </PageContainer>
  );
}

/* ------------------------- DETAIL (6 tabs) ------------------------- */

/** One labelled field in the drive Overview card. Renders "—" for empty/nullish values. */
function OverviewField({ label, value, className }: { label: string; value?: string | null; className?: string }) {
  const text = value != null && String(value).trim() ? String(value) : "—";
  return (
    <div className={className}>
      <div className="text-[10.5px] font-semibold uppercase tracking-wide text-muted-foreground">{label}</div>
      <div className="mt-1 text-[13px] text-foreground">{text}</div>
    </div>
  );
}

type DetailTab = "modules" | "videos" | "students" | "grading" | "interviews" | "funnel" | "eligibility";
const DETAIL_TABS: DetailTab[] = ["modules", "videos", "students", "grading", "interviews", "funnel", "eligibility"];

function DriveDetail({ id, initialTab, onBack, onEdit, onGd, onDone }: {
  id: string; initialTab?: DetailTab; onBack: () => void; onEdit: (id: string) => void; onGd: (id: string) => void; onDone: (name: string, status: string) => void;
}) {
  const qc = useQueryClient();
  const [tab, setTab] = useState<DetailTab>(initialTab ?? "students");
  const driveQuery = useQuery({ queryKey: ["pr", "drive", id], queryFn: () => driveService.get(id) });
  const overviewQuery = useQuery({ queryKey: ["pr", "drive-overview", id], queryFn: () => driveService.getOverview(id) });
  const gradingHeadQuery = useQuery({ queryKey: ["pr", "grading", id, "head"], queryFn: () => driveService.getGrading(id, { limit: 1, status: "all" }) });
  const pendingN = gradingHeadQuery.data?.progress.pending ?? 0;

  const duplicateMut = useMutation({
    mutationFn: () => driveService.duplicate(id),
    onSuccess: (d) => { qc.invalidateQueries({ queryKey: ["pr", "drives"] }); onDone(d.name, "Duplicated · saved as draft"); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed to duplicate"),
  });
  const closeMut = useMutation({
    mutationFn: () => driveService.close(id),
    onSuccess: (d) => { qc.invalidateQueries({ queryKey: ["pr", "drives"] }); onDone(d.name, "Drive closed"); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed to close"),
  });

  if (driveQuery.isLoading) {
    return <PageContainer className="max-w-[1200px] pb-14"><div className="flex items-center gap-2 py-20 text-muted-foreground"><Loader2 className="animate-spin" size={18} /> Loading drive…</div></PageContainer>;
  }
  if (driveQuery.isError || !driveQuery.data) {
    return <PageContainer className="max-w-[1200px] pb-14"><button onClick={onBack} className="mb-4 flex items-center gap-1.5 text-[13px] text-muted-foreground"><ArrowLeft size={15} /> All drives</button><div className="rounded-[14px] border border-destructive/30 bg-destructive/5 p-6 text-center text-destructive">Unable to load this drive.</div></PageContainer>;
  }
  const drive = driveQuery.data;

  // Overview card data — SOU-merged (CTC / eligibility) with drive-record fallbacks.
  const ov = overviewQuery.data;
  const minCgpa = ov?.min_cgpa ?? drive.cgpa_min;
  const cgpaText = minCgpa && minCgpa > 0 ? minCgpa.toFixed(2) : "No minimum";
  const ovBranches = ov ? (ov.eligible_branches.length ? ov.eligible_branches : ov.target_branches) : [];
  const eligibilityText = ovBranches.length ? ovBranches.join(", ") : (ov?.eligible_label ?? drive.eligible) || "All branches";
  const thresholdVal = ov?.threshold ?? drive.threshold;

  // Ordered by the drive's lifecycle: setup (stages, prep videos) → students take it → scoring
  // (manual grading, AI interviews) → overview (funnel) → final decision (eligibility).
  const tabs: { k: DetailTab; l: string }[] = [
    { k: "modules", l: "Modules" },
    { k: "videos", l: "Videos" },
    { k: "students", l: "Students" },
    { k: "grading", l: `Grading${pendingN ? ` · ${pendingN}` : ""}` },
    ...(drive.modules.some((m) => m.kind === "ai") ? [{ k: "interviews" as const, l: "AI Interviews" }] : []),
    { k: "funnel", l: "Funnel" },
    { k: "eligibility", l: "Eligibility & approvals" },
  ];

  return (
    <PageContainer className="max-w-[1200px] pb-14">
      <button onClick={onBack} className="mb-4 flex items-center gap-1.5 py-1 text-[13px] text-muted-foreground"><ArrowLeft size={15} /> All drives</button>
      <div className="mb-[18px] flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-[11px]">
            <span className="font-serif text-[24px] font-semibold text-foreground">{drive.name}</span>
            <span className={cn("rounded-full px-2.5 py-[3px] text-[11px] font-semibold", typeBadge(drive.type))}>{drive.type}</span>
            <span className={cn("rounded-full px-2.5 py-[3px] text-[11px] font-semibold", statusPill(drive.status))}>{drive.status}</span>
          </div>
          <div className="mt-1.5 text-[13px] text-muted-foreground">{drive.company || "—"} · {drive.threshold ? `Final threshold ${drive.threshold}` : "No final threshold"}</div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {drive.status === "Draft" ? (
            <button onClick={() => onEdit(drive.id)} className="flex h-10 items-center gap-1.5 rounded-[10px] bg-primary px-4 text-[13px] font-semibold text-primary-foreground"><Pencil size={14} /> Edit drive</button>
          ) : (
            <span className="flex h-10 items-center gap-1.5 rounded-[10px] border border-border bg-muted/40 px-4 text-[13px] font-semibold text-muted-foreground" title="Published drives can't be edited"><Lock size={14} /> Editing locked</span>
          )}
          {drive.modules.some((m) => m.kind === "manual") && (
            <button onClick={() => onGd(drive.id)} className="flex h-10 items-center gap-1.5 rounded-[10px] border border-primary bg-transparent px-3.5 text-[13px] font-semibold text-primary">GD results</button>
          )}
          <button onClick={() => duplicateMut.mutate()} disabled={duplicateMut.isPending} className="flex h-10 items-center gap-1.5 rounded-[10px] border border-border bg-card px-3.5 text-[13px] font-semibold text-foreground"><Copy size={14} /> Duplicate</button>
          {drive.status !== "Closed" && <button onClick={() => closeMut.mutate()} disabled={closeMut.isPending} className="flex h-10 items-center gap-1.5 rounded-[10px] border border-[hsl(var(--secondary)/0.4)] bg-transparent px-3.5 text-[13px] font-semibold text-secondary"><X size={14} /> Close drive</button>}
        </div>
      </div>

      <div className="mb-5 grid grid-cols-1 gap-3.5 sm:grid-cols-3">
        <div className="rounded-[12px] border border-border bg-card p-4"><div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Registered</div><div className="mt-1.5 font-mono text-[26px] font-bold text-primary">{drive.registered}</div></div>
        <div className="rounded-[12px] border border-border bg-card p-4"><div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Eligible</div><div className="mt-1.5 font-mono text-[26px] font-bold text-foreground">{drive.eligible_count}</div></div>
        <div className="rounded-[12px] border border-border bg-card p-4"><div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Registration closes</div><div className="mt-2.5 text-base font-semibold text-foreground">{fmtDate(drive.close_date)}</div></div>
      </div>

      {/* Overview — all key drive info in one place (SOU-sourced CTC/eligibility + drive fields). */}
      <div className="mb-5 rounded-[14px] border border-border bg-card p-5">
        <div className="mb-3.5 flex items-center justify-between gap-3">
          <span className="text-[13px] font-bold text-foreground">Overview</span>
          {overviewQuery.isLoading
            ? <span className="flex items-center gap-1.5 text-[11.5px] text-muted-foreground"><Loader2 size={12} className="animate-spin" /> Fetching details…</span>
            : ov && !ov.sou_available && <span className="text-[11px] text-muted-foreground">From drive record</span>}
        </div>
        <div className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-3 lg:grid-cols-4">
          <OverviewField label="Company" value={ov?.company ?? drive.company} />
          <OverviewField label="Role" value={ov?.role ?? drive.jd?.role} />
          <OverviewField label="CTC band" value={ov?.ctc ?? drive.jd?.ctc} />
          <OverviewField label="Stipend" value={ov?.stipend} />
          <OverviewField label="Min CGPA" value={cgpaText} />
          <OverviewField label="Max backlogs" value={ov?.max_backlogs != null ? String(ov.max_backlogs) : null} />
          <OverviewField label="Final threshold" value={thresholdVal ? `${thresholdVal}%` : "None"} />
          <OverviewField label="Duration" value={ov?.duration} />
          <OverviewField label="Location" value={ov?.location} />
          <OverviewField label="Eligible branches" value={eligibilityText} className="col-span-2" />
          <OverviewField label="Skills" value={ov?.skill_requirements ?? drive.jd?.skills} className="col-span-2" />
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-border pt-4">
          <span className="inline-flex items-center gap-2 text-[13px] text-foreground"><Users size={15} /> <strong>{ov?.registered ?? drive.registered}</strong> students enrolled · {ov?.eligible_count ?? drive.eligible_count} eligible</span>
          <button onClick={() => setTab("students")} className="ml-auto flex h-9 items-center gap-1.5 rounded-[10px] border border-border bg-card px-3.5 text-[12.5px] font-semibold text-foreground">View students <ArrowRight size={14} /></button>
        </div>
      </div>

      <div className="mb-[18px] flex w-fit flex-wrap gap-1.5 rounded-[11px] bg-popover p-1">
        {tabs.map((t) => (
          <button key={t.k} onClick={() => setTab(t.k)} className={cn("rounded-lg px-4 py-2 text-[13px] font-semibold", tab === t.k ? "bg-card text-foreground shadow-sm" : "text-muted-foreground")}>{t.l}</button>
        ))}
      </div>

      {tab === "funnel" && <FunnelTab id={id} />}
      {tab === "students" && <StudentsMatrixTab id={id} eligible={drive.eligible} threshold={drive.threshold} registered={drive.registered} modules={drive.modules} />}
      {tab === "eligibility" && <EligibilityTab id={id} />}
      {tab === "modules" && (
        <div className="flex flex-col gap-2.5">
          {drive.modules.map((m) => (
            <div key={m.id} className="flex items-center justify-between gap-3 rounded-[11px] border border-border bg-card px-4 py-3.5">
              <span className="text-[13.5px] font-semibold text-foreground">
                {m.key}
                {m.kind === "mock" && (
                  <span className="mt-0.5 block text-[11.5px] font-normal text-muted-foreground">
                    TPO Communication Practice · {m.mock_interview ? `${m.mock_interview.name} · ${m.mock_interview.question_count} question${m.mock_interview.question_count === 1 ? "" : "s"}` : "no test linked"}
                  </span>
                )}
              </span>
              <span className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1 text-xs text-muted-foreground">
                {m.web_only && <span className="font-semibold text-primary" title="Contains coding / SQL questions — taken in the student web app">Web only · coding</span>}
                {m.kind !== "manual" && m.kind !== "mock" && <span>{SCORE_RULE_LABEL[m.score_rule ?? "highest"]} score counts</span>}
                <span>{m.kind === "ai" || m.unlock_mode === "manual" ? "Manual unlock" : "Opens automatically"}</span>
                <span className={cn("font-medium", m.is_gate ? "text-secondary" : "text-muted-foreground")}>{m.is_gate ? `Gated · pass ≥ ${m.gate_threshold}%` : "Not gated"}</span>
              </span>
            </div>
          ))}
          {drive.modules.length === 0 && <div className="rounded-[11px] border border-dashed border-border p-6 text-center text-[13px] text-muted-foreground">No modules configured.</div>}
        </div>
      )}
      {tab === "grading" && <GradingTab id={id} modules={drive.modules.filter((m) => !m.auto_only).map((m) => m.key)} />}
      {tab === "interviews" && <AiInterviewsTab id={id} aiModules={drive.modules.filter((m) => m.kind === "ai").map((m) => m.key)} />}
      {tab === "videos" && <VideosTab id={id} />}

      <div className="mt-5 text-xs text-muted-foreground">{RECENCY}</div>
    </PageContainer>
  );
}

/* ------------------------- FUNNEL TAB ------------------------- */

function FunnelTab({ id }: { id: string }) {
  const q = useQuery({ queryKey: ["pr", "funnel", id], queryFn: () => driveService.getFunnel(id) });
  if (q.isLoading) return <div className="rounded-[14px] border border-border bg-card p-8 text-center text-[13px] text-muted-foreground">Loading funnel…</div>;
  const stages = q.data?.stages ?? [];
  return (
    <div className="flex flex-col gap-[15px] rounded-[14px] border border-border bg-card p-5">
      {q.data?.derived && <div className="text-[11.5px] text-muted-foreground">Projected from registrations — no stage results recorded yet.</div>}
      {stages.map((f) => (
        <div key={f.key} className="flex items-center gap-3.5">
          <span className="min-w-[140px] text-[13px] font-semibold text-foreground">{f.name}</span>
          <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-[hsl(var(--muted)/0.35)]"><div className="h-full rounded-full bg-primary" style={{ width: `${f.pct}%` }} /></div>
          <span className="min-w-[80px] text-right font-mono text-[13px] font-semibold text-foreground">{f.count} · {f.pct}%</span>
        </div>
      ))}
      {stages.length === 0 && <div className="text-center text-[13px] text-muted-foreground">No stages configured for this drive.</div>}
    </div>
  );
}

/* ------------------------- STUDENTS MATRIX TAB ------------------------- */

function StudentsMatrixTab({ id, eligible, threshold, registered, modules }: { id: string; eligible: string; threshold: number; registered: number; modules: DriveModule[] }) {
  const qc = useQueryClient();
  const { user } = useAuth();
  const head = !!user && canApproveAiRounds(user.role);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [reason, setReason] = useState("");
  // "" = each student's next locked stage ("Allow to next gate"); else a specific stage.
  const [unlockStage, setUnlockStage] = useState("");
  const [attemptsFor, setAttemptsFor] = useState<{ id: string; name: string } | null>(null);
  const stageOptions = [...modules].filter((m) => m.enabled).sort((a, b) => a.sort_order - b.sort_order).filter((m) => head || m.kind !== "ai");
  const aiStages = new Set(modules.filter((m) => m.kind === "ai").map((m) => m.key));
  const [query, setQuery] = useState("");
  const [bucket, setBucket] = useState<"all" | MatrixBucket>("all");
  const [branch, setBranch] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(PAGE_SIZE);
  const search = useDebouncedValue(query.trim());
  useEffect(() => setPage(1), [search, bucket, branch]);

  const matrixQuery = useQuery({
    queryKey: ["pr", "matrix", id, { search, bucket, branch, page, pageSize }],
    queryFn: () => driveService.getStudentsMatrix(id, { search: search || undefined, bucket, branch: branch || undefined, page, limit: pageSize }),
    placeholderData: keepPreviousData,
  });
  const rows: MatrixRow[] = matrixQuery.data?.data ?? [];
  const counts = matrixQuery.data?.bucket_counts ?? { all: 0 };
  const branches = matrixQuery.data?.branches ?? [];
  const total = matrixQuery.data?.pagination.total ?? 0;
  const cut = threshold || 60;

  const grantMut = useMutation({
    mutationFn: () => driveService.unlockStages(id, { student_ids: [...sel], stage_key: unlockStage || null, reason: reason.trim() || "Approved by TPO" }),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ["pr", "matrix", id] });
      setSel(new Set());
      setReason("");
      const extra = [
        r.skipped ? `${r.skipped} had nothing locked` : "",
        r.skipped_ai ? `${r.skipped_ai} waiting on an AI round (approved by the Super Admin)` : "",
      ].filter(Boolean).join(" · ");
      toast.success(`Unlocked for ${r.unlocked} student${r.unlocked === 1 ? "" : "s"}${extra ? ` · ${extra}` : ""}`);
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed to unlock"),
  });
  const revokeMut = useMutation({
    mutationFn: (v: { studentId: string; stage: string }) => driveService.revokeUnlock(id, v.studentId, v.stage),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["pr", "matrix", id] }); toast.success("Unlock revoked"); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed to revoke unlock"),
  });

  const shownIds = rows.map((r) => r.student_id);
  const allShownSelected = shownIds.length > 0 && shownIds.every((i) => sel.has(i));
  const toggleSel = (idr: string) => setSel((prev) => { const n = new Set(prev); n.has(idr) ? n.delete(idr) : n.add(idr); return n; });
  const selectShown = () => setSel((prev) => {
    const n = new Set(prev);
    if (allShownSelected) shownIds.forEach((i) => n.delete(i));
    else shownIds.forEach((i) => n.add(i));
    return n;
  });

  const filterBtns: [string, "all" | MatrixBucket][] = [["All", "all"], ["In progress", "inprogress"], ["Cleared", "cleared"], ["Dropped off", "dropped"], ["Not started", "notstarted"]];

  return (
    <>
      <div className="mb-3.5 flex flex-wrap items-center gap-3">
        <div className="relative min-w-[240px] max-w-[340px] flex-1">
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search students in this drive…"
            className="h-10 w-full rounded-[10px] border-[1.5px] border-input bg-card pl-9 pr-3 text-[13px] text-foreground outline-none" />
        </div>
        <select value={branch} onChange={(e) => setBranch(e.target.value)} className={cn(selectCls, "max-w-[280px]")}>
          <option value="">All branches</option>
          {branches.map((b) => <option key={b} value={b}>{b}</option>)}
        </select>
        <span className="text-xs text-muted-foreground"><strong className="text-foreground">{total}</strong> matching · {eligible || "all"} · Cut-off {cut} · {registered} registered</span>
      </div>

      <div className="mb-3.5 flex flex-wrap items-center gap-2">
        {filterBtns.map(([l, k]) => (
          <button key={k} onClick={() => setBucket(k)} className={chipCls(bucket === k)}>{l} · {counts[k] ?? 0}</button>
        ))}
        <button onClick={selectShown} className="h-8 rounded-full border border-dashed border-border px-3.5 text-[12px] font-semibold text-muted-foreground">{allShownSelected ? "Clear this page" : "Select this page"}</button>
      </div>

      {sel.size > 0 && (
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-[13px] border border-[hsl(var(--primary)/0.3)] bg-[hsl(var(--primary)/0.07)] px-4 py-3">
          <span className="text-[12.5px] font-bold text-primary">{sel.size} selected</span>
          <span className="text-xs text-muted-foreground">Unlock</span>
          <select value={unlockStage} onChange={(e) => setUnlockStage(e.target.value)} className="h-[38px] rounded-[10px] border-[1.5px] border-input bg-card px-2.5 text-[12.5px] text-foreground outline-none">
            <option value="">Next locked stage</option>
            {stageOptions.map((m) => <option key={m.key} value={m.key}>{m.key}{m.kind === "ai" ? " (AI)" : ""}</option>)}
          </select>
          <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason (logged to audit)" className="h-[38px] min-w-[220px] flex-1 rounded-[10px] border-[1.5px] border-input bg-card px-3 text-[12.5px] text-foreground outline-none" />
          <button onClick={() => grantMut.mutate()} disabled={grantMut.isPending} className="h-[38px] rounded-[10px] bg-primary px-[18px] text-[12.5px] font-semibold text-primary-foreground">{unlockStage ? "Unlock stage" : "Allow to next stage"}</button>
          <button onClick={() => setSel(new Set())} className="h-[38px] rounded-[10px] border border-border px-3.5 text-[12.5px] font-semibold text-muted-foreground">Clear</button>
        </div>
      )}

      {matrixQuery.isLoading ? (
        <div className="rounded-[14px] border border-border bg-card p-10 text-center text-[13px] text-muted-foreground">Loading students…</div>
      ) : rows.length === 0 ? (
        <div className="rounded-[14px] border border-dashed border-border bg-card p-10 text-center text-[13px] text-muted-foreground">No students match that search or filter.</div>
      ) : (
        <div className="flex flex-col gap-2.5">
          {rows.map((r) => (
            <div key={r.student_id} className="rounded-[14px] border border-border bg-card px-[18px] py-[15px]">
              <div className="flex flex-wrap items-center gap-4">
                <button onClick={() => toggleSel(r.student_id)} className={cn("flex h-5 w-5 flex-none items-center justify-center rounded-[6px] border-[1.5px]", sel.has(r.student_id) ? "border-primary bg-primary text-primary-foreground" : "border-input")}>{sel.has(r.student_id) && <Check size={13} />}</button>
                <div className="min-w-[190px] flex-1">
                  <div className="text-sm font-semibold text-foreground">{r.name}</div>
                  <div className="mt-0.5 text-[11.5px] text-muted-foreground">{[r.roll, r.branch, r.cohort].filter(Boolean).join(" · ")}</div>
                </div>
                {r.unlocks.map((u) => {
                  const canRevoke = head || !aiStages.has(u.stage);
                  return (
                    <button key={u.stage} disabled={!canRevoke || revokeMut.isPending} onClick={() => revokeMut.mutate({ studentId: r.student_id, stage: u.stage })}
                      title={`${u.reason}${u.by ? ` — ${u.by}` : ""}`}
                      className="flex flex-none items-center gap-1 rounded-full border border-[hsl(var(--secondary)/0.4)] bg-[hsl(var(--secondary)/0.12)] px-2.5 py-[5px] text-[10.5px] font-bold text-secondary disabled:opacity-70">
                      <Lock size={10} /> {u.stage} unlocked{canRevoke ? " · revoke" : ""}
                    </button>
                  );
                })}
                <button onClick={() => setAttemptsFor({ id: r.student_id, name: r.name })} className="flex-none rounded-[9px] border border-border px-3 py-1.5 text-[11.5px] font-semibold text-foreground">Attempts</button>
                <div className="flex-none text-right"><div className="text-[10px] font-bold uppercase tracking-wide text-muted-foreground">Stages</div><div className="font-mono text-lg font-bold text-foreground">{r.cleared}</div></div>
                <span className={cn("rounded-full px-2.5 py-1 text-[10.5px] font-bold", bucketPill(r.bucket))}>{r.statusLabel}</span>
              </div>
              <div className="mt-3 flex flex-wrap gap-2 border-t border-dashed border-border pt-3">
                {r.cells.map((c) => (
                  <span key={c.stage} className={cn("inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10.5px] font-semibold", cellChip(c.state))}>
                    <span className={cn("h-2 w-2 rounded-full", cellDot(c.state), c.state === "locked" && "opacity-40")} />{c.stage} · {c.label}
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
      <Pager page={page} total={total} pageSize={pageSize} onPage={setPage} onPageSize={(n) => { setPageSize(n); setPage(1); }} noun="students" />
      {attemptsFor && <StudentAttemptsDialog driveId={id} student={attemptsFor} onClose={() => setAttemptsFor(null)} />}
    </>
  );
}

const ATTEMPT_STATUS_LABEL: Record<string, string> = {
  graded: "Graded", submitted: "Submitted", pending_review: "Awaiting review", in_progress: "In progress",
  scored: "Scored", completed: "Completed · scoring", active: "In progress", expired: "Expired",
};
const fmtWhen = (iso: string | null) => (iso ? new Date(iso).toLocaleString(undefined, { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : "—");

/**
 * One student's attempts on a drive, per stage: every attempt (kept as history), the score rule and the
 * resulting stage score, the unlock, and "Reset attempts" (gives the full budget again — audited). AI
 * rounds are approved and reset by the Super Admin only.
 */
function StudentAttemptsDialog({ driveId, student, onClose }: { driveId: string; student: { id: string; name: string }; onClose: () => void }) {
  const qc = useQueryClient();
  const [resetFor, setResetFor] = useState<string | null>(null);
  const [resetReason, setResetReason] = useState("");
  const q = useQuery({
    queryKey: ["pr", "student-attempts", driveId, student.id],
    queryFn: () => driveService.getStudentAttempts(driveId, student.id),
  });
  const data: StudentAttempts | undefined = q.data;
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["pr", "student-attempts", driveId, student.id] });
    qc.invalidateQueries({ queryKey: ["pr", "matrix", driveId] });
  };
  const resetMut = useMutation({
    mutationFn: (stage: string) => driveService.resetAttempts(driveId, student.id, stage, { reason: resetReason.trim() }),
    onSuccess: () => { toast.success("Attempts reset — the student can start again"); setResetFor(null); setResetReason(""); refresh(); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed to reset attempts"),
  });
  const revokeMut = useMutation({
    mutationFn: (stage: string) => driveService.revokeUnlock(driveId, student.id, stage),
    onSuccess: () => { toast.success("Unlock revoked"); refresh(); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed to revoke unlock"),
  });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[85vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Attempts · {student.name}</DialogTitle>
        </DialogHeader>
        {q.isLoading && <div className="p-6 text-center text-[13px] text-muted-foreground">Loading attempts…</div>}
        {q.isError && <div className="p-6 text-center text-[13px] text-destructive">{q.error instanceof Error ? q.error.message : "Failed to load attempts"}</div>}
        {data && (
          <div className="flex flex-col gap-3">
            {data.stages.map((st) => {
              const aiLocked = st.kind === "ai" && !data.can_manage_ai;
              const exhausted = st.attempts_allowed !== null && st.attempts_used >= st.attempts_allowed;
              return (
                <div key={st.stage_key} className="rounded-[12px] border border-border bg-card p-3.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[13.5px] font-semibold text-foreground">{st.stage_key}</span>
                    <span className="rounded-full border border-border px-2 py-0.5 text-[10px] font-semibold uppercase text-muted-foreground">{st.kind === "ai" ? "AI" : st.kind === "manual" ? "Manual" : st.kind === "mock" ? "Communication" : "Test"}</span>
                    <span className="ml-auto text-[11.5px] text-muted-foreground">
                      {st.status === "notStarted" ? "Not started" : ATTEMPT_STATUS_LABEL[st.status] ?? st.status}
                      {st.score != null && <> · <strong className="font-mono text-foreground">{st.score}%</strong></>}
                    </span>
                  </div>
                  {st.kind === "mock" && <div className="mt-1.5 text-[11.5px] text-muted-foreground">One recorded session · score from the staff review (Mock Interviews → Review).</div>}
                  {st.kind !== "manual" && st.kind !== "mock" && (
                    <div className="mt-1.5 text-[11.5px] text-muted-foreground">
                      {st.attempts_allowed === null ? `${st.attempts_used} used · unlimited (old drive)` : `${st.attempts_used} of ${st.attempts_allowed} attempts used`}
                      {" · "}{SCORE_RULE_LABEL[st.score_rule]} score counts
                      {st.kind === "auto" && st.max_violations != null && (
                        <>{" · "}{st.max_violations > 0 ? `auto-submit after ${st.max_violations} app switch${st.max_violations === 1 ? "" : "es"}` : "app switches logged only"}</>
                      )}
                    </div>
                  )}
                  {st.manual_unlock && (
                    <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11.5px]">
                      {st.unlock ? (
                        <>
                          <span className="text-secondary"><Lock size={11} className="mr-1 inline" />Unlocked {fmtWhen(st.unlock.at)}{st.unlock.by ? ` by ${st.unlock.by}` : ""} — {st.unlock.reason}</span>
                          {!aiLocked && <button onClick={() => revokeMut.mutate(st.stage_key)} disabled={revokeMut.isPending} className="font-semibold text-destructive">Revoke</button>}
                        </>
                      ) : (
                        <span className="text-muted-foreground">{st.kind === "ai" ? "Awaiting approval by the Super Admin (AI Round Approvals)." : "Awaiting unlock — unlock it from the Students list."}</span>
                      )}
                    </div>
                  )}
                  {st.attempts.length > 0 && (
                    <table className="mt-2.5 w-full text-[12px]">
                      <thead><tr className="text-left text-[10.5px] uppercase tracking-wide text-muted-foreground"><th className="py-1">#</th><th>Started</th><th>Finished</th><th>Status</th>{st.kind === "auto" && <th>Proctoring</th>}<th className="text-right">Score</th></tr></thead>
                      <tbody>
                        {st.attempts.map((a) => (
                          <tr key={a.id} className={cn("border-t border-dashed border-border", !a.counted && "text-muted-foreground")}>
                            <td className="py-1 font-mono">{a.no}{!a.counted && <span className="ml-1 text-[10px]" title="Before an attempt reset — doesn't count against the budget">(pre-reset)</span>}</td>
                            <td>{fmtWhen(a.started_at)}</td>
                            <td>{fmtWhen(a.finished_at)}</td>
                            <td>{ATTEMPT_STATUS_LABEL[a.status] ?? a.status}</td>
                            {st.kind === "auto" && (
                              <td className="py-1">
                                <ProctorViolations count={a.violation_count} violations={a.violations} submitReason={a.submit_reason} max={st.max_violations} />
                              </td>
                            )}
                            <td className="text-right font-mono">{a.score != null ? `${a.score}%` : "—"}</td>
                          </tr>
                        ))}
                        {st.attempts.filter((a) => a.code_answers?.length).map((a) => (
                          <tr key={`${a.id}-code`} className="border-t border-dashed border-border">
                            <td colSpan={6} className="py-2">
                              <CodeAnswersPanel attemptId={a.id} answers={a.code_answers!} onChanged={() => q.refetch()} />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                  {st.resets.length > 0 && (
                    <div className="mt-2 text-[11px] text-muted-foreground">
                      {st.resets.map((r, i) => <div key={i}>Reset {fmtWhen(r.at)}{r.by ? ` by ${r.by}` : ""} — {r.reason}</div>)}
                    </div>
                  )}
                  {st.kind !== "manual" && st.kind !== "mock" && !aiLocked && (
                    resetFor === st.stage_key ? (
                      <div className="mt-2.5 flex flex-wrap items-center gap-2">
                        <input autoFocus value={resetReason} onChange={(e) => setResetReason(e.target.value)} placeholder="Reason for the reset (logged to audit)"
                          className="h-9 min-w-[220px] flex-1 rounded-[9px] border-[1.5px] border-input bg-background px-3 text-[12.5px] text-foreground outline-none" />
                        <button onClick={() => resetMut.mutate(st.stage_key)} disabled={!resetReason.trim() || resetMut.isPending}
                          className="h-9 rounded-[9px] bg-destructive px-3.5 text-[12px] font-semibold text-destructive-foreground disabled:opacity-50">Confirm reset</button>
                        <button onClick={() => { setResetFor(null); setResetReason(""); }} className="h-9 rounded-[9px] border border-border px-3 text-[12px] font-semibold text-muted-foreground">Cancel</button>
                      </div>
                    ) : (
                      <button onClick={() => { setResetFor(st.stage_key); setResetReason(""); }}
                        className={cn("mt-2.5 rounded-[9px] border px-3 py-1.5 text-[11.5px] font-semibold", exhausted ? "border-primary text-primary" : "border-border text-foreground")}>
                        Reset attempts{exhausted ? " (all used)" : ""}
                      </button>
                    )
                  )}
                  {aiLocked && <div className="mt-2 text-[11px] text-muted-foreground">AI rounds are approved and reset by the Super Admin.</div>}
                </div>
              );
            })}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------- ELIGIBILITY & APPROVALS TAB ------------------------- */

function EligibilityTab({ id }: { id: string }) {
  const qc = useQueryClient();
  const [bucket, setBucket] = useState<EligBucket>("eligible");
  const [query, setQuery] = useState("");
  const [branch, setBranch] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(PAGE_SIZE);
  const search = useDebouncedValue(query.trim());
  useEffect(() => setPage(1), [search, bucket, branch]);
  const q = useQuery({
    queryKey: ["pr", "eligibility", id, { bucket, search, branch, page, pageSize }],
    queryFn: () => driveService.getEligibility(id, { bucket, search: search || undefined, branch: branch || undefined, page, limit: pageSize }),
    placeholderData: keepPreviousData,
  });
  const decideMut = useMutation({
    mutationFn: ({ studentId, action }: { studentId: string; action: EligAction }) => driveService.decideEligibility(id, studentId, { action }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["pr", "eligibility", id] }); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed to record decision"),
  });

  const rows = q.data?.rows ?? [];
  const threshold = q.data?.threshold ?? 60;
  const margin = 8;
  const counts = q.data?.bucket_counts ?? { eligible: 0, borderline: 0, notEligible: 0, decided: 0 };

  const shown = rows; // server already filtered by bucket/search/branch and sliced to this page
  const branches = q.data?.branches ?? [];
  const total = q.data?.pagination?.total ?? 0;

  const kpis = [
    { label: "Eligible", value: counts.eligible ?? 0, sub: "at or above cut-off", color: "text-primary" },
    { label: "Borderline", value: counts.borderline ?? 0, sub: `within ${margin} pts of cut-off`, color: "text-[hsl(var(--chart-3))]" },
    { label: "Not eligible", value: counts.notEligible ?? 0, sub: "below cut-off", color: "text-secondary" },
    { label: "Decided", value: counts.decided ?? 0, sub: "actioned by you", color: "text-foreground" },
  ];
  const tabDefs: [EligBucket, string][] = [["eligible", "Eligible"], ["borderline", "Borderline"], ["notEligible", "Not eligible"], ["decided", "Decided"]];
  const actionDefs: [EligAction, string][] = [["approved", "Approve"], ["hold", "Hold"], ["reeval", "Re-evaluate"], ["rejected", "Reject"]];
  const actLabel: Record<EligAction, string> = { approved: "Approved", hold: "On hold", reeval: "Re-evaluate", rejected: "Rejected" };
  const bucketStyle = (b: string) => b === "eligible" ? "bg-[hsl(var(--primary)/0.12)] text-primary" : b === "borderline" ? "bg-[hsl(var(--chart-3)/0.18)] text-[hsl(var(--chart-3))]" : "bg-[hsl(var(--destructive)/0.12)] text-destructive";
  const decStyle = (a: EligAction) => a === "approved" ? "bg-[hsl(var(--primary)/0.12)] text-primary" : a === "hold" ? "bg-[hsl(var(--chart-3)/0.18)] text-[hsl(var(--chart-3))]" : a === "reeval" ? "bg-[hsl(var(--chart-3)/0.18)] text-[hsl(var(--chart-3))]" : "bg-[hsl(var(--secondary)/0.12)] text-secondary";
  // derive the eligible/borderline/notEligible pill for a decided row from readiness vs threshold
  const derivedBkt = (readiness: number) => (readiness >= threshold ? "eligible" : readiness >= threshold - margin ? "borderline" : "notEligible");

  return (
    <>
      <div className="mb-[18px] flex flex-wrap items-center gap-2.5">
        <span className="text-[12.5px] text-muted-foreground">Classify students against this drive's cut-off, then approve, hold, re-evaluate or reject.</span>
        <span className="ml-auto text-[12.5px] text-muted-foreground">Readiness cut-off <strong className="font-mono text-foreground">{threshold}</strong></span>
      </div>
      <div className="mb-[18px] grid grid-cols-2 gap-3 md:grid-cols-4">
        {kpis.map((k) => (
          <div key={k.label} className="rounded-[var(--radius)] border border-border bg-card p-4 shadow-sm">
            <div className="text-[12.5px] text-muted-foreground">{k.label}</div>
            <div className={cn("mt-1 font-mono text-2xl font-bold", k.color)}>{k.value}</div>
            <div className="mt-1.5 text-[11.5px] text-muted-foreground">{k.sub}</div>
          </div>
        ))}
      </div>
      <div className="mb-3.5 flex flex-wrap items-center gap-3">
        <div className="relative min-w-[240px] max-w-[340px] flex-1">
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name or enrollment no…"
            className="h-10 w-full rounded-[10px] border-[1.5px] border-input bg-card pl-9 pr-3 text-[13px] text-foreground outline-none" />
        </div>
        <select value={branch} onChange={(e) => setBranch(e.target.value)} className={cn(selectCls, "max-w-[280px]")}>
          <option value="">All branches</option>
          {branches.map((b) => <option key={b} value={b}>{b}</option>)}
        </select>
        <span className="text-xs text-muted-foreground"><strong className="text-foreground">{total}</strong> matching in this bucket</span>
      </div>
      <div className="mb-4 flex w-max max-w-full flex-wrap gap-1.5 rounded-full bg-popover p-1">
        {tabDefs.map(([k, l]) => (
          <button key={k} onClick={() => setBucket(k)} className={cn("rounded-full px-4 py-[9px] text-[13px] font-semibold", bucket === k ? "bg-primary text-primary-foreground" : "text-muted-foreground")}>{l} · {counts[k] ?? 0}</button>
        ))}
      </div>
      {q.isLoading ? (
        <div className="rounded-[14px] border border-border bg-card p-8 text-center text-[13px] text-muted-foreground">Loading…</div>
      ) : (
        <div className="flex flex-col gap-2.5">
          {shown.map((r) => (
            <div key={r.student_id} className="rounded-[14px] border border-border bg-card px-[18px] py-3.5 shadow-sm">
              <div className="flex flex-wrap items-center gap-4">
                <span className="w-9 flex-none font-mono text-[13px] font-bold text-muted-foreground">#{r.rank}</span>
                <div className="min-w-[160px] flex-1"><div className="text-sm font-semibold text-foreground">{r.name}</div><div className="font-mono text-[11px] text-muted-foreground">{[r.roll, r.college, r.stream, r.batch].filter(Boolean).join(" · ")}</div></div>
                <div className="flex flex-none items-center gap-2.5"><span className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Readiness</span><span className="font-mono text-lg font-bold text-foreground">{r.readiness}</span><span className={cn("rounded-full px-2.5 py-[3px] text-[11px] font-semibold", bucketStyle(derivedBkt(r.readiness)))}>{derivedBkt(r.readiness) === "notEligible" ? "not eligible" : derivedBkt(r.readiness)}</span></div>
                {r.decision ? (
                  <div className="ml-auto flex flex-none items-center gap-2.5">
                    <span className={cn("rounded-full px-2.5 py-[3px] text-[11px] font-semibold", decStyle(r.decision))}>{actLabel[r.decision]}</span>
                    <button onClick={() => decideMut.mutate({ studentId: r.student_id, action: "reeval" })} className="text-xs font-semibold text-muted-foreground underline">Change</button>
                  </div>
                ) : (
                  <div className="ml-auto flex flex-none flex-wrap justify-end gap-1.5">
                    {actionDefs.map(([a, l]) => (
                      <button key={a} onClick={() => decideMut.mutate({ studentId: r.student_id, action: a })}
                        className={cn("h-8 rounded-[9px] border px-3 text-[12px] font-semibold", a === "approved" ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-foreground")}>{l}</button>
                    ))}
                  </div>
                )}
              </div>
              {r.stage_scores.length > 0 && (
                <div className="mt-2.5 flex flex-wrap items-center gap-2 border-t border-dashed border-border pt-2.5">
                  <span className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Module scores</span>
                  {r.stage_scores.map((s) => {
                    const pass = s.gate != null && s.score != null ? s.score >= s.gate : null;
                    return (
                      <span key={s.stage} className={cn("inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold",
                        pass === null ? "bg-[hsl(var(--muted)/0.4)] text-muted-foreground" : pass ? "bg-[hsl(var(--primary)/0.12)] text-primary" : "bg-[hsl(var(--destructive)/0.12)] text-destructive")}>
                        {s.stage} <span className="font-mono">{s.score ?? "—"}</span>{s.gate != null && <span className="text-[10px] font-normal opacity-70">/ ≥{s.gate}%</span>}
                      </span>
                    );
                  })}
                </div>
              )}
            </div>
          ))}
          {shown.length === 0 && <div className="rounded-[14px] border border-dashed border-border bg-card p-8 text-center text-[13px] text-muted-foreground">{search || branch ? "No students match that search or filter." : "No students in this bucket."}</div>}
        </div>
      )}
      <Pager page={page} total={total} pageSize={pageSize} onPage={setPage} onPageSize={(n) => { setPageSize(n); setPage(1); }} noun="students" />
    </>
  );
}

/* ------------------------- GRADING TAB ------------------------- */

function GradingTab({ id, modules }: { id: string; modules: string[] }) {
  const qc = useQueryClient();
  const [blind, setBlind] = useState(false);
  const [statusFilter, setStatusFilter] = useState<"pending" | "graded" | "all">("all");
  const [query, setQuery] = useState("");
  const [moduleFilter, setModuleFilter] = useState("all");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(PAGE_SIZE);
  const search = useDebouncedValue(query.trim());
  useEffect(() => setPage(1), [search, statusFilter, moduleFilter]);
  const [selStu, setSelStu] = useState<string | null>(null);
  const [selMod, setSelMod] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, Record<string, string>>>({});

  const q = useQuery({
    queryKey: ["pr", "grading", id, { statusFilter, search, blind, moduleFilter, page, pageSize }],
    queryFn: () => driveService.getGrading(id, { status: statusFilter, search: search || undefined, blind, module: moduleFilter, page, limit: pageSize }),
    placeholderData: keepPreviousData,
  });
  const total = q.data?.pagination.total ?? 0;
  const rows: GradingRow[] = q.data?.data ?? [];
  const progress = q.data?.progress ?? { done_count: 0, total: 0, pending: 0 };
  const note = q.data?.note;

  const submitMut = useMutation({
    mutationFn: ({ studentId, moduleKey, scores }: { studentId: string; moduleKey: string; scores: Record<string, number> }) =>
      driveService.submitGrading(id, studentId, moduleKey, { scores }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["pr", "grading", id] }); toast.success("Grades submitted"); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed to submit"),
  });
  const reopenMut = useMutation({
    mutationFn: ({ studentId, moduleKey }: { studentId: string; moduleKey: string }) => driveService.reopenGrading(id, studentId, moduleKey),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["pr", "grading", id] }),
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed to reopen"),
  });
  const releaseMut = useMutation({
    mutationFn: () => driveService.releaseGrading(id),
    onSuccess: (r) => { qc.invalidateQueries({ queryKey: ["pr", "grading", id] }); toast.success(`Released ${r.released} result(s)`); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed to release"),
  });

  const active = useMemo(() => rows.find((r) => r.student_id === selStu) ?? rows[0] ?? null, [rows, selStu]);
  const activeMod: GradingModule | null = useMemo(() => {
    if (!active) return null;
    return active.modules.find((m) => m.module_key === selMod) ?? active.modules.find((m) => !m.done) ?? active.modules[0] ?? null;
  }, [active, selMod]);

  if (q.isLoading) return <div className="rounded-[14px] border border-border bg-card p-10 text-center text-[13px] text-muted-foreground">Loading grading…</div>;

  const filtering = !!search || statusFilter !== "all" || moduleFilter !== "all";
  if (!filtering && (rows.length === 0 || (rows[0]?.modules.length ?? 0) === 0)) {
    return <div className="rounded-[14px] border border-dashed border-border bg-card p-12 text-center"><div className="text-sm font-semibold text-foreground">No manually graded modules</div><div className="mt-1.5 text-[12.5px] text-muted-foreground">This drive's tests are scored automatically, or no manual modules are configured.</div></div>;
  }

  const draftKey = (studentId: string, moduleKey: string) => `${studentId}::${moduleKey}`;
  const draftFor = (studentId: string, mod: GradingModule) => {
    const key = draftKey(studentId, mod.module_key);
    return drafts[key] ?? Object.fromEntries(mod.questions.map((qq) => [qq.id, mod.scores[qq.id] != null ? String(mod.scores[qq.id]) : ""]));
  };
  const setDraft = (studentId: string, mod: GradingModule, qid: string, val: string) =>
    setDrafts((prev) => ({ ...prev, [draftKey(studentId, mod.module_key)]: { ...draftFor(studentId, mod), [qid]: val } }));

  const allDone = progress.pending === 0 && progress.total > 0;

  return (
    <>
      <div className="mb-3.5 flex flex-wrap items-center gap-[18px] rounded-[14px] border border-border bg-card px-[18px] py-4">
        <div className="min-w-[240px] flex-1">
          <div className="flex flex-wrap items-baseline gap-2"><span className="font-mono text-[22px] font-bold text-foreground">{progress.done_count}</span><span className="text-[13px] text-muted-foreground">of {progress.total} submissions graded · {progress.pending ? `${progress.pending} left` : "all done"}</span></div>
          <div className="mt-2.5 h-[7px] overflow-hidden rounded-full bg-[hsl(var(--muted)/0.35)]"><div className="h-full rounded-full bg-primary" style={{ width: `${progress.total ? Math.round((progress.done_count / progress.total) * 100) : 0}%` }} /></div>
        </div>
        <button onClick={() => setBlind((v) => !v)} className="flex items-center gap-2 text-[12.5px] text-foreground">
          <span className={cn("relative h-5 w-9 rounded-full transition-colors", blind ? "bg-primary" : "bg-muted")}><span className={cn("absolute top-0.5 h-4 w-4 rounded-full bg-white transition-all", blind ? "left-[18px]" : "left-0.5")} /></span>
          Hide student names
        </button>
        <button onClick={() => releaseMut.mutate()} disabled={!allDone || releaseMut.isPending} className={cn("h-[42px] rounded-[10px] px-[18px] text-[13px] font-semibold", allDone ? "bg-primary text-primary-foreground" : "cursor-not-allowed bg-muted text-muted-foreground")}>{allDone ? "Release scores" : `Release scores · ${progress.pending} to grade`}</button>
      </div>

      {note && <div className="mb-3.5 rounded-[11px] border border-[hsl(var(--chart-3)/0.3)] bg-[hsl(var(--chart-3)/0.08)] px-3.5 py-2.5 text-[12px] text-[hsl(var(--chart-3))]">{note}</div>}

      <div className="flex flex-wrap items-start gap-3.5">
        {/* student list */}
        <div className="flex w-full max-w-[360px] flex-1 flex-col gap-2.5 rounded-[14px] border border-border bg-card p-3.5" style={{ flexBasis: "270px" }}>
          <div className="text-[10.5px] font-bold uppercase tracking-wide text-muted-foreground">1 · Student</div>
          <div className="relative">
            <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name, roll or code" className="h-[38px] w-full rounded-[10px] border-[1.5px] border-input bg-background pl-9 pr-3 text-[12.5px] text-foreground outline-none" />
          </div>
          <div className="flex gap-1 rounded-[9px] bg-popover p-1">
            {(["pending", "graded", "all"] as const).map((k) => (
              <button key={k} onClick={() => setStatusFilter(k)} className={cn("h-7 flex-1 rounded-md px-2.5 text-[12px] font-semibold capitalize", statusFilter === k ? "bg-card text-foreground shadow-sm" : "text-muted-foreground")}>{k === "pending" ? "To grade" : k}</button>
            ))}
          </div>
          {modules.length > 1 && (
            <select value={moduleFilter} onChange={(e) => setModuleFilter(e.target.value)} className="h-[34px] w-full rounded-[9px] border-[1.5px] border-input bg-background px-2.5 text-[12.5px] text-foreground outline-none">
              <option value="all">All modules</option>
              {modules.map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
          )}
          <div className="text-[11.5px] text-muted-foreground">{total} {total === 1 ? "student" : "students"}</div>
          <div className="flex max-h-[560px] flex-col gap-1.5 overflow-y-auto">
            {rows.map((stu) => {
              const pend = stu.modules.filter((m) => !m.done).length;
              const on = active?.student_id === stu.student_id;
              return (
                <button key={stu.student_id} onClick={() => { setSelStu(stu.student_id); setSelMod(null); }} className={cn("rounded-[11px] border-[1.5px] p-2.5 text-left", on ? "border-primary bg-[hsl(var(--primary)/0.06)]" : "border-border bg-background")}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="min-w-0 truncate text-[13px] font-semibold text-foreground">{blind ? `Candidate ${stu.candidate_code}` : stu.name}</span>
                    <span className={cn("flex-none rounded-full px-2 py-[3px] text-[10.5px] font-bold", pend ? "bg-[hsl(var(--chart-3)/0.18)] text-[hsl(var(--chart-3))]" : "bg-[hsl(var(--primary)/0.12)] text-primary")}>{pend ? `${pend} to grade` : "Graded"}</span>
                  </div>
                  <div className="mt-1 text-[11px] text-muted-foreground">{blind ? "" : `${stu.roll ?? ""} · `}{stu.modules.length} {stu.modules.length === 1 ? "module" : "modules"}</div>
                </button>
              );
            })}
            {rows.length === 0 && <div className="rounded-[11px] border border-dashed border-border p-6 text-center text-[12.5px] text-muted-foreground">No students in this view.</div>}
          </div>
          <Pager page={page} total={total} pageSize={pageSize} onPage={setPage} onPageSize={(n) => { setPageSize(n); setPage(1); }} noun="students" />
        </div>

        {/* grading workspace */}
        <div className="min-w-0 flex-[3]" style={{ flexBasis: "440px" }}>
          {active && activeMod ? (() => {
            const draft = draftFor(active.student_id, activeMod);
            const parsed = activeMod.questions.map((qq) => {
              const v = draft[qq.id];
              const ok = v != null && v !== "" && !isNaN(+v) && +v >= 0 && +v <= qq.marks;
              return { v: v == null ? "" : String(v), ok, bad: v != null && v !== "" && !ok };
            });
            const nScored = parsed.filter((p) => p.ok).length;
            const anyBad = parsed.some((p) => p.bad);
            const total = parsed.reduce((a, p) => a + (p.ok ? +p.v : 0), 0);
            const tmax = activeMod.questions.reduce((a, qq) => a + qq.marks, 0);
            const notSubmitted = activeMod.questions.length > 0 && activeMod.submitted === false;
            const auto = activeMod.auto && activeMod.auto.possible > 0 ? activeMod.auto : null;
            const projectedPct = auto && tmax + auto.possible > 0 ? Math.round(((auto.earned + total) / (auto.possible + tmax)) * 100) : null;
            const canSubmit = !activeMod.done && !notSubmitted && activeMod.questions.length > 0 && nScored === activeMod.questions.length && !anyBad;
            return (
              <>
                <div className="mb-3 rounded-[14px] border border-border bg-card p-5">
                  <div className="text-base font-bold text-foreground">{blind ? `Candidate ${active.candidate_code}` : active.name}</div>
                  <div className="mt-0.5 text-[11.5px] text-muted-foreground">{blind ? "Name hidden while grading" : active.roll ?? ""}</div>
                  <div className="mb-2 mt-4 text-[10.5px] font-bold uppercase tracking-wide text-muted-foreground">2 · Module</div>
                  <div className="flex flex-wrap gap-2">
                    {active.modules.map((m) => {
                      const on = m.module_key === activeMod.module_key;
                      return (
                        <button key={m.module_key} onClick={() => setSelMod(m.module_key)} className={cn("flex h-10 items-center gap-2 rounded-[10px] border-[1.5px] px-3.5 text-[13px] font-semibold text-foreground", on ? "border-primary bg-[hsl(var(--primary)/0.06)]" : "border-border")}>
                          {m.module_key}<span className={cn("rounded-full px-2 py-0.5 text-[10.5px] font-bold", m.done ? "bg-[hsl(var(--primary)/0.12)] text-primary" : "bg-[hsl(var(--chart-3)/0.18)] text-[hsl(var(--chart-3))]")}>{m.done ? "Graded" : `${m.questions.length} q`}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="mx-0.5 mb-2.5 mt-1 flex flex-wrap items-center justify-between gap-2.5">
                  <span className="text-[10.5px] font-bold uppercase tracking-wide text-muted-foreground">3 · Questions to grade · {activeMod.module_key}</span>
                  {activeMod.done && <button onClick={() => reopenMut.mutate({ studentId: active.student_id, moduleKey: activeMod.module_key })} className="text-xs font-semibold text-primary">Edit scores</button>}
                </div>

                {auto && (
                  <div className="mb-2.5 rounded-[11px] border border-border bg-accent px-3.5 py-2.5 text-[12px] text-muted-foreground">
                    Auto-graded part: <strong className="font-mono text-foreground">{auto.earned}/{auto.possible}</strong> marks · written answers below: <strong className="font-mono text-foreground">{total}/{tmax}</strong>
                    {projectedPct != null && <> · final score <strong className="font-mono text-foreground">{projectedPct}%</strong></>}
                  </div>
                )}
                {notSubmitted ? (
                  <div className="rounded-[14px] border border-dashed border-border bg-card p-10 text-center text-[13px] text-muted-foreground">This student hasn't submitted the test yet.</div>
                ) : activeMod.questions.length === 0 ? (
                  <div className="rounded-[14px] border border-dashed border-border bg-card p-10 text-center text-[13px] text-muted-foreground">No captured answers for this module yet.</div>
                ) : (
                  <div className="flex flex-col gap-2.5">
                    {activeMod.questions.map((qq, i) => {
                      const p = parsed[i];
                      return (
                        <div key={qq.id} className="rounded-[14px] border border-border bg-card p-5">
                          <div className="flex flex-wrap items-start gap-3.5">
                            <div className="min-w-[240px] flex-1">
                              <div className="text-[10.5px] font-bold uppercase tracking-wide text-muted-foreground">Q{i + 1}</div>
                              <div className="mt-1.5 text-sm font-semibold leading-relaxed text-foreground">{qq.prompt}</div>
                            </div>
                            <div className="flex flex-none flex-col items-end gap-1">
                              <div className="flex items-center gap-1.5">
                                <input type="number" min={0} max={qq.marks} value={p.v} disabled={activeMod.done} placeholder="–"
                                  onChange={(e) => setDraft(active.student_id, activeMod, qq.id, e.target.value)}
                                  className={cn("h-[42px] w-[68px] rounded-[10px] border-[1.5px] bg-background text-center font-mono text-base font-bold text-foreground outline-none", p.bad ? "border-destructive" : p.ok ? "border-[hsl(var(--primary)/0.5)]" : "border-input", activeMod.done && "bg-popover")} />
                                <span className="font-mono text-sm font-bold text-muted-foreground">/ {qq.marks}</span>
                              </div>
                              {p.bad && <span className="text-[11px] font-semibold text-destructive">0 – {qq.marks} only</span>}
                            </div>
                          </div>
                          {qq.answer != null && <div className="mt-3 whitespace-pre-wrap rounded-[11px] border border-border bg-accent px-3.5 py-3 text-[13.5px] leading-relaxed text-foreground">{typeof qq.answer === "string" ? qq.answer : JSON.stringify(qq.answer)}</div>}
                        </div>
                      );
                    })}
                  </div>
                )}

                <div className="sticky bottom-3 mt-3 flex flex-wrap items-center gap-3.5 rounded-[14px] border border-border bg-card px-[18px] py-3.5 shadow-sm">
                  <div><div className="text-[10.5px] font-bold uppercase tracking-wide text-muted-foreground">Module total</div><div className="mt-0.5 font-mono text-lg font-bold text-foreground">{total} / {tmax}</div></div>
                  <span className="text-xs text-muted-foreground">{activeMod.done ? "Scores locked" : anyBad ? "Fix out-of-range scores" : `${nScored} of ${activeMod.questions.length} scored`}</span>
                  <div className="flex-1" />
                  {!activeMod.done && <button onClick={() => { const scores: Record<string, number> = {}; activeMod.questions.forEach((qq, i) => { scores[qq.id] = +parsed[i].v; }); submitMut.mutate({ studentId: active.student_id, moduleKey: activeMod.module_key, scores }); }} disabled={!canSubmit || submitMut.isPending} className={cn("h-11 rounded-[11px] px-[22px] text-[13.5px] font-semibold", canSubmit && !submitMut.isPending ? "bg-primary text-primary-foreground" : "cursor-not-allowed bg-muted text-muted-foreground")}>Submit grades</button>}
                </div>
              </>
            );
          })() : (
            <div className="rounded-[14px] border border-dashed border-border bg-card p-12 text-center"><div className="text-sm font-semibold text-foreground">Select a student</div><div className="mt-1.5 text-[12.5px] text-muted-foreground">Pick a student on the left to grade their modules.</div></div>
          )}
        </div>
      </div>
    </>
  );
}

/* ------------------------- AI INTERVIEWS TAB ------------------------- */

const SESSION_STATUS_LABEL: Record<InterviewSessionRow["status"], string> = {
  created: "Not joined",
  active: "In progress",
  completed: "Scoring…",
  scored: "Scored",
  expired: "Timed out",
  failed: "Failed",
};

function AiInterviewsTab({ id, aiModules }: { id: string; aiModules: string[] }) {
  const [moduleKey, setModuleKey] = useState<string>(aiModules[0] ?? "");
  const [openId, setOpenId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<"" | InterviewSessionRow["status"]>("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(PAGE_SIZE);
  const search = useDebouncedValue(query.trim());
  useEffect(() => setPage(1), [search, status, moduleKey]);

  const listQ = useQuery({
    queryKey: ["pr", "interviews", id, { moduleKey, search, status, page, pageSize }],
    queryFn: () =>
      interviewService.list({ drive_id: id, module_key: moduleKey || undefined, search: search || undefined, status: status || undefined, page, limit: pageSize }),
    placeholderData: keepPreviousData,
  });
  const total = listQ.data?.pagination.total ?? 0;
  const detailQ = useQuery({
    queryKey: ["pr", "interview", openId],
    queryFn: () => interviewService.get(openId!),
    enabled: !!openId,
  });
  const rows = listQ.data?.data ?? [];
  const detail = detailQ.data;

  return (
    <div className="flex flex-col gap-4">
      {aiModules.length > 1 && (
        <div className="flex flex-wrap gap-2">
          {aiModules.map((k) => (
            <button key={k} onClick={() => { setModuleKey(k); setOpenId(null); }} className={cn("rounded-full px-3.5 py-1.5 text-xs font-semibold", moduleKey === k ? "bg-primary text-primary-foreground" : "border border-border bg-card text-foreground")}>{k}</button>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-[240px] max-w-[340px] flex-1">
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name or enrollment no…"
            className="h-10 w-full rounded-[10px] border-[1.5px] border-input bg-card pl-9 pr-3 text-[13px] text-foreground outline-none" />
        </div>
        <select value={status} onChange={(e) => setStatus(e.target.value as typeof status)} className={selectCls}>
          <option value="">All statuses</option>
          {(Object.keys(SESSION_STATUS_LABEL) as InterviewSessionRow["status"][]).map((k) => (
            <option key={k} value={k}>{SESSION_STATUS_LABEL[k]}</option>
          ))}
        </select>
        <span className="text-xs text-muted-foreground"><strong className="text-foreground">{total}</strong> {total === 1 ? "attempt" : "attempts"}</span>
      </div>

      {listQ.isLoading ? (
        <div className="rounded-[14px] border border-border bg-card p-8 text-center text-[13px] text-muted-foreground">Loading interview sessions…</div>
      ) : rows.length === 0 ? (
        <div className="rounded-[14px] border border-dashed border-border bg-card p-8 text-center text-[13px] text-muted-foreground">
          {search || status ? "No interview attempts match that search or filter." : "No interview sessions yet — they appear here as students take the AI voice interview."}
        </div>
      ) : (
        <div className="overflow-hidden rounded-[14px] border border-border bg-card">
          <table className="w-full text-[13px]">
            <thead>
              <tr className="border-b border-border text-left text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                <th className="px-4 py-3">Student</th>
                <th className="px-3 py-3">Attempt</th>
                <th className="px-3 py-3">Status</th>
                <th className="px-3 py-3">Score</th>
                <th className="px-3 py-3">Duration</th>
                <th className="px-3 py-3">Taken</th>
                <th className="px-3 py-3" />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-b border-border/60 last:border-0">
                  <td className="px-4 py-3">
                    <div className="font-semibold text-foreground">{r.student_name ?? r.student_id.slice(0, 8)}</div>
                    {r.enrollment_number && <div className="font-mono text-[11px] text-muted-foreground">{r.enrollment_number}</div>}
                  </td>
                  <td className="px-3 py-3 font-mono text-xs text-foreground">#{r.attempt_no}{r.language && r.language !== "en-IN" && <span className="ml-1.5 rounded-full border border-border px-1.5 py-0.5 font-sans text-[10px] font-semibold text-muted-foreground">{interviewLanguageLabel(r.language)}</span>}</td>
                  <td className="px-3 py-3">
                    <span className={cn("rounded-full px-2.5 py-[3px] text-[10.5px] font-semibold", r.status === "scored" ? "bg-[hsl(var(--primary)/0.12)] text-primary" : r.status === "failed" || r.status === "expired" ? "bg-[hsl(var(--destructive)/0.1)] text-destructive" : "bg-[hsl(var(--muted)/0.4)] text-muted-foreground")}>
                      {SESSION_STATUS_LABEL[r.status]}
                    </span>
                  </td>
                  <td className="px-3 py-3 font-mono text-xs font-bold text-foreground">{r.score ?? "—"}</td>
                  <td className="px-3 py-3 font-mono text-xs text-muted-foreground">{r.duration_sec != null ? `${Math.floor(r.duration_sec / 60)}:${String(r.duration_sec % 60).padStart(2, "0")}` : "—"}</td>
                  <td className="px-3 py-3 text-xs text-muted-foreground">{fmtDate(r.started_at ?? r.created_at)}</td>
                  <td className="px-3 py-3 text-right">
                    <button onClick={() => setOpenId(openId === r.id ? null : r.id)} className="rounded-[9px] border border-border bg-card px-3 py-1.5 text-[12px] font-semibold text-foreground">
                      {openId === r.id ? "Hide" : "View"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Pager page={page} total={total} pageSize={pageSize} onPage={setPage} onPageSize={(n) => { setPageSize(n); setPage(1); }} noun="attempts" />

      {/* Transcript + score breakdown panel */}
      {openId && (
        <div className="rounded-[14px] border-[1.5px] border-[hsl(var(--primary)/0.4)] bg-card p-5">
          {detailQ.isLoading || !detail ? (
            <div className="py-6 text-center text-[13px] text-muted-foreground">Loading session…</div>
          ) : (
            <div className="flex flex-col gap-4">
              <div className="flex flex-wrap items-center gap-3">
                <div className="text-sm font-bold text-foreground">{detail.student_name ?? "Student"} · attempt #{detail.attempt_no}</div>
                <span className="text-xs text-muted-foreground">{detail.config.model ?? "default model"} · {detail.config.time_min ?? "—"} min budget · {interviewLanguageLabel(detail.config.language ?? detail.language)}</span>
                {detail.config.resume !== undefined && (
                  <span className="text-xs text-muted-foreground">
                    {interviewContextLabel(detail.config)}
                  </span>
                )}
                <div className="ml-auto flex items-center gap-2.5">
                  <button onClick={() => setOpenId(null)} className="flex h-9 w-9 items-center justify-center rounded-[9px] border border-border bg-card text-muted-foreground"><X size={15} /></button>
                </div>
              </div>

              {detail.score_breakdown && (
                <div className="flex flex-col gap-3 rounded-[12px] border border-border bg-accent p-4">
                  <div className="flex flex-wrap items-center gap-4">
                    <span className="text-[26px] font-bold text-primary">{detail.score_breakdown.overall}<span className="text-sm font-semibold text-muted-foreground">/100</span></span>
                    {([["Communication", detail.score_breakdown.communication], ["Technical accuracy", detail.score_breakdown.technical_accuracy], ["Confidence", detail.score_breakdown.confidence], ["Relevance", detail.score_breakdown.relevance]] as const).map(([l, v]) => (
                      <span key={l} className="text-[12px] text-muted-foreground">{l}: <span className="font-mono font-bold text-foreground">{v}</span></span>
                    ))}
                  </div>
                  {detail.score_breakdown.summary && <div className="text-[12.5px] leading-relaxed text-foreground">{detail.score_breakdown.summary}</div>}
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {detail.score_breakdown.strengths.length > 0 && (
                      <div><div className="mb-1 text-[11px] font-bold uppercase tracking-wide text-muted-foreground">Strengths</div>
                        <ul className="list-disc pl-4 text-[12px] text-foreground">{detail.score_breakdown.strengths.map((s, i) => <li key={i}>{s}</li>)}</ul></div>
                    )}
                    {detail.score_breakdown.improvements.length > 0 && (
                      <div><div className="mb-1 text-[11px] font-bold uppercase tracking-wide text-muted-foreground">Improvements</div>
                        <ul className="list-disc pl-4 text-[12px] text-foreground">{detail.score_breakdown.improvements.map((s, i) => <li key={i}>{s}</li>)}</ul></div>
                    )}
                  </div>
                </div>
              )}

              <div>
                <div className="mb-2 text-[11px] font-bold uppercase tracking-wide text-muted-foreground">Transcript</div>
                {detail.transcript.length === 0 ? (
                  <div className="rounded-[11px] border border-dashed border-border p-5 text-center text-[12.5px] text-muted-foreground">No transcript recorded.</div>
                ) : (
                  <div className="flex max-h-[420px] flex-col gap-2 overflow-y-auto pr-1">
                    {detail.transcript.map((t, i) => (
                      <div key={i} className={cn("max-w-[80%] rounded-[12px] px-3.5 py-2.5 text-[12.5px] leading-relaxed", t.role === "interviewer" ? "self-start bg-accent text-foreground" : "self-end bg-primary text-primary-foreground")}>
                        <div className="mb-0.5 text-[10px] font-bold uppercase tracking-wide opacity-70">{t.role === "interviewer" ? "AI Interviewer" : "Candidate"}</div>
                        {t.text}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/* ------------------------- VIDEOS TAB ------------------------- */

function VideosTab({ id }: { id: string }) {
  const q = useQuery({ queryKey: ["pr", "drive-videos", id], queryFn: () => driveService.getVideos(id) });
  if (q.isLoading) return <div className="rounded-[14px] border border-border bg-card p-8 text-center text-[13px] text-muted-foreground">Loading videos…</div>;
  const rows = q.data?.data ?? [];
  const summary = q.data?.summary;

  if (rows.length === 0) {
    return <div className="rounded-[14px] border border-dashed border-border bg-card p-10 text-center text-[13px] text-muted-foreground">No practice videos are attached to this drive yet. Add them in step 3 of the drive builder.</div>;
  }

  const barColor = (pct: number) => (pct >= 60 ? "hsl(var(--chart-1))" : pct >= 30 ? "hsl(var(--chart-3))" : "hsl(var(--chart-2))");
  const tiles = [
    { label: "Attached videos", value: summary?.attached ?? rows.length, color: "text-foreground", sub: undefined as string | undefined },
    { label: "Total opens", value: summary?.opens ?? 0, color: "text-foreground", sub: undefined },
    { label: "Watch-throughs", value: summary?.watch_throughs ?? 0, color: "text-foreground", sub: undefined },
    { label: "Avg reach", value: `${summary?.avg_reach ?? 0}%`, color: "text-primary", sub: "of registered students" },
  ];

  return (
    <>
      <div className="mb-4 grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] gap-3">
        {tiles.map((s) => (
          <div key={s.label} className="rounded-[12px] border border-border bg-card p-3.5">
            <div className="text-[10.5px] font-bold uppercase tracking-wide text-muted-foreground">{s.label}</div>
            <div className={cn("mt-1.5 font-mono text-2xl font-bold", s.color)}>{s.value}</div>
            {s.sub && <div className="mt-0.5 text-[11px] text-muted-foreground">{s.sub}</div>}
          </div>
        ))}
      </div>
      <div className="flex flex-col gap-2.5">
        {rows.map((r) => (
          <div key={r.id} className="flex flex-wrap items-center gap-4 rounded-[13px] border border-border bg-card px-4 py-4">
            <span className="flex h-11 w-11 flex-none items-center justify-center rounded-[11px] bg-accent text-accent-foreground"><Play size={16} /></span>
            <div className="min-w-[200px] flex-1">
              <div className="text-sm font-semibold text-foreground">{r.title ?? "Untitled video"}</div>
              <div className="mt-1 text-[11.5px] text-muted-foreground">{r.duration ?? ""}</div>
            </div>
            <div className="min-w-[190px] flex-none">
              <div className="flex items-baseline justify-between gap-2.5">
                <span className="text-xs text-muted-foreground"><strong className="font-mono text-[15px] text-foreground">{r.watched}</strong> watched</span>
                <span className="font-mono text-xs font-bold text-primary">{r.pct}%</span>
              </div>
              <div className="mt-1.5 h-[7px] overflow-hidden rounded-full bg-[hsl(var(--muted)/0.35)]"><div className="h-full" style={{ width: `${r.pct}%`, background: barColor(r.pct) }} /></div>
              <div className="mt-1.5 text-[11px] text-muted-foreground">{r.clicks} opens in total</div>
            </div>
          </div>
        ))}
      </div>
    </>
  );
}

/* ------------------------- GD RUBRIC OVERLAY ------------------------- */

const GD_DIMS = ["Communication", "Content", "Assertiveness", "Listening"];

function GdRubric({ id, onBack }: { id: string; onBack: () => void }) {
  const qc = useQueryClient();
  const driveQuery = useQuery({ queryKey: ["pr", "drive", id], queryFn: () => driveService.get(id) });
  const rosterQuery = useQuery({ queryKey: ["pr", "gd-roster", id], queryFn: () => driveService.getGdRoster(id) });
  const roster = rosterQuery.data ?? [];

  const [activeId, setActiveId] = useState<string | null>(null);
  const [scores, setScores] = useState<Record<string, Record<string, number>>>({});
  const [absentDraft, setAbsentDraft] = useState<Record<string, boolean>>({});
  const [notes, setNotes] = useState("");

  const active = activeId ? roster.find((s) => s.student_id === activeId) : null;
  const scoresFor = (sid: string) => scores[sid] ?? roster.find((r) => r.student_id === sid)?.scores ?? {};
  const isAbsent = (sid: string) => absentDraft[sid] ?? roster.find((r) => r.student_id === sid)?.absent ?? false;
  const isSaved = (sid: string) => {
    const r = roster.find((x) => x.student_id === sid);
    return !!(r && (Object.keys(r.scores).length > 0 || r.absent)) || !!scores[sid];
  };
  const savedCount = roster.filter((r) => isSaved(r.student_id)).length;
  const setDim = (dim: string, n: number) => activeId && setScores((p) => ({ ...p, [activeId]: { ...scoresFor(activeId), [dim]: n } }));

  const saveMut = useMutation({
    mutationFn: (sid: string) => driveService.upsertGdScore(id, sid, { scores: scoresFor(sid), absent: isAbsent(sid), notes: notes || null }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["pr", "gd-roster", id] }); toast.success("Rubric saved"); setActiveId(null); setNotes(""); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Failed to save"),
  });

  const drive = driveQuery.data;

  return (
    <PageContainer className="max-w-[1080px] pb-12">
      <button onClick={onBack} className="mb-4 flex items-center gap-1.5 py-1 text-[13px] text-muted-foreground"><ArrowLeft size={15} /> Back to drives</button>
      <div className="mb-5 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="font-serif text-[24px] font-semibold text-foreground">Enter GD results — {drive?.name ?? "Drive"}</h1>
          <p className="mt-1.5 max-w-[560px] text-[13.5px] leading-relaxed text-muted-foreground">Manual panel capture. Structured rubric per student; absent students are marked not assessed and excluded from rollup.</p>
        </div>
        <span className="flex-none rounded-full border border-border bg-accent px-3 py-[7px] text-[11.5px] font-semibold text-primary">{savedCount} / {roster.length} entered</span>
      </div>
      {rosterQuery.isLoading ? (
        <div className="rounded-[14px] border border-border bg-card p-10 text-center text-[13px] text-muted-foreground">Loading roster…</div>
      ) : roster.length === 0 ? (
        <div className="rounded-[14px] border border-dashed border-border bg-card p-10 text-center text-[13px] text-muted-foreground">No students assigned to this drive yet.</div>
      ) : (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-[320px_1fr]">
          <div className="flex flex-col gap-2">
            {roster.map((s) => {
              const on = activeId === s.student_id; const done = isSaved(s.student_id); const abs = isAbsent(s.student_id);
              return (
                <button key={s.student_id} onClick={() => setActiveId(s.student_id)} className={cn("flex items-center justify-between gap-2 rounded-[11px] border p-3.5 text-left", on ? "border-primary bg-[hsl(var(--primary)/0.06)]" : "border-border bg-card")}>
                  <span><span className="block text-[13px] font-semibold text-foreground">{s.name}</span><span className="mt-px block text-[11px] text-muted-foreground">{s.roll}</span></span>
                  <span className={cn("rounded-full px-2.5 py-[3px] text-[10.5px] font-bold", abs ? "bg-[hsl(var(--muted)/0.4)] text-muted-foreground" : done ? "bg-[hsl(var(--primary)/0.12)] text-primary" : "bg-[hsl(var(--chart-3)/0.18)] text-[hsl(var(--chart-3))]")}>{abs ? "Absent" : done ? "Saved" : "Pending"}</span>
                </button>
              );
            })}
          </div>
          <div className="min-h-[260px] rounded-[var(--radius)] border border-border bg-card p-[22px] shadow-sm">
            {active ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div><div className="text-base font-bold text-foreground">{active.name}</div><div className="mt-0.5 font-mono text-[11.5px] text-muted-foreground">{[active.roll, active.branch].filter(Boolean).join(" · ")}</div></div>
                  <label className="flex items-center gap-2.5 text-[12.5px] text-foreground">Absent / not assessed
                    <button onClick={() => setAbsentDraft((p) => ({ ...p, [active.student_id]: !isAbsent(active.student_id) }))} className={cn("relative h-6 w-11 rounded-full transition-colors", isAbsent(active.student_id) ? "bg-secondary" : "bg-muted")}>
                      <span className={cn("absolute top-0.5 h-5 w-5 rounded-full bg-white transition-all", isAbsent(active.student_id) ? "left-[22px]" : "left-0.5")} />
                    </button>
                  </label>
                </div>
                {!isAbsent(active.student_id) && (
                  <div className="mt-5 flex flex-col gap-[18px]">
                    {GD_DIMS.map((dim) => (
                      <div key={dim}>
                        <div className="mb-2.5 text-[13px] font-semibold text-foreground">{dim}</div>
                        <div className="flex gap-2">
                          {[1, 2, 3, 4, 5].map((n) => {
                            const selq = (scoresFor(active.student_id)[dim] ?? 0) === n;
                            return <button key={n} onClick={() => setDim(dim, n)} className={cn("h-10 w-10 rounded-[10px] border font-mono text-sm font-bold", selq ? "border-primary bg-primary text-primary-foreground" : "border-border bg-background text-foreground")}>{n}</button>;
                          })}
                        </div>
                      </div>
                    ))}
                    <div>
                      <div className="mb-2 text-[13px] font-semibold text-foreground">Notes (optional)</div>
                      <textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Panel observations…" className="min-h-[70px] w-full resize-y rounded-[12px] border-[1.5px] border-input bg-background p-3 text-[13px] text-foreground outline-none" />
                    </div>
                  </div>
                )}
                <button onClick={() => saveMut.mutate(active.student_id)} disabled={saveMut.isPending} className="mt-5 h-11 self-start rounded-[11px] bg-primary px-[22px] text-sm font-semibold text-primary-foreground">Save rubric</button>
              </>
            ) : (
              <div className="flex min-h-[220px] flex-col items-center justify-center gap-2.5 text-center text-muted-foreground">
                <span className="flex h-12 w-12 items-center justify-center rounded-[13px] bg-accent text-accent-foreground"><Users size={22} /></span>
                <div className="text-[13.5px] font-semibold text-foreground">Select a student</div>
                <div className="max-w-[240px] text-[12.5px] leading-relaxed">Pick a student from the roster to enter their structured GD rubric.</div>
              </div>
            )}
          </div>
        </div>
      )}
    </PageContainer>
  );
}

/** SR 17 — a student's coding / SQL answers on one attempt: per-test results + "Re-run grading" when the runner failed. */
function CodeAnswersPanel({ attemptId, answers, onChanged }: { attemptId: string; answers: CodeAnswer[]; onChanged: () => void }) {
  const [open, setOpen] = useState<string | null>(null);
  const regrade = useMutation({
    mutationFn: () => assessmentService.regradeCode(attemptId),
    onSuccess: (r) => {
      toast.success(r.graded ? `Re-graded ${r.graded} coding answer${r.graded === 1 ? "" : "s"} · ${r.pct}%` : "Nothing could be graded — is the code runner running?");
      onChanged();
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const needsRerun = answers.some((a) => a.run_results.status !== "graded" && a.run_results.status !== "compile_error" && a.run_results.status !== "empty");
  const statusLabel: Record<string, string> = {
    graded: "Graded", compile_error: "Compile error", runner_error: "Runner error", budget_exceeded: "Timed out (grading budget)",
    not_configured: "Runner not configured", invalid_language: "Language not allowed", empty: "No code submitted",
  };
  return (
    <div className="rounded-[10px] border border-border bg-background p-2.5 text-[12px]">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold text-foreground">Coding answers</span>
        <span className="text-muted-foreground">· {answers.length} question{answers.length === 1 ? "" : "s"}</span>
        {needsRerun && (
          <button onClick={() => regrade.mutate()} disabled={regrade.isPending} className="ml-auto rounded-md bg-primary px-2.5 py-1 text-[11.5px] font-bold text-primary-foreground disabled:opacity-50">
            {regrade.isPending ? "Re-grading…" : "Re-run grading"}
          </button>
        )}
      </div>
      <div className="mt-2 flex flex-col gap-1.5">
        {answers.map((a) => {
          const rr = a.run_results;
          const ok = rr.status === "graded";
          const isOpen = open === a.question_id;
          return (
            <div key={a.question_id} className="rounded-[9px] border border-border bg-card px-3 py-2">
              <button type="button" onClick={() => setOpen(isOpen ? null : a.question_id)} className="flex w-full flex-wrap items-center gap-2 text-left">
                <span className="line-clamp-1 flex-1 text-foreground">{a.prompt}</span>
                <span className="font-mono text-[11px] text-muted-foreground">{a.language ?? "—"}</span>
                <span className={cn("rounded-full px-2 py-0.5 text-[10.5px] font-bold", ok ? "bg-primary/[0.1] text-primary" : "bg-[hsl(var(--chart-3))]/[0.12] text-[hsl(var(--chart-3))]")}>
                  {ok ? `${rr.passed}/${rr.total} tests` : statusLabel[rr.status] ?? rr.status}
                </span>
                <span className="font-mono text-foreground">{a.awarded != null ? `${a.awarded}/${a.marks}` : `—/${a.marks}`}</span>
              </button>
              {isOpen && (
                <div className="mt-2 flex flex-col gap-1.5">
                  {rr.compile_error && <pre className="max-h-32 overflow-auto rounded-md bg-[hsl(150_22%_13%)] p-2 font-mono text-[11px] text-white/85">{rr.compile_error}</pre>}
                  {rr.error && <div className="text-[11.5px] text-[hsl(var(--chart-3))]">{rr.error}</div>}
                  {rr.tests.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {rr.tests.map((t) => (
                        <span key={t.index} title={t.skipped ? "Did not run" : `exit ${t.exit_code ?? "—"} · ${t.time_ms} ms${t.stdout_head ? ` · out: ${t.stdout_head.slice(0, 80)}` : ""}${t.stderr_head ? ` · err: ${t.stderr_head.slice(0, 80)}` : ""}`}
                          className={cn("rounded-md border px-1.5 py-0.5 font-mono text-[10.5px]", t.skipped ? "border-border text-muted-foreground" : t.passed ? "border-primary/40 bg-primary/[0.08] text-primary" : "border-destructive/40 bg-destructive/[0.08] text-destructive")}>
                          #{t.index + 1}{t.hidden ? "h" : ""} {t.skipped ? "·" : t.passed ? "✓" : t.timed_out ? "⏱" : "✗"}
                        </span>
                      ))}
                    </div>
                  )}
                  <details>
                    <summary className="cursor-pointer text-[11.5px] text-muted-foreground">Submitted code</summary>
                    <pre className="mt-1 max-h-64 overflow-auto rounded-md bg-[hsl(150_22%_13%)] p-2 font-mono text-[11px] text-white/85">{a.source || "(empty)"}</pre>
                  </details>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

