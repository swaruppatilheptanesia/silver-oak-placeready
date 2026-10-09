import { useState } from "react";
import { toast } from "sonner";
import { PageContainer } from "@/components/pr/kit";
import { facultyRoster, avgReadiness, bandOf, MOCK_REVIEWS, type MockStudent, type FacultyReview } from "@/mock/fixtures";
import FacultyStudentDetail from "./FacultyStudentDetail";
import FacultyReviewDetail from "./FacultyReviewDetail";
import { cn } from "@/lib/utils";

function statusPill(status: string) {
  const s = status.toLowerCase();
  if (s.includes("track")) return "bg-[hsl(var(--primary)/0.12)] text-primary";
  if (s.includes("risk")) return "bg-[hsl(var(--secondary)/0.12)] text-secondary";
  return "bg-[hsl(var(--chart-3)/0.18)] text-[hsl(var(--chart-3))]";
}
const typePill: Record<FacultyReview["type"], { cls: string; label: string }> = {
  subjective: { cls: "bg-[hsl(var(--secondary)/0.12)] text-secondary", label: "Subjective" },
  code: { cls: "bg-[hsl(var(--primary)/0.12)] text-primary", label: "Code" },
  voice: { cls: "bg-[hsl(var(--chart-1)/0.16)] text-[hsl(var(--chart-1))]", label: "Voice" },
};

export default function FacultyOverview() {
  const roster = facultyRoster();
  const [student, setStudent] = useState<MockStudent | null>(null);
  const [reviews, setReviews] = useState(MOCK_REVIEWS);
  const [review, setReview] = useState<FacultyReview | null>(null);

  if (student) return <FacultyStudentDetail student={student} onBack={() => setStudent(null)} />;
  if (review)
    return (
      <FacultyReviewDetail
        review={review}
        onBack={() => setReview(null)}
        onSubmit={() => { setReviews((p) => p.map((r) => (r.id === review.id ? { ...r, status: "reviewed" } : r))); toast.success("Review submitted"); setReview(null); }}
        onReturn={() => { toast.success("Returned for re-attempt"); setReview(null); }}
      />
    );

  const band = bandOf(roster);
  const pending = reviews.filter((r) => r.status === "pending");
  const attention = roster.filter((s) => s.status !== "On track").sort((a, b) => a.readiness - b.readiness);

  const stats = [
    { label: "Mentees", value: roster.length, sub: "CSE · your department", warn: false },
    { label: "Avg readiness", value: avgReadiness(roster), sub: "department average", warn: false },
    { label: "Needs attention", value: band.needsWork + band.atRisk, sub: `${band.atRisk} at risk · ${band.needsWork} developing`, warn: band.needsWork + band.atRisk > 0 },
    { label: "Pending reviews", value: pending.length, sub: "awaiting your grading", warn: pending.length > 0 },
  ];

  return (
    <PageContainer className="pb-14">
      <div className="mb-5">
        <h1 className="font-serif text-[27px] font-semibold leading-tight text-foreground">Overview</h1>
        <p className="mt-[7px] text-sm text-muted-foreground">Your department at a glance — readiness, mentees needing attention, and your review queue.</p>
      </div>

      <div className="grid grid-cols-2 gap-3.5 md:grid-cols-4">
        {stats.map((k) => (
          <div key={k.label} className="rounded-[var(--radius)] border border-border bg-card p-[18px] shadow-sm">
            <div className="text-[12.5px] text-muted-foreground">{k.label}</div>
            <div className={cn("mt-1.5 font-mono text-3xl font-bold leading-none", k.warn ? "text-secondary" : "text-primary")}>{k.value}</div>
            <div className="mt-1.5 text-[11.5px] text-muted-foreground">{k.sub}</div>
          </div>
        ))}
      </div>

      <div className="mt-5 grid grid-cols-1 items-start gap-[18px] lg:grid-cols-2">
        <div className="rounded-[var(--radius)] border border-border bg-card p-5 shadow-sm">
          <div className="text-sm font-bold text-foreground">Needs your attention</div>
          <p className="mb-3.5 mt-1 text-xs text-muted-foreground">Mentees below the on-track threshold — lowest first.</p>
          <div className="flex flex-col gap-2">
            {attention.map((s) => (
              <button key={s.id} onClick={() => setStudent(s)} className="flex items-center gap-3 rounded-[12px] border border-border bg-popover px-3 py-2.5 text-left">
                <div className="relative h-10 w-10 flex-none">
                  <div className="absolute inset-0 rounded-full" style={{ background: `conic-gradient(hsl(var(--primary)) ${s.readiness * 3.6}deg, hsl(var(--muted)/0.4) 0deg)` }} />
                  <div className="absolute inset-[5px] flex items-center justify-center rounded-full bg-card font-mono text-xs font-bold text-foreground">{s.readiness}</div>
                </div>
                <div className="min-w-0 flex-1"><div className="text-[13.5px] font-semibold text-foreground">{s.name}</div><div className="text-[11.5px] text-muted-foreground">{s.roll}</div></div>
                <span className={cn("rounded-full px-2.5 py-[3px] text-[11px] font-semibold", statusPill(s.status))}>{s.status}</span>
              </button>
            ))}
            {attention.length === 0 && <div className="px-0.5 py-2 text-[12.5px] text-muted-foreground">Every mentee is on track. 🎉</div>}
          </div>
        </div>

        <div className="rounded-[var(--radius)] border border-border bg-card p-5 shadow-sm">
          <div className="text-sm font-bold text-foreground">Review queue</div>
          <p className="mb-3.5 mt-1 text-xs text-muted-foreground">Latest subjective &amp; media answers awaiting your grading.</p>
          <div className="flex flex-col gap-2">
            {pending.slice(0, 3).map((r) => (
              <button key={r.id} onClick={() => setReview(r)} className="flex flex-col gap-1.5 rounded-[12px] border border-border bg-popover px-3 py-3 text-left">
                <div className="flex items-center gap-2.5">
                  <span className={cn("rounded-full px-2.5 py-[3px] text-[11px] font-semibold", typePill[r.type].cls)}>{typePill[r.type].label}</span>
                  <span className="text-[13px] font-semibold text-foreground">{r.student}</span>
                  <span className="ml-auto text-[11px] text-muted-foreground">{r.submitted}</span>
                </div>
                <div className="text-xs leading-snug text-muted-foreground">{r.assessment}</div>
              </button>
            ))}
            {pending.length === 0 && <div className="px-0.5 py-2 text-[12.5px] text-muted-foreground">Queue is clear — nothing to review.</div>}
          </div>
        </div>
      </div>
    </PageContainer>
  );
}
