/**
 * SR 37 — on-demand AI summaries for the report scope. Shows cache coverage (fresh / stale / missing),
 * starts a generation job and polls its progress; on finish the report query is refreshed so the
 * AI SWOT appears on cards, the workbook and the PDF.
 */
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Sparkles } from "lucide-react";
import { reportsService, type AiSummaryJob, type EmployabilityReportParams } from "@/services/placereadyService";

type Scope = Omit<EmployabilityReportParams, "purpose">;

export function AiSummaryPanel({ scope, studentIds, compact = false }: { scope: Scope; studentIds?: string[]; compact?: boolean }) {
  const qc = useQueryClient();
  const [job, setJob] = useState<AiSummaryJob | null>(null);
  const statusQ = useQuery({
    queryKey: ["pr", "reports", "ai-status", scope],
    queryFn: () => reportsService.aiSummaryStatus(scope),
    enabled: !compact,
    staleTime: 30_000,
  });

  useEffect(() => {
    if (!job || job.status !== "running") return;
    const t = setInterval(async () => {
      try {
        const next = await reportsService.aiSummaryJob(job.id);
        setJob(next);
        if (next.status !== "running") {
          qc.invalidateQueries({ queryKey: ["pr", "reports"] });
          if (next.failed && next.failed === next.total) toast.error(`AI summaries failed: ${next.error ?? "unknown error"}`);
          else toast.success(`AI summaries ready${next.failed ? ` (${next.failed} failed)` : ""}`);
        }
      } catch {
        clearInterval(t);
      }
    }, 2000);
    return () => clearInterval(t);
  }, [job, qc]);

  const start = async (force = false) => {
    try {
      const j = await reportsService.startAiSummaries({ ...scope, student_ids: studentIds, force });
      if (j.total === 0) {
        toast.success("AI summaries are already up to date");
        qc.invalidateQueries({ queryKey: ["pr", "reports"] });
        return;
      }
      setJob(j);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't start AI summaries");
    }
  };

  const running = job?.status === "running";
  const s = statusQ.data;

  if (compact) {
    return (
      <button
        onClick={() => start(true)}
        disabled={running}
        className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-border bg-card px-3 text-[12.5px] font-semibold text-foreground hover:bg-accent disabled:opacity-50"
      >
        {running ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} className="text-primary" />}
        {running ? "Writing AI summary…" : "Generate AI summary"}
      </button>
    );
  }

  return (
    <div className="rounded-[var(--radius)] border border-border bg-card p-[22px] shadow-sm">
      <div className="flex items-center gap-2 text-sm font-bold text-foreground"><Sparkles size={16} className="text-primary" /> AI summaries</div>
      <p className="mt-2 text-[12px] leading-snug text-muted-foreground">
        An AI-written cohort summary plus a SWOT and verdict for every student, from their scores, interview rubrics and skill results. Generated on demand and reused until the student's data changes.
      </p>
      {s && (
        <div className="mt-3 grid grid-cols-3 gap-2 text-center">
          {[
            ["Up to date", s.fresh],
            ["Outdated", s.stale],
            ["Missing", s.missing],
          ].map(([l, v]) => (
            <div key={l} className="rounded-[10px] border border-border bg-popover p-2">
              <div className="font-mono text-lg font-bold text-foreground">{v}</div>
              <div className="text-[10.5px] font-semibold uppercase tracking-wide text-muted-foreground">{l}</div>
            </div>
          ))}
        </div>
      )}
      {running && job && (
        <div className="mt-3">
          <div className="h-2 overflow-hidden rounded-full bg-muted/40">
            <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${job.total ? (job.done / job.total) * 100 : 0}%` }} />
          </div>
          <div className="mt-1 text-[11.5px] text-muted-foreground">Writing {job.done} of {job.total}…</div>
        </div>
      )}
      <div className="mt-3 flex gap-2">
        <button
          onClick={() => start(false)}
          disabled={running || !s || s.students === 0}
          className="flex h-[40px] flex-1 items-center justify-center gap-2 rounded-[11px] bg-primary text-[13px] font-semibold text-primary-foreground disabled:opacity-50"
        >
          {running ? <Loader2 size={15} className="animate-spin" /> : <Sparkles size={15} />}
          {running ? "Generating…" : s && s.missing + s.stale === 0 && s.drive === "fresh" ? "All up to date" : `Generate${s ? ` (${s.missing + s.stale + (s.drive === "fresh" ? 0 : 1)})` : ""}`}
        </button>
        <button
          onClick={() => start(true)}
          disabled={running || !s || s.students === 0}
          title="Rewrite every summary in this scope"
          className="h-[40px] rounded-[11px] border border-border px-3 text-[12.5px] font-semibold text-foreground hover:bg-accent disabled:opacity-50"
        >
          Regenerate all
        </button>
      </div>
    </div>
  );
}
