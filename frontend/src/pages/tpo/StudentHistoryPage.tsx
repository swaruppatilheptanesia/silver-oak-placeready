/**
 * Student History report (SR 43) — everything about one student: profile, readiness + trend, every
 * drive / stage / attempt (AI transcripts included), mock interviews with feedback, practice, skills,
 * AI SWOT. Exportable as PDF and Excel. Opened from Students, Reports drill-down and Faculty.
 */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useLocation, useParams } from "react-router-dom";
import { toast } from "sonner";
import { ArrowLeft, ChevronDown, ChevronRight, FileSpreadsheet, FileText, Loader2 } from "lucide-react";
import { PageContainer, EmptyState } from "@/components/pr/kit";
import { ProctorViolations } from "@/components/pr/ProctorViolations";
import { bandColor, scoreColor } from "@/lib/readinessColors";
import { reportsService, type HistoryAttempt, type StudentHistory } from "@/services/placereadyService";

const cardCls = "rounded-[var(--radius)] border border-border bg-card p-[22px] shadow-sm";
const fmt = (iso: string | null | undefined, time = false) =>
  iso ? new Date(iso).toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", ...(time ? { hour: "2-digit", minute: "2-digit" } : {}) }) : "—";

function Trend({ points }: { points: StudentHistory["readiness"]["history"] }) {
  if (points.length < 2) return <p className="text-[12px] text-muted-foreground">{points.length ? "One reading so far — the trend appears after the next score change." : "Readiness history is recorded from this release onward."}</p>;
  const W = 520;
  const H = 120;
  const x = (i: number) => 20 + (i * (W - 40)) / (points.length - 1);
  const y = (v: number) => H - 16 - (v / 100) * (H - 32);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full max-w-[560px]">
      {[0, 50, 100].map((g) => (
        <g key={g}>
          <line x1={20} x2={W - 20} y1={y(g)} y2={y(g)} stroke="currentColor" className="text-border" strokeDasharray="3 4" />
          <text x={2} y={y(g) + 4} fontSize="9" className="fill-muted-foreground">{g}</text>
        </g>
      ))}
      <polyline fill="none" stroke="hsl(var(--primary))" strokeWidth={2.5} points={points.map((p, i) => `${x(i)},${y(p.overall)}`).join(" ")} />
      {points.map((p, i) => (
        <circle key={i} cx={x(i)} cy={y(p.overall)} r={4} fill={bandColor(p.band)}>
          <title>{`${fmt(p.at, true)} · ${p.overall} · ${p.band}`}</title>
        </circle>
      ))}
    </svg>
  );
}

function AttemptRow({ a }: { a: HistoryAttempt }) {
  const [open, setOpen] = useState(false);
  const b = a.breakdown ?? {};
  const nums = Object.entries(b).filter(([, v]) => typeof v === "number") as [string, number][];
  const summary = typeof b.summary === "string" ? b.summary : null;
  const hasMore = !!(a.transcript?.length || summary || a.notes);
  return (
    <>
      <tr className="border-b border-border/60 align-top">
        <td className="py-2 capitalize">{a.type}{a.attempt_no ? ` #${a.attempt_no}` : ""}</td>
        <td className="py-2 text-muted-foreground">{fmt(a.at, true)}</td>
        <td className="py-2">{a.status}</td>
        <td className="py-2 text-right font-mono font-bold" style={{ color: a.score !== null ? scoreColor(a.score) : undefined }}>{a.score ?? "—"}</td>
        <td className="py-2 pl-4 text-[11.5px] text-muted-foreground">
          {nums.map(([k, v]) => `${k.replace(/_/g, " ")} ${v}`).join(" · ")}
          {a.type === "test" && (a.violation_count || a.violations?.length || a.submit_reason === "violations") ? (
            <div className="mt-1">
              <ProctorViolations count={a.violation_count} violations={a.violations} submitReason={a.submit_reason} />
            </div>
          ) : null}
          {hasMore && (
            <button onClick={() => setOpen((o) => !o)} className="ml-2 inline-flex items-center gap-0.5 font-semibold text-primary">
              {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />} {a.transcript?.length ? "Transcript & feedback" : "Details"}
            </button>
          )}
        </td>
      </tr>
      {open && (
        <tr className="border-b border-border/60">
          <td colSpan={5} className="bg-popover px-4 py-3 text-[12.5px]">
            {summary && <p className="mb-2 text-foreground">{summary}</p>}
            {a.notes && <p className="mb-2 whitespace-pre-line text-foreground">{a.notes}</p>}
            {a.transcript?.map((t, i) => (
              <p key={i} className="mb-1"><b className={t.role === "candidate" ? "text-primary" : "text-foreground"}>{t.role === "candidate" ? "Student" : "Interviewer"}:</b> {t.text}</p>
            ))}
          </td>
        </tr>
      )}
    </>
  );
}

