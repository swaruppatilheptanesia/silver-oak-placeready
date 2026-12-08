import { useEffect, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { Search, Plus, ArrowLeft, Loader2, Mic, Trash2 } from "lucide-react";
import { PageContainer } from "@/components/pr/kit";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import {
  mockService,
  questionBankService,
  prMediaSrc,
  type MockInterview,
  type MockInterviewType,
  type MockSessionAnswer,
} from "@/services/placereadyService";
import { cn } from "@/lib/utils";
import { Pager, usePagination } from "@/components/pr/Pager";

const inputCls = "h-[42px] rounded-[10px] border-[1.5px] border-input bg-background px-3 text-[13.5px] text-foreground outline-none";
const selectCls = "h-10 min-w-[160px] rounded-[11px] border-[1.5px] border-input bg-card px-2.5 text-[13px] text-foreground outline-none";
const TIME_OPTS = ["60", "90", "120", "180", "240", "300"];
const piStatusPill = (s: string) =>
  s === "Published" ? "bg-[hsl(var(--primary)/0.12)] text-primary" : s === "Draft" ? "bg-[hsl(var(--chart-3)/0.18)] text-[hsl(var(--chart-3))]" : "bg-[hsl(var(--muted)/0.4)] text-muted-foreground";

function relTime(iso?: string | null) {
  if (!iso) return "";
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return "";
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
}

/** Session status → label / chip tone (in_progress is not reviewable yet). */
function sessionLabel(status: string): string {
  return status === "reviewed" ? "Reviewed" : status === "submitted" ? "Awaiting review" : "In progress";
}
function sessionTone(status: string): string {
  if (status === "reviewed") return "bg-[hsl(var(--primary)/0.12)] text-primary";
  if (status === "submitted") return "bg-[hsl(var(--chart-3)/0.18)] text-[hsl(var(--chart-3))]";
  return "bg-muted text-muted-foreground";
}

export default function MockPage() {
  // SR 54: two tabs — Practice Interviews and TPO Communication Practice; each test has its own Review list.
  // ?tab=communication opens the second tab; ?session=<id> opens one session (notification deep link).
  // The old ?tab=reviews link falls back to the first tab.
  const [searchParams, setSearchParams] = useSearchParams();
  const [tab, setTab] = useState<MockInterviewType>(searchParams.get("tab") === "communication" ? "communication" : "practice");
  const deepSession = searchParams.get("session");
  useEffect(() => {
    if (searchParams.get("tab") === "communication") setTab("communication");
  }, [searchParams]);
  const tabBtn = (k: MockInterviewType, l: string) => (
    <button onClick={() => setTab(k)} className={cn("border-b-2 px-3 pb-2.5 pt-1 text-[13px] font-semibold", tab === k ? "border-primary text-foreground" : "border-transparent text-muted-foreground")}>{l}</button>
  );
  const closeDeepSession = () => {
    const next = new URLSearchParams(searchParams);
    next.delete("session");
    setSearchParams(next, { replace: true });
  };

  return (
    <PageContainer className="max-w-[1200px] pb-14">
      <div className="mb-[22px]">
        <h1 className="font-serif text-[27px] font-semibold leading-tight text-foreground">Mock Interviews</h1>
        <p className="mt-[7px] max-w-[660px] text-sm leading-relaxed text-muted-foreground">Students record one video answer per question in the app; staff then review each answer and rate the session. Practice interviews are open practice; TPO Communication Practice tests run as a stage of a drive.</p>
      </div>
      {deepSession ? (
        <SessionReview sid={deepSession} onBack={closeDeepSession} />
      ) : (
        <>
          <div className="mb-5 flex gap-1 border-b border-border">{tabBtn("practice", "Practice Interviews")}{tabBtn("communication", "TPO Communication Practice")}</div>
          <InterviewsTab key={tab} type={tab} />
        </>
      )}
    </PageContainer>
  );
}

const TYPE_COPY: Record<MockInterviewType, { one: string; many: string; intro: string; create: string; empty: string }> = {
  practice: {
    one: "practice interview",
    many: "practice interviews",
    intro: "Create a practice interview from a question bank. When published, students see it in the app's Practice section and record one video answer per question.",
    create: "Create practice interview",
    empty: "No practice interviews yet. Create one to get started.",
  },
  communication: {
    one: "communication test",
    many: "communication tests",
    intro: "Create a TPO Communication Practice test, publish it, then add it to a drive as a module (Drives → Modules). Students take it from the drive's stage list; your review score decides the stage (against its gate) and feeds Communication readiness.",
    create: "Create communication test",
    empty: "No TPO Communication Practice tests yet. Create one, then add it to a drive.",
  },
};

/* ---------------- Interviews list (one type) ---------------- */

function InterviewsTab({ type }: { type: MockInterviewType }) {
  const qc = useQueryClient();
  const copy = TYPE_COPY[type];
  const [editing, setEditing] = useState<MockInterview | "new" | null>(null);
  const [reviewing, setReviewing] = useState<MockInterview | null>(null);
  const [query, setQuery] = useState("");
  const [statusF, setStatusF] = useState("all");

  const { data: list = [], isLoading } = useQuery({ queryKey: ["pr", "mock-interviews", type], queryFn: () => mockService.listInterviews(type) });

  const publishMut = useMutation({
    mutationFn: ({ id, status }: { id: string; status: "Published" | "Closed" }) => mockService.updateInterview(id, { status }),
    onSuccess: () => { toast.success("Interview updated"); qc.invalidateQueries({ queryKey: ["pr", "mock-interviews"] }); },
    onError: (e: Error) => toast.error(e.message),
  });

  const filtered = list.filter((p) => {
    const q = query.trim().toLowerCase();
    if (q && !`${p.name} ${p.module_key} ${p.drive?.name ?? ""} ${p.drive?.company ?? ""}`.toLowerCase().includes(q)) return false;
    if (statusF !== "all" && p.status !== statusF) return false;
    return true;
  });
  const listPg = usePagination(20, [query.trim(), statusF]);
  const awaiting = list.reduce((n, i) => n + i.submitted_count, 0);
  const reviewed = list.reduce((n, i) => n + i.reviewed_count, 0);

  if (editing) return <PiBuilder type={type} existing={editing === "new" ? null : editing} onDone={() => setEditing(null)} />;
  if (reviewing) return <TestSubmissions interview={reviewing} onBack={() => setReviewing(null)} />;

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="max-w-[600px] text-[12.5px] leading-relaxed text-muted-foreground">{copy.intro}</div>
        <button onClick={() => setEditing("new")} className="flex h-[42px] items-center gap-[7px] rounded-[11px] bg-primary px-[18px] text-[13.5px] font-semibold text-primary-foreground shadow-sm"><Plus size={16} /> {copy.create}</button>
      </div>
      <div className="mb-3.5 flex flex-wrap items-center gap-2.5">
        <div className="relative min-w-[240px] max-w-[380px] flex-1">
          <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={type === "communication" ? "Search test or drive…" : "Search interview name…"} className="h-10 w-full rounded-[11px] border-[1.5px] border-input bg-card pl-[38px] pr-3.5 text-[13px] text-foreground outline-none" />
        </div>
        <select value={statusF} onChange={(e) => setStatusF(e.target.value)} className={selectCls}><option value="all">All statuses</option><option>Published</option><option>Draft</option><option>Closed</option></select>
        <span className="ml-auto text-[12px] text-muted-foreground">
          <strong className="font-mono text-[14px] text-[hsl(var(--chart-3))]">{awaiting}</strong> awaiting review · <strong className="font-mono text-[14px] text-primary">{reviewed}</strong> reviewed
        </span>
      </div>
      {isLoading ? (
        <div className="rounded-[13px] border border-border bg-card p-9 text-center text-[13px] text-muted-foreground">Loading…</div>
      ) : filtered.length === 0 ? (
        <div className="rounded-[13px] border border-dashed border-border bg-card p-9 text-center text-[13px] text-muted-foreground">{list.length ? "Nothing matches the search." : copy.empty}</div>
      ) : (
        <div className="flex flex-col gap-2.5">
          {listPg.slice(filtered).map((p) => (
            <div key={p.id} className="flex flex-wrap items-center gap-4 rounded-[13px] border border-border bg-card px-[18px] py-4">
              <span className="flex h-[42px] w-[42px] flex-none items-center justify-center rounded-[11px] bg-[hsl(var(--secondary)/0.12)] text-secondary"><Mic size={18} /></span>
              <div className="min-w-[220px] flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-bold text-foreground">{p.name}</span>
                  <span className={cn("rounded-full px-2.5 py-[3px] text-[11px] font-semibold", piStatusPill(p.status))}>{p.status}</span>
                  {type === "practice" && p.drive_id && <span className="rounded-full bg-[hsl(var(--muted)/0.4)] px-2.5 py-[3px] text-[11px] font-semibold text-muted-foreground">Drive-linked (legacy)</span>}
                </div>
                <div className="mt-1 text-xs text-muted-foreground">
                  {p.question_count} question{p.question_count === 1 ? "" : "s"} · {Math.round(p.time_limit_sec / 60)} min each
                  {type === "communication" && (
                    <span className="mt-0.5 block">{p.drive ? <>Drive: <span className="font-semibold text-foreground">{p.drive.name}</span>{p.drive.company ? ` · ${p.drive.company}` : ""}</> : "Not added to a drive yet"}</span>
                  )}
                </div>
              </div>
              <div className="flex gap-[18px] text-xs text-muted-foreground">
                <span><strong className="font-mono text-[15px] text-foreground">{p.submitted_count}</strong> to review</span>
                <span><strong className="font-mono text-[15px] text-foreground">{p.reviewed_count}</strong> reviewed</span>
              </div>
              <div className="flex gap-2">
                <button onClick={() => setReviewing(p)} className="h-9 rounded-[9px] bg-primary px-3.5 text-[12.5px] font-semibold text-primary-foreground">Review{p.submitted_count > 0 ? ` (${p.submitted_count})` : ""}</button>
                <button onClick={() => setEditing(p)} className="h-9 rounded-[9px] border border-border bg-card px-3.5 text-[12.5px] font-semibold text-foreground">Edit</button>
                <button
                  disabled={publishMut.isPending}
                  onClick={() => publishMut.mutate({ id: p.id, status: p.status === "Published" ? "Closed" : "Published" })}
                  className="h-9 rounded-[9px] border border-border px-3.5 text-[12.5px] font-semibold text-muted-foreground disabled:opacity-50"
                >{p.status === "Published" ? "Close" : "Publish"}</button>
              </div>
            </div>
          ))}
        </div>
      )}
      <Pager page={listPg.page} total={filtered.length} pageSize={listPg.pageSize} onPage={listPg.setPage} onPageSize={listPg.setPageSize} noun={copy.many} />
    </>
  );
}

