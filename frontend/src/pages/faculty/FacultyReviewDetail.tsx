import { useState } from "react";
import { ArrowLeft, Check } from "lucide-react";
import { PageContainer } from "@/components/pr/kit";
import type { FacultyReview } from "@/mock/fixtures";
import { cn } from "@/lib/utils";

const typePill: Record<FacultyReview["type"], { cls: string; label: string }> = {
  subjective: { cls: "bg-[hsl(var(--secondary)/0.12)] text-secondary", label: "Subjective" },
  code: { cls: "bg-[hsl(var(--primary)/0.12)] text-primary", label: "Code" },
  voice: { cls: "bg-[hsl(var(--chart-1)/0.16)] text-[hsl(var(--chart-1))]", label: "Voice" },
};

export default function FacultyReviewDetail({
  review, onBack, onSubmit, onReturn,
}: {
  review: FacultyReview;
  onBack: () => void;
  onSubmit: (score: number, feedback: string) => void;
  onReturn: () => void;
}) {
  const [score, setScore] = useState<number | null>(null);
  const [feedback, setFeedback] = useState("");
  const t = typePill[review.type];

  return (
    <PageContainer className="max-w-[920px] pb-14">
      <button onClick={onBack} className="mb-3.5 flex items-center gap-1.5 py-1 text-[13px] text-muted-foreground hover:text-foreground">
        <ArrowLeft size={15} /> Back to queue
      </button>

      <div className="flex flex-wrap items-center gap-3">
        <span className={cn("rounded-full px-2.5 py-[3px] text-[11px] font-semibold", t.cls)}>{t.label}</span>
        <div className="font-serif text-[22px] font-semibold text-foreground">{review.student}</div>
      </div>
      <div className="mt-1 text-[13px] text-muted-foreground">{review.assessment} · submitted {review.submitted}</div>

      {review.status !== "pending" && (
        <div className="mt-4 flex items-center gap-2.5 rounded-[12px] border border-border bg-accent px-3.5 py-3 text-[12.5px] text-accent-foreground">
          <Check size={15} /><span>{review.status === "returned" ? "Previously returned for re-attempt" : `Previously reviewed${review.score != null ? ` · ${review.score}/${review.maxScore}` : ""}`} — you can revise your grade below.</span>
        </div>
      )}

      <div className="mt-[18px] rounded-[var(--radius)] border border-border bg-card p-5 shadow-sm">
        <div className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">Question</div>
        <div className="mt-1.5 text-[14.5px] leading-relaxed text-foreground">{review.question}</div>
        <div className="mt-[18px] text-[11px] font-bold uppercase tracking-wide text-muted-foreground">Student's answer</div>
        {review.type === "code" ? (
          <pre className="mt-2 overflow-x-auto whitespace-pre-wrap rounded-[12px] border border-border bg-popover px-4 py-3.5 font-mono text-[12.5px] leading-relaxed text-foreground">{review.answer}</pre>
        ) : (
          <div className="mt-2 rounded-[12px] border border-border bg-popover px-4 py-3.5 text-[13.5px] leading-relaxed text-foreground">{review.answer}</div>
        )}
      </div>

      <div className="mt-4 rounded-[var(--radius)] border border-border bg-card p-5 shadow-sm">
        <div className="text-[13px] font-bold text-foreground">Score out of {review.maxScore}</div>
        <div className="mt-2.5 flex flex-wrap gap-[7px]">
          {Array.from({ length: review.maxScore }, (_, i) => i + 1).map((n) => (
            <button key={n} onClick={() => setScore(n)}
              className={cn("h-[38px] w-[38px] rounded-[10px] border font-mono text-[13px] font-bold", score === n ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-foreground")}>{n}</button>
          ))}
        </div>
        <div className="mb-2 mt-[18px] text-[13px] font-bold text-foreground">Feedback to student</div>
        <textarea value={feedback} onChange={(e) => setFeedback(e.target.value)} placeholder="What was strong, what to improve…"
          className="min-h-[88px] w-full resize-y rounded-[12px] border border-input bg-background px-3 py-2.5 text-[13px] text-foreground outline-none" />
        <div className="mt-4 flex flex-wrap gap-3">
          <button onClick={() => onSubmit(score ?? 0, feedback)}
            className="h-[46px] rounded-[12px] bg-secondary px-[22px] text-sm font-bold text-secondary-foreground">Submit review</button>
          <button onClick={onReturn} className="h-[46px] rounded-[12px] border border-border px-5 text-sm font-semibold text-foreground">Return for re-attempt</button>
        </div>
      </div>
    </PageContainer>
  );
}
