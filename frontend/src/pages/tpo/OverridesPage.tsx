import { useState } from "react";
import { useQuery, useMutation, useQueryClient, keepPreviousData } from "@tanstack/react-query";
import { Pager, useDebouncedValue, usePagination } from "@/components/pr/Pager";
import { toast } from "sonner";
import { Shield, Search, RotateCcw, X, Loader2, Ban, Check } from "lucide-react";
import { PageContainer, Chip, EmptyState } from "@/components/pr/kit";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { useAuth } from "@/contexts/AuthContext";
import { canApproveAiRounds } from "@/lib/consoleNav";
import {
  driveService,
  type MatrixRow,
  type EligAction,
} from "@/services/placereadyService";

/** TPO-Head override console — drive-scoped stage unlocks (AI rounds: Super Admin only, SR 48), eligibility decisions, stage reopen, cancel. */

const BUCKETS: { key: string; label: string }[] = [
  { key: "", label: "All" },
  { key: "inprogress", label: "In progress" },
  { key: "cleared", label: "Cleared" },
  { key: "dropped", label: "Dropped" },
  { key: "notstarted", label: "Not started" },
];

const ELIG_ACTIONS: { action: EligAction; label: string; destructive?: boolean }[] = [
  { action: "approved", label: "Approve" },
  { action: "hold", label: "Hold" },
  { action: "reeval", label: "Re-eval" },
  { action: "rejected", label: "Reject", destructive: true },
];

const errMsg = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong");

function cellTone(state: string): "primary" | "secondary" | "muted" {
  const s = state.toLowerCase();
  if (s.includes("clear") || s.includes("pass")) return "primary";
  if (s.includes("drop") || s.includes("fail")) return "secondary";
  return "muted";
}

type Confirm =
  | { kind: "revoke"; sid: string; name: string; stage: string }
  | { kind: "reject"; sid: string; name: string }
  | { kind: "close"; name: string };

