import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { ChevronRight, Download, FileSpreadsheet, FileText, History, Info, Link2, Loader2 } from "lucide-react";
import { PageContainer, EmptyState } from "@/components/pr/kit";
import { IcbCascade, type IcbSelection } from "@/components/shared/IcbCascade";
import { Pager, useDebouncedValue, usePagination } from "@/components/pr/Pager";
import { StudentReportCard } from "@/components/reports/StudentReportCard";
import { AiSummaryPanel } from "@/components/reports/AiSummaryPanel";
import { bandColor, scoreColor } from "@/lib/readinessColors";
import {
  reportsService,
  type EmployabilityReport,
  type EmployabilityReportParams,
  type PracticeReport,
} from "@/services/placereadyService";
import { PrApiError } from "@/services/http";
import { cn } from "@/lib/utils";

const selectCls =
  "h-[42px] w-full rounded-[10px] border-[1.5px] border-input bg-background px-3 text-[13px] text-foreground outline-none disabled:opacity-50";
const cardCls = "rounded-[var(--radius)] border border-border bg-card p-[22px] shadow-sm";
const btnPrimary = "flex h-[44px] w-full items-center justify-center gap-2 rounded-[11px] bg-primary text-[13.5px] font-semibold text-primary-foreground disabled:opacity-50";
const btnOutline = "flex h-[40px] w-full items-center justify-center gap-2 rounded-[11px] border border-border bg-card text-[13px] font-semibold text-foreground hover:bg-accent disabled:opacity-50";

const SHEETS = [
  { name: "Report Cards", d: "One row per student: overall, band, rank, every pillar, AI-interview rubric, summary and AI verdict." },
  { name: "Individual Card", d: "Pick an enrollment number — the student's card vs the cohort average updates live." },
  { name: "Detailed Scores", d: "The stage-level scores behind each pillar." },
  { name: "Skill Breakdown", d: "Marks won and lost per skill — cohort and per student." },
  { name: "AI Summaries", d: "The cohort AI summary and every student's SWOT (when generated)." },
  { name: "Cohort Summary · Analysis · Not Assessed", d: "Band mix, branch medians, written-vs-live, what to do next, follow-up list." },
];

type Tab = "drive" | "practice";

/** Report filters + drill-down live in the URL so a copied link reopens the same view (staff login required). */
function useReportUrl() {
  const [sp, setSp] = useSearchParams();
  const get = (k: string) => sp.get(k) ?? "";
  const set = (patch: Record<string, string | undefined>) =>
    setSp(
      (prev) => {
        const next = new URLSearchParams(prev);
        for (const [k, v] of Object.entries(patch)) {
          if (v) next.set(k, v);
          else next.delete(k);
        }
        return next;
      },
      { replace: true },
    );
  return { get, set };
}

