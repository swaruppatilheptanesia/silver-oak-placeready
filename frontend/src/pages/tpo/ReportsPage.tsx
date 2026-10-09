import { useState } from "react";
import { Info, Download } from "lucide-react";
import { PageContainer } from "@/components/pr/kit";
import { cn } from "@/lib/utils";

const REPORT_TYPES = [
  { k: "college", l: "College readiness summary", d: "Aggregate readiness by college, stream & band." },
  { k: "drive", l: "Drive outcome report", d: "Stage funnel, pass rates & offers per drive." },
  { k: "atrisk", l: "At-risk students list", d: "Students below the 58 threshold, with reasons." },
  { k: "stage", l: "Stage completion report", d: "Completion rates across all stages." },
];

type Phase = "idle" | "generating" | "ready";

export default function ReportsPage() {
  const [sel, setSel] = useState(REPORT_TYPES[0]);
  const [format, setFormat] = useState<"PDF" | "CSV">("PDF");
  const [phase, setPhase] = useState<Phase>("idle");

  const pick = (r: (typeof REPORT_TYPES)[number]) => { setSel(r); setPhase("idle"); };
  const generate = () => {
    setPhase("generating");
    setTimeout(() => setPhase("ready"), 1100);
  };

  return (
    <PageContainer className="max-w-[1200px] pb-14">
      <div className="mb-[22px]">
        <h1 className="font-serif text-[27px] font-semibold leading-tight text-foreground">Reports &amp; Exports</h1>
        <p className="mt-[7px] max-w-[600px] text-sm leading-relaxed text-muted-foreground">Generate and export readiness reports for leadership and recruiters.</p>
      </div>

      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[1.3fr_1fr]">
        <div>
          <div className="mb-3 text-[13px] font-bold text-foreground">Choose a report</div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {REPORT_TYPES.map((r) => (
              <button key={r.k} onClick={() => pick(r)} className={cn(
                "rounded-[14px] border p-4 text-left transition-colors",
                sel.k === r.k ? "border-primary bg-[hsl(var(--primary)/0.06)]" : "border-border bg-card hover:border-primary/40",
              )}>
                <div className="text-[13.5px] font-semibold text-foreground">{r.l}</div>
                <p className="mt-1.5 text-xs leading-snug text-muted-foreground">{r.d}</p>
              </button>
            ))}
          </div>
        </div>

        <div className="rounded-[var(--radius)] border border-border bg-card p-[22px] shadow-sm">
          <div className="text-sm font-bold text-foreground">{sel.l}</div>
          <div className="mt-1 text-xs text-muted-foreground">Scope · All SOU · 2026 batch</div>
          <div className="mb-2.5 mt-4 text-xs font-semibold text-foreground">Format</div>
          <div className="flex w-fit gap-1.5 rounded-[11px] bg-popover p-1">
            {(["PDF", "CSV"] as const).map((f) => (
              <button key={f} onClick={() => { setFormat(f); setPhase("idle"); }} className={cn("rounded-lg px-4 py-2 text-[13px] font-semibold", format === f ? "bg-card text-foreground shadow-sm" : "text-muted-foreground")}>{f}</button>
            ))}
          </div>
          <div className="mt-4 flex gap-2.5 rounded-[11px] border border-border bg-accent p-3">
            <Info size={16} className="flex-none text-accent-foreground" />
            <span className="text-xs leading-snug text-foreground">This export will be recorded in the audit log.</span>
          </div>

          {phase === "idle" && (
            <button onClick={generate} className="mt-4 h-[46px] w-full rounded-[11px] bg-primary text-sm font-semibold text-primary-foreground">Generate export</button>
          )}
          {phase === "generating" && <div className="animate-shimmer mt-4 h-[46px] w-full rounded-[11px]" />}
          {phase === "ready" && (
            <>
              <button className="mt-4 flex h-[46px] w-full items-center justify-center gap-2 rounded-[11px] bg-primary text-sm font-semibold text-primary-foreground">
                <Download size={16} /> Download {format}
              </button>
              <div className="mt-2.5 text-center text-[11.5px] text-primary">✓ Logged to audit · {sel.l}</div>
            </>
          )}
        </div>
      </div>
    </PageContainer>
  );
}
