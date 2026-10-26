/**
 * Faculty view of one assigned student (SR 41) — live readiness (weighted pillars + stage contributions)
 * with the focus areas, and links to the full Student History and the report card.
 */
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { ArrowLeft, History } from "lucide-react";
import { PageContainer, ReadinessRing, EmptyState } from "@/components/pr/kit";
import { bandColor, scoreColor } from "@/lib/readinessColors";
import { readinessService } from "@/services/placereadyService";

const FOCUS_TEXT: Record<string, string> = {
  Aptitude: "Schedule timed quantitative drills; review speed vs accuracy.",
  Technical: "Pair-program on core DS/algorithms; revisit project depth and complexity.",
  Communication: "Run a mock HR round and coach on structure and delivery.",
  Psychometric: "Discuss situational-judgement patterns and behavioural answers.",
  "Group Discussion": "Weekly moderated GD practice with structured feedback.",
  Other: "Targeted practice on the lagging module.",
};

export default function FacultyStudentDetail({ studentId, onBack }: { studentId: string; onBack: () => void }) {
  const { data, isLoading, isError } = useQuery({ queryKey: ["pr", "readiness-student", studentId], queryFn: () => readinessService.getStudent(studentId) });
  const focus = (data?.pillars ?? []).slice().sort((a, b) => a.score - b.score).slice(0, 2);

  return (
    <PageContainer className="max-w-[1000px] pb-14">
      <button onClick={onBack} className="mb-3.5 flex items-center gap-1.5 py-1 text-[13px] text-muted-foreground">
        <ArrowLeft size={15} /> Back
      </button>
      {isLoading ? (
        <div className="rounded-[14px] border border-border bg-card p-10 text-center text-[13px] text-muted-foreground">Loading readiness…</div>
      ) : isError || !data ? (
        <EmptyState title="Couldn't load this student" hint="They may be outside your assigned students, or have no assessed stages yet." />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-[18px]">
            <ReadinessRing value={data.overall} size={84} label="/100" />
            <div>
              <div className="font-serif text-[25px] font-semibold text-foreground">{data.student.name}</div>
              <div className="mt-[3px] text-[13.5px] text-muted-foreground">{[data.student.roll, data.student.branch, data.student.batch && `Batch ${data.student.batch}`].filter(Boolean).join(" · ")}</div>
              <span className="mt-2 inline-block rounded-full px-2.5 py-[3px] text-[11px] font-semibold text-white" style={{ background: bandColor(data.band) }}>{data.band}</span>
            </div>
            <Link to={`/faculty/students/${studentId}/history`} className="ml-auto inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-border bg-card px-3 text-[12.5px] font-semibold text-foreground hover:bg-accent">
              <History size={14} /> Full history &amp; export
            </Link>
          </div>

          <div className="mt-5 grid grid-cols-1 gap-[18px] lg:grid-cols-[1.4fr_1fr]">
            <div className="rounded-[var(--radius)] border border-border bg-card p-5 shadow-sm">
              <div className="text-sm font-bold text-foreground">Readiness by pillar</div>
              <div className="mt-3.5 flex flex-col gap-3">
                {data.pillars.length === 0 && <div className="text-[13px] text-muted-foreground">No assessed stages yet.</div>}
                {data.pillars.map((p) => (
                  <div key={p.label} className="grid grid-cols-[140px_1fr_36px] items-center gap-3 text-[13px]">
                    <span className="text-foreground">{p.label}</span>
                    <div className="h-2.5 overflow-hidden rounded-full bg-[hsl(var(--muted)/0.4)]"><div className="h-full rounded-full" style={{ width: `${p.score}%`, background: scoreColor(p.score) }} /></div>
                    <span className="text-right font-mono font-semibold">{p.score}</span>
                  </div>
                ))}
              </div>
            </div>
            <div className="rounded-[var(--radius)] border border-border bg-card p-5 shadow-sm">
              <div className="text-sm font-bold text-foreground">Suggested focus</div>
              <div className="mt-3 flex flex-col gap-3">
                {focus.length === 0 && <div className="text-[12.5px] text-muted-foreground">Nothing to suggest until a stage is scored.</div>}
                {focus.map((f) => (
                  <div key={f.label} className="rounded-[12px] border border-border bg-popover p-3">
                    <div className="text-[13px] font-semibold text-foreground">{f.label} · {f.score}</div>
                    <div className="mt-1 text-[12px] leading-snug text-muted-foreground">{FOCUS_TEXT[f.label] ?? FOCUS_TEXT.Other}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="mt-5 flex flex-col gap-2.5">
            <div className="text-sm font-bold text-foreground">Stage results</div>
            {data.stages.length === 0 && <div className="rounded-[12px] border border-dashed border-border bg-card p-6 text-center text-[13px] text-muted-foreground">No stage results yet.</div>}
            {data.stages.map((s, i) => (
              <div key={`${s.stage_key}-${i}`} className="flex items-center gap-3.5 rounded-[12px] border border-border bg-card px-4 py-3">
                <div className="flex-1">
                  <div className="text-[13.5px] font-semibold text-foreground">{s.stage_key} <span className="text-[11.5px] font-normal text-muted-foreground">· {s.pillar} · {s.status}</span></div>
                  {s.drive && <div className="text-[11.5px] text-muted-foreground">{s.drive}</div>}
                </div>
                <div className="font-mono text-[18px] font-bold text-foreground">{s.score ?? "—"}</div>
              </div>
            ))}
          </div>
        </>
      )}
    </PageContainer>
  );
}