export default function ReportsPage() {
  const url = useReportUrl();
  const location = useLocation();
  const tab: Tab = url.get("tab") === "practice" ? "practice" : "drive";
  const [initialIcb] = useState<IcbSelection>(() => ({ institute: url.get("institute") || undefined, course: url.get("course") || undefined, branch: url.get("branch") || undefined }));

  // Practice reports keep batch / passing year; Drive reports use Academic Year → Posting Type → Drive (SR 47/50).
  const practiceScope = useMemo(
    () => ({
      institute: url.get("institute") || undefined,
      course: url.get("course") || undefined,
      branch: url.get("branch") || undefined,
      batch: url.get("batch") || undefined,
      passing_year: url.get("year") ? Number(url.get("year")) : undefined,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [url.get("institute"), url.get("course"), url.get("branch"), url.get("batch"), url.get("year")],
  );
  const driveScope = useMemo(
    () => ({
      institute: url.get("institute") || undefined,
      course: url.get("course") || undefined,
      branch: url.get("branch") || undefined,
      academic_year: url.get("ay") || undefined,
      posting_type_id: url.get("pt") || undefined,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [url.get("institute"), url.get("course"), url.get("branch"), url.get("ay"), url.get("pt")],
  );

  const filtersQ = useQuery({ queryKey: ["pr", "reports", "filters"], queryFn: () => reportsService.filters(), staleTime: 5 * 60_000 });
  const drivesQ = useQuery({ queryKey: ["pr", "reports", "drive-options"], queryFn: () => reportsService.driveOptions(), staleTime: 5 * 60_000, enabled: tab === "drive" });

  // Cascade options: every list only offers values that have drives under the parent selection.
  const allDrives = drivesQ.data ?? [];
  const ay = url.get("ay");
  const pt = url.get("pt");
  const yearOptions = useMemo(
    () => [...new Set(allDrives.map((d) => d.academic_year).filter((y): y is string => !!y))].sort((a, b) => b.localeCompare(a)),
    [allDrives],
  );
  const typeOptionsFor = (year: string) => {
    const m = new Map<string, string>();
    for (const d of allDrives) if (d.posting_type_id && (!year || d.academic_year === year)) m.set(d.posting_type_id, d.posting_type ?? "Posting type");
    return [...m.entries()].map(([id, label]) => ({ id, label })).sort((a, b) => a.label.localeCompare(b.label));
  };
  const drivesFor = (year: string, type: string) => allDrives.filter((d) => (!year || d.academic_year === year) && (!type || d.posting_type_id === type));
  const typeOptions = typeOptionsFor(ay);
  const driveOptions = drivesFor(ay, pt);
  const onYear = (year: string) => {
    const nextType = pt && typeOptionsFor(year).some((t) => t.id === pt) ? pt : "";
    const drive = url.get("drive");
    const nextDrive = drive && drivesFor(year, nextType).some((d) => d.id === drive) ? drive : "";
    url.set({ ay: year, pt: nextType, drive: nextDrive, bb: undefined, s: undefined });
  };
  const onType = (type: string) => {
    const drive = url.get("drive");
    const nextDrive = drive && drivesFor(ay, type).some((d) => d.id === drive) ? drive : "";
    url.set({ pt: type, drive: nextDrive, bb: undefined, s: undefined });
  };

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.origin + location.pathname + location.search);
      toast.success("Link copied — anyone with console access (and this scope) can open it");
    } catch {
      toast.error("Couldn't copy the link");
    }
  };

  return (
    <PageContainer className="max-w-[1200px] pb-14">
      <div className="mb-[18px] flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-serif text-[27px] font-semibold leading-tight text-foreground">Reports &amp; Exports</h1>
          <p className="mt-[7px] max-w-[680px] text-sm leading-relaxed text-muted-foreground">
            Drive reports cover graded drive stages (the readiness model); Practice reports cover self-practice tests, mock interviews and videos. Export as Excel or PDF, or share an interactive link.
          </p>
        </div>
        <button onClick={copyLink} className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-border bg-card px-3 text-[12.5px] font-semibold text-foreground hover:bg-accent">
          <Link2 size={14} /> Copy link
        </button>
      </div>

      <div className="mb-4 inline-flex rounded-[11px] border border-border bg-card p-1">
        {(
          [
            ["drive", "Drive reports"],
            ["practice", "Practice reports"],
          ] as [Tab, string][]
        ).map(([k, l]) => (
          <button
            key={k}
            onClick={() => url.set({ tab: k === "drive" ? undefined : k, bb: undefined, s: undefined })}
            className={cn("h-9 rounded-[8px] px-4 text-[13px] font-semibold", tab === k ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground")}
          >
            {l}
          </button>
        ))}
      </div>

      {/* Scope */}
      <div className={cn(cardCls, "p-[18px]")}>
        <div className="mb-3 text-[13px] font-bold text-foreground">Cohort scope</div>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-6">
          <div className="md:col-span-6">
            <IcbCascade initial={initialIcb} onChange={(s) => url.set({ institute: s.institute, course: s.course, branch: s.branch, bb: undefined, s: undefined })} showLabels={false} />
          </div>
          {tab === "drive" ? (
            <>
              <select value={ay} onChange={(e) => onYear(e.target.value)} className={cn(selectCls, "md:col-span-2")} aria-label="Academic year">
                <option value="">{drivesQ.isLoading ? "Loading…" : "All academic years"}</option>
                {yearOptions.map((y) => (
                  <option key={y} value={y}>AY {y}</option>
                ))}
              </select>
              <select value={pt} onChange={(e) => onType(e.target.value)} className={cn(selectCls, "md:col-span-2")} aria-label="Posting type / program">
                <option value="">All posting types</option>
                {typeOptions.map((t) => (
                  <option key={t.id} value={t.id}>{t.label}</option>
                ))}
              </select>
              <select value={url.get("drive")} onChange={(e) => url.set({ drive: e.target.value, bb: undefined, s: undefined })} className={cn(selectCls, "md:col-span-2")} aria-label="Drive">
                <option value="">{ay || pt ? `All matching drives (${driveOptions.length})` : "All drives"}</option>
                {driveOptions.map((d) => (
                  <option key={d.id} value={d.id}>{d.name} · {d.company}</option>
                ))}
              </select>
            </>
          ) : (
            <>
              <select value={url.get("batch")} onChange={(e) => url.set({ batch: e.target.value, s: undefined })} className={cn(selectCls, "md:col-span-2")}>
                <option value="">All batches</option>
                {(filtersQ.data?.batches ?? []).map((b) => (
                  <option key={b} value={b}>{b}</option>
                ))}
              </select>
              <select value={url.get("year")} onChange={(e) => url.set({ year: e.target.value, s: undefined })} className={cn(selectCls, "md:col-span-2")}>
                <option value="">All passing years</option>
                {(filtersQ.data?.passing_years ?? []).map((y) => (
                  <option key={y} value={y}>Passing {y}</option>
                ))}
              </select>
              <select value={url.get("category")} onChange={(e) => url.set({ category: e.target.value })} className={cn(selectCls, "md:col-span-2")}>
                <option value="">All practice categories</option>
                {(filtersQ.data?.practice_categories ?? []).map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </>
          )}
        </div>
        <p className="mt-2.5 text-[11.5px] text-muted-foreground">
          {tab === "drive"
            ? "Leave everything blank for the whole university. An academic year or posting type limits the cohort to students registered to those drives; picking a drive also limits scores to that drive's stages."
            : "Practice activity only — nothing here affects readiness scores. Video viewing is recorded per student from this release onward."}
        </p>
        {filtersQ.data?.scope_empty && (
          <p className="mt-2 text-[12px] font-semibold text-secondary">No students are assigned to you yet — ask the TPO admin to set your institute / course / branch.</p>
        )}
      </div>

      {tab === "drive" ? <DriveReport scope={driveScope} driveId={url.get("drive") || undefined} url={url} /> : <PracticeReportView scope={{ ...practiceScope, category: url.get("category") || undefined }} />}
    </PageContainer>
  );
}

// ---------------------------------------------------------------------------
// Drive reports
// ---------------------------------------------------------------------------

function DriveReport({ scope, driveId, url }: { scope: Omit<EmployabilityReportParams, "drive_id" | "purpose">; driveId?: string; url: ReturnType<typeof useReportUrl> }) {
  const params = useMemo<EmployabilityReportParams>(() => ({ ...scope, drive_id: driveId }), [scope, driveId]);
  const debounced = useDebouncedValue(params, 300);
  const [busy, setBusy] = useState<string | null>(null);

  const previewQ = useQuery({
    queryKey: ["pr", "reports", "employability", debounced],
    queryFn: () => reportsService.employability({ ...debounced, purpose: "preview" }),
    staleTime: 60_000,
  });
  const report = previewQ.data;
  const n = report?.cohort.n ?? 0;
  const forbidden = previewQ.error instanceof PrApiError && previewQ.error.status === 403;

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
  const excel = () =>
    run("xlsx", async () => {
      // Fresh fetch flagged as a download so the backend writes the audit row; the preview never does.
      const fresh = await reportsService.employability({ ...params, purpose: "download" });
      const { downloadEmployabilityReport } = await import("@/lib/employabilityReport");
      return downloadEmployabilityReport(fresh);
    });
  const pdf = (mode: "full" | "cohort") => run(`pdf-${mode}`, () => reportsService.employabilityPdf({ ...params, mode }));

  return (
    <>
      <div className="mt-5 grid grid-cols-1 items-start gap-5 lg:grid-cols-[1.4fr_1fr]">
        <div className={cardCls}>
          <div className="flex items-baseline justify-between gap-3">
            <div className="text-sm font-bold text-foreground">Preview</div>
            {report && <div className="truncate text-[11.5px] text-muted-foreground">{report.meta.scope_label}</div>}
          </div>
          {previewQ.isLoading ? (
            <div className="mt-4 text-[13px] text-muted-foreground">Computing cohort…</div>
          ) : forbidden ? (
            <EmptyState title="Reports not allowed for your role" hint="Ask a TPO admin to enable Readiness → Export for your role." />
          ) : previewQ.error ? (
            <EmptyState title="Couldn't build the report" hint={previewQ.error instanceof Error ? previewQ.error.message : "Try again."} />
          ) : !report || n === 0 ? (
            <EmptyState title="No assessed students in scope" hint="Students appear once they have at least one scored stage. Widen the filters or pick another drive." />
          ) : (
            <CohortPreview report={report} />
          )}
        </div>

        <div className="flex flex-col gap-5">
          <div className={cardCls}>
            <div className="flex items-center gap-2 text-sm font-bold text-foreground"><Download size={16} className="text-primary" /> Export</div>
            <div className="mt-3 flex flex-col gap-2.5">
              <button onClick={() => pdf("full")} disabled={!!busy || n === 0} className={btnPrimary}>
                {busy === "pdf-full" ? <Loader2 size={16} className="animate-spin" /> : <FileText size={16} />}
                {busy === "pdf-full" ? "Rendering PDF…" : "PDF — cohort + individual cards"}
              </button>
              <div className="grid grid-cols-2 gap-2.5">
                <button onClick={() => pdf("cohort")} disabled={!!busy || n === 0} className={btnOutline}>
                  {busy === "pdf-cohort" ? <Loader2 size={15} className="animate-spin" /> : <FileText size={15} />} Cohort PDF
                </button>
                <button onClick={excel} disabled={!!busy || n === 0} className={btnOutline}>
                  {busy === "xlsx" ? <Loader2 size={15} className="animate-spin" /> : <FileSpreadsheet size={15} />} Excel
                </button>
              </div>
            </div>
            <details className="mt-3">
              <summary className="cursor-pointer text-[12px] font-semibold text-muted-foreground">What's in the Excel workbook</summary>
              <ul className="mt-2 flex flex-col gap-1.5">
                {SHEETS.map((s) => (
                  <li key={s.name} className="text-[12px] leading-snug"><span className="font-semibold text-foreground">{s.name}</span> <span className="text-muted-foreground">— {s.d}</span></li>
                ))}
              </ul>
            </details>
            <div className="mt-3 flex gap-2.5 rounded-[11px] border border-border bg-accent p-3">
              <Info size={16} className="flex-none text-accent-foreground" />
              <span className="text-xs leading-snug text-foreground">PDFs hold up to 500 individual cards — narrow the filters for larger cohorts. Every download is recorded in the audit log.</span>
            </div>
          </div>
          {!forbidden && <AiSummaryPanel scope={params} />}
        </div>
      </div>

      {report && n > 0 && <DrillDown report={report} params={params} url={url} />}
    </>
  );
}

function CohortPreview({ report }: { report: EmployabilityReport }) {
  const n = report.cohort.n;
  const ai = report.ai_drive_summary;
  return (
    <>
      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { l: "Assessed", v: n, s: `${report.meta.counts.not_assessed_total} not assessed` },
          { l: "Mean", v: report.cohort.mean ?? "—", s: `median ${report.cohort.median ?? "—"}` },
          { l: "At risk", v: `${Math.round(report.cohort.at_risk_pct * 100)}%`, s: `${report.cohort.at_risk} students` },
          report.meta.drive && report.meta.drive.threshold > 0
            ? { l: "Meet cut-off", v: report.meta.counts.meets_drive_cutoff ?? 0, s: `threshold ${report.meta.drive.threshold}%` }
            : { l: "Pillars", v: report.pillars.length, s: `${report.stage_keys.length} stages` },
        ].map((k) => (
          <div key={k.l} className="rounded-[12px] border border-border bg-popover p-3">
            <div className="text-[10.5px] font-bold uppercase tracking-wide text-muted-foreground">{k.l}</div>
            <div className="mt-1 font-mono text-2xl font-bold text-primary">{k.v}</div>
            <div className="text-[11px] text-muted-foreground">{k.s}</div>
          </div>
        ))}
      </div>

      <div className="mt-5 text-[12px] font-semibold text-foreground">Band distribution</div>
      <div className="mt-2 flex h-3 overflow-hidden rounded-full bg-popover">
        {report.cohort.band_mix.filter((b) => b.count > 0).map((b) => (
          <div key={b.band} title={`${b.band}: ${b.count}`} style={{ width: `${b.pct * 100}%`, background: bandColor(b.band) }} />
        ))}
      </div>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11.5px] text-muted-foreground">
        {report.cohort.band_mix.map((b) => (
          <span key={b.band} className="inline-flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: bandColor(b.band) }} />
            {b.band} · {b.count}
          </span>
        ))}
      </div>

      <div className="mt-5 text-[12px] font-semibold text-foreground">Pillar means</div>
      <div className="mt-2 flex flex-col gap-2">
        {report.cohort.pillar_means.map((p) => (
          <div key={p.label} className="grid grid-cols-[150px_1fr_44px] items-center gap-3 text-[12px]">
            <span className="truncate text-foreground">{p.label} <span className="text-muted-foreground">· w{p.weight}</span></span>
            <div className="h-2.5 overflow-hidden rounded-full bg-popover">
              <div className="h-full rounded-full" style={{ width: `${p.mean}%`, background: scoreColor(p.mean) }} />
            </div>
            <span className="text-right font-mono font-semibold text-foreground">{p.mean}</span>
          </div>
        ))}
      </div>

      {ai && (
        <div className="mt-5 rounded-[11px] border border-border bg-popover p-3.5">
          <div className="text-[12px] font-semibold text-foreground">AI summary</div>
          <p className="mt-1 text-[12.5px] leading-relaxed text-foreground">{ai.summary}</p>
        </div>
      )}

      {(ai?.recommendations.length || report.analysis.recommendations.length) > 0 && (
        <>
          <div className="mt-5 text-[12px] font-semibold text-foreground">What to do next</div>
          <ol className="mt-2 flex flex-col gap-2">
            {(ai?.recommendations.length ? ai.recommendations.map((r) => ({ title: r.title, why: r.detail })) : report.analysis.recommendations).slice(0, 3).map((rec, i) => (
              <li key={rec.title} className="flex gap-2.5 text-[12.5px]">
                <span className="flex h-5 w-5 flex-none items-center justify-center rounded-full bg-primary text-[11px] font-bold text-primary-foreground">{i + 1}</span>
                <span><span className="font-semibold text-foreground">{rec.title}</span> {rec.why && <span className="text-muted-foreground">— {rec.why}</span>}</span>
              </li>
            ))}
          </ol>
        </>
      )}

      {report.cohort.skills.length > 0 && (
        <>
          <div className="mt-5 text-[12px] font-semibold text-foreground">Weakest skills</div>
          <div className="mt-2 flex flex-col gap-1.5">
            {report.cohort.skills.slice(0, 8).map((k) => (
              <div key={`${k.test}:${k.skill}`} className="grid grid-cols-[1fr_120px_44px] items-center gap-3 text-[12px]">
                <span className="truncate text-foreground">{k.skill} <span className="text-muted-foreground">· {k.test}</span></span>
                <div className="h-2 overflow-hidden rounded-full bg-popover">
                  <div className="h-full rounded-full" style={{ width: `${k.mean_pct}%`, background: k.mean_pct >= 70 ? "#2e9e6a" : "#eba01f" }} />
                </div>
                <span className="text-right font-mono font-semibold text-foreground">{k.mean_pct}%</span>
              </div>
            ))}
          </div>
        </>
      )}
    </>
  );
}

/** Cohort → branch → student drill-down (state in the URL: bb = branch, s = student). */
function DrillDown({ report, params, url }: { report: EmployabilityReport; params: EmployabilityReportParams; url: ReturnType<typeof useReportUrl> }) {
  const branch = url.get("bb");
  const studentId = url.get("s");
  const [busy, setBusy] = useState(false);
  const cohortMeans = Object.fromEntries(report.cohort.pillar_means.map((p) => [p.label, p.mean]));
  const card = studentId ? report.report_cards.find((c) => c.student_id === studentId) : undefined;
  const students = report.report_cards.filter((c) => !branch || (c.branch || "—") === branch);
  const drillPg = usePagination(20, branch);
  const location = useLocation();
  const historyBase = location.pathname.startsWith("/faculty") ? "/faculty/students" : "/students";

  const downloadCard = async () => {
    if (!card) return;
    setBusy(true);
    try {
      toast.success(`Downloaded ${await reportsService.employabilityPdf({ ...params, student_id: card.student_id })}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Export failed");
    } finally {
      setBusy(false);
    }
  };

  const crumb = (label: string, onClick?: () => void) =>
    onClick ? (
      <button onClick={onClick} className="font-semibold text-primary hover:underline">{label}</button>
    ) : (
      <span className="font-semibold text-foreground">{label}</span>
    );

  return (
    <div className="mt-6">
      <div className="mb-3 flex flex-wrap items-center gap-1.5 text-[13px]">
        {crumb("Cohort", branch || studentId ? () => url.set({ bb: undefined, s: undefined }) : undefined)}
        {branch && (
          <>
            <ChevronRight size={14} className="text-muted-foreground" />
            {crumb(branch, studentId ? () => url.set({ s: undefined }) : undefined)}
          </>
        )}
        {card && (
          <>
            <ChevronRight size={14} className="text-muted-foreground" />
            {crumb(card.name)}
          </>
        )}
      </div>

      {card ? (
        <>
          <div className="mb-3 flex flex-wrap gap-2">
            <button onClick={downloadCard} disabled={busy} className="inline-flex h-9 items-center gap-1.5 rounded-[10px] bg-primary px-3 text-[12.5px] font-semibold text-primary-foreground disabled:opacity-50">
              {busy ? <Loader2 size={14} className="animate-spin" /> : <FileText size={14} />} Download PDF card
            </button>
            <Link to={`${historyBase}/${card.student_id}/history`} className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-border bg-card px-3 text-[12.5px] font-semibold text-foreground hover:bg-accent">
              <History size={14} /> Student history
            </Link>
            <AiSummaryPanel scope={params} studentIds={[card.student_id]} compact />
          </div>
          <StudentReportCard card={card} cohortMeans={cohortMeans} cohortN={report.cohort.n} pillarOrder={report.pillars} />
        </>
      ) : studentId ? (
        <EmptyState title="That student isn't in this cohort" hint="The filters changed, or the student has no scored stage in this scope." />
      ) : !branch ? (
        <div className={cardCls}>
          <div className="mb-2 text-sm font-bold text-foreground">By branch</div>
          <table className="w-full text-[12.5px]">
            <thead>
              <tr className="border-b border-border text-left text-[10.5px] uppercase tracking-wide text-muted-foreground">
                <th className="py-2">Branch</th><th className="py-2 text-right">Students</th><th className="py-2 text-right">Mean</th><th className="py-2 text-right">Median</th><th className="py-2 text-right">At risk</th><th className="py-2 pl-4">Weakest pillar</th>
              </tr>
            </thead>
            <tbody>
              {report.cohort.by_branch.map((b) => (
                <tr key={b.branch} onClick={() => url.set({ bb: b.branch })} className="cursor-pointer border-b border-border/60 hover:bg-accent">
                  <td className="py-2 font-semibold text-primary">{b.branch}</td>
                  <td className="py-2 text-right font-mono">{b.n}</td>
                  <td className="py-2 text-right font-mono">{b.mean}</td>
                  <td className="py-2 text-right font-mono">{b.median}</td>
                  <td className="py-2 text-right font-mono">{Math.round(b.at_risk_pct * 100)}%</td>
                  <td className="py-2 pl-4 text-muted-foreground">{b.weakest_pillar ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className={cardCls}>
          <div className="mb-2 text-sm font-bold text-foreground">{branch} · {students.length} students</div>
          <table className="w-full text-[12.5px]">
            <thead>
              <tr className="border-b border-border text-left text-[10.5px] uppercase tracking-wide text-muted-foreground">
                <th className="py-2">Rank</th><th className="py-2">Student</th><th className="py-2">Enrollment</th><th className="py-2 text-right">Overall</th><th className="py-2 pl-4">Band</th><th className="py-2">Weak skills</th>
              </tr>
            </thead>
            <tbody>
              {drillPg.slice(students).map((c) => (
                <tr key={c.student_id} onClick={() => url.set({ s: c.student_id })} className="cursor-pointer border-b border-border/60 hover:bg-accent">
                  <td className="py-2 font-mono text-muted-foreground">#{c.rank}</td>
                  <td className="py-2 font-semibold text-primary">{c.name}</td>
                  <td className="py-2 font-mono text-muted-foreground">{c.roll}</td>
                  <td className="py-2 text-right font-mono font-bold">{c.overall}</td>
                  <td className="py-2 pl-4"><span className="rounded-full px-2 py-0.5 text-[11px] font-semibold text-white" style={{ background: bandColor(c.band) }}>{c.band}</span></td>
                  <td className="py-2 text-muted-foreground">{c.skills.flatMap((t) => t.skills.filter((s) => s.weak).map((s) => s.skill)).slice(0, 3).join(", ") || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <Pager page={drillPg.page} total={students.length} pageSize={drillPg.pageSize} onPage={drillPg.setPage} onPageSize={drillPg.setPageSize} noun="students" />
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Practice reports
// ---------------------------------------------------------------------------

function PracticeReportView({ scope }: { scope: Record<string, string | number | undefined> }) {
  const debounced = useDebouncedValue(scope, 300);
  const [busy, setBusy] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const q = useQuery({
    queryKey: ["pr", "reports", "practice", debounced],
    queryFn: () => reportsService.practice({ ...debounced, purpose: "preview" }),
    staleTime: 60_000,
  });
  const r: PracticeReport | undefined = q.data;
  const forbidden = q.error instanceof PrApiError && q.error.status === 403;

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
  const rows = (r?.students ?? []).filter((s) => !search || `${s.name} ${s.roll}`.toLowerCase().includes(search.toLowerCase()));
  const studentsPg = usePagination(20, [search, debounced]);

  if (q.isLoading) return <div className="mt-5 text-[13px] text-muted-foreground">Computing practice activity…</div>;
  if (forbidden) return <div className="mt-5"><EmptyState title="Reports not allowed for your role" /></div>;
  if (q.error || !r) return <div className="mt-5"><EmptyState title="Couldn't build the practice report" hint={q.error instanceof Error ? q.error.message : undefined} /></div>;

  const co = r.cohort;
  return (
    <>
      <div className="mt-5 grid grid-cols-1 items-start gap-5 lg:grid-cols-[1.4fr_1fr]">
        <div className={cardCls}>
          <div className="text-sm font-bold text-foreground">Practice activity</div>
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              { l: "Active students", v: co.active, s: `of ${co.students} in scope` },
              { l: "Practice tests", v: co.tests.attempts, s: co.tests.mean_pct !== null ? `mean ${co.tests.mean_pct}%` : "no attempts yet" },
              { l: "Mock interviews", v: co.mocks.submitted, s: co.mocks.mean_score !== null ? `${co.mocks.reviewed} reviewed · avg ${co.mocks.mean_score}` : `${co.mocks.reviewed} reviewed` },
              { l: "Video views", v: co.videos.views, s: `${co.videos.students} students` },
            ].map((k) => (
              <div key={k.l} className="rounded-[12px] border border-border bg-popover p-3">
                <div className="text-[10.5px] font-bold uppercase tracking-wide text-muted-foreground">{k.l}</div>
                <div className="mt-1 font-mono text-2xl font-bold text-primary">{k.v}</div>
                <div className="text-[11px] text-muted-foreground">{k.s}</div>
              </div>
            ))}
          </div>
          {co.tests.by_category.length > 0 && (
            <>
              <div className="mt-5 text-[12px] font-semibold text-foreground">By category</div>
              <div className="mt-2 flex flex-col gap-2">
                {co.tests.by_category.map((c) => (
                  <div key={c.category} className="grid grid-cols-[160px_1fr_90px] items-center gap-3 text-[12px]">
                    <span className="truncate text-foreground">{c.category}</span>
                    <div className="h-2.5 overflow-hidden rounded-full bg-popover">
                      <div className="h-full rounded-full" style={{ width: `${c.mean_best_pct ?? 0}%`, background: scoreColor(c.mean_best_pct ?? 0) }} />
                    </div>
                    <span className="text-right font-mono text-muted-foreground">{c.attempts} · {c.mean_best_pct ?? "—"}%</span>
                  </div>
                ))}
              </div>
            </>
          )}
          {co.videos.top.length > 0 && (
            <>
              <div className="mt-5 text-[12px] font-semibold text-foreground">Most-watched videos</div>
              <ul className="mt-2 flex flex-col gap-1 text-[12px]">
                {co.videos.top.slice(0, 5).map((v) => (
                  <li key={v.video_id} className="flex justify-between gap-3"><span className="truncate text-foreground">{v.title}</span><span className="font-mono text-muted-foreground">{v.viewers} viewers · {v.completed} done</span></li>
                ))}
              </ul>
            </>
          )}
        </div>
        <div className={cardCls}>
          <div className="flex items-center gap-2 text-sm font-bold text-foreground"><Download size={16} className="text-primary" /> Export</div>
          <p className="mt-2 text-[12px] text-muted-foreground">{r.meta.note}</p>
          <div className="mt-3 flex flex-col gap-2.5">
            <button onClick={() => run("pdf", () => reportsService.practicePdf(debounced))} disabled={!!busy} className={btnPrimary}>
              {busy === "pdf" ? <Loader2 size={16} className="animate-spin" /> : <FileText size={16} />} {busy === "pdf" ? "Rendering PDF…" : "Practice report PDF"}
            </button>
            <button
              onClick={() =>
                run("xlsx", async () => {
                  const fresh = await reportsService.practice({ ...debounced, purpose: "download" });
                  const { downloadPracticeReport } = await import("@/lib/practiceReport");
                  return downloadPracticeReport(fresh);
                })
              }
              disabled={!!busy}
              className={btnOutline}
            >
              {busy === "xlsx" ? <Loader2 size={15} className="animate-spin" /> : <FileSpreadsheet size={15} />} Excel workbook
            </button>
          </div>
        </div>
      </div>

      <div className={cn(cardCls, "mt-5")}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div className="text-sm font-bold text-foreground">Students · {rows.length}</div>
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name or enrollment" className="h-9 w-64 rounded-[10px] border-[1.5px] border-input bg-background px-3 text-[13px] outline-none" />
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-[12.5px]">
            <thead>
              <tr className="border-b border-border text-left text-[10.5px] uppercase tracking-wide text-muted-foreground">
                <th className="py-2">Student</th><th className="py-2">Branch</th><th className="py-2 text-right">Tests</th><th className="py-2 text-right">Best %</th><th className="py-2 text-right">Avg %</th><th className="py-2 text-right">Mocks</th><th className="py-2 text-right">Mock score</th><th className="py-2 text-right">Videos</th><th className="py-2 pl-4">Last active</th>
              </tr>
            </thead>
            <tbody>
              {studentsPg.slice(rows).map((s) => (
                <tr key={s.student_id} className={cn("border-b border-border/60", !s.active && "text-muted-foreground")}>
                  <td className="py-2"><div className="font-semibold">{s.name}</div><div className="font-mono text-[11px] text-muted-foreground">{s.roll}</div></td>
                  <td className="max-w-[220px] truncate py-2">{s.branch}</td>
                  <td className="py-2 text-right font-mono">{s.tests_attempted}</td>
                  <td className="py-2 text-right font-mono">{s.best_pct ?? "—"}</td>
                  <td className="py-2 text-right font-mono">{s.avg_pct ?? "—"}</td>
                  <td className="py-2 text-right font-mono">{s.mocks_submitted}</td>
                  <td className="py-2 text-right font-mono">{s.mock_avg ?? "—"}</td>
                  <td className="py-2 text-right font-mono">{s.videos_watched}</td>
                  <td className="py-2 pl-4">{s.last_activity_at ? new Date(s.last_activity_at).toLocaleDateString() : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <Pager page={studentsPg.page} total={rows.length} pageSize={studentsPg.pageSize} onPage={studentsPg.setPage} onPageSize={studentsPg.setPageSize} noun="students" />
        </div>
      </div>
    </>
  );
}