export default function OverridesPage() {
  const qc = useQueryClient();
  const [driveId, setDriveId] = useState("");
  const [tab, setTab] = useState<"overrides" | "eligibility">("overrides");
  const [search, setSearch] = useState("");
  const [bucket, setBucket] = useState("");
  const [grantFor, setGrantFor] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  // "" = the student's next locked stage; else a specific stage.
  const [grantStage, setGrantStage] = useState("");
  const [reopenFor, setReopenFor] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<Confirm | null>(null);

  const drivesQ = useQuery({ queryKey: ["pr", "drives", "all"], queryFn: () => driveService.list({ limit: 100 }) });
  const drives = drivesQ.data?.data ?? [];
  const selectedDrive = drives.find((d) => d.id === driveId) ?? null;
  const driveClosed = !!selectedDrive && /clos|cancel/i.test(selectedDrive.status);

  const { user } = useAuth();
  const canAi = !!user && canApproveAiRounds(user.role);
  const debouncedSearch = useDebouncedValue(search.trim());
  const matrixPg = usePagination(20, [driveId, debouncedSearch, bucket]);
  const eligPg = usePagination(20, driveId);
  const matrixQ = useQuery({
    queryKey: ["pr", "drive-matrix", driveId, { search: debouncedSearch, bucket, page: matrixPg.page, pageSize: matrixPg.pageSize }],
    queryFn: () =>
      driveService.getStudentsMatrix(driveId, {
        search: debouncedSearch || undefined,
        bucket: bucket || undefined,
        page: matrixPg.page,
        limit: matrixPg.pageSize,
      }),
    enabled: !!driveId && tab === "overrides",
    placeholderData: keepPreviousData,
  });
  const eligQ = useQuery({
    queryKey: ["pr", "drive-elig", driveId, { page: eligPg.page, pageSize: eligPg.pageSize }],
    queryFn: () => driveService.getEligibility(driveId, { page: eligPg.page, limit: eligPg.pageSize }),
    enabled: !!driveId && tab === "eligibility",
    placeholderData: keepPreviousData,
  });

  const invalidateMatrix = () => qc.invalidateQueries({ queryKey: ["pr", "drive-matrix", driveId] });
  const invalidateElig = () => qc.invalidateQueries({ queryKey: ["pr", "drive-elig", driveId] });

  const grantMut = useMutation({
    mutationFn: (v: { sid: string; reason: string }) => driveService.unlockStages(driveId, { student_ids: [v.sid], stage_key: grantStage || null, reason: v.reason }),
    onSuccess: (r) => {
      if (r.unlocked) toast.success("Stage unlocked for the student");
      else if (r.skipped_ai) toast.info("The next locked stage is an AI round — the Super Admin approves those in AI Round Approvals.");
      else toast.info("Nothing to unlock — this student has no locked stage.");
      setGrantFor(null); setReason(""); setGrantStage(""); invalidateMatrix();
    },
    onError: (e) => toast.error(errMsg(e)),
  });
  const revokeMut = useMutation({
    mutationFn: (v: { sid: string; stage: string }) => driveService.revokeUnlock(driveId, v.sid, v.stage),
    onSuccess: () => { toast.success("Unlock revoked"); setConfirm(null); invalidateMatrix(); },
    onError: (e) => { toast.error(errMsg(e)); setConfirm(null); },
  });
  const reopenMut = useMutation({
    mutationFn: (v: { sid: string; stage: string }) => driveService.reopenGrading(driveId, v.sid, v.stage),
    onSuccess: () => { toast.success("Stage reopened for the student"); setReopenFor(null); invalidateMatrix(); },
    onError: (e) => toast.error(errMsg(e)),
  });
  const decideMut = useMutation({
    mutationFn: (v: { sid: string; action: EligAction }) => driveService.decideEligibility(driveId, v.sid, { action: v.action }),
    onSuccess: () => { toast.success("Eligibility decision saved"); setConfirm(null); invalidateElig(); },
    onError: (e) => { toast.error(errMsg(e)); setConfirm(null); },
  });
  const closeMut = useMutation({
    mutationFn: () => driveService.close(driveId),
    onSuccess: () => { toast.success("Drive cancelled"); setConfirm(null); qc.invalidateQueries({ queryKey: ["pr", "drives"] }); },
    onError: (e) => { toast.error(errMsg(e)); setConfirm(null); },
  });

  const rows = matrixQ.data?.data ?? [];
  const bucketCounts = matrixQ.data?.bucket_counts ?? {};
  const granted = rows.filter((r) => r.granted);
  const eligRows = eligQ.data?.rows ?? [];

  const onConfirm = () => {
    if (!confirm) return;
    if (confirm.kind === "revoke") revokeMut.mutate({ sid: confirm.sid, stage: confirm.stage });
    else if (confirm.kind === "reject") decideMut.mutate({ sid: confirm.sid, action: "rejected" });
    else if (confirm.kind === "close") closeMut.mutate();
  };
  const confirmBusy = revokeMut.isPending || decideMut.isPending || closeMut.isPending;

  return (
    <PageContainer className="max-w-[1200px] pb-14">
      <div className="mb-[22px]">
        <h1 className="font-serif text-[27px] font-semibold leading-tight text-foreground">Overrides</h1>
        <p className="mt-[7px] max-w-[620px] text-sm leading-relaxed text-muted-foreground">
          TPO Head only — unlock stages, decide eligibility, reopen a stuck stage, or cancel a drive. Actions apply to the selected drive and take effect immediately in the student app.
        </p>
      </div>

      <div className="mb-[18px] flex gap-2.5 rounded-[12px] border border-[hsl(var(--secondary)/0.3)] bg-[hsl(var(--secondary)/0.08)] px-4 py-3.5">
        <Shield size={18} className="flex-none text-secondary" />
        <span className="text-[13px] leading-relaxed text-foreground">Unlocking a stage opens it for that student — AI rounds stay locked until the Super Admin approves them in AI Round Approvals (saves AI credits), and an unlock also lets a student past a gate they didn't clear. Every unlock is scoped to one drive and needs a reason.</span>
      </div>

      {/* Drive picker */}
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <label className="text-[12px] font-semibold text-foreground">Drive</label>
        <select
          value={driveId}
          onChange={(e) => { setDriveId(e.target.value); setGrantFor(null); setReopenFor(null); }}
          className="h-10 min-w-[280px] max-w-[460px] rounded-[11px] border-[1.5px] border-input bg-card px-3 text-[13px] text-foreground outline-none"
        >
          <option value="">{drivesQ.isLoading ? "Loading drives…" : "Select a drive…"}</option>
          {drives.map((d) => (
            <option key={d.id} value={d.id}>{d.name} · {d.company} · {d.status}</option>
          ))}
        </select>
        {selectedDrive && (
          <button
            onClick={() => setConfirm({ kind: "close", name: selectedDrive.name })}
            disabled={driveClosed}
            className="ml-auto flex h-10 items-center gap-1.5 rounded-[11px] border border-[hsl(var(--destructive)/0.4)] px-3.5 text-[12.5px] font-semibold text-destructive disabled:opacity-40"
          >
            <Ban size={15} /> {driveClosed ? "Drive closed" : "Cancel drive"}
          </button>
        )}
      </div>

      {!driveId ? (
        <EmptyState title="Pick a drive to manage overrides" hint="Every override action is scoped to a single drive's students." />
      ) : (
        <>
          {/* Tabs */}
          <div className="mb-4 inline-flex rounded-[11px] border border-border bg-card p-1">
            {(["overrides", "eligibility"] as const).map((t) => (
              <button
                key={t}
                onClick={() => setTab(t)}
                className={`h-9 rounded-[9px] px-4 text-[13px] font-semibold ${tab === t ? "bg-primary text-primary-foreground" : "text-muted-foreground"}`}
              >
                {t === "overrides" ? "Gate Overrides" : "Eligibility"}
              </button>
            ))}
          </div>

          {tab === "overrides" ? (
            <>
              {/* Search + bucket filter */}
              <div className="mb-3.5 flex flex-wrap items-center gap-2.5">
                <div className="relative max-w-[320px] flex-1 basis-[220px]">
                  <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                  <input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search student…"
                    className="h-10 w-full rounded-[11px] border-[1.5px] border-input bg-card pl-9 pr-3.5 text-[13px] text-foreground outline-none"
                  />
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {BUCKETS.map((b) => (
                    <button
                      key={b.key || "all"}
                      onClick={() => setBucket(b.key)}
                      className={`h-9 rounded-[9px] border px-3 text-[12px] font-semibold ${bucket === b.key ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-foreground"}`}
                    >
                      {b.label}{b.key && bucketCounts[b.key] != null ? ` · ${bucketCounts[b.key]}` : ""}
                    </button>
                  ))}
                </div>
              </div>

              {/* Active overrides strip */}
              {granted.length > 0 && (
                <div className="mb-3.5 rounded-[12px] border border-[hsl(var(--primary)/0.3)] bg-[hsl(var(--primary)/0.06)] p-3.5">
                  <div className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-primary">Active unlocks · {granted.length} student{granted.length === 1 ? "" : "s"}
                    {(matrixQ.data?.pagination?.total_pages ?? 1) > 1 && <span className="ml-1 font-medium normal-case tracking-normal text-muted-foreground">(on this page)</span>}
                  </div>
                  <div className="flex flex-col gap-1">
                    {granted.flatMap((r) => r.unlocks.map((u) => (
                      <div key={`${r.student_id}-${u.stage}`} className="text-[12px] text-foreground">
                        <span className="font-semibold">{r.name}</span> · {u.stage}
                        <span className="text-muted-foreground"> — {u.reason}{u.by ? ` (${u.by})` : ""}</span>
                      </div>
                    )))}
                  </div>
                </div>
              )}

              {matrixQ.isLoading ? (
                <div className="rounded-[14px] border border-border bg-card p-8 text-center text-[13px] text-muted-foreground">Loading students…</div>
              ) : rows.length === 0 ? (
                <EmptyState title="No students match" hint="Try a different search or bucket." />
              ) : (
                <div className="flex flex-col gap-2.5">
                  {rows.map((r) => (
                    <StudentRow
                      key={r.student_id}
                      row={r}
                      stages={selectedDrive?.stages ?? []}
                      expandGrant={grantFor === r.student_id}
                      expandReopen={reopenFor === r.student_id}
                      reason={grantFor === r.student_id ? reason : ""}
                      onReason={setReason}
                      grantStage={grantFor === r.student_id ? grantStage : ""}
                      onGrantStage={setGrantStage}
                      onGrantOpen={() => { setGrantFor(r.student_id); setReopenFor(null); setReason(""); setGrantStage(""); }}
                      onGrantCancel={() => { setGrantFor(null); setReason(""); setGrantStage(""); }}
                      onGrantSubmit={() => reason.trim() && grantMut.mutate({ sid: r.student_id, reason: reason.trim() })}
                      grantBusy={grantMut.isPending && grantFor === r.student_id}
                      onRevoke={(stage) => setConfirm({ kind: "revoke", sid: r.student_id, name: r.name, stage })}
                      onReopenOpen={() => { setReopenFor(r.student_id); setGrantFor(null); }}
                      onReopenCancel={() => setReopenFor(null)}
                      onReopenStage={(stage) => reopenMut.mutate({ sid: r.student_id, stage })}
                      reopenBusy={reopenMut.isPending && reopenFor === r.student_id}
                      canAi={canAi}
                    />
                  ))}
                </div>
              )}
              <Pager
                page={matrixPg.page}
                total={matrixQ.data?.pagination?.total ?? 0}
                pageSize={matrixPg.pageSize}
                onPage={matrixPg.setPage}
                onPageSize={matrixPg.setPageSize}
                noun="students"
              />
            </>
          ) : (
            <>
              {eligQ.isLoading ? (
                <div className="rounded-[14px] border border-border bg-card p-8 text-center text-[13px] text-muted-foreground">Loading eligibility…</div>
              ) : eligRows.length === 0 ? (
                <EmptyState title="No eligibility rows" hint="This drive has no eligibility list yet." />
              ) : (
                <div className="overflow-hidden rounded-[14px] border border-border bg-card">
                  {eligRows.map((r) => (
                    <div key={r.student_id} className="flex flex-wrap items-center gap-3 border-b border-border px-4 py-3 last:border-b-0">
                      <span className="w-7 flex-none font-mono text-[12px] font-bold text-muted-foreground">#{r.rank}</span>
                      <div className="min-w-[160px] flex-1">
                        <div className="text-[13.5px] font-semibold text-foreground">{r.name}</div>
                        <div className="text-[11.5px] text-muted-foreground">{r.roll} · {r.college} · {r.stream}</div>
                      </div>
                      <Chip tone="outline">Readiness {r.readiness}</Chip>
                      <Chip tone={r.bucket === "eligible" ? "primary" : r.bucket === "notEligible" ? "secondary" : "muted"}>{r.bucket}</Chip>
                      <div className="flex flex-wrap gap-1.5">
                        {ELIG_ACTIONS.map((a) => {
                          const active = r.decision === a.action;
                          return (
                            <button
                              key={a.action}
                              onClick={() => a.destructive ? setConfirm({ kind: "reject", sid: r.student_id, name: r.name }) : decideMut.mutate({ sid: r.student_id, action: a.action })}
                              disabled={decideMut.isPending}
                              className={`h-8 rounded-[8px] border px-2.5 text-[12px] font-semibold disabled:opacity-50 ${
                                active
                                  ? a.destructive ? "border-destructive bg-destructive text-destructive-foreground" : "border-primary bg-primary text-primary-foreground"
                                  : "border-border bg-card text-foreground"
                              }`}
                            >
                              {active && <Check size={12} className="mr-1 inline" />}{a.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              )}
              <Pager
                page={eligPg.page}
                total={eligQ.data?.pagination?.total ?? 0}
                pageSize={eligPg.pageSize}
                onPage={eligPg.setPage}
                onPageSize={eligPg.setPageSize}
                noun="students"
              />
            </>
          )}
        </>
      )}

      <ConfirmDialog
        open={!!confirm}
        onOpenChange={(o) => !o && setConfirm(null)}
        title={
          confirm?.kind === "close" ? `Cancel “${confirm.name}”?`
            : confirm?.kind === "revoke" ? `Revoke ${confirm.name}'s unlock on ${confirm.stage}?`
            : confirm?.kind === "reject" ? `Reject ${confirm?.name}?`
            : ""
        }
        description={
          confirm?.kind === "close" ? "This closes the drive for all students. This cannot be undone."
            : confirm?.kind === "revoke" ? "The stage locks again in the student's app if it needs an unlock or sits behind an uncleared gate."
            : "The student will be marked rejected for this drive."
        }
        confirmLabel={confirm?.kind === "close" ? "Cancel drive" : confirm?.kind === "revoke" ? "Revoke" : "Reject"}
        loading={confirmBusy}
        onConfirm={onConfirm}
      />
    </PageContainer>
  );
}

function StudentRow({
  row, stages, expandGrant, expandReopen, reason, onReason, grantStage, onGrantStage,
  onGrantOpen, onGrantCancel, onGrantSubmit, grantBusy,
  onRevoke, onReopenOpen, onReopenCancel, onReopenStage, reopenBusy, canAi,
}: {
  canAi: boolean;
  row: MatrixRow;
  stages: string[];
  expandGrant: boolean;
  expandReopen: boolean;
  reason: string;
  onReason: (v: string) => void;
  grantStage: string;
  onGrantStage: (v: string) => void;
  onGrantOpen: () => void;
  onGrantCancel: () => void;
  onGrantSubmit: () => void;
  grantBusy: boolean;
  onRevoke: (stage: string) => void;
  onReopenOpen: () => void;
  onReopenCancel: () => void;
  onReopenStage: (stage: string) => void;
  reopenBusy: boolean;
}) {
  const aiStages = new Set(row.cells.filter((c) => c.kind === "ai").map((c) => c.stage));
  return (
    <div className="rounded-[13px] border border-border bg-card p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-[180px] flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[13.5px] font-semibold text-foreground">{row.name}</span>
            {row.unlocks.map((u) => (canAi || !aiStages.has(u.stage) ? (
              <button key={u.stage} onClick={() => onRevoke(u.stage)} title={`${u.reason} — click to revoke`}>
                <Chip tone="primary"><Check size={11} /> {u.stage} unlocked <X size={11} /></Chip>
              </button>
            ) : (
              <span key={u.stage} title="AI round — approved by the Super Admin">
                <Chip tone="primary"><Check size={11} /> {u.stage} approved</Chip>
              </span>
            )))}
          </div>
          <div className="mt-0.5 text-[11.5px] text-muted-foreground">{row.roll} · {row.branch} · {row.cohort} · {row.statusLabel}</div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {row.cells.map((c) => (
              <Chip key={c.stage} tone={cellTone(c.state)}>{c.stage}{c.label ? ` · ${c.label}` : ""}</Chip>
            ))}
          </div>

        </div>
        <div className="flex flex-none flex-wrap gap-1.5">
          <button onClick={onGrantOpen} className="flex h-9 items-center gap-1.5 rounded-[9px] border border-secondary bg-[hsl(var(--secondary)/0.1)] px-3 text-[12px] font-semibold text-secondary">
            <Shield size={14} /> Unlock stage
          </button>
          <button onClick={expandReopen ? onReopenCancel : onReopenOpen} className="flex h-9 items-center gap-1.5 rounded-[9px] border border-border px-3 text-[12px] font-semibold text-foreground">
            <RotateCcw size={14} /> Reopen stage
          </button>
        </div>
      </div>

      {expandGrant && (
        <div className="mt-3 rounded-[11px] border border-[hsl(var(--secondary)/0.3)] bg-[hsl(var(--secondary)/0.06)] p-3">
          <div className="mb-1.5 text-[12px] font-semibold text-foreground">Stage</div>
          <select value={grantStage} onChange={(e) => onGrantStage(e.target.value)} className="mb-2.5 h-9 rounded-[9px] border-[1.5px] border-input bg-background px-2.5 text-[12.5px] text-foreground outline-none">
            <option value="">Next locked stage</option>
            {row.cells.filter((c) => canAi || c.kind !== "ai").map((c) => <option key={c.stage} value={c.stage}>{c.stage}{c.kind === "ai" ? " (AI)" : ""} · {c.label}</option>)}
          </select>
          {!canAi && aiStages.size > 0 && <div className="-mt-1 mb-2.5 text-[11.5px] text-muted-foreground">AI rounds are approved by the Super Admin.</div>}
          <div className="mb-1.5 text-[12px] font-semibold text-foreground">Reason <span className="text-destructive">*</span></div>
          <textarea
            value={reason}
            onChange={(e) => onReason(e.target.value)}
            placeholder="Why is this unlock justified?"
            className="min-h-[70px] w-full resize-y rounded-[10px] border-[1.5px] border-input bg-background px-3 py-2 text-[13px] text-foreground outline-none"
          />
          <div className="mt-2 flex gap-2">
            <button onClick={onGrantSubmit} disabled={!reason.trim() || grantBusy} className="flex h-9 items-center gap-1.5 rounded-[9px] bg-secondary px-4 text-[12.5px] font-semibold text-secondary-foreground disabled:opacity-50">
              {grantBusy && <Loader2 size={14} className="animate-spin" />} Unlock
            </button>
            <button onClick={onGrantCancel} className="h-9 rounded-[9px] border border-border px-3.5 text-[12.5px] font-semibold text-foreground">Cancel</button>
          </div>
        </div>
      )}

      {expandReopen && (
        <div className="mt-3 rounded-[11px] border border-border bg-background p-3">
          <div className="mb-1.5 text-[12px] font-semibold text-foreground">Reopen which stage? <span className="font-normal text-muted-foreground">(manual-graded stages only)</span></div>
          {stages.length === 0 ? (
            <div className="text-[12px] text-muted-foreground">This drive has no stages.</div>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {stages.map((s) => (
                <button key={s} onClick={() => onReopenStage(s)} disabled={reopenBusy} className="flex h-8 items-center gap-1 rounded-[8px] border border-border bg-card px-3 text-[12px] font-semibold text-foreground disabled:opacity-50">
                  {reopenBusy && <Loader2 size={12} className="animate-spin" />} {s}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
