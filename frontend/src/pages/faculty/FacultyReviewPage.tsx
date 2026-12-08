/** Faculty → Review Queue (SR 41): live mock-interview sessions of the faculty user's students. */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { PageContainer, EmptyState } from "@/components/pr/kit";
import { mockService } from "@/services/placereadyService";
import { SessionReview } from "@/pages/tpo/MockPage";
import { sessionContent } from "@/pages/tpo/MockSessionReview";
import { cn } from "@/lib/utils";
import { Pager, usePagination } from "@/components/pr/Pager";

type Filter = "submitted" | "reviewed" | "all";

export default function FacultyReviewPage() {
  const [filter, setFilter] = useState<Filter>("submitted");
  const [open, setOpen] = useState<string | null>(null);
  const q = useQuery({ queryKey: ["pr", "faculty", "review-queue", filter], queryFn: () => mockService.reviewQueue(filter) });
  const pg = usePagination(20, filter);

  if (open) return <SessionReview sid={open} onBack={() => { setOpen(null); q.refetch(); }} />;
  const rows = q.data ?? [];

  return (
    <PageContainer className="max-w-[1000px] pb-14">
      <div className="mb-5">
        <h1 className="font-serif text-[27px] font-semibold leading-tight text-foreground">Review Queue</h1>
        <p className="mt-[7px] text-sm text-muted-foreground">Mock interview recordings from your students — watch each video question by question and score it on the rubric.</p>
      </div>

      <div className="mb-4 inline-flex rounded-[11px] border border-border bg-card p-1">
        {(
          [
            ["submitted", "Pending"],
            ["reviewed", "Reviewed"],
            ["all", "All"],
          ] as [Filter, string][]
        ).map(([k, l]) => (
          <button key={k} onClick={() => setFilter(k)} className={cn("h-8 rounded-[8px] px-4 text-[12.5px] font-semibold", filter === k ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground")}>
            {l}
          </button>
        ))}
      </div>

      {q.isLoading ? (
        <div className="text-[13px] text-muted-foreground">Loading…</div>
      ) : rows.length === 0 ? (
        <EmptyState title={filter === "submitted" ? "Queue is clear" : "Nothing here yet"} hint="Sessions appear when your students submit a mock interview." />
      ) : (
        <div className="flex flex-col gap-2.5">
          {pg.slice(rows).map((r) => (
            <button key={r.id} onClick={() => setOpen(r.id)} className="flex items-center gap-4 rounded-[12px] border border-border bg-card px-4 py-3.5 text-left shadow-sm hover:bg-accent">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[13.5px] font-semibold text-foreground">{r.student_name}</span>
                  <span className="font-mono text-[11px] text-muted-foreground">{r.student_roll}</span>
                  {r.practice && <span className="rounded-full bg-accent px-2 py-0.5 text-[10.5px] font-semibold text-accent-foreground">Practice</span>}
                </div>
                <div className="mt-0.5 text-[12px] text-muted-foreground">{r.interview_name} · {sessionContent(r)}{r.branch ? ` · ${r.branch}` : ""}</div>
              </div>
              <div className="text-right text-[12px]">
                {r.status === "reviewed" ? (
                  <>
                    <div className="font-mono text-[16px] font-bold text-foreground">{r.overall_score ?? "—"}</div>
                    <div className="text-muted-foreground">{r.reviewed_by_name ? `by ${r.reviewed_by_name}` : "reviewed"}</div>
                  </>
                ) : (
                  <div className="text-muted-foreground">submitted {r.submitted_at ? new Date(r.submitted_at).toLocaleDateString() : ""}</div>
                )}
              </div>
            </button>
          ))}
        </div>
      )}
      <Pager page={pg.page} total={rows.length} pageSize={pg.pageSize} onPage={pg.setPage} onPageSize={pg.setPageSize} noun="sessions" />
    </PageContainer>
  );
}
