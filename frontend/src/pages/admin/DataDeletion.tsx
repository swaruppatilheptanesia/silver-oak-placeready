import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ChevronRight, Lock, Trash2, Check } from "lucide-react";
import { PageContainer } from "@/components/pr/kit";
import { AdminHeader, relTime } from "./AdminDashboard";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { adminService, type DeletionRow } from "@/services/placereadyService";
import { Pager, usePagination } from "@/components/pr/Pager";

const CHAIN = [
  { n: "1", label: "Student requests", note: "(mobile)", strong: false },
  { n: "2", label: "TPO Head approves", note: "", strong: false },
  { n: "3", label: "Admin executes", note: "", strong: true },
  { n: "4", label: "Audit records every step", note: "", strong: false },
];

const statusPill = (s: DeletionRow["status"]) =>
  s === "executed" ? "bg-[hsl(var(--primary)/0.12)] text-primary"
  : s === "approved" ? "bg-[hsl(var(--chart-3)/0.18)] text-[hsl(var(--chart-3))]"
  : s === "rejected" ? "bg-[hsl(var(--muted)/0.4)] text-muted-foreground"
  : "bg-[hsl(var(--secondary)/0.12)] text-secondary";
const statusLabel = (s: DeletionRow["status"]) =>
  s === "executed" ? "Executed" : s === "approved" ? "Approved · awaiting execution" : s === "rejected" ? "Rejected" : "Requested";

export default function DataDeletion() {
  const qc = useQueryClient();
  const [toExecute, setToExecute] = useState<DeletionRow | null>(null);

  const { data: rows = [], isLoading } = useQuery({ queryKey: ["pr", "admin-deletions"], queryFn: () => adminService.listDeletions() });
  const pg = usePagination(20);
  const invalidate = () => { qc.invalidateQueries({ queryKey: ["pr", "admin-deletions"] }); qc.invalidateQueries({ queryKey: ["pr", "admin-dashboard"] }); qc.invalidateQueries({ queryKey: ["pr", "admin-audit"] }); };

  const approveMut = useMutation({
    mutationFn: (id: string) => adminService.approveDeletion(id),
    onSuccess: () => { toast.success("Request approved"); invalidate(); },
    onError: (e: Error) => toast.error(e.message),
  });
  const rejectMut = useMutation({
    mutationFn: (id: string) => adminService.rejectDeletion(id),
    onSuccess: () => { toast.success("Request rejected"); invalidate(); },
    onError: (e: Error) => toast.error(e.message),
  });
  const executeMut = useMutation({
    mutationFn: (id: string) => adminService.executeDeletion(id),
    onSuccess: () => { toast.success("Deletion executed · recorded in the audit log"); setToExecute(null); invalidate(); },
    onError: (e: Error) => { toast.error(e.message); setToExecute(null); },
  });

  return (
    <PageContainer className="max-w-[1200px] pb-14">
      <AdminHeader title="Data Deletion" desc="Review and execute student data-deletion requests." />

      <div className="mb-[18px] rounded-[14px] border border-border bg-card px-5 py-[18px]">
        <div className="mb-3 text-[13px] font-bold text-foreground">The deletion chain</div>
        <div className="flex flex-wrap items-center gap-2.5 text-[12.5px] text-foreground">
          {CHAIN.map((c, i) => (
            <span key={c.n} className="flex items-center gap-2.5">
              <span className={c.strong ? "inline-flex items-center gap-1.5 rounded-full bg-foreground px-3 py-[7px] text-background" : "inline-flex items-center gap-1.5 rounded-full border border-border bg-accent px-3 py-[7px]"}>
                {c.n} · {c.label} {c.note && <span className={c.strong ? "opacity-70" : "text-muted-foreground"}>{c.note}</span>}
              </span>
              {i < CHAIN.length - 1 && <ChevronRight size={14} className="text-muted-foreground" />}
            </span>
          ))}
        </div>
        <div className="mt-3.5 flex gap-2.5 rounded-[10px] bg-popover px-3.5 py-3">
          <Lock size={15} className="flex-none text-muted-foreground" />
          <span className="text-xs leading-snug text-foreground">The admin <strong>cannot initiate</strong> a deletion — there is no "create deletion" action. Only a student can request it and a TPO Head approves before execution.</span>
        </div>
      </div>

      <div className="mb-3 text-sm font-bold text-foreground">Deletion requests</div>
      {isLoading ? (
        <div className="rounded-[14px] border border-border bg-card p-9 text-center text-[13px] text-muted-foreground">Loading requests…</div>
      ) : rows.length === 0 ? (
        <div className="rounded-[14px] border border-dashed border-border bg-card p-9 text-center text-[13px] text-muted-foreground">No deletion requests. Requests appear here after a student submits one from the app.</div>
      ) : (
        <div className="flex flex-col gap-3">
          {pg.slice(rows).map((d) => (
            <div key={d.id} className="rounded-[14px] border border-border bg-card p-[18px]">
              <div className="flex flex-wrap items-start justify-between gap-3.5">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span className="text-sm font-semibold text-foreground">{d.student_label ?? d.student_id}</span>
                    <span className={`rounded-full px-2.5 py-[3px] text-[11px] font-semibold ${statusPill(d.status)}`}>{statusLabel(d.status)}</span>
                  </div>
                  <div className="mt-1.5 text-xs text-muted-foreground">Requested {relTime(d.requested_at)}</div>
                  {d.reviewed_by_name && <div className="mt-2 text-xs leading-snug text-foreground"><span className="text-muted-foreground">Reviewed by</span> {d.reviewed_by_name} · {relTime(d.reviewed_at)}</div>}
                  <p className="mt-1.5 text-xs italic leading-relaxed text-muted-foreground">"{d.reason}"</p>
                </div>
              </div>

              {d.status === "requested" && (
                <div className="mt-3 flex gap-2.5">
                  <button onClick={() => approveMut.mutate(d.id)} disabled={approveMut.isPending} className="h-10 rounded-[10px] bg-primary px-[18px] text-[13px] font-semibold text-primary-foreground disabled:opacity-50">Approve</button>
                  <button onClick={() => rejectMut.mutate(d.id)} disabled={rejectMut.isPending} className="h-10 rounded-[10px] border border-border px-4 text-[13px] font-semibold text-foreground disabled:opacity-50">Reject</button>
                </div>
              )}
              {d.status === "approved" && (
                <button onClick={() => setToExecute(d)} className="mt-3 flex h-10 items-center gap-2 rounded-[10px] border border-destructive px-[18px] text-[13px] font-semibold text-destructive">
                  <Trash2 size={15} /> Execute deletion
                </button>
              )}
              {d.status === "executed" && (
                <div className="mt-3 flex items-center gap-2.5 text-[12.5px] font-semibold text-primary"><Check size={15} /> Erased · recorded in the audit log</div>
              )}
            </div>
          ))}
        </div>
      )}
      <Pager page={pg.page} total={rows.length} pageSize={pg.pageSize} onPage={pg.setPage} onPageSize={pg.setPageSize} noun="requests" />

      <ConfirmDialog
        open={!!toExecute}
        onOpenChange={(o) => !o && setToExecute(null)}
        title="Execute irreversible erasure?"
        description={`This permanently deletes ${toExecute?.student_label ?? "this student"}'s PlaceReady data (attempts, recordings, readiness, registrations) and writes a privileged audit entry. This cannot be undone.`}
        confirmLabel="Execute deletion"
        destructive
        loading={executeMut.isPending}
        onConfirm={() => toExecute && executeMut.mutate(toExecute.id)}
      />
    </PageContainer>
  );
}
