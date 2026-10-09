import { useQuery } from "@tanstack/react-query";
import { Info } from "lucide-react";
import { PageContainer, EmptyState } from "@/components/pr/kit";
import { readinessService } from "@/services/placereadyService";
import { cn } from "@/lib/utils";
import { bandColor, scoreColor } from "@/lib/readinessColors";

const BAND_ORDER = ["Highly Recommended", "Placement Ready", "Job Ready", "Developing", "Beginner"];

export default function TpoDashboard() {
  const { data, isLoading, isError } = useQuery({
    queryKey: ["pr", "readiness-overview"],
    queryFn: () => readinessService.getOverview(),
  });

  return (
    <PageContainer className="max-w-[1200px] pb-14">
      <div className="mb-[22px] flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="font-serif text-[27px] font-semibold leading-tight text-foreground">Readiness Dashboard</h1>
          <p className="mt-[7px] max-w-[600px] text-sm leading-relaxed text-muted-foreground">
            Live, weighted-pillar readiness rolled up across every assessed student.
          </p>
        </div>
        <span className="inline-flex flex-none items-center gap-[7px] rounded-full border border-border bg-card px-[13px] py-[7px] text-[11.5px] font-semibold text-muted-foreground">
          <Info size={13} /> Recomputed on every submission
        </span>
      </div>

      {isLoading ? (
        <div className="rounded-[14px] border border-border bg-card p-10 text-center text-[13px] text-muted-foreground">Loading readiness…</div>
      ) : isError || !data ? (
        <EmptyState title="Couldn't load readiness" hint="Make sure the PlaceReady service is running." />
      ) : data.total_assessed === 0 ? (
        <EmptyState title="No readiness data yet" hint="Once students submit graded assessments, their readiness rolls up here." />
      ) : (
        <Dashboard data={data} />
      )}
    </PageContainer>
  );
}

