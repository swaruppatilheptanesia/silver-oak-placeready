import { useEffect, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { Search, Plus, ArrowLeft, Loader2, Mic, Trash2 } from "lucide-react";
import { PageContainer } from "@/components/pr/kit";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import {
  mockService,
  driveService,
  questionBankService,
  prMediaSrc,
  type MockInterview,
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
  // ?tab=reviews opens the Reviews tab (notification deep link, Batch J).
  const [searchParams] = useSearchParams();
  const [tab, setTab] = useState<"pi" | "reviews">(searchParams.get("tab") === "reviews" ? "reviews" : "pi");
  useEffect(() => {
    if (searchParams.get("tab") === "reviews") setTab("reviews");
  }, [searchParams]);
  const tabBtn = (k: "pi" | "reviews", l: string) => (
    <button onClick={() => setTab(k)} className={cn("border-b-2 px-3 pb-2.5 pt-1 text-[13px] font-semibold", tab === k ? "border-primary text-foreground" : "border-transparent text-muted-foreground")}>{l}</button>
  );

  return (
    <PageContainer className="max-w-[1200px] pb-14">
      <div className="mb-[22px]">
        <h1 className="font-serif text-[27px] font-semibold leading-tight text-foreground">Mock Interviews</h1>
        <p className="mt-[7px] max-w-[620px] text-sm leading-relaxed text-muted-foreground">Author practice interviews for a drive — students record one video answer per question in the app — then review each answer and rate the session.</p>
      </div>
      <div className="mb-5 flex gap-1 border-b border-border">{tabBtn("pi", "Practice interviews")}{tabBtn("reviews", "Reviews")}</div>
      {tab === "pi" ? <PracticeInterviewsTab /> : <ReviewsTab />}
    </PageContainer>
  );
}

/* ---------------- Practice interviews ---------------- */

function PracticeInterviewsTab() {
  const qc = useQueryClient();
  const [editing, setEditing] = useState<MockInterview | "new" | null>(null);
  const [query, setQuery] = useState("");
  const [statusF, setStatusF] = useState("all");

  const { data: list = [], isLoading } = useQuery({ queryKey: ["pr", "mock-interviews"], queryFn: () => mockService.listInterviews() });

  const publishMut = useMutation({
    mutationFn: ({ id, status }: { id: string; status: "Published" | "Closed" }) => mockService.updateInterview(id, { status }),
    onSuccess: () => { toast.success("Interview updated"); qc.invalidateQueries({ queryKey: ["pr", "mock-interviews"] }); },
    onError: (e: Error) => toast.error(e.message),
  });

  const filtered = list.filter((p) => {
    const q = query.trim().toLowerCase();
    if (q && !`${p.name} ${p.module_key}`.toLowerCase().includes(q)) return false;
    if (statusF !== "all" && p.status !== statusF) return false;
    return true;
  });
  const listPg = usePagination(20, [query.trim(), statusF]);

  if (editing) return <PiBuilder existing={editing === "new" ? null : editing} onDone={() => setEditing(null)} />;

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="max-w-[560px] text-[12.5px] leading-relaxed text-muted-foreground">Create a practice interview from a question bank. When published, eligible students see it in the app and record one video answer per question. Drive-linked interviews feed the student's readiness once reviewed.</div>
        <button onClick={() => setEditing("new")} className="flex h-[42px] items-center gap-[7px] rounded-[11px] bg-primary px-[18px] text-[13.5px] font-semibold text-primary-foreground shadow-sm"><Plus size={16} /> Create practice interview</button>
      </div>
      <div className="mb-3.5 flex flex-wrap items-center gap-2.5">
        <div className="relative min-w-[240px] max-w-[380px] flex-1">
          <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search interview name…" className="h-10 w-full rounded-[11px] border-[1.5px] border-input bg-card pl-[38px] pr-3.5 text-[13px] text-foreground outline-none" />
        </div>
        <select value={statusF} onChange={(e) => setStatusF(e.target.value)} className={selectCls}><option value="all">All statuses</option><option>Published</option><option>Draft</option><option>Closed</option></select>
      </div>
      {isLoading ? (
        <div className="rounded-[13px] border border-border bg-card p-9 text-center text-[13px] text-muted-foreground">Loading interviews…</div>
      ) : filtered.length === 0 ? (
        <div className="rounded-[13px] border border-dashed border-border bg-card p-9 text-center text-[13px] text-muted-foreground">No practice interviews yet. Create one to get started.</div>
      ) : (
        <div className="flex flex-col gap-2.5">
          {listPg.slice(filtered).map((p) => (
            <div key={p.id} className="flex flex-wrap items-center gap-4 rounded-[13px] border border-border bg-card px-[18px] py-4">
              <span className="flex h-[42px] w-[42px] flex-none items-center justify-center rounded-[11px] bg-[hsl(var(--secondary)/0.12)] text-secondary"><Mic size={18} /></span>
              <div className="min-w-[220px] flex-1">
                <div className="flex flex-wrap items-center gap-2"><span className="text-sm font-bold text-foreground">{p.name}</span><span className={cn("rounded-full px-2.5 py-[3px] text-[11px] font-semibold", piStatusPill(p.status))}>{p.status}</span>{!p.drive_id && <span className="rounded-full bg-[hsl(var(--muted)/0.4)] px-2.5 py-[3px] text-[11px] font-semibold text-muted-foreground">Standalone</span>}</div>
                <div className="mt-1 text-xs text-muted-foreground">{p.question_count} question{p.question_count === 1 ? "" : "s"} · {Math.round(p.time_limit_sec / 60)} min each{p.drive_id ? " · drive-linked" : ""}</div>
              </div>
              <div className="flex gap-[18px] text-xs text-muted-foreground">
                <span><strong className="font-mono text-[15px] text-foreground">{p.submitted_count}</strong> submitted</span>
                <span><strong className="font-mono text-[15px] text-foreground">{p.reviewed_count}</strong> reviewed</span>
              </div>
              <div className="flex gap-2">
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
      <Pager page={listPg.page} total={filtered.length} pageSize={listPg.pageSize} onPage={listPg.setPage} onPageSize={listPg.setPageSize} noun="practice interviews" />
    </>
  );
}

function PiBuilder({ existing, onDone }: { existing: MockInterview | null; onDone: () => void }) {
  const qc = useQueryClient();
  const [name, setName] = useState(existing?.name ?? "");
  const [driveId, setDriveId] = useState(existing?.drive_id ?? "");
  const [bankId, setBankId] = useState("");
  const [numQ, setNumQ] = useState(3);
  const [limit, setLimit] = useState(String(existing?.time_limit_sec ?? 120));

  const { data: drivesPage } = useQuery({ queryKey: ["pr", "drives", "all-for-mock"], queryFn: () => driveService.list({ limit: 100 }) });
  const drives = drivesPage?.data ?? [];
  const { data: banks = [] } = useQuery({ queryKey: ["pr", "mock-banks"], queryFn: () => questionBankService.listBanks(), enabled: !existing });
  const bank = banks.find((b) => b.id === bankId);

  useEffect(() => { if (!existing && !bankId && banks.length) setBankId(banks[0].id); }, [banks, bankId, existing]);

  const invalidate = () => qc.invalidateQueries({ queryKey: ["pr", "mock-interviews"] });

  const createMut = useMutation({
    mutationFn: async (publish: boolean) => {
      const res = await mockService.createInterview({
        name: name.trim(),
        drive_id: driveId || undefined,
        bank_id: bankId || undefined,
        num_questions: numQ,
        time_limit_sec: Number(limit),
      });
      if (publish) await mockService.updateInterview(res.id, { status: "Published" });
      return res;
    },
    onSuccess: (_r, publish) => { toast.success(publish ? "Interview published" : "Draft saved"); invalidate(); onDone(); },
    onError: (e: Error) => toast.error(e.message),
  });

  const editMut = useMutation({
    mutationFn: () => mockService.updateInterview(existing!.id, { name: name.trim(), time_limit_sec: Number(limit) }),
    onSuccess: () => { toast.success("Changes saved"); invalidate(); onDone(); },
    onError: (e: Error) => toast.error(e.message),
  });

  const canSave = name.trim().length > 0 && (existing ? true : !!bankId && numQ > 0);
  const maxQ = bank?.questions_count ?? 50;

  return (
    <>
      <button onClick={onDone} className="mb-3.5 flex items-center gap-1.5 py-1 text-[13px] text-muted-foreground"><ArrowLeft size={15} /> All practice interviews</button>
      <div className="flex max-w-[820px] flex-col gap-4">
        <div className="rounded-[var(--radius)] border border-border bg-card p-5 shadow-sm">
          <div className="mb-3.5 text-[15px] font-bold text-foreground">{existing ? "Edit practice interview" : "New practice interview"}</div>
          <label className="flex flex-col gap-1.5"><span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Interview name</span>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. TCS Digital — HR practice round" className={cn(inputCls, "w-full")} /></label>
        </div>

        {!existing && (
          <>
            <div className="rounded-[var(--radius)] border border-border bg-card p-5 shadow-sm">
              <div className="text-[13.5px] font-bold text-foreground">1 · Drive <span className="font-normal text-muted-foreground">(optional)</span></div>
              <div className="mb-3 mt-1 text-xs text-muted-foreground">Link a drive so a reviewed session feeds that student's readiness (Communication). Leave blank for standalone practice.</div>
              <select value={driveId} onChange={(e) => setDriveId(e.target.value)} className={cn(inputCls, "w-full max-w-[520px]")}>
                <option value="">No drive (standalone practice)</option>
                {drives.map((d) => <option key={d.id} value={d.id}>{d.name} · {d.company}</option>)}
              </select>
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
            <div className="mt-3 text-[12px] text-muted-foreground">Questions are fixed once created. To change them, create a new interview.</div>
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

/* ---------------- Reviews ---------------- */

function ReviewsTab() {
  const [groupId, setGroupId] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [statusF, setStatusF] = useState<"all" | "submitted" | "reviewed" | "in_progress">("all");

  const { data: interviews = [] } = useQuery({ queryKey: ["pr", "mock-interviews"], queryFn: () => mockService.listInterviews() });
  const groups = interviews.filter((p) => p.status !== "Draft");

  useEffect(() => { if (!groupId && groups.length) setGroupId(groups[0].id); }, [groups, groupId]);

  const submitted = interviews.reduce((n, i) => n + i.submitted_count, 0);
  const reviewed = interviews.reduce((n, i) => n + i.reviewed_count, 0);
  const total = interviews.reduce((n, i) => n + i.session_count, 0);

  const { data: sessionList, isLoading: sessLoading } = useQuery({
    queryKey: ["pr", "mock-sessions", groupId],
    queryFn: () => mockService.listSessions(groupId!),
    enabled: !!groupId,
  });
  const groupName = sessionList?.interview.name ?? "";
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
  const sessPg = usePagination(20, [groupId, statusF, query.trim()]);

  if (openId) return <SessionReview sid={openId} onBack={() => setOpenId(null)} />;

  return (
    <>
      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-[12px] border border-border bg-card p-3.5"><div className="text-[10.5px] font-bold uppercase tracking-wide text-muted-foreground">Awaiting review</div><div className="mt-1.5 font-mono text-2xl font-bold text-[hsl(var(--chart-3))]">{submitted}</div></div>
        <div className="rounded-[12px] border border-border bg-card p-3.5"><div className="text-[10.5px] font-bold uppercase tracking-wide text-muted-foreground">Reviewed</div><div className="mt-1.5 font-mono text-2xl font-bold text-primary">{reviewed}</div></div>
        <div className="rounded-[12px] border border-border bg-card p-3.5"><div className="text-[10.5px] font-bold uppercase tracking-wide text-muted-foreground">Sessions submitted</div><div className="mt-1.5 font-mono text-2xl font-bold text-foreground">{total}</div></div>
      </div>
      {groups.length === 0 ? (
        <div className="rounded-[14px] border border-dashed border-border bg-card p-10 text-center text-[13px] text-muted-foreground">Publish a practice interview first — student sessions show up here for review.</div>
      ) : (
        <div className="flex flex-wrap items-start gap-4">
          <div className="flex max-w-[320px] flex-[1_1_250px] flex-col gap-2">
            <div className="text-[10.5px] font-bold uppercase tracking-wide text-muted-foreground">1 · Interview</div>
            {groups.map((g) => (
              <button key={g.id} onClick={() => { setGroupId(g.id); setStatusF("all"); }} className={cn("rounded-[11px] border p-3.5 text-left", groupId === g.id ? "border-primary bg-[hsl(var(--primary)/0.06)]" : "border-border bg-card")}>
                <div className="flex items-start justify-between gap-2"><span className="text-[13px] font-semibold leading-tight text-foreground">{g.name}</span>{g.submitted_count > 0 && <span className="rounded-full bg-[hsl(var(--chart-3)/0.18)] px-2 py-0.5 text-[10.5px] font-bold text-[hsl(var(--chart-3))]">{g.submitted_count}</span>}</div>
                <div className="mt-0.5 text-[11px] text-muted-foreground">{g.session_count} started · {g.reviewed_count} reviewed</div>
              </button>
            ))}
          </div>
          <div className="min-w-0 flex-[3_1_420px]">
            <div className="mb-2.5 text-[10.5px] font-bold uppercase tracking-wide text-muted-foreground">2 · Student · {groupName}</div>
            <div className="relative mb-3.5 max-w-[380px]">
              <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search student or roll no." className="h-10 w-full rounded-[11px] border-[1.5px] border-input bg-card pl-[38px] pr-3.5 text-[13px] text-foreground outline-none" />
            </div>
            <div className="mb-3.5 flex flex-wrap items-center gap-2">
              {statusChips.map((c) => (
                <button key={c.k} onClick={() => setStatusF(c.k)} className={cn("rounded-full px-3.5 py-1.5 text-xs font-semibold", statusF === c.k ? "bg-primary text-primary-foreground" : "border border-border bg-card text-foreground")}>{c.l} · {c.n}</button>
              ))}
            </div>
            {sessLoading ? (
              <div className="rounded-[14px] border border-border bg-card p-10 text-center text-[13px] text-muted-foreground">Loading sessions…</div>
            ) : rows.length === 0 ? (
              <div className="rounded-[14px] border border-dashed border-border bg-card p-10 text-center text-[13px] text-muted-foreground">No submissions for this interview match the search.</div>
            ) : (
              <div className="flex flex-col gap-2.5">
                {sessPg.slice(rows).map((m) => (
                  <button key={m.id} onClick={() => setOpenId(m.id)} className="flex flex-wrap items-center gap-4 rounded-[14px] border border-border bg-card px-[17px] py-4 text-left transition-colors hover:bg-accent">
                    <span className="flex h-[42px] w-[42px] flex-none items-center justify-center rounded-[11px] bg-accent text-accent-foreground font-mono text-sm font-bold">{m.student_name.slice(0, 1).toUpperCase()}</span>
                    <span className="min-w-[190px] flex-1"><span className="block text-sm font-semibold text-foreground">{m.student_name}</span><span className="mt-1 block text-[11.5px] text-muted-foreground">{m.student_roll}</span></span>
                    <span className="min-w-[150px] flex-none text-xs text-muted-foreground">{m.answer_count} answers{m.overall_score != null ? ` · scored ${m.overall_score}` : ""}<span className="mt-0.5 block">{relTime(m.submitted_at)}</span></span>
                    <span className={cn("rounded-full px-2.5 py-[3px] text-[11px] font-semibold", sessionTone(m.status))}>{sessionLabel(m.status)}</span>
                  </button>
                ))}
              </div>
            )}
            <Pager page={sessPg.page} total={rows.length} pageSize={sessPg.pageSize} onPage={sessPg.setPage} onPageSize={sessPg.setPageSize} noun="sessions" />
          </div>
        </div>
      )}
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
              <span className="flex-1 text-[12px] text-muted-foreground">{data.interview.drive_id ? "Drive-linked — this rating feeds the student's Communication readiness." : "Standalone — rating is recorded but does not change readiness."}</span>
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
