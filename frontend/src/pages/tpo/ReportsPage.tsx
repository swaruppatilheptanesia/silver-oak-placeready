import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Download, FileSpreadsheet, Info, Loader2 } from "lucide-react";
import { PageContainer, EmptyState } from "@/components/pr/kit";
import { IcbCascade, type IcbSelection } from "@/components/shared/IcbCascade";
import { useDebouncedValue } from "@/components/pr/Pager";
import { bandColor, scoreColor } from "@/lib/readinessColors";
import { driveService, reportsService, type EmployabilityReportParams } from "@/services/placereadyService";
import { PrApiError } from "@/services/http";
import { cn } from "@/lib/utils";

const selectCls =
  "h-[42px] w-full rounded-[10px] border-[1.5px] border-input bg-background px-3 text-[13px] text-foreground outline-none disabled:opacity-50";

const SHEETS = [
  { name: "Report Cards", d: "One row per student: overall, band, every pillar, AI-interview rubric and a plain-English summary." },
  { name: "Individual Card", d: "Pick an enrollment number from a dropdown — the student's card vs the cohort average updates live." },
  { name: "Detailed Scores", d: "The stage-level scores behind each pillar." },
  { name: "Cohort Summary", d: "Band distribution, pillar means, branch & institute medians, score histograms." },
  { name: "Readiness Analysis", d: "Risk concentration, written-vs-live gap, correlations, what to do next." },
  { name: "Not Assessed", d: "Students in scope with no scored stage, for a make-up window." },
];