export default function StudentHistoryPage() {
  const { studentId = "" } = useParams();
  const location = useLocation();
  const [busy, setBusy] = useState<string | null>(null);
  const q = useQuery({ queryKey: ["pr", "reports", "history", studentId], queryFn: () => reportsService.studentHistory(studentId), enabled: !!studentId });
  const back = location.pathname.startsWith("/faculty") ? "/faculty/students" : "/students";

  const run = async (key: string, fn: () => Promise<string>) => {
    setBusy(key);
    try {
      toast.success(`Downloaded ${await fn()}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Export failed");
    } finally {
      setBusy(null);
    }
  };

  if (q.isLoading) return <PageContainer><div className="text-[13px] text-muted-foreground">Loading student history…</div></PageContainer>;
  if (q.error || !q.data)
    return (
      <PageContainer>
        <EmptyState title="Couldn't load this student" hint={q.error instanceof Error ? q.error.message : "The student may be outside your assigned scope."} />
      </PageContainer>
    );

  const h = q.data;
  const s = h.student;
  const ai = h.ai_summary?.content;
  return (
    <PageContainer className="max-w-[1200px] pb-14">
      <Link to={back} className="mb-3 inline-flex items-center gap-1 text-[12.5px] font-semibold text-muted-foreground hover:text-foreground"><ArrowLeft size={14} /> Back</Link>
      <div className="mb-5 flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="text-[11px] font-bold uppercase tracking-[0.09em] text-primary">Student history</div>
          <h1 className="font-serif text-[27px] font-semibold leading-tight text-foreground">{s.name}</h1>
          <p className="mt-1 text-[13px] text-muted-foreground">{[s.roll, s.branch, s.institute, s.batch && `Batch ${s.batch}`, s.passing_year && `Passing ${s.passing_year}`].filter(Boolean).join(" · ")}</p>
        </div>
        <div className="flex gap-2">
          <button onClick={() => run("pdf", () => reportsService.studentHistoryPdf(studentId))} disabled={!!busy} className="inline-flex h-10 items-center gap-1.5 rounded-[10px] bg-primary px-4 text-[13px] font-semibold text-primary-foreground disabled:opacity-50">
            {busy === "pdf" ? <Loader2 size={15} className="animate-spin" /> : <FileText size={15} />} PDF
          </button>
          <button
            onClick={() => run("xlsx", async () => (await import("@/lib/practiceReport")).downloadStudentHistory(h))}
            disabled={!!busy}
            className="inline-flex h-10 items-center gap-1.5 rounded-[10px] border border-border bg-card px-4 text-[13px] font-semibold text-foreground hover:bg-accent disabled:opacity-50"
          >
            {busy === "xlsx" ? <Loader2 size={15} className="animate-spin" /> : <FileSpreadsheet size={15} />} Excel
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[1fr_1.3fr]">
        <div className={cardCls}>
          <div className="text-sm font-bold text-foreground">Profile</div>
          <dl className="mt-3 grid grid-cols-[120px_1fr] gap-y-1.5 text-[12.5px]">
            {[
              ["Course", s.course],
              ["CGPA", s.cgpa],
              ["SPI / CPI", [s.spi, s.cpi].map((v) => v ?? "—").join(" / ")],
              ["Semester", s.semester],
              ["Email", s.email],
              ["Mobile", s.mobile],
              ["Attendance", s.attendance_pct !== null ? `${s.attendance_pct}%` : null],
              ["Joined", fmt(s.joined_at)],
            ].map(([k, v]) => (
              <div key={String(k)} className="contents">
                <dt className="text-muted-foreground">{k}</dt>
                <dd className="text-foreground">{v ?? "—"}</dd>
              </div>
            ))}
          </dl>
        </div>
        <div className={cardCls}>
          <div className="flex items-center justify-between">
            <div className="text-sm font-bold text-foreground">Readiness</div>
            <span className="rounded-full px-2.5 py-0.5 text-[12px] font-bold text-white" style={{ background: bandColor(h.readiness.band) }}>{h.readiness.overall} · {h.readiness.band}</span>
          </div>
          <div className="mt-3 flex flex-col gap-2">
            {h.readiness.pillars.map((p) => (
              <div key={p.label} className="grid grid-cols-[140px_1fr_36px] items-center gap-3 text-[12px]">
                <span className="text-foreground">{p.label}</span>
                <div className="h-2.5 overflow-hidden rounded-full bg-popover"><div className="h-full rounded-full" style={{ width: `${p.score}%`, background: scoreColor(p.score) }} /></div>
                <span className="text-right font-mono font-semibold">{p.score}</span>
              </div>
            ))}
          </div>
          <div className="mt-4 text-[12px] font-semibold text-foreground">Over time</div>
          <div className="mt-1"><Trend points={h.readiness.history} /></div>
        </div>
      </div>

      {ai && (
        <div className={`${cardCls} mt-5`}>
          <div className="text-sm font-bold text-foreground">AI summary</div>
          {ai.verdict && <p className="mt-2 text-[13px] text-foreground">{ai.verdict}</p>}
          <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-4">
            {(["strengths", "weaknesses", "opportunities", "threats"] as const).map((k) => (
              <div key={k} className="rounded-[10px] border border-border bg-popover p-3">
                <div className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">{k}</div>
                <ul className="mt-1 list-disc pl-4 text-[12.5px] text-foreground">{ai.swot[k].map((x, i) => <li key={i}>{x}</li>)}</ul>
              </div>
            ))}
          </div>
        </div>
      )}

      <h2 className="mb-3 mt-7 font-serif text-lg font-semibold text-foreground">Drives · {h.drives.length}</h2>
      {h.drives.length === 0 && <EmptyState title="No drive activity yet" />}
      <div className="flex flex-col gap-4">
        {h.drives.map((d) => (
          <div key={d.drive_id} className={cardCls}>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div className="text-[15px] font-bold text-foreground">{d.name}</div>
              <div className="text-[12px] text-muted-foreground">{d.company} · {d.type} · {d.status} · registered {fmt(d.registered_at)}{d.excluded ? " · excluded" : ""}</div>
            </div>
            {d.stages.map((st) => (
              <div key={st.stage_key} className="mt-4">
                <div className="text-[13px] font-semibold text-foreground">
                  {st.stage_key} <span className="font-normal text-muted-foreground">· {st.pillar} · {st.status}{st.score !== null ? ` · stage score ${st.score}` : ""}{st.score_rule ? ` (${st.score_rule})` : ""}</span>
                </div>
                {st.attempts.length ? (
                  <table className="mt-1 w-full table-fixed text-[12.5px]">
                    <colgroup><col className="w-[110px]" /><col className="w-[170px]" /><col className="w-[90px]" /><col className="w-[56px]" /><col /></colgroup>
                    <tbody>{st.attempts.map((a, i) => <AttemptRow key={i} a={a} />)}</tbody>
                  </table>
                ) : (
                  <p className="text-[12px] text-muted-foreground">No attempts recorded for this stage.</p>
                )}
              </div>
            ))}
            {d.skills.some((t) => t.skills.length) && (
              <div className="mt-4 text-[12px]">
                <div className="font-semibold text-foreground">Topic-level results</div>
                {d.skills.filter((t) => t.skills.length).map((t) => (
                  <div key={t.test} className="mt-1 text-muted-foreground">
                    <b className="text-foreground">{t.test} {t.earned}/{t.possible}:</b>{" "}
                    {t.skills.map((k, i) => <span key={k.skill} style={{ color: k.weak ? "#b7791f" : undefined }}>{i ? " · " : ""}{k.skill} {k.earned}/{k.possible}</span>)}
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>

      <div className="mt-7 grid grid-cols-1 gap-5 lg:grid-cols-2">
        <div className={cardCls}>
          <div className="text-sm font-bold text-foreground">Mock interviews · {h.mocks.length}</div>
          {h.mocks.length === 0 && <p className="mt-2 text-[12px] text-muted-foreground">None.</p>}
          {h.mocks.map((m, i) => (
            <div key={i} className="mt-3 border-t border-border pt-3 text-[12.5px]">
              <div className="flex justify-between gap-2">
                <b className="text-foreground">{m.interview}</b>
                <span className="font-mono">{m.score ?? "—"}</span>
              </div>
              <div className="text-[11.5px] text-muted-foreground">{m.practice ? "Practice" : m.drive} · {m.status}{m.reviewed_by ? ` by ${m.reviewed_by}` : ""} · {fmt(m.submitted_at ?? m.started_at)}</div>
              {m.comments.map((c, j) => <p key={j} className="mt-1 text-foreground">“{c.body}” <span className="text-muted-foreground">— {c.author ?? "Staff"}</span></p>)}
            </div>
          ))}
        </div>
        <div className={cardCls}>
          <div className="text-sm font-bold text-foreground">Practice</div>
          {h.practice.attempts.length === 0 && h.practice.videos.length === 0 && <p className="mt-2 text-[12px] text-muted-foreground">No practice activity yet.</p>}
          {h.practice.attempts.map((a, i) => (
            <div key={i} className="mt-2 flex justify-between gap-2 text-[12.5px]"><span className="text-foreground">{a.test} <span className="text-muted-foreground">· {a.category}</span>{(a.violation_count || a.submit_reason === "violations") ? <span className="ml-2"><ProctorViolations count={a.violation_count} submitReason={a.submit_reason} /></span> : null}</span><span className="font-mono">{a.pct ?? "—"}% · {fmt(a.at)}</span></div>
          ))}
          {h.practice.videos.length > 0 && <div className="mt-4 text-[12px] font-semibold text-foreground">Videos watched</div>}
          {h.practice.videos.map((v, i) => (
            <div key={i} className="mt-1 flex justify-between gap-2 text-[12.5px]"><span className="truncate text-foreground">{v.title}</span><span className="text-muted-foreground">{v.completed ? "Completed" : `${v.progress_pct}%`} · {v.views}×</span></div>
          ))}
        </div>
      </div>
    </PageContainer>
  );
}
