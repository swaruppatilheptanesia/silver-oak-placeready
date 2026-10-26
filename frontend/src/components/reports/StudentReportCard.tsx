/**
 * On-screen individual employability card (SR 18 drill-down) — the same sections, in the same order,
 * as the PDF card (backend pr-reports/pdf/employability-pdf.ts), so what staff explore is what they print.
 */
import type { ReactNode } from "react";
import type { ReportCard } from "@/services/placereadyService";

const ORANGE = "#f26b21";
const PURPLE = "#5b2bb5";
const COHORT = "#c9cdd6";
const GREEN = "#2e9e6a";
const AMBER = "#eba01f";
const RED = "#d64545";
const pctColor = (v: number) => (v >= 70 ? GREEN : v >= 41 ? AMBER : RED);

function Bar({ pct, color, h = 8 }: { pct: number; color: string; h?: number }) {
  return (
    <div className="overflow-hidden rounded-full bg-muted/40" style={{ height: h }}>
      <div className="h-full rounded-full" style={{ width: `${Math.max(0, Math.min(100, pct))}%`, background: color }} />
    </div>
  );
}

function H({ children }: { children: ReactNode }) {
  return <h3 className="mb-2 mt-6 text-[15px] font-bold text-foreground">{children}</h3>;
}

const SWOT: [key: "strengths" | "weaknesses" | "opportunities" | "threats", label: string, bg: string, fg: string][] = [
  ["strengths", "Strengths", "#e3f4ec", GREEN],
  ["weaknesses", "Weaknesses", "#fdf0dc", "#b7791f"],
  ["opportunities", "Opportunities", "#e4eefa", "#2f6db0"],
  ["threats", "Threats", "#fbe4e4", RED],
];

