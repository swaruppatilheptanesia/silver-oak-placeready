import { useMemo, useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { BadgeCheck, Download, Loader2, Search, Undo2 } from "lucide-react";
import { PageContainer, EmptyState } from "@/components/pr/kit";
import { Pager, useDebouncedValue, usePagination } from "@/components/pr/Pager";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { aiApprovalService,
  AI_STAGE_STATUS_LABEL, type AiApprovalKey, type AiApprovalRow } from "@/services/placereadyService";
import { relTime } from "./AdminDashboard";
import { cn } from "@/lib/utils";

type Status = "pending" | "approved";
const keyOf = (r: AiApprovalKey) => `${r.drive_id}::${r.student_id}::${r.stage_key}`;
const toKey = (r: AiApprovalRow): AiApprovalKey => ({ drive_id: r.drive_id, student_id: r.student_id, stage_key: r.stage_key });

/**
 * SR 48 — AI Round Approvals (Super Admin only). Students who cleared every gate before their next AI round,
 * across drives; approving opens that AI round for them (a stage unlock), undo withdraws it at any time.
 */
export default function AiApprovals() {
  const qc = useQueryClient();
  const [status, setStatus] = useState<Status>("pending");
  const [driveId, setDriveId] = useState("");
  const [search, setSearch] = useState("");
  const debounced = useDebouncedValue(search.trim());
  const { page, setPage, pageSize, setPageSize } = usePagination(20, [status, driveId, debounced]);
  const [selected, setSelected] = useState<Map<string, AiApprovalKey>>(new Map());
  const [approveTarget, setApproveTarget] = useState<AiApprovalKey[] | null>(null);
  const [note, setNote] = useState("");
  const [undoTarget, setUndoTarget] = useState<AiApprovalRow | null>(null);
  const [exporting, setExporting] = useState(false);

  const filters = { status, drive_id: driveId || undefined, search: debounced || undefined };
  const q = useQuery({
    queryKey: ["pr", "ai-approvals", { ...filters, page, pageSize }],
    queryFn: () => aiApprovalService.list({ ...filters, page, limit: pageSize }),
    placeholderData: keepPreviousData,
  });
  const rows = useMemo(() => q.data?.data ?? [], [q.data]);
  const counts = q.data?.counts ?? { pending: 0, approved: 0 };
  const drives = q.data?.drives ?? [];
  const scopeLabel = drives.find((d) => d.id === driveId)?.name ?? "All drives";

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ["pr", "ai-approvals"] });
    qc.invalidateQueries({ queryKey: ["pr", "drive-matrix"] });
  };
  const approveMut = useMutation({
    mutationFn: (v: { items: AiApprovalKey[]; reason?: string }) => aiApprovalService.approve(v.items, v.reason),
    onSuccess: (r) => {
      toast.success(r.approved ? `Approved ${r.approved} student${r.approved === 1 ? "" : "s"} — their AI round is open` : "Nothing to approve");
      setApproveTarget(null);
      setNote("");
      setSelected(new Map());
      invalidate();
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const undoMut = useMutation({
    mutationFn: (r: AiApprovalRow) => aiApprovalService.revoke(toKey(r)),
    onSuccess: () => {
      toast.success("Approval withdrawn — the AI round is locked again for this student");
      setUndoTarget(null);
      invalidate();
    },
    onError: (e: Error) => {
      toast.error(e.message);
      setUndoTarget(null);
    },
  });

  const pageKeys = rows.map(keyOf);
  const allOnPage = status === "pending" && rows.length > 0 && pageKeys.every((k) => selected.has(k));
  const toggle = (r: AiApprovalRow) =>
    setSelected((prev) => {
      const n = new Map(prev);
      const k = keyOf(r);
      if (n.has(k)) n.delete(k);
      else n.set(k, toKey(r));
      return n;
    });
  const togglePage = () =>
    setSelected((prev) => {
      const n = new Map(prev);
      if (allOnPage) pageKeys.forEach((k) => n.delete(k));
      else rows.forEach((r) => n.set(keyOf(r), toKey(r)));
      return n;
    });

  const switchStatus = (s: Status) => {
    setStatus(s);
    setSelected(new Map());
  };

  const download = async () => {
    setExporting(true);
    try {
      const all: AiApprovalRow[] = [];
      for (let p = 1; ; p++) {
        const res = await aiApprovalService.list({ ...filters, page: p, limit: 100 });
        all.push(...res.data);
        if (!res.pagination.has_next) break;
      }
      const { downloadAiApprovals } = await import("@/lib/aiApprovalsExport");
      toast.success(`Downloaded ${await downloadAiApprovals(all, status, scopeLabel)}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Export failed");
    } finally {
      setExporting(false);
    }
  };

  const selectCls = "h-10 rounded-[11px] border-[1.5px] border-input bg-card px-3 text-[13px] text-foreground outline-none";

  return (
    <PageContainer className="max-w-[1200px] pb-14">
      <div className="mb-[22px] flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="font-serif text-[27px] font-semibold leading-tight text-foreground">AI Round Approvals</h1>
          <p className="mt-[7px] max-w-[640px] text-sm leading-relaxed text-muted-foreground">
            Students who cleared every gate before their next AI round, across all running drives. Approving opens that AI
            round in the student's app; you can undo an approval at any time.
          </p>
        </div>
        <button
          onClick={download}
          disabled={exporting || !(status === "pending" ? counts.pending : counts.approved)}
          className="inline-flex h-10 items-center gap-2 rounded-[11px] border border-border bg-card px-4 text-[13px] font-semibold text-foreground disabled:opacity-50"
        >
          {exporting ? <Loader2 size={15} className="animate-spin" /> : <Download size={15} />} Download Excel
        </button>
      </div>

      <div className="mb-4 inline-flex rounded-[11px] border border-border bg-card p-1">
        {(
          [
            ["pending", "Awaiting approval", counts.pending],
            ["approved", "Approved", counts.approved],
          ] as const
        ).map(([k, l, n]) => (
          <button
            key={k}
            onClick={() => switchStatus(k)}
            className={cn(
              "h-8 rounded-[8px] px-4 text-[12.5px] font-semibold",
              status === k ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {l} · {n}
          </button>
        ))}
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-2.5">
        <div className="relative min-w-[220px] max-w-[340px] flex-1">
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name or enrollment"
            className="h-10 w-full rounded-[11px] border-[1.5px] border-input bg-card pl-[38px] pr-3 text-[13px] text-foreground outline-none"
          />
        </div>
        <select aria-label="Filter by drive" value={driveId} onChange={(e) => { setDriveId(e.target.value); setSelected(new Map()); }} className={selectCls}>
          <option value="">All drives</option>
          {drives.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name} · {d.company}
            </option>
          ))}
        </select>
        {status === "pending" && (
          <button
            onClick={() => setApproveTarget([...selected.values()])}
            disabled={selected.size === 0}
            className="ml-auto inline-flex h-10 items-center gap-2 rounded-[11px] bg-primary px-4 text-[13px] font-semibold text-primary-foreground disabled:opacity-50"
          >
            <BadgeCheck size={15} /> Approve selected{selected.size ? ` (${selected.size})` : ""}
          </button>
        )}
      </div>

      {q.isLoading ? (
        <div className="rounded-[14px] border border-border bg-card p-9 text-center text-[13px] text-muted-foreground">Loading…</div>
      ) : q.isError ? (
        <div className="rounded-[14px] border border-destructive/30 bg-destructive/5 p-6 text-center text-[13px] text-destructive">
          {q.error instanceof Error ? q.error.message : "Unable to load approvals."}
        </div>
      ) : rows.length === 0 ? (
        <EmptyState
          title={status === "pending" ? "No one is waiting for an AI round" : "No approvals yet"}
          hint={status === "pending" ? "Students appear here once they clear the gates before an AI round." : "Approved AI rounds are listed here, with undo."}
        />
      ) : (
        <div className="overflow-x-auto rounded-[14px] border border-border bg-card">
          <table className="w-full text-[12.5px]">
            <thead>
              <tr className="border-b border-border text-left text-[10.5px] uppercase tracking-wide text-muted-foreground">
                {status === "pending" && (
                  <th className="w-10 py-2.5 pl-4">
                    <input type="checkbox" aria-label="Select all on this page" checked={allOnPage} onChange={togglePage} className="h-4 w-4 accent-[hsl(var(--primary))]" />
                  </th>
                )}
                <th className="py-2.5 pl-4">Student</th>
                <th className="py-2.5">Drive</th>
                <th className="py-2.5">AI round</th>
                <th className="py-2.5">Earlier stages</th>
                {status === "pending" ? <th className="py-2.5">Registered</th> : <th className="py-2.5">Approved</th>}
                <th className="py-2.5 pr-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const k = keyOf(r);
                return (
                  <tr key={k} className="border-b border-border/60 last:border-b-0">
                    {status === "pending" && (
                      <td className="py-2.5 pl-4">
                        <input type="checkbox" aria-label={`Select ${r.name}`} checked={selected.has(k)} onChange={() => toggle(r)} className="h-4 w-4 accent-[hsl(var(--primary))]" />
                      </td>
                    )}
                    <td className="py-2.5 pl-4">
                      <div className="font-semibold text-foreground">{r.name}</div>
                      <div className="font-mono text-[11px] text-muted-foreground">
                        {r.enrollment}
                        {r.branch ? ` · ${r.branch}` : ""}
                      </div>
                    </td>
                    <td className="py-2.5">
                      <div className="text-foreground">{r.drive_name}</div>
                      <div className="text-[11px] text-muted-foreground">{r.company}</div>
                    </td>
                    <td className="py-2.5 font-semibold text-foreground">{r.stage_key}</td>
                    <td className="py-2.5 text-muted-foreground">
                      {r.total_before ? `${r.cleared_before} / ${r.total_before} cleared` : "First stage"}
                      {r.last_gate && (
                        <div className="text-[11px]">
                          Gate {r.last_gate.key}
                          {r.last_gate.score != null ? ` · ${r.last_gate.score}%` : ""}
                        </div>
                      )}
                    </td>
                    {status === "pending" ? (
                      <td className="py-2.5 text-muted-foreground">{relTime(r.registered_at)}</td>
                    ) : (
                      <td className="py-2.5 text-muted-foreground">
                        {r.approved_by ?? "—"} · {relTime(r.approved_at)}
                        <div className="text-[11px]">{AI_STAGE_STATUS_LABEL[r.stage_status ?? ""] ?? r.stage_status}</div>
                      </td>
                    )}
                    <td className="py-2.5 pr-4 text-right">
                      {status === "pending" ? (
                        <button
                          onClick={() => setApproveTarget([toKey(r)])}
                          className="h-8 rounded-[9px] bg-primary px-3 text-[12px] font-semibold text-primary-foreground"
                        >
                          Approve
                        </button>
                      ) : (
                        <button
                          onClick={() => setUndoTarget(r)}
                          className="inline-flex h-8 items-center gap-1.5 rounded-[9px] border border-border px-3 text-[12px] font-semibold text-destructive"
                        >
                          <Undo2 size={13} /> Undo
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <Pager
        page={page}
        total={q.data?.pagination.total ?? 0}
        pageSize={pageSize}
        onPage={setPage}
        onPageSize={setPageSize}
        noun="students"
      />

      {/* Approve one / selected — with an optional note (stored as the unlock reason in the audit log) */}
      <Dialog
        open={!!approveTarget}
        onOpenChange={(o) => {
          if (!o) {
            setApproveTarget(null);
            setNote("");
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {approveTarget && approveTarget.length > 1 ? `Approve the AI round for ${approveTarget.length} students?` : "Approve this AI round?"}
            </DialogTitle>
            <DialogDescription>The AI round opens in the student's app straight away and they get a notification.</DialogDescription>
          </DialogHeader>
          <Textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={300} placeholder="Note for the audit log (optional)" aria-label="Approval note" />
          <DialogFooter>
            <Button variant="outline" onClick={() => { setApproveTarget(null); setNote(""); }}>
              Cancel
            </Button>
            <Button
              disabled={approveMut.isPending}
              onClick={() => approveTarget && approveMut.mutate({ items: approveTarget, reason: note.trim() || undefined })}
            >
              {approveMut.isPending ? "Approving…" : "Approve"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={!!undoTarget}
        onOpenChange={(o) => !o && setUndoTarget(null)}
        title={`Undo ${undoTarget?.name}'s ${undoTarget?.stage_key} approval?`}
        description={
          undoTarget?.stage_status && undoTarget.stage_status !== "notStarted"
            ? "The student has already started this round — their result stays, but the stage locks again."
            : "The AI round locks again in the student's app and they are told it's on hold."
        }
        confirmLabel="Undo approval"
        loading={undoMut.isPending}
        onConfirm={() => undoTarget && undoMut.mutate(undoTarget)}
      />
    </PageContainer>
  );
}
