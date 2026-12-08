/** Faculty → Overview (SR 41): live readiness of the faculty user's assigned students + their review queue. */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { PageContainer, EmptyState } from "@/components/pr/kit";
import { bandColor } from "@/lib/readinessColors";
import { mockService, readinessService } from "@/services/placereadyService";
import { SessionReview } from "@/pages/tpo/MockPage";
import { sessionContent } from "@/pages/tpo/MockSessionReview";
import FacultyStudentDetail from "./FacultyStudentDetail";
import { cn } from "@/lib/utils";

// SR 51: the at-risk bands are fetched directly (was: the top 100 by score, which missed them).
const AT_RISK_BANDS = ["Beginner", "Developing"] as const;

export default function FacultyOverview() {
  const [studentId, setStudentId] = useState<string | null>(null);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const overviewQ = useQuery({ queryKey: ["pr", "faculty", "overview"], queryFn: () => readinessService.getOverview() });
  const attentionQ = useQuery({
    queryKey: ["pr", "faculty", "attention"],
    queryFn: () => Promise.all(AT_RISK_BANDS.map((band) => readinessService.getStudents({ band, limit: 100 }))),
  });
  const queueQ = useQuery({ queryKey: ["pr", "faculty", "review-queue", "submitted"], queryFn: () => mockService.reviewQueue("submitted") });

  if (studentId) return <FacultyStudentDetail studentId={studentId} onBack={() => setStudentId(null)} />;
  if (sessionId) return <SessionReview sid={sessionId} onBack={() => setSessionId(null)} />;

  const o = overviewQ.data;
  const atRisk = (attentionQ.data ?? []).flatMap((r) => r.data).sort((a, b) => a.overall - b.overall);
  const atRiskTotal = (attentionQ.data ?? []).reduce((n, r) => n + (r.pagination?.total ?? r.data.length), 0);
  const pending = queueQ.data ?? [];
  const stats = [
    { label: "Assessed students", value: o?.total_assessed ?? "—", sub: "with a scored drive stage", warn: false },
    { label: "Avg readiness", value: o?.avg_overall ?? "—", sub: "across your students", warn: false },
    { label: "Needs attention", value: attentionQ.data ? atRiskTotal : "—", sub: "Developing or Beginner", warn: atRiskTotal > 0 },
    { label: "Pending reviews", value: pending.length, sub: "mock interviews to review", warn: pending.length > 0 },
  ];

  return (
    <PageContainer className="pb-14">
      <div className="mb-5">
        <h1 className="font-serif text-[27px] font-semibold leading-tight text-foreground">Overview</h1>
        <p className="mt-[7px] text-sm text-muted-foreground">Your students at a glance — readiness, who needs attention, and your review queue.</p>
      </div>

      {o?.scope_empty ? (
        <EmptyState title="No students assigned to you yet" hint="Ask the TPO admin to set your institute / course / branch in User Management." />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3.5 md:grid-cols-4">
            {stats.map((k) => (
              <div key={k.label} className="rounded-[var(--radius)] border border-border bg-card p-[18px] shadow-sm">
                <div className="text-[12.5px] text-muted-foreground">{k.label}</div>
                <div className={cn("mt-1.5 font-mono text-3xl font-bold leading-none", k.warn ? "text-secondary" : "text-primary")}>{k.value}</div>
                <div className="mt-1.5 text-[11.5px] text-muted-foreground">{k.sub}</div>
              </div>
            ))}
          </div>

          {o && o.pillar_avg.length > 0 && (
            <div className="mt-5 rounded-[var(--radius)] border border-border bg-card p-5 shadow-sm">
              <div className="text-sm font-bold text-foreground">Pillar averages</div>
              <div className="mt-3 grid grid-cols-1 gap-x-10 gap-y-2.5 md:grid-cols-2">
                {o.pillar_avg.map((p) => (
                  <div key={p.label} className="grid grid-cols-[140px_1fr_36px] items-center gap-3 text-[12.5px]">
                    <span className="text-foreground">{p.label}</span>
                    <div className="h-2.5 overflow-hidden rounded-full bg-[hsl(var(--muted)/0.4)]"><div className="h-full rounded-full bg-primary" style={{ width: `${p.avg}%` }} /></div>
                    <span className="text-right font-mono font-semibold">{p.avg}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="mt-5 grid grid-cols-1 items-start gap-[18px] lg:grid-cols-2">
            <div className="rounded-[var(--radius)] border border-border bg-card p-5 shadow-sm">
              <div className="text-sm font-bold text-foreground">Needs your attention</div>
              <p className="mb-3.5 mt-1 text-xs text-muted-foreground">Developing / Beginner students — lowest first.</p>
              <div className="flex flex-col gap-2">
                {atRisk.slice(0, 8).map((s) => (
                  <button key={s.student_id} onClick={() => setStudentId(s.student_id)} className="flex items-center gap-3 rounded-[12px] border border-border bg-popover px-3 py-2.5 text-left">
                    <div className="flex h-10 w-10 flex-none items-center justify-center rounded-full font-mono text-xs font-bold text-white" style={{ background: bandColor(s.band) }}>{s.overall}</div>
                    <div className="min-w-0 flex-1"><div className="truncate text-[13.5px] font-semibold text-foreground">{s.name}</div><div className="text-[11.5px] text-muted-foreground">{s.roll} · {s.branch}</div></div>
                    <span className="text-[11px] font-semibold text-muted-foreground">{s.band}</span>
                  </button>
                ))}
                {attentionQ.data && atRisk.length === 0 && <div className="px-0.5 py-2 text-[12.5px] text-muted-foreground">No one below Job Ready. 🎉</div>}
                {atRiskTotal > 8 && <Link to="/faculty/students" className="text-[12.5px] font-semibold text-primary">See all {atRiskTotal} →</Link>}
              </div>
            </div>

            <div className="rounded-[var(--radius)] border border-border bg-card p-5 shadow-sm">
              <div className="text-sm font-bold text-foreground">Review queue</div>
              <p className="mb-3.5 mt-1 text-xs text-muted-foreground">Mock interviews your students submitted, awaiting review.</p>
              <div className="flex flex-col gap-2">
                {pending.slice(0, 4).map((r) => (
                  <button key={r.id} onClick={() => setSessionId(r.id)} className="flex flex-col gap-1 rounded-[12px] border border-border bg-popover px-3 py-3 text-left">
                    <div className="flex items-center gap-2.5">
                      <span className="text-[13px] font-semibold text-foreground">{r.student_name}</span>
                      <span className="ml-auto text-[11px] text-muted-foreground">{r.submitted_at ? new Date(r.submitted_at).toLocaleDateString() : ""}</span>
                    </div>
                    <div className="text-xs text-muted-foreground">{r.interview_name} · {sessionContent(r)}</div>
                  </button>
                ))}
                {pending.length === 0 && <div className="px-0.5 py-2 text-[12.5px] text-muted-foreground">Queue is clear — nothing to review.</div>}
                {pending.length > 4 && <Link to="/faculty/review" className="text-[12.5px] font-semibold text-primary">See all {pending.length} →</Link>}
              </div>
            </div>
          </div>
        </>
      )}
    </PageContainer>
  );
}