export default function ReportsPage() {
  const [icb, setIcb] = useState<IcbSelection>({});
  const [batch, setBatch] = useState("");
  const [driveId, setDriveId] = useState("");
  const [downloading, setDownloading] = useState(false);

  const params = useMemo<EmployabilityReportParams>(
    () => ({ institute: icb.institute, course: icb.course, branch: icb.branch, batch: batch || undefined, drive_id: driveId || undefined }),
    [icb, batch, driveId],
  );
  const debounced = useDebouncedValue(params, 300);

  const filtersQ = useQuery({ queryKey: ["pr", "reports", "filters"], queryFn: () => reportsService.filters(), staleTime: 5 * 60_000 });
  const drivesQ = useQuery({ queryKey: ["pr", "reports", "drives"], queryFn: () => driveService.list({ limit: 100 }), staleTime: 5 * 60_000 });
  const previewQ = useQuery({
    queryKey: ["pr", "reports", "employability", debounced],
    queryFn: () => reportsService.employability({ ...debounced, purpose: "preview" }),
    staleTime: 60_000,
  });

  const report = previewQ.data;
  const n = report?.cohort.n ?? 0;
  const forbidden = previewQ.error instanceof PrApiError && previewQ.error.status === 403;

  const download = async () => {
    setDownloading(true);
    try {
      // Fresh fetch flagged as a download so the backend writes the audit row; the preview never does.
      const fresh = await reportsService.employability({ ...params, purpose: "download" });
      const { downloadEmployabilityReport } = await import("@/lib/employabilityReport");
      const file = await downloadEmployabilityReport(fresh);
      toast.success(`Downloaded ${file}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Export failed");
    } finally {
      setDownloading(false);
    }
  };

  return (
    <PageContainer className="max-w-[1200px] pb-14">
      <div className="mb-[22px]">
        <h1 className="font-serif text-[27px] font-semibold leading-tight text-foreground">Reports &amp; Exports</h1>
        <p className="mt-[7px] max-w-[640px] text-sm leading-relaxed text-muted-foreground">
          Campus Employability Report — a cohort readiness workbook for leadership and recruiters, built from the same weighted-pillar model as the dashboard.
        </p>
      </div>

      {/* Scope */}
      <div className="rounded-[var(--radius)] border border-border bg-card p-[18px] shadow-sm">
        <div className="mb-3 text-[13px] font-bold text-foreground">Cohort scope</div>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-5">
          <div className="md:col-span-3">
            <IcbCascade onChange={setIcb} showLabels={false} />
          </div>
          <select value={batch} onChange={(e) => setBatch(e.target.value)} className={selectCls}>
            <option value="">All batches</option>
            {(filtersQ.data?.batches ?? []).map((b) => (
              <option key={b} value={b}>{b}</option>
            ))}
          </select>
          <select value={driveId} onChange={(e) => setDriveId(e.target.value)} className={selectCls}>
            <option value="">All graded drives (latest score per stage)</option>
            {(drivesQ.data?.data ?? []).map((d) => (
              <option key={d.id} value={d.id}>{d.name} · {d.company}</option>
            ))}
          </select>
        </div>
        <p className="mt-2.5 text-[11.5px] text-muted-foreground">
          Leave everything blank for the whole university. Picking a drive limits the cohort to its registered students and scores to that drive's stages.
        </p>
      </div>

      <div className="mt-5 grid grid-cols-1 items-start gap-5 lg:grid-cols-[1.4fr_1fr]">
        {/* Preview */}
        <div className="rounded-[var(--radius)] border border-border bg-card p-[22px] shadow-sm">
          <div className="flex items-baseline justify-between gap-3">
            <div className="text-sm font-bold text-foreground">Preview</div>
            {report && <div className="truncate text-[11.5px] text-muted-foreground">{report.meta.scope_label}</div>}
          </div>

          {previewQ.isLoading ? (
            <div className="mt-4 text-[13px] text-muted-foreground">Computing cohort…</div>
          ) : forbidden ? (
            <EmptyState title="Export not allowed for your role" hint="Ask a TPO admin to enable Readiness → Export for your role in Settings → Roles." />
          ) : previewQ.error ? (
            <EmptyState title="Couldn't build the report" hint={previewQ.error instanceof Error ? previewQ.error.message : "Try again."} />
          ) : !report || n === 0 ? (
            <EmptyState title="No assessed students in scope" hint="Students appear once they have at least one scored stage. Widen the filters or pick another drive." />
          ) : (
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

              {report.analysis.recommendations.length > 0 && (
                <>
                  <div className="mt-5 text-[12px] font-semibold text-foreground">What to do next</div>
                  <ol className="mt-2 flex flex-col gap-2">
                    {report.analysis.recommendations.slice(0, 3).map((rec, i) => (
                      <li key={rec.title} className="flex gap-2.5 text-[12.5px]">
                        <span className="flex h-5 w-5 flex-none items-center justify-center rounded-full bg-primary text-[11px] font-bold text-primary-foreground">{i + 1}</span>
                        <span><span className="font-semibold text-foreground">{rec.title}</span> <span className="text-muted-foreground">— {rec.why}</span></span>
                      </li>
                    ))}
                  </ol>
                </>
              )}
            </>
          )}
        </div>

        {/* Download */}
        <div className="rounded-[var(--radius)] border border-border bg-card p-[22px] shadow-sm">
          <div className="flex items-center gap-2 text-sm font-bold text-foreground"><FileSpreadsheet size={16} className="text-primary" /> Excel workbook</div>
          <ul className="mt-3 flex flex-col gap-2">
            {SHEETS.map((s) => (
              <li key={s.name} className="text-[12px] leading-snug">
                <span className="font-semibold text-foreground">{s.name}</span> <span className="text-muted-foreground">— {s.d}</span>
              </li>
            ))}
          </ul>
          <div className="mt-4 flex gap-2.5 rounded-[11px] border border-border bg-accent p-3">
            <Info size={16} className="flex-none text-accent-foreground" />
            <span className="text-xs leading-snug text-foreground">Each download is recorded in the audit log with its scope.</span>
          </div>
          <button
            onClick={download}
            disabled={downloading || previewQ.isLoading || forbidden || n === 0}
            className={cn("mt-4 flex h-[46px] w-full items-center justify-center gap-2 rounded-[11px] bg-primary text-sm font-semibold text-primary-foreground disabled:opacity-50")}
          >
            {downloading ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />}
            {downloading ? "Building workbook…" : "Download Excel report"}
          </button>
        </div>
      </div>
    </PageContainer>
  );
}
