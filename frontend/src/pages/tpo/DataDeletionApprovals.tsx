import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ShieldCheck } from "lucide-react";
import { PageContainer } from "@/components/pr/kit";
import { adminService, type DeletionRow } from "@/services/placereadyService";
import { Pager, usePagination } from "@/components/pr/Pager";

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

const statusPill = (s: DeletionRow["status"]) =>
  s === "executed" ? "bg-[hsl(var(--primary)/0.12)] text-primary"
  : s === "approved" ? "bg-[hsl(var(--chart-3)/0.18)] text-[hsl(var(--chart-3))]"
  : s === "rejected" ? "bg-[hsl(var(--muted)/0.4)] text-muted-foreground"
  : "bg-[hsl(var(--secondary)/0.12)] text-secondary";
const statusLabel = (s: DeletionRow["status"]) =>
  s === "executed" ? "Executed" : s === "approved" ? "Approved" : s === "rejected" ? "Rejected" : "Requested";

export default function DataDeletionApprovals() {
  const qc = useQueryClient();
  const [tab, setTab] = useState<"pending" | "all">("pending");

  const { data: rows = [], isLoading } = useQuery({ queryKey: ["pr", "tpo-deletions"], queryFn: () => adminService.listDeletions() });
  const pg = usePagination(20, tab);
  const invalidate = () => qc.invalidateQueries({ queryKey: ["pr", "tpo-deletions"] });

  const approveMut = useMutation({
    mutationFn: (id: string) => adminService.approveDeletion(id),
    onSuccess: () => { toast.success("Approved — sent to the system administrator to execute"); invalidate(); },
    onError: (e: Error) => toast.error(e.message),
  });
  const rejectMut = useMutation({
    mutationFn: (id: string) => adminService.rejectDeletion(id),
    onSuccess: () => { toast.success("Request rejected"); invalidate(); },
    onError: (e: Error) => toast.error(e.message),
  });

  const shown = tab === "pending" ? rows.filter((r) => r.status === "requested") : rows;

  return (
    <PageContainer className="max-w-[1000px] pb-14">
      <div className="mb-[22px]">
        <h1 className="font-serif text-[27px] font-semibold leading-tight text-foreground">Data Deletion Requests</h1>
        <p className="mt-[7px] max-w-[620px] text-sm leading-relaxed text-muted-foreground">Students can request erasure of their PlaceReady data. Approve a request to send it to the system administrator for irreversible execution.</p>
      </div>

      <div className="mb-4 flex gap-[11px] rounded-[12px] border border-border bg-accent px-4 py-3.5">
        <ShieldCheck size={18} className="flex-none text-accent-foreground" />
        <span className="text-[13px] leading-relaxed text-foreground">Approval does not delete anything — the system administrator executes the erasure. Every step is audited.</span>
      </div>

      <div className="mb-4 flex gap-1 border-b border-border">
        {(["pending", "all"] as const).map((k) => (
          <button key={k} onClick={() => setTab(k)} className={`border-b-2 px-3 pb-2.5 pt-1 text-[13px] font-semibold ${tab === k ? "border-primary text-foreground" : "border-transparent text-muted-foreground"}`}>
            {k === "pending" ? `Pending${rows.filter((r) => r.status === "requested").length ? ` · ${rows.filter((r) => r.status === "requested").length}` : ""}` : "All"}
          </button>
        ))}
      </div>

      {isLoading ? (
        <div className="rounded-[14px] border border-border bg-card p-9 text-center text-[13px] text-muted-foreground">Loading requests…</div>
      ) : shown.length === 0 ? (
        <div className="rounded-[14px] border border-dashed border-border bg-card p-9 text-center text-[13px] text-muted-foreground">{tab === "pending" ? "No requests awaiting your approval." : "No deletion requests yet."}</div>
      ) : (
        <div className="flex flex-col gap-3">
          {pg.slice(shown).map((d) => (
            <div key={d.id} className="rounded-[14px] border border-border bg-card p-[18px]">
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="text-sm font-semibold text-foreground">{d.student_label ?? d.student_id}</span>
                <span className={`rounded-full px-2.5 py-[3px] text-[11px] font-semibold ${statusPill(d.status)}`}>{statusLabel(d.status)}</span>
              </div>
              <div className="mt-1.5 text-xs text-muted-foreground">Requested {relTime(d.requested_at)}</div>
              <p className="mt-1.5 text-xs italic leading-relaxed text-muted-foreground">"{d.reason}"</p>
              {d.reviewed_by_name && <div className="mt-2 text-xs text-foreground"><span className="text-muted-foreground">Reviewed by</span> {d.reviewed_by_name} · {relTime(d.reviewed_at)}</div>}
              {d.status === "requested" && (
                <div className="mt-3 flex gap-2.5">
                  <button onClick={() => approveMut.mutate(d.id)} disabled={approveMut.isPending} className="h-10 rounded-[10px] bg-primary px-[18px] text-[13px] font-semibold text-primary-foreground disabled:opacity-50">Approve</button>
                  <button onClick={() => rejectMut.mutate(d.id)} disabled={rejectMut.isPending} className="h-10 rounded-[10px] border border-border px-4 text-[13px] font-semibold text-foreground disabled:opacity-50">Reject</button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
      <Pager page={pg.page} total={shown.length} pageSize={pg.pageSize} onPage={pg.setPage} onPageSize={pg.setPageSize} noun="requests" />
    </PageContainer>
  );
}