function PiBuilder({ type: initialType, existing, onDone }: { type: MockInterviewType; existing: MockInterview | null; onDone: () => void }) {
  const qc = useQueryClient();
  const [name, setName] = useState(existing?.name ?? "");
  // SR 54: the type is chosen when the test is created (fixed afterwards).
  const [type, setType] = useState<MockInterviewType>(existing?.type ?? initialType);
  const [bankId, setBankId] = useState("");
  const [numQ, setNumQ] = useState(3);
  const [limit, setLimit] = useState(String(existing?.time_limit_sec ?? 120));
  const copy = TYPE_COPY[type];

  const { data: banks = [] } = useQuery({ queryKey: ["pr", "mock-banks"], queryFn: () => questionBankService.listBanks(), enabled: !existing });
  const bank = banks.find((b) => b.id === bankId);

  useEffect(() => { if (!existing && !bankId && banks.length) setBankId(banks[0].id); }, [banks, bankId, existing]);

  const invalidate = () => qc.invalidateQueries({ queryKey: ["pr", "mock-interviews"] });

  const createMut = useMutation({
    mutationFn: async (publish: boolean) => {
      const res = await mockService.createInterview({
        name: name.trim(),
        type,
        bank_id: bankId || undefined,
        num_questions: numQ,
        time_limit_sec: Number(limit),
      });
      if (publish) await mockService.updateInterview(res.id, { status: "Published" });
      return res;
    },
    onSuccess: (_r, publish) => { toast.success(publish ? "Published" : "Draft saved"); invalidate(); onDone(); },
    onError: (e: Error) => toast.error(e.message),
  });

  const editMut = useMutation({
    mutationFn: () => mockService.updateInterview(existing!.id, { name: name.trim(), time_limit_sec: Number(limit) }),
    onSuccess: () => { toast.success("Changes saved"); invalidate(); onDone(); },
    onError: (e: Error) => toast.error(e.message),
  });

  const canSave = name.trim().length > 0 && (existing ? true : !!bankId && numQ > 0);
  const maxQ = bank?.questions_count ?? 50;
  const typeOption = (k: MockInterviewType, title: string, desc: string) => (
    <label className={cn("flex flex-1 cursor-pointer gap-2.5 rounded-[11px] border p-3.5", type === k ? "border-primary bg-[hsl(var(--primary)/0.06)]" : "border-border bg-card")}>
      <input type="radio" name="mock-type" checked={type === k} onChange={() => setType(k)} className="mt-0.5 accent-[hsl(var(--primary))]" />
      <span><span className="block text-[13px] font-semibold text-foreground">{title}</span><span className="mt-0.5 block text-[11.5px] leading-snug text-muted-foreground">{desc}</span></span>
    </label>
  );

  return (
    <>
      <button onClick={onDone} className="mb-3.5 flex items-center gap-1.5 py-1 text-[13px] text-muted-foreground"><ArrowLeft size={15} /> All {copy.many}</button>
      <div className="flex max-w-[820px] flex-col gap-4">
        <div className="rounded-[var(--radius)] border border-border bg-card p-5 shadow-sm">
          <div className="mb-3.5 text-[15px] font-bold text-foreground">{existing ? `Edit ${copy.one}` : `New ${copy.one}`}</div>
          <label className="flex flex-col gap-1.5"><span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Name</span>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder={type === "communication" ? "e.g. TCS Digital — communication round" : "e.g. HR practice round"} className={cn(inputCls, "w-full")} /></label>
        </div>

        {!existing && (
          <>
            <div className="rounded-[var(--radius)] border border-border bg-card p-5 shadow-sm">
              <div className="mb-3 text-[13.5px] font-bold text-foreground">1 · Type</div>
              <div className="flex flex-wrap gap-3">
                {typeOption("practice", "Practice", "Open practice in the app's Practice section. The rating doesn't change readiness.")}
                {typeOption("communication", "TPO Communication Practice", "Added to a drive as a module. The review score decides the stage and feeds Communication readiness.")}
              </div>
            </div>
            <div className="rounded-[var(--radius)] border border-border bg-card p-5 shadow-sm">
              <div className="mb-3 text-[13.5px] font-bold text-foreground">2 · Questions</div>
              <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-3.5">
                <label className="col-span-full flex flex-col gap-1.5"><span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Question bank</span>
                  <select value={bankId} onChange={(e) => setBankId(e.target.value)} className={cn(inputCls, "w-full")}>
                    {banks.length === 0 && <option value="">No banks available</option>}
                    {banks.map((b) => <option key={b.id} value={b.id}>{b.name} ({b.questions_count})</option>)}
                  </select></label>
                <label className="flex flex-col gap-1.5"><span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Number of questions</span>
                  <div className="flex items-center gap-2"><input type="number" min={1} max={maxQ} value={numQ} onChange={(e) => setNumQ(Math.max(1, Math.min(maxQ, +e.target.value || 0)))} className={cn(inputCls, "w-[90px] text-center font-mono font-bold")} /><span className="whitespace-nowrap text-[12.5px] text-muted-foreground">of {maxQ} in bank</span></div></label>
                <label className="flex flex-col gap-1.5"><span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Time limit per question</span>
                  <select value={limit} onChange={(e) => setLimit(e.target.value)} className={cn(inputCls, "w-full")}>{TIME_OPTS.map((v) => <option key={v} value={v}>{+v / 60} min</option>)}</select></label>
              </div>
            </div>
          </>
        )}

        {existing && (
          <div className="rounded-[var(--radius)] border border-border bg-card p-5 shadow-sm">
            <div className="mb-3 text-[13.5px] font-bold text-foreground">Settings</div>
            <label className="flex max-w-[260px] flex-col gap-1.5"><span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Time limit per question</span>
              <select value={limit} onChange={(e) => setLimit(e.target.value)} className={cn(inputCls, "w-full")}>{TIME_OPTS.map((v) => <option key={v} value={v}>{+v / 60} min</option>)}</select></label>
            <div className="mt-3 text-[12px] text-muted-foreground">Type and questions are fixed once created. To change them, create a new test.</div>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3 rounded-[14px] border border-border bg-card px-[18px] py-3.5">
          <span className="min-w-[200px] flex-1 text-[12.5px] text-muted-foreground">{existing ? `${existing.question_count} questions · ${existing.status}` : `${numQ} question(s)${bank ? ` from ${bank.name}` : ""}`}</span>
          <button onClick={onDone} className="h-11 rounded-[11px] border border-border px-[18px] text-[13.5px] font-semibold text-foreground">Cancel</button>
          {existing ? (
            <button onClick={() => editMut.mutate()} disabled={!canSave || editMut.isPending} className={cn("flex h-11 items-center gap-2 rounded-[11px] px-[18px] text-[13.5px] font-semibold", canSave ? "bg-primary text-primary-foreground" : "cursor-not-allowed bg-muted text-muted-foreground")}>{editMut.isPending && <Loader2 size={15} className="animate-spin" />} Save changes</button>
          ) : (
            <>
              <button onClick={() => createMut.mutate(false)} disabled={!canSave || createMut.isPending} className="h-11 rounded-[11px] border border-border px-[18px] text-[13.5px] font-semibold text-foreground disabled:opacity-50">Save as draft</button>
              <button onClick={() => createMut.mutate(true)} disabled={!canSave || createMut.isPending} className={cn("flex h-11 items-center gap-2 rounded-[11px] px-[18px] text-[13.5px] font-semibold", canSave ? "bg-primary text-primary-foreground" : "cursor-not-allowed bg-muted text-muted-foreground")}>{createMut.isPending && <Loader2 size={15} className="animate-spin" />} Create &amp; publish</button>
            </>
          )}
        </div>
      </div>
    </>
  );
}

/* ---------------- One test's submissions (Review) ---------------- */

function TestSubmissions({ interview, onBack }: { interview: MockInterview; onBack: () => void }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [statusF, setStatusF] = useState<"all" | "submitted" | "reviewed" | "in_progress">("all");

  const { data: sessionList, isLoading } = useQuery({
    queryKey: ["pr", "mock-sessions", interview.id],
    queryFn: () => mockService.listSessions(interview.id),
  });
  const sessions = sessionList?.data ?? [];

  const statusChips = [
    { k: "all", l: "All", n: sessions.length },
    { k: "submitted", l: "Awaiting review", n: sessions.filter((s) => s.status === "submitted").length },
    { k: "reviewed", l: "Reviewed", n: sessions.filter((s) => s.status === "reviewed").length },
    { k: "in_progress", l: "In progress", n: sessions.filter((s) => s.status === "in_progress").length },
  ] as const;
  const rows = sessions.filter((s) =>
    (statusF === "all" || s.status === statusF) &&
    `${s.student_name} ${s.student_roll}`.toLowerCase().includes(query.trim().toLowerCase()));
  const sessPg = usePagination(20, [statusF, query.trim()]);

  if (openId) return <SessionReview sid={openId} onBack={() => setOpenId(null)} />;

  return (
    <>
      <button onClick={onBack} className="mb-3.5 flex items-center gap-1.5 py-1 text-[13px] text-muted-foreground"><ArrowLeft size={15} /> All {TYPE_COPY[interview.type ?? "practice"].many}</button>
      <div className="mb-4 rounded-[14px] border border-border bg-card px-[18px] py-4">
        <div className="font-serif text-[19px] font-semibold text-foreground">{interview.name}</div>
        <div className="mt-1 text-xs text-muted-foreground">
          Submissions · {interview.question_count} question{interview.question_count === 1 ? "" : "s"}
          {interview.drive ? ` · drive ${interview.drive.name}${interview.drive.company ? ` (${interview.drive.company})` : ""}` : ""}
        </div>
      </div>
      <div className="mb-3.5 flex flex-wrap items-center gap-2.5">
        <div className="relative min-w-[240px] max-w-[380px] flex-1">
          <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search student or roll no." className="h-10 w-full rounded-[11px] border-[1.5px] border-input bg-card pl-[38px] pr-3.5 text-[13px] text-foreground outline-none" />
        </div>
        {statusChips.map((c) => (
          <button key={c.k} onClick={() => setStatusF(c.k)} className={cn("rounded-full px-3.5 py-1.5 text-xs font-semibold", statusF === c.k ? "bg-primary text-primary-foreground" : "border border-border bg-card text-foreground")}>{c.l} · {c.n}</button>
        ))}
      </div>
      {isLoading ? (
        <div className="rounded-[14px] border border-border bg-card p-10 text-center text-[13px] text-muted-foreground">Loading submissions…</div>
      ) : rows.length === 0 ? (
        <div className="rounded-[14px] border border-dashed border-border bg-card p-10 text-center text-[13px] text-muted-foreground">{sessions.length ? "No submissions match the search." : "No student has started this test yet."}</div>
      ) : (
        <div className="flex flex-col gap-2.5">
          {sessPg.slice(rows).map((m) => (
            <button key={m.id} onClick={() => setOpenId(m.id)} className="flex flex-wrap items-center gap-4 rounded-[14px] border border-border bg-card px-[17px] py-4 text-left transition-colors hover:bg-accent">
              <span className="flex h-[42px] w-[42px] flex-none items-center justify-center rounded-[11px] bg-accent font-mono text-sm font-bold text-accent-foreground">{m.student_name.slice(0, 1).toUpperCase()}</span>
              <span className="min-w-[190px] flex-1"><span className="block text-sm font-semibold text-foreground">{m.student_name}</span><span className="mt-1 block text-[11.5px] text-muted-foreground">{m.student_roll}</span></span>
              <span className="min-w-[150px] flex-none text-xs text-muted-foreground">{m.answer_count} answers{m.overall_score != null ? ` · scored ${m.overall_score}` : ""}<span className="mt-0.5 block">{relTime(m.submitted_at)}</span></span>
              <span className={cn("rounded-full px-2.5 py-[3px] text-[11px] font-semibold", sessionTone(m.status))}>{sessionLabel(m.status)}</span>
            </button>
          ))}
        </div>
      )}
      <Pager page={sessPg.page} total={rows.length} pageSize={sessPg.pageSize} onPage={sessPg.setPage} onPageSize={sessPg.setPageSize} noun="submissions" />
    </>
  );
}

export function SessionReview({ sid, onBack }: { sid: string; onBack: () => void }) {
  const qc = useQueryClient();
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [toDelete, setToDelete] = useState<string | null>(null);
  const [rating, setRating] = useState(75);

  const { data, isLoading } = useQuery({ queryKey: ["pr", "mock-session", sid], queryFn: () => mockService.getSession(sid) });
  const invalidate = () => { qc.invalidateQueries({ queryKey: ["pr", "mock-session", sid] }); qc.invalidateQueries({ queryKey: ["pr", "mock-sessions"] }); qc.invalidateQueries({ queryKey: ["pr", "mock-interviews"] }); };

  const commentMut = useMutation({
    mutationFn: ({ answerId, body }: { answerId: string; body: string }) => mockService.addComment(sid, { answer_id: answerId, body }),
    onSuccess: (_r, v) => { setDrafts((p) => ({ ...p, [v.answerId]: "" })); invalidate(); },
    onError: (e: Error) => toast.error(e.message),
  });
  const delMut = useMutation({
    mutationFn: (cid: string) => mockService.deleteComment(sid, cid),
    onSuccess: () => { toast.success("Comment removed"); setToDelete(null); invalidate(); },
    onError: (e: Error) => { toast.error(e.message); setToDelete(null); },
  });
  const reviewMut = useMutation({
    mutationFn: () => mockService.reviewSession(sid, { overall_score: rating }),
    onSuccess: (r) => { toast.success(r.readiness_updated ? "Reviewed — readiness updated" : "Session reviewed"); invalidate(); onBack(); },
    onError: (e: Error) => toast.error(e.message),
  });

  const reviewed = data?.status === "reviewed";
  const inProgress = data?.status === "in_progress";

  return (
    <>
      <button onClick={onBack} className="mb-3.5 flex items-center gap-1.5 py-1 text-[13px] text-muted-foreground"><ArrowLeft size={15} /> All sessions</button>
      {isLoading || !data ? (
        <div className="rounded-[15px] border border-border bg-card p-10 text-center text-[13px] text-muted-foreground">Loading session…</div>
      ) : (
        <>
          <div className="mb-4 flex flex-wrap items-center gap-4 rounded-[15px] border border-border bg-card p-[18px]">
            <div className="min-w-[220px] flex-1">
              <div className="font-serif text-[19px] font-semibold text-foreground">{data.student.name}</div>
              <div className="mt-1 text-xs text-muted-foreground">{[data.student.roll, data.student.institute, data.student.course, data.student.branch].filter(Boolean).join(" · ")}</div>
            </div>
            <div className="flex-none text-right">
              <span className={cn("rounded-full px-2.5 py-[3px] text-[11px] font-semibold", sessionTone(data.status))}>{sessionLabel(data.status)}</span>
              <div className="mt-2 font-mono text-[11.5px] text-muted-foreground">{data.interview.name}{reviewed && data.overall_score != null ? ` · ${data.overall_score}/100` : ""}</div>
            </div>
          </div>

          {data.answers.length === 0 ? (
            <div className="rounded-[15px] border border-dashed border-border bg-card p-10 text-center text-[13px] text-muted-foreground">This student hasn't recorded any answers yet.</div>
          ) : (
            <div className="flex flex-col gap-3.5">
              {data.answers.map((a: MockSessionAnswer, i) => (
                <div key={a.id} className="rounded-[15px] border border-border bg-card p-[18px]">
                  <div className="flex items-baseline gap-2.5"><span className="flex-none font-mono text-[11.5px] font-bold text-primary">Q{i + 1}</span><span className="flex-1 text-sm leading-snug text-foreground">{a.prompt}</span></div>
                  <div className="mt-3.5 flex flex-wrap gap-4">
                    {a.media_url && a.media_kind === "audio" ? (
                      <div className="flex w-[260px] flex-none flex-col justify-center gap-3 rounded-[13px] bg-[hsl(150_22%_13%)] p-4">
                        <div className="flex items-center gap-2 text-[12px] font-semibold text-white/85">
                          <Mic size={14} />
                          Audio answer{a.duration_sec ? ` · ${Math.floor(a.duration_sec / 60)}:${String(a.duration_sec % 60).padStart(2, "0")}` : ""}
                        </div>
                        <audio controls preload="metadata" src={prMediaSrc(a.media_url)} className="w-full" />
                      </div>
                    ) : (
                    <div className="relative aspect-[3/4] w-[200px] flex-none overflow-hidden rounded-[13px] bg-[hsl(150_22%_13%)]">
                      {a.media_url ? (
                        <video controls playsInline src={prMediaSrc(a.media_url)} className="h-full w-full object-cover" />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center text-[11.5px] text-white/70">No recording</div>
                      )}
                    </div>
                    )}
                    <div className="flex min-w-[240px] flex-1 flex-col gap-2.5">
                      {a.comments.map((c) => (
                        <div key={c.id} className="group border-l-2 border-primary py-0.5 pl-3">
                          <div className="flex items-center justify-between gap-2">
                            <div className="text-[11.5px] font-bold text-primary">{c.author_name ?? "Staff"} · {relTime(c.created_at)}</div>
                            {!reviewed && <button onClick={() => setToDelete(c.id)} className="text-muted-foreground opacity-0 transition-opacity hover:text-destructive group-hover:opacity-100"><Trash2 size={13} /></button>}
                          </div>
                          <div className="mt-0.5 text-[13px] leading-relaxed text-foreground">{c.body}</div>
                        </div>
                      ))}
                      {!reviewed && (
                        <>
                          <textarea value={drafts[a.id] ?? ""} onChange={(e) => setDrafts((p) => ({ ...p, [a.id]: e.target.value }))} placeholder="Comment on this answer — delivery, structure, content…"
                            className="min-h-[74px] w-full resize-y rounded-[12px] border-[1.5px] border-input bg-card px-3 py-2.5 text-[13px] text-foreground outline-none" />
                          <div>
                            <button
                              disabled={!(drafts[a.id] ?? "").trim() || commentMut.isPending}
                              onClick={() => commentMut.mutate({ answerId: a.id, body: (drafts[a.id] ?? "").trim() })}
                              className="h-9 rounded-full bg-primary px-4 text-[12.5px] font-semibold text-primary-foreground disabled:opacity-50"
                            >Post comment</button>
                          </div>
                        </>
                      )}
                      {reviewed && a.comments.length === 0 && <div className="text-[12.5px] text-muted-foreground">No comments on this answer.</div>}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}

          {inProgress && (
            <div className="mt-4 rounded-[14px] border border-dashed border-border bg-card p-4 text-[12.5px] text-muted-foreground">The student is still recording — you can review once they submit.</div>
          )}
          {!reviewed && !inProgress && (
            <div className="mt-4 flex flex-wrap items-center gap-3 rounded-[14px] border border-border bg-card px-[18px] py-3.5">
              <label className="flex items-center gap-2 text-[12.5px] font-semibold text-foreground">Overall rating
                <input type="number" min={0} max={100} value={rating} onChange={(e) => setRating(Math.max(0, Math.min(100, +e.target.value || 0)))} className={cn(inputCls, "w-[80px] text-center font-mono font-bold")} /><span className="text-muted-foreground">/ 100</span>
              </label>
              <span className="flex-1 text-[12px] text-muted-foreground">{data.interview.drive_id ? "Drive stage — this rating decides the stage (against its gate) and feeds the student's Communication readiness." : "Practice — the rating is recorded but does not change readiness."}</span>
              <button onClick={() => reviewMut.mutate()} disabled={reviewMut.isPending} className="flex h-[46px] items-center gap-2 rounded-full bg-primary px-[22px] text-[13.5px] font-semibold text-primary-foreground disabled:opacity-50">{reviewMut.isPending && <Loader2 size={15} className="animate-spin" />} Mark review complete</button>
            </div>
          )}
        </>
      )}
      <ConfirmDialog
        open={!!toDelete}
        onOpenChange={(o) => !o && setToDelete(null)}
        title="Remove comment?"
        description="This comment will be permanently deleted."
        confirmLabel="Remove"
        destructive
        loading={delMut.isPending}
        onConfirm={() => toDelete && delMut.mutate(toDelete)}
      />
    </>
  );
}