function Dashboard({ data }: { data: NonNullable<Awaited<ReturnType<typeof readinessService.getOverview>>> }) {
  const total = data.total_assessed;
  const pct = (n: number) => (total ? Math.round((n / total) * 100) : 0);
  const bm = data.band_mix;
  const placementReady = (bm["Highly Recommended"] ?? 0) + (bm["Placement Ready"] ?? 0);
  const developing = (bm["Developing"] ?? 0) + (bm["Beginner"] ?? 0);

  const kpis = [
    { label: "Students assessed", value: total, sub: `${data.colleges.length} institute(s)`, accent: false },
    { label: "Avg readiness", value: data.avg_overall, sub: "weighted across pillars", accent: true },
    { label: "Placement Ready+", value: placementReady, sub: `${pct(placementReady)}% of cohort`, accent: false },
    { label: "Developing", value: developing, sub: `${pct(developing)}% · needs attention`, accent: false },
  ];

  const bands = BAND_ORDER.filter((b) => (bm[b] ?? 0) > 0).map((b) => ({ band: b, count: bm[b] ?? 0, pct: pct(bm[b] ?? 0) }));
  // Donut segments over the ordered bands.
  let acc = 0;
  const segs = bands.map((b) => {
    const start = acc * 3.6;
    acc += b.pct;
    return `${bandColor(b.band)} ${start}deg ${acc * 3.6}deg`;
  });
  const donut = `conic-gradient(${segs.join(", ")})`;

  return (
    <>
      {/* KPI row */}
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        {kpis.map((k) => (
          <div key={k.label} className="rounded-[var(--radius)] border border-border bg-card p-[18px] shadow-sm">
            <div className="text-[11.5px] font-semibold uppercase tracking-wide text-muted-foreground">{k.label}</div>
            <div className={cn("mt-2 font-mono text-3xl font-bold leading-none", k.accent ? "text-primary" : "text-foreground")}>{k.value}</div>
            <div className="mt-1.5 text-[11.5px] text-muted-foreground">{k.sub}</div>
          </div>
        ))}
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Readiness mix */}
        <div className="rounded-[var(--radius)] border border-border bg-card p-5 shadow-sm">
          <div className="text-[13px] font-bold text-foreground">Readiness mix</div>
          <div className="mt-[18px] flex items-center gap-6">
            <div className="relative h-[118px] w-[118px] flex-none rounded-full" style={{ background: donut }}>
              <div className="absolute inset-[15px] flex flex-col items-center justify-center rounded-full bg-card">
                <div className="font-mono text-[25px] font-bold leading-none text-foreground">{data.avg_overall}</div>
                <div className="text-[10px] text-muted-foreground">avg</div>
              </div>
            </div>
            <div className="flex flex-1 flex-col gap-[11px]">
              {bands.map((d) => (
                <div key={d.band} className="flex items-center gap-2.5">
                  <span className="h-[9px] w-[9px] rounded-[3px]" style={{ background: bandColor(d.band) }} />
                  <span className="flex-1 text-[13px] text-foreground">{d.band}</span>
                  <span className="font-mono text-[12.5px] font-semibold text-muted-foreground">{d.count} · {d.pct}%</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Pillar averages */}
        <div className="rounded-[var(--radius)] border border-border bg-card p-5 shadow-sm">
          <div className="text-[13px] font-bold text-foreground">Pillar averages</div>
          <div className="mt-4 flex flex-col gap-3.5">
            {data.pillar_avg.length === 0 ? (
              <div className="text-[13px] text-muted-foreground">No pillar data yet.</div>
            ) : (
              data.pillar_avg.map((p) => (
                <div key={p.label}>
                  <div className="mb-[5px] flex items-center justify-between">
                    <span className="text-[12.5px] font-semibold text-foreground">{p.label}</span>
                    <span className="font-mono text-[12.5px] font-bold text-foreground">{p.avg}</span>
                  </div>
                  <div className="h-[9px] overflow-hidden rounded-full bg-[hsl(var(--muted)/0.4)]">
                    <div className="h-full rounded-full" style={{ width: `${p.avg}%`, background: scoreColor(p.avg) }} />
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Cross-college comparison */}
      <div className="mt-4 rounded-[var(--radius)] border border-border bg-card p-5 shadow-sm">
        <div className="text-[13px] font-bold text-foreground">Cross-institute comparison</div>
        <div className="mt-4 flex flex-col gap-3.5">
          {data.colleges.map((c) => (
            <div key={c.institute}>
              <div className="mb-[5px] flex items-center justify-between">
                <span className="text-[12.5px] font-semibold text-foreground">{c.institute}</span>
                <span className="text-[11.5px] text-muted-foreground">{c.count} students · {(c.band_mix["Developing"] ?? 0) + (c.band_mix["Beginner"] ?? 0)} developing</span>
              </div>
              <div className="flex items-center gap-2.5">
                <div className="h-[9px] flex-1 overflow-hidden rounded-full bg-[hsl(var(--muted)/0.4)]">
                  <div className="h-full rounded-full" style={{ width: `${c.avg}%`, background: scoreColor(c.avg) }} />
                </div>
                <span className="w-[30px] text-right font-mono text-[12.5px] font-bold text-foreground">{c.avg}</span>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Branch comparison */}
      {data.branches.length > 0 && (
        <div className="mt-4 rounded-[var(--radius)] border border-border bg-card p-5 shadow-sm">
          <div className="text-[13px] font-bold text-foreground">By branch</div>
          <div className="mt-4 grid grid-cols-1 gap-x-6 gap-y-3.5 sm:grid-cols-2">
            {data.branches.map((b) => (
              <div key={b.branch}>
                <div className="mb-[5px] flex items-center justify-between">
                  <span className="text-[12.5px] font-semibold text-foreground">{b.branch}</span>
                  <span className="text-[11.5px] text-muted-foreground">{b.count} · avg {b.avg}</span>
                </div>
                <div className="h-[9px] overflow-hidden rounded-full bg-[hsl(var(--muted)/0.4)]">
                  <div className="h-full rounded-full" style={{ width: `${b.avg}%`, background: scoreColor(b.avg) }} />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