export function StudentReportCard({ card: c, cohortMeans, cohortN, pillarOrder }: { card: ReportCard; cohortMeans: Record<string, number>; cohortN: number; pillarOrder: string[] }) {
  const pillars = Object.entries(c.pillars).sort((a, b) => pillarOrder.indexOf(a[0]) - pillarOrder.indexOf(b[0]));
  const signals = c.rounds
    .filter((r) => r.kind === "ai")
    .map((r) => ({ stage: r.stage_key, v: r.dims.find((d) => d.label === "Confidence")?.score10 }))
    .filter((x): x is { stage: string; v: number } => typeof x.v === "number")
    .slice(0, 2);
  const roundKeys = new Set(c.rounds.map((r) => r.stage_key));
  const tiles = Object.entries(c.stages).filter(([k, v]) => v !== null && !roundKeys.has(k)) as [string, number][];
  const topics = c.skills.filter((t) => t.skills.length);
  const observation = c.ai_summary?.observation || c.rounds.find((r) => r.summary)?.summary || "";

  return (
    <div className="overflow-hidden rounded-[var(--radius)] border border-border bg-card shadow-sm">
      <div className="flex items-center justify-between gap-4 bg-[#161616] px-7 py-6 text-white">
        <div className="min-w-0">
          <div className="text-[10.5px] font-bold uppercase tracking-[0.09em]" style={{ color: ORANGE }}>Campus Employability Assessment · Individual Report</div>
          <div className="mt-1 truncate text-[26px] font-extrabold">{c.name}</div>
          <div className="text-[12.5px] text-[#c9cbd1]">{[c.branch, c.institute, c.roll && `Enrollment ${c.roll}`].filter(Boolean).join(" · ")}</div>
        </div>
        <div className="flex flex-none flex-col items-center">
          <div className="flex h-[88px] w-[88px] items-center justify-center rounded-full text-[30px] font-extrabold" style={{ background: ORANGE }}>{c.overall}</div>
          <div className="mt-1 text-[12px] font-bold" style={{ color: ORANGE }}>{c.band}</div>
        </div>
      </div>

      <div className="px-7 pb-7">
        <H>Where you stand</H>
        <p className="text-[13px] text-muted-foreground">
          Overall employability score of {c.overall} / 100 — placing you in the {c.band} band
          {cohortN > 1 && `, ahead of ${c.ahead_pct}% of the ${cohortN} students assessed (rank ${c.rank} of ${cohortN})`}.
        </p>
        <div className="mt-3 flex gap-4 pl-[150px] text-[11px] text-muted-foreground">
          <span className="inline-flex items-center gap-1.5"><span className="h-2 w-3.5 rounded-sm" style={{ background: ORANGE }} />You</span>
          <span className="inline-flex items-center gap-1.5"><span className="h-2 w-3.5 rounded-sm" style={{ background: COHORT }} />Cohort average</span>
        </div>
        <div className="mt-2 flex flex-col gap-2.5">
          {pillars.map(([label, v]) => (
            <div key={label} className="grid grid-cols-[138px_1fr_36px] items-center gap-3">
              <span className="text-right text-[13px] font-semibold text-foreground">{label}</span>
              <div className="flex flex-col gap-1">
                <Bar pct={v} color={ORANGE} />
                <Bar pct={cohortMeans[label] ?? 0} color={COHORT} />
              </div>
              <span className="text-[11.5px] leading-tight"><b style={{ color: ORANGE }}>{v}</b><br /><span className="text-muted-foreground">{Math.round(cohortMeans[label] ?? 0)}</span></span>
            </div>
          ))}
        </div>

        {signals.length > 0 && (
          <>
            <H>Your confidence signal{signals.length > 1 ? "s" : ""}</H>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {signals.map((s, i) => (
                <div key={s.stage} className="flex items-center gap-3 rounded-[10px] p-4" style={{ background: i ? "#ece5f7" : "#fbe8dd" }}>
                  <span className="text-[30px] font-extrabold" style={{ color: i ? PURPLE : ORANGE }}>{s.v * 10}</span>
                  <span className="text-[13px] font-bold text-[#1b1c1f]">{s.stage}<br />confidence</span>
                </div>
              ))}
            </div>
            {signals.length === 2 && Math.abs(signals[0].v - signals[1].v) >= 1 && (
              <p className="mt-2 text-[12.5px] text-muted-foreground">
                A {Math.abs(signals[0].v - signals[1].v) * 10}-point gap between {signals[0].stage} and {signals[1].stage} — the clearest signal of where interview coaching will help most.
              </p>
            )}
          </>
        )}

        <H>What to work on</H>
        <ol className="flex flex-col gap-2">
          {c.work_on.map((t, i) => (
            <li key={i} className="flex gap-2.5 text-[13px]">
              <span className="flex h-5 w-5 flex-none items-center justify-center rounded-full text-[11px] font-bold text-white" style={{ background: ORANGE }}>{i + 1}</span>
              <span><b className="text-foreground">{t.title}</b>{t.detail && <span className="text-muted-foreground"> — {t.detail}</span>}</span>
            </li>
          ))}
        </ol>

        {c.ai_summary && (
          <>
            <H>AI SWOT analysis</H>
            {c.ai_summary.verdict && <p className="mb-2 text-[13px] text-foreground"><b>Verdict:</b> {c.ai_summary.verdict}</p>}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {SWOT.map(([k, label, bg, fg]) => (
                <div key={k} className="rounded-[10px] p-3.5 text-[#1b1c1f]" style={{ background: bg }}>
                  <div className="text-[12.5px] font-bold" style={{ color: fg }}>{label}</div>
                  <ul className="mt-1 list-disc pl-4 text-[12.5px]">
                    {(c.ai_summary!.swot[k].length ? c.ai_summary!.swot[k] : ["—"]).map((x, i) => <li key={i}>{x}</li>)}
                  </ul>
                </div>
              ))}
            </div>
          </>
        )}

        {c.rounds.length > 0 && (
          <>
            <H>How you performed, round by round</H>
            <div className="grid grid-cols-1 gap-x-10 gap-y-4 md:grid-cols-2">
              {c.rounds.map((r, i) => (
                <div key={`${r.drive_id}:${r.stage_key}`}>
                  <div className="mb-1.5 text-[13px] font-bold text-foreground">{r.stage_key}{r.kind === "ai" ? " panel" : ""}</div>
                  {r.dims.map((d) => (
                    <div key={d.label} className="grid grid-cols-[130px_1fr_40px] items-center gap-2 py-0.5 text-[12px] text-muted-foreground">
                      <span>{d.label}</span>
                      <Bar pct={d.score10 * 10} color={i % 2 ? PURPLE : ORANGE} />
                      <b className="text-right text-foreground">{d.score10}/10</b>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </>
        )}

        {c.written !== null && c.live !== null && (
          <div className="mt-5 rounded-[10px] p-4 text-[13px] text-[#1b1c1f]" style={{ background: "#fbe8dd" }}>
            <b>Written vs spoken</b>
            <div>
              Written tests average {c.written}%; live communication {c.live}/100.{" "}
              {c.live < c.written - 5 ? "Strong on paper — the gap is in delivering it out loud." : c.live > c.written + 5 ? "Delivery is ahead of test scores — firm up the fundamentals." : "Written and spoken performance are consistent."}
            </div>
          </div>
        )}

        {tiles.length > 0 && (
          <>
            <H>Test scores</H>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {tiles.map(([k, v]) => (
                <div key={k} className="rounded-[10px] border border-border p-3.5">
                  <div className="text-[26px] font-extrabold" style={{ color: pctColor(v) }}>{v}%</div>
                  <div className="text-[12.5px] font-bold text-foreground">{k}</div>
                </div>
              ))}
            </div>
          </>
        )}

        {topics.length > 0 && (
          <>
            <H>Topic-level diagnostic — where marks were won and lost</H>
            {topics.map((t) => (
              <div key={`${t.drive_id}:${t.test}`} className="mb-3">
                <div className="text-[13px] font-bold text-foreground">{t.test} <span className="font-semibold text-muted-foreground">· {t.earned}/{t.possible}</span></div>
                <div className="mt-1 grid grid-cols-1 gap-x-10 md:grid-cols-2">
                  {t.skills.map((s) => (
                    <div key={s.skill} className="grid grid-cols-[130px_1fr_40px] items-center gap-2 py-0.5 text-[12px] text-muted-foreground">
                      <span className="truncate">{s.skill}</span>
                      <Bar pct={s.pct} color={s.weak ? AMBER : GREEN} />
                      <b className="text-right" style={{ color: s.weak ? AMBER : GREEN }}>{s.earned}/{s.possible}</b>
                    </div>
                  ))}
                </div>
              </div>
            ))}
            <p className="text-[11.5px] text-muted-foreground">Amber = priority revision areas (below 70% of the marks for that topic).</p>
          </>
        )}

        {observation && (
          <div className="mt-5 rounded-[10px] p-4 text-[13px] text-[#1b1c1f]" style={{ background: "#fce6ee" }}>
            <b style={{ color: "#d81b60" }}>Panel observation</b>
            <div>{observation}</div>
          </div>
        )}
      </div>
    </div>
  );
}
