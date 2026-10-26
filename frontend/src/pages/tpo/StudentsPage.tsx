import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Search, ArrowLeft, History } from "lucide-react";
import { PageContainer, ReadinessRing, Chip, EmptyState } from "@/components/pr/kit";
import { readinessService, type ReadinessStudentRow } from "@/services/placereadyService";
import { IcbCascade, type IcbSelection } from "@/components/shared/IcbCascade";
import { scoreColor } from "@/lib/readinessColors";

const BANDS = ["Highly Recommended", "Placement Ready", "Job Ready", "Developing", "Beginner"];

function bandTone(band: string): "primary" | "secondary" | "muted" {
  if (band === "Highly Recommended" || band === "Placement Ready") return "primary";
  if (band === "Developing" || band === "Beginner") return "secondary";
  return "muted";
}

const selectCls =
  "h-[38px] min-w-[150px] rounded-[10px] border-[1.5px] border-input bg-card px-2.5 text-[12.5px] text-foreground outline-none";

/* ---------------- Student readiness detail ---------------- */

function StudentDetail({ studentId, onBack }: { studentId: string; onBack: () => void }) {
  const { data, isLoading, isError } = useQuery({
    queryKey: ["pr", "readiness-student", studentId],
    queryFn: () => readinessService.getStudent(studentId),
  });

  return (
    <PageContainer className="max-w-[1080px] pb-12">
      <button onClick={onBack} className="mb-3.5 flex items-center gap-1.5 py-1 text-[13px] text-muted-foreground">
        <ArrowLeft size={15} /> Back
      </button>

      {isLoading ? (
        <div className="rounded-[14px] border border-border bg-card p-10 text-center text-[13px] text-muted-foreground">Loading readiness…</div>
      ) : isError || !data ? (
        <EmptyState title="Couldn't load this student" hint="They may have no assessed stages yet." />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-[18px]">
            <ReadinessRing value={data.overall} size={84} label="/100" />
            <div>
              <div className="font-serif text-[25px] font-semibold text-foreground">{data.student.name}</div>
              <div className="mt-[3px] text-[13.5px] text-muted-foreground">
                {[data.student.institute, data.student.course, data.student.branch, data.student.batch && `Batch ${data.student.batch}`].filter(Boolean).join(" · ")}
              </div>
              <div className="mt-[9px] flex items-center gap-2.5">
                <Chip tone={bandTone(data.band)}>{data.band}</Chip>
                {data.student.roll && <span className="font-mono text-xs text-muted-foreground">{data.student.roll}</span>}
                {data.student.cgpa != null && <span className="text-xs text-muted-foreground">CGPA {data.student.cgpa}</span>}
              </div>
              <div className="mt-2 text-[11px] text-muted-foreground">{data.stages_total} stage(s) across {data.drives_total} drive(s)</div>
            </div>
            <Link
              to={`/students/${studentId}/history`}
              className="ml-auto inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-border bg-card px-3 text-[12.5px] font-semibold text-foreground hover:bg-accent"
            >
              <History size={14} /> Full history &amp; export
            </Link>
          </div>

          {/* Weighted pillars */}
          <div className="mt-[22px] rounded-[var(--radius)] border border-border bg-card p-[22px] shadow-sm">
            <div className="text-sm font-bold text-foreground">Weighted readiness model</div>
            <p className="mb-[18px] mt-[5px] text-[12.5px] text-muted-foreground">Each pillar is the average of the student's stage scores in that area; the overall score weights them.</p>
            {data.pillars.length === 0 ? (
              <div className="text-[13px] text-muted-foreground">No assessed stages yet.</div>
            ) : (
              <div className="flex flex-col gap-[15px]">
                {data.pillars.map((p) => (
                  <div key={p.label} className="flex items-center gap-3.5">
                    <span className="w-[150px] flex-none text-[13px] text-foreground">{p.label}<span className="ml-1 text-[11px] text-muted-foreground">·w{p.weight}</span></span>
                    <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-[hsl(var(--muted)/0.4)]">
                      <div className="h-full" style={{ width: `${p.score}%`, background: scoreColor(p.score) }} />
                    </div>
                    <span className="w-[38px] text-right font-mono text-[13px] font-semibold text-foreground">{p.score}</span>
                    <span className="w-[52px] text-right text-[11px] text-muted-foreground">{p.count} stage{p.count === 1 ? "" : "s"}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Stage contributions */}
          <div className="mt-[18px] flex flex-col gap-2.5">
            <div className="text-sm font-bold text-foreground">Stage contributions</div>
            {data.stages.length === 0 ? (
              <div className="rounded-[12px] border border-dashed border-border bg-card p-6 text-center text-[13px] text-muted-foreground">No stage results yet.</div>
            ) : (
              data.stages.map((s, i) => (
                <div key={`${s.stage_key}-${i}`} className="flex items-center gap-3.5 rounded-[12px] border border-border bg-card px-4 py-3.5">
                  <div className="flex-1">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="text-[13.5px] font-semibold text-foreground">{s.stage_key}</span>
                      <Chip tone="outline">{s.pillar}</Chip>
                      <span className="text-[11.5px] text-muted-foreground">{s.status}</span>
                    </div>
                    {s.drive && <div className="mt-[3px] text-[11.5px] text-muted-foreground">{s.drive}</div>}
                  </div>
                  <div className="font-mono text-[18px] font-bold text-foreground">{s.score ?? "—"}</div>
                </div>
              ))
            )}
          </div>
        </>
      )}
    </PageContainer>
  );
}

/* ---------------- Roster ---------------- */

export default function StudentsPage() {
  const [query, setQuery] = useState("");
  const [band, setBand] = useState("all");
  const [icb, setIcb] = useState<IcbSelection>({});
  const [page, setPage] = useState(1);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  useEffect(() => setPage(1), [query, band, icb]);

  const listQ = useQuery({
    queryKey: ["pr", "readiness-students", { query, band, icb, page }],
    queryFn: () =>
      readinessService.getStudents({
        page,
        limit: 20,
        search: query || undefined,
        band: band === "all" ? undefined : band,
        institute: icb.institute,
        course: icb.course,
        branch: icb.branch,
      }),
  });

  const rows = listQ.data?.data ?? [];
  const pagination = listQ.data?.pagination;

  if (selectedId) return <StudentDetail studentId={selectedId} onBack={() => setSelectedId(null)} />;

  return (
    <PageContainer className="max-w-[1200px] pb-14">
      <div className="mb-[22px]">
        <h1 className="font-serif text-[27px] font-semibold leading-tight text-foreground">Students</h1>
        <p className="mt-[7px] max-w-[600px] text-sm leading-relaxed text-muted-foreground">
          Live readiness for every assessed student; open a profile for the weighted pillar breakdown.
        </p>
      </div>

      {/* Search + filters */}
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <div className="relative min-w-[240px] max-w-[380px] flex-1">
          <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search name or roll…"
            className="h-10 w-full rounded-[11px] border-[1.5px] border-input bg-card pl-[38px] pr-3.5 text-[13px] text-foreground outline-none"
          />
        </div>
        <select value={band} onChange={(e) => setBand(e.target.value)} className={selectCls}>
          <option value="all">All bands</option>
          {BANDS.map((b) => <option key={b} value={b}>{b}</option>)}
        </select>
      </div>
      <div className="mb-3.5">
        <IcbCascade onChange={setIcb} showLabels={false} />
      </div>

      {listQ.isLoading ? (
        <div className="rounded-[14px] border border-border bg-card p-8 text-center text-[13px] text-muted-foreground">Loading students…</div>
      ) : rows.length === 0 ? (
        <EmptyState title="No students match" hint="Students appear here once they submit a graded assessment." />
      ) : (
        <>
          <div className="overflow-hidden rounded-[var(--radius)] border border-border bg-card shadow-sm">
            <div className="grid grid-cols-[1.7fr_1.9fr_0.9fr_1.1fr] gap-3.5 border-b border-border bg-popover px-5 py-[13px] text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
              <span>Student</span>
              <span>Institute · course · branch</span>
              <span>Readiness</span>
              <span>Band</span>
            </div>
            {rows.map((r: ReadinessStudentRow) => (
              <button
                key={r.student_id}
                onClick={() => setSelectedId(r.student_id)}
                className="grid w-full grid-cols-[1.7fr_1.9fr_0.9fr_1.1fr] items-center gap-3.5 border-b border-border px-5 py-[13px] text-left transition-colors last:border-0 hover:bg-accent"
              >
                <span className="min-w-0">
                  <span className="block text-[13.5px] font-semibold text-foreground">{r.name}</span>
                  <span className="mt-px block font-mono text-[10.5px] text-muted-foreground">{r.roll}</span>
                </span>
                <span className="text-[12.5px] text-muted-foreground">{[r.institute, r.course, r.branch, r.batch].filter(Boolean).join(" · ") || "—"}</span>
                <span className="flex items-center gap-[9px]">
                  <span className="relative h-[26px] w-[26px] flex-none">
                    <span className="absolute inset-0 rounded-full" style={{ background: `conic-gradient(hsl(var(--primary)) ${r.overall * 3.6}deg, hsl(var(--muted)/0.4) 0deg)` }} />
                    <span className="absolute inset-[4px] rounded-full bg-card" />
                  </span>
                  <span className="font-mono text-sm font-bold text-foreground">{r.overall}</span>
                </span>
                <span><Chip tone={bandTone(r.band)}>{r.band}</Chip></span>
              </button>
            ))}
          </div>
          <div className="mt-3 flex items-center justify-between gap-3">
            <span className="text-xs text-muted-foreground">{pagination?.total ?? rows.length} students assessed</span>
            {(pagination?.total_pages ?? 1) > 1 && (
              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  disabled={!pagination?.has_prev}
                  className="h-8 rounded-[9px] border border-border bg-card px-3 text-xs font-semibold text-foreground disabled:opacity-40"
                >
                  Prev
                </button>
                <span className="px-1 text-xs text-muted-foreground">{page} / {pagination?.total_pages ?? 1}</span>
                <button
                  onClick={() => setPage((p) => p + 1)}
                  disabled={!pagination?.has_next}
                  className="h-8 rounded-[9px] border border-border bg-card px-3 text-xs font-semibold text-foreground disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            )}
          </div>
        </>
      )}
    </PageContainer>
  );
}
