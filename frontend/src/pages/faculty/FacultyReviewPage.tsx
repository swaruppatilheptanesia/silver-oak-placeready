import { useState } from "react";
import { toast } from "sonner";
import { PageContainer } from "@/components/pr/kit";
import { MOCK_REVIEWS, type FacultyReview } from "@/mock/fixtures";
import FacultyReviewDetail from "./FacultyReviewDetail";
import { cn } from "@/lib/utils";

const typePill: Record<FacultyReview["type"], { cls: string; label: string }> = {
  subjective: { cls: "bg-[hsl(var(--secondary)/0.12)] text-secondary", label: "Subjective" },
  code: { cls: "bg-[hsl(var(--primary)/0.12)] text-primary", label: "Code" },
  voice: { cls: "bg-[hsl(var(--chart-1)/0.16)] text-[hsl(var(--chart-1))]", label: "Voice" },
};

export default function FacultyReviewPage() {
  const [reviews, setReviews] = useState(MOCK_REVIEWS);
  const [open, setOpen] = useState<FacultyReview | null>(null);

  if (open)
    return (
      <FacultyReviewDetail
        review={open}
        onBack={() => setOpen(null)}
        onSubmit={(score) => { setReviews((p) => p.map((r) => (r.id === open.id ? { ...r, status: "reviewed", score } : r))); toast.success("Review submitted"); setOpen(null); }}
        onReturn={() => { toast.success("Returned for re-attempt"); setOpen(null); }}
      />
    );

  const pending = reviews.filter((r) => r.status === "pending").length;
  const reviewed = reviews.filter((r) => r.status !== "pending").length;

  return (
    <PageContainer className="max-w-[1000px] pb-14">
      <div className="mb-5">
        <h1 className="font-serif text-[27px] font-semibold leading-tight text-foreground">Review Queue</h1>
        <p className="mt-[7px] text-sm text-muted-foreground">Subjective &amp; media answers routed to you for manual grading.</p>
      </div>

      <div className="mb-4 flex items-center gap-4">
        <span className="text-[13px] text-muted-foreground"><strong className="text-foreground">{pending}</strong> pending</span>
        <span className="text-[13px] text-muted-foreground"><strong className="text-foreground">{reviewed}</strong> reviewed</span>
      </div>

      <div className="flex flex-col gap-2.5">
        {reviews.map((r) => (
          <button key={r.id} onClick={() => setOpen(r)} className="flex items-start gap-3.5 rounded-[14px] border border-border bg-card px-[18px] py-4 text-left shadow-sm transition-colors hover:border-secondary">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2.5">
                <span className={cn("rounded-full px-2.5 py-[3px] text-[11px] font-semibold", typePill[r.type].cls)}>{typePill[r.type].label}</span>
                <span className="text-sm font-bold text-foreground">{r.student}</span>
                <span className="text-xs text-muted-foreground">· {r.assessment}</span>
              </div>
              <div className="mt-1.5 text-[12.5px] leading-snug text-muted-foreground">{r.question}</div>
            </div>
            <div className="flex flex-none flex-col items-end gap-1.5">
              <span className={cn("rounded-full px-2.5 py-[3px] text-[11px] font-semibold",
                r.status === "reviewed" ? "bg-[hsl(var(--primary)/0.12)] text-primary"
                : r.status === "returned" ? "bg-[hsl(var(--chart-3)/0.18)] text-[hsl(var(--chart-3))]"
                : "bg-[hsl(var(--secondary)/0.12)] text-secondary")}>
                {r.status === "reviewed" ? `Reviewed${r.score != null ? ` · ${r.score}/${r.maxScore}` : ""}` : r.status === "returned" ? "Returned" : "Pending"}
              </span>
              <span className="text-[11px] text-muted-foreground">{r.submitted}</span>
            </div>
          </button>
        ))}
      </div>
    </PageContainer>
  );
}
